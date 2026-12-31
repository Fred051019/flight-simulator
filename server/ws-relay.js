/**
 * ws-relay.js — 本機伺服器：託管遊戲與手機操控頁，並在兩者之間轉發訊號
 *
 *   npm install      （第一次）
 *   npm start        → 電腦開 http://localhost:8080 ，手機掃描畫面上的 QR Code
 *
 * 電腦（host）連上後取得 4 位數配對碼，手機（controller）以配對碼加入。之後的訊息原封不動轉給對方，
 * 伺服器不排隊、不合併，也不解讀內容，因此轉發本身的延遲遠低於 1 ms。
 *
 * 傳輸有兩種，訊息格式相同：
 *   WebSocket /link            電腦與大多數手機
 *   HTTPS 備援 /link/join、/link/events（SSE）、/link/send
 *                              iPhone 的 Safari 可能拒絕自簽憑證的 wss 連線，此時手機端自動改用
 *
 * 安全：只有本機能當 host；區域網路上的其他裝置只拿得到手機操控頁，拿不到遊戲檔案與憑證；
 * 配對碼連續輸入錯誤會暫時鎖定。伺服器只供家中區域網路使用，請勿開放到網際網路。
 */
import crypto from 'node:crypto';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { WebSocketServer } from 'ws';
import { loadCertificate } from './certificate.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.hdr': 'application/octet-stream', '.glb': 'model/gltf-binary', '.txt': 'text/plain' };
const PUBLIC = /^\/(controller\.html|src\/mobile\/[\w-]+\.js)$/;       // 區域網路上其他裝置可讀的檔案
const PRIVATE = /(^|[\\/])(\.[^\\/]*|node_modules)([\\/]|$)/;          // 任何人都不提供
const MAX_MESSAGE = 2048, KEEP_ROOM = 90e3, TRIES = 8, LOCK = 60e3;

/** 區域網路 IPv4，實體網卡優先 */
export function lanAddresses(interfaces = os.networkInterfaces()) {
  const list = [];
  for (const [name, all] of Object.entries(interfaces)) for (const a of all ?? []) {
    if (a.family !== 'IPv4' || a.internal || a.address.startsWith('169.254.')) continue;
    const virtual = /vethernet|virtual|vmware|vbox|wsl|hyper-v|docker|br-|veth|tailscale|zerotier|vpn|tun|tap|loopback/i.test(name);
    list.push({ name, address: a.address, rank: (virtual ? 10 : 0) + (/^192\.168\./.test(a.address) ? 0 : /^10\./.test(a.address) ? 1 : /^172\.(1[6-9]|2\d|3[01])\./.test(a.address) ? 2 : 5) });
  }
  return list.sort((a, b) => a.rank - b.rank);
}

/** 配對與轉發；與傳輸方式無關。peer 只需要 send(text) 與 close() */
export class Hub {
  constructor(info = () => ({})) { this.rooms = new Map(); this.failures = new Map(); this.info = info; }

  /** 電腦建立房間；帶著先前的 pin 與 key 可取回原房間（重新整理頁面時） */
  host(peer, pin, key) {
    let room = this.rooms.get(pin);
    if (!room || room.key !== key) {
      if (this.rooms.size >= 200) return null;
      do pin = String(crypto.randomInt(0, 10000)).padStart(4, '0'); while (this.rooms.has(pin));
      room = { pin, key: crypto.randomBytes(12).toString('hex'), host: null, phone: null };
      this.rooms.set(pin, room);
    }
    clearTimeout(room.expire);
    const old = room.host; room.host = peer; old?.close();
    peer.send(JSON.stringify({ t: 'room', pin: room.pin, key: room.key, phone: !!room.phone, ...this.info() }));
    room.phone?.send('{"t":"host","on":true}');
    return room;
  }

  locked(ip) { const f = this.failures.get(ip); return !!f && f.count >= TRIES && Date.now() < f.until; }

  /** 手機加入；失敗時回傳 { error } */
  join(peer, pin, ip) {
    if (this.locked(ip)) return { error: 'locked' };
    const room = this.rooms.get(String(pin));
    if (!room) {
      const f = this.failures.get(ip), fresh = !f || Date.now() > f.until;
      if (this.failures.size > 500) this.failures.clear();
      this.failures.set(ip, { count: fresh ? 1 : f.count + 1, until: Date.now() + LOCK });
      return { error: 'pin' };
    }
    this.failures.delete(ip);
    const old = room.phone; room.phone = peer;
    if (old) { old.send('{"t":"bye","why":"replaced"}'); old.close(); }
    peer.send(JSON.stringify({ t: 'joined', host: !!room.host }));
    room.host?.send('{"t":"phone","on":true}');
    return { room };
  }

  leave(room, peer) {
    if (room.phone === peer) { room.phone = null; room.host?.send('{"t":"phone","on":false}'); }
    if (room.host === peer) {
      room.host = null; room.phone?.send('{"t":"host","on":false}');
      room.expire = setTimeout(() => { room.phone?.send('{"t":"bye","why":"closed"}'); room.phone?.close(); this.rooms.delete(room.pin); }, KEEP_ROOM);
      room.expire.unref?.();
    }
  }

  relay(room, peer, text) { (peer === room.host ? room.phone : peer === room.phone ? room.host : null)?.send(text); }
}

const plain = (ip = '') => ip.replace(/^::ffff:/, '');
/** 只接受以 IP、localhost 或 .local 名稱連入，避免外部網站借用網域名稱指向本機 */
const knownHost = (req) => /^(localhost|[\d.]+|\[[\da-f:]+\]|[\w-]+\.local)(:\d+)?$/i.test(req.headers.host ?? '');
const isLocalName = (host) => /^(localhost|127(\.\d+){3}|\[::1\])$/.test(host);

/**
 * @param {{ root?:string, port?:number, securePort?:number, host?:string, certDir?:string }} options port 為 0 時由系統指派
 * @returns {Promise<{ port, securePort, hub, close():Promise<void> }>}
 */
export async function startRelay({ root = ROOT, port = 8080, securePort = 8443, host = '0.0.0.0', certDir = join(root, '.cert') } = {}) {
  const lan = lanAddresses(), own = new Set(['127.0.0.1', '::1', ...lan.map((a) => a.address)]);
  const state = { port, securePort };
  const hub = new Hub(() => ({ port: state.port, securePort: state.securePort, lan: lanAddresses().map(({ name, address }) => ({ name, address })) }));
  const isOwner = (req) => own.has(plain(req.socket.remoteAddress)) || lanAddresses().some((a) => a.address === plain(req.socket.remoteAddress));
  const originHost = (req) => { try { return new URL(req.headers.origin); } catch { return null; } };
  const sameOrigin = (req) => !req.headers.origin || originHost(req)?.host === req.headers.host;
  const sessions = new Map();                                          // HTTPS 備援的手機：token → { room, peer }

  const json = (res, code, value) => res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(value));
  const readBody = (req) => new Promise((ok, fail) => { let s = ''; req.setEncoding('utf8'); req.on('data', (d) => { s += d; if (s.length > MAX_MESSAGE * 16) { fail(new Error('too large')); req.destroy(); } }); req.on('end', () => ok(s)); req.on('error', fail); });

  /** 備援傳輸：手機以 POST 送出、以 SSE 接收 */
  async function link(req, res, url) {
    if (!sameOrigin(req)) return json(res, 403, { error: 'origin' });
    if (url.pathname === '/link/info' && req.method === 'GET') return json(res, 200, { app: 'flight-sim', securePort: state.securePort });
    if (url.pathname === '/link/join' && req.method === 'POST') {
      const { pin } = JSON.parse(await readBody(req)), token = crypto.randomBytes(18).toString('base64url');
      const peer = { queue: [], stream: null, send(text) { if (this.stream) this.stream.write(`data: ${text}\n\n`); else if (this.queue.length < 50) this.queue.push(text); }, close() { this.stream?.end(); sessions.delete(token); } };
      const r = hub.join(peer, pin, plain(req.socket.remoteAddress));
      if (r.error) return json(res, r.error === 'locked' ? 429 : 403, r);
      sessions.set(token, { room: r.room, peer });
      peer.timer = setTimeout(() => { if (!peer.stream) { hub.leave(r.room, peer); sessions.delete(token); } }, 8000);
      return json(res, 200, { token });
    }
    const s = sessions.get(url.searchParams.get('token'));
    if (!s) return json(res, 410, { error: 'gone' });
    if (url.pathname === '/link/events' && req.method === 'GET') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
      clearTimeout(s.peer.timer); s.peer.stream = res;
      for (const m of s.peer.queue.splice(0)) s.peer.send(m);
      res.on('close', () => { if (s.peer.stream !== res) return; s.peer.stream = null; hub.leave(s.room, s.peer); sessions.delete(url.searchParams.get('token')); });
      return undefined;
    }
    if (url.pathname === '/link/send' && req.method === 'POST') {
      for (const m of JSON.parse(await readBody(req))) if (typeof m === 'string' && m.length <= MAX_MESSAGE) hub.relay(s.room, s.peer, m);
      return res.writeHead(204).end();
    }
    return json(res, 404, { error: 'not found' });
  }

  async function serve(req, res) {
    try {
      if (!knownHost(req)) return res.writeHead(403).end();
      const url = new URL(req.url, 'http://x');
      if (url.pathname.startsWith('/link/')) return await link(req, res, url);
      if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405).end();
      const pathname = decodeURIComponent(url.pathname);
      if (!isOwner(req) && !PUBLIC.test(pathname)) return pathname === '/' ? res.writeHead(302, { location: '/controller.html' }).end() : res.writeHead(404).end();
      const path = normalize(join(root, pathname)), inside = path.slice(root.length);
      if (!path.startsWith(root) || PRIVATE.test(inside)) return res.writeHead(404).end();
      const file = path.endsWith(sep) ? join(path, 'index.html') : path, info = await stat(file);
      if (!info.isFile()) return res.writeHead(404).end();
      res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'content-length': info.size, 'cache-control': 'no-cache' });
      if (req.method === 'HEAD') return res.end();
      return createReadStream(file).on('error', () => res.destroy()).pipe(res);
    } catch { if (!res.headersSent) res.writeHead(404); return res.end(); }
  }

  /* WebSocket */
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE, perMessageDeflate: false });
  const upgrade = (req, socket, head) => {
    const url = new URL(req.url, 'http://x'), role = url.searchParams.get('role'), from = originHost(req);
    // 電腦端也可能由 VS Code Live Server（另一個埠）開啟；其他網站一律拒絕
    const allowed = role === 'host' ? isOwner(req) && (sameOrigin(req) || isLocalName(from?.hostname ?? '')) : role === 'controller' && sameOrigin(req);
    if (url.pathname !== '/link' || !allowed || !knownHost(req)) { socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); return; }
    socket.setNoDelay(true);
    wss.handleUpgrade(req, socket, head, (ws) => {
      const peer = { send(text) { if (ws.readyState === 1) ws.send(text); }, close() { ws.close(); } }, q = url.searchParams;
      let room = null;
      if (role === 'host') room = hub.host(peer, q.get('pin'), q.get('key'));
      else { const r = hub.join(peer, q.get('pin'), plain(req.socket.remoteAddress)); if (r.error) { peer.send(JSON.stringify({ t: 'denied', why: r.error })); ws.close(); return; } room = r.room; }
      if (!room) { ws.close(); return; }
      ws.alive = true;
      ws.on('pong', () => { ws.alive = true; });
      ws.on('message', (data, binary) => { if (!binary) hub.relay(room, peer, data.toString()); });
      ws.on('error', () => {});
      ws.on('close', () => hub.leave(room, peer));
    });
  };
  // 手機離開 Wi-Fi 時不會送出關閉訊息：每 3 秒確認一次，SSE 則送註解行保持連線
  const beat = setInterval(() => {
    for (const ws of wss.clients) { if (!ws.alive) { ws.terminate(); continue; } ws.alive = false; ws.ping(); }
    for (const s of sessions.values()) s.peer.stream?.write(':\n\n');
  }, 3000);

  const servers = [http.createServer(serve)];
  try { servers.push(https.createServer(await loadCertificate(certDir, ['localhost', '127.0.0.1', ...lan.map((a) => a.address)]), serve)); } catch (e) { console.warn('無法建立安全連線，手機只能使用觸控操作：', e.message); }
  const listen = (s, p) => new Promise((ok, fail) => { s.once('error', fail); s.listen(p, host, () => { s.off('error', fail); ok(s.address().port); }); });
  for (const s of servers) { s.on('upgrade', upgrade); s.keepAliveTimeout = 30e3; }
  const close = async () => {
    clearInterval(beat);
    for (const ws of wss.clients) ws.terminate();
    for (const r of hub.rooms.values()) clearTimeout(r.expire);
    await Promise.all(servers.map((s) => new Promise((ok) => { s.closeAllConnections(); s.close(ok); })));
  };
  try {
    state.port = await listen(servers[0], port);
    state.securePort = null;
    if (servers[1]) state.securePort = await listen(servers[1], securePort).catch((e) => { console.warn(`埠號 ${securePort} 無法使用（${e.code}），手機只能使用觸控操作`); return null; });
  } catch (e) { clearInterval(beat); throw e; }
  return { port: state.port, securePort: state.securePort, hub, close };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const r = await startRelay({ port: Number(process.env.PORT) || 8080, securePort: Number(process.env.HTTPS_PORT) || 8443 }), a = lanAddresses()[0]?.address;
    console.log(`\n  電腦：http://localhost:${r.port}\n`);
    if (a) console.log(`  手機：${r.securePort ? `https://${a}:${r.securePort}` : `http://${a}:${r.port}`}/controller.html\n        在遊戲按「手機連線」，掃描 QR Code 最快。\n`);
    else console.log('  找不到區域網路位址：請先讓電腦連上 Wi-Fi 或網路線。\n');
    console.log('  按 Ctrl+C 結束。Windows 防火牆詢問時，請允許「私人網路」。\n');
  } catch (e) {
    console.error(e.code === 'EADDRINUSE' ? `埠號 ${e.port} 已被其他程式使用。請關閉該程式，或改用其他埠號，例如 PowerShell：$env:PORT=8090; npm start` : e);
    process.exitCode = 1;
  }
}
