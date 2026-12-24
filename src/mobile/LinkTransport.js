/**
 * LinkTransport.js — 手機端連線
 *
 * 先用 WebSocket；若在開啟之前就失敗（iPhone 的 Safari 可能拒絕自簽憑證的 wss），改用 HTTPS 備援：
 * 以 EventSource 接收、以 POST 送出。備援同時只有一個請求在途中，期間的操縱封包只保留最新一筆，
 * 網路變慢時不會累積過期的動作。
 */
export class LinkTransport {
  /** @param {{ onMessage:(m:object)=>void, onState:(state:'open'|'lost'|'denied'|'closed', why?:string)=>void }} handlers */
  constructor({ onMessage, onState }) { this.onMessage = onMessage; this.onState = onState; this.kind = null; this.isOpen = false; this.serial = 0; }

  connect(pin) {
    this.close(); this.pin = pin;
    const id = this.serial, current = () => id === this.serial;
    if (this.fallback) { this._join(current); return; }
    let ws;
    try { ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/link?role=controller&pin=${encodeURIComponent(pin)}`); } catch { this._join(current); return; }
    let opened = false;
    const timer = setTimeout(() => ws.close(), 4000);
    this._end = () => { clearTimeout(timer); ws.onmessage = ws.onclose = ws.onopen = null; ws.close(); };
    ws.onopen = () => { opened = true; clearTimeout(timer); this.kind = 'ws'; this._send = (m) => ws.send(m); };
    ws.onmessage = (e) => { if (current()) this._receive(e.data); };
    ws.onclose = () => { clearTimeout(timer); if (!current()) return; if (opened) this._lost(); else this._join(current); };
  }

  async _join(current) {
    try {
      const r = await fetch('/link/join', { method: 'POST', body: JSON.stringify({ pin: this.pin }) });
      const { token, error } = await r.json();
      if (!current()) return;
      if (!token) { this._denied(error); return; }
      const q = `?token=${encodeURIComponent(token)}`, es = new EventSource(`/link/events${q}`);
      let ordered = [], control = null, busy = false;
      const pump = async () => {
        if (busy) return; busy = true;
        while (current() && (ordered.length || control)) {
          const batch = control ? [...ordered, control] : ordered; ordered = []; control = null;
          try { await fetch(`/link/send${q}`, { method: 'POST', body: JSON.stringify(batch) }); } catch { break; }
        }
        busy = false;
      };
      this._end = () => es.close();
      this._send = (m, latest) => { if (latest) control = m; else ordered.push(m); pump(); };
      es.onmessage = (e) => { if (!current()) return; if (!this.isOpen) { this.kind = 'http'; this.fallback = true; } this._receive(e.data); };
      es.onerror = () => { es.close(); if (current()) this._lost(); };
    } catch { if (current()) this._lost(); }
  }

  _receive(text) {
    let m; try { m = JSON.parse(text); } catch { return; }
    if (m.t === 'joined') { this.isOpen = true; this.onState('open'); this.onMessage({ t: 'host', on: m.host }); } else if (m.t === 'denied') this._denied(m.why); else if (m.t === 'bye') { this.close(); this.onState('closed', m.why); } else this.onMessage(m);
  }
  _denied(why) { this.close(); this.onState('denied', why); }
  _lost() { this.close(); this.onState('lost'); }

  /** @param {boolean} latest 只有最新一筆有意義的操縱封包 */
  send(m, latest = false) { if (this.isOpen) try { this._send(JSON.stringify(m), latest); } catch { /* 斷線事件會接手處理 */ } }
  close() { this.serial++; this.isOpen = false; this._end?.(); this._end = null; }
}
