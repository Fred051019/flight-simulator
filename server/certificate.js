/**
 * certificate.js — 產生區域網路用的自簽憑證（只用 node:crypto，不需要 OpenSSL）
 *
 * 手機瀏覽器只在 HTTPS 頁面開放陀螺儀，因此中繼伺服器要能提供 HTTPS。
 * 憑證與私鑰存在 .cert/，區域網路位址改變或即將到期時自動重做；伺服器不會對外提供這個資料夾。
 */
import crypto from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { isIPv4 } from 'node:net';
import { join } from 'node:path';

const DAY = 864e5, DAYS = 390;                                        // iOS 不接受超過 398 天的憑證

/* ───────── 最小的 DER 編碼 ───────── */
const tlv = (tag, ...parts) => {
  const body = Buffer.concat(parts.map((p) => Buffer.from(p))), n = body.length;
  const size = n < 128 ? [n] : n < 256 ? [0x81, n] : [0x82, n >> 8, n & 255];
  return Buffer.concat([Buffer.from([tag, ...size]), body]);
};
const seq = (...p) => tlv(0x30, ...p);
const oid = (s) => {
  const [a, b, ...rest] = s.split('.').map(Number), out = [a * 40 + b];
  for (const v of rest) { const q = [v & 127]; for (let r = v >>> 7; r; r >>>= 7) q.unshift((r & 127) | 128); out.push(...q); }
  return tlv(0x06, out);
};
const utcTime = (d) => tlv(0x17, Buffer.from(`${d.toISOString().slice(2, 19).replace(/[-:T]/g, '')}Z`));
const bits = (b, unused = 0) => tlv(0x03, [unused], b);
const extension = (id, value, critical) => seq(oid(id), ...(critical ? [tlv(0x01, [0xff])] : []), tlv(0x04, value));

/** @param {string[]} names 主機名稱與 IPv4 位址，寫入 subjectAltName */
export function createCertificate(names, now = Date.now()) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const serial = crypto.randomBytes(12); serial[0] = (serial[0] & 0x7f) | 1;
  const algorithm = seq(oid('1.2.840.10045.4.3.2')), who = seq(tlv(0x31, seq(oid('2.5.4.3'), tlv(0x0c, Buffer.from('Flight Sim LAN')))));
  const san = seq(...names.map((n) => (isIPv4(n) ? tlv(0x87, n.split('.').map(Number)) : tlv(0x82, Buffer.from(n)))));
  const body = seq(
    tlv(0xa0, tlv(0x02, [2])), tlv(0x02, serial), algorithm, who, seq(utcTime(new Date(now - DAY)), utcTime(new Date(now + DAYS * DAY))), who,
    publicKey.export({ type: 'spki', format: 'der' }),
    tlv(0xa3, seq(
      extension('2.5.29.19', seq(), true),                             // 不是憑證授權單位
      extension('2.5.29.15', bits([0x80], 7), true),                   // digitalSignature
      extension('2.5.29.37', seq(oid('1.3.6.1.5.5.7.3.1'))),           // serverAuth
      extension('2.5.29.17', san),
    )),
  );
  const der = seq(body, algorithm, bits(crypto.sign('sha256', body, privateKey)));
  return { cert: `-----BEGIN CERTIFICATE-----\n${der.toString('base64').match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE-----\n`, key: privateKey.export({ type: 'pkcs8', format: 'pem' }) };
}

/** 讀取既有憑證；不存在、位址不符或 30 天內到期就重做 */
export async function loadCertificate(dir, names) {
  const at = (n) => join(dir, n);
  try {
    const [cert, key] = await Promise.all([readFile(at('lan.crt'), 'utf8'), readFile(at('lan.key'), 'utf8')]), x = new crypto.X509Certificate(cert);
    if (Date.parse(x.validTo) > Date.now() + 30 * DAY && names.every((n) => (isIPv4(n) ? x.checkIP(n) : x.checkHost(n)))) return { cert, key };
  } catch { /* 尚未產生或檔案毀損 */ }
  const made = createCertificate(names);
  await mkdir(dir, { recursive: true });
  await Promise.all([writeFile(at('lan.crt'), made.cert), writeFile(at('lan.key'), made.key, { mode: 0o600 })]);
  return made;
}
