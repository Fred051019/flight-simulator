/**
 * PhoneDialog.js — 「手機連線」按鈕與視窗：QR Code、配對碼、連線狀態
 */
import { canLink } from '../input/PhoneLink.js';
import { drawQR } from './qrcode.js';

export class PhoneDialog {
  /** @param {{ button:HTMLElement, root:HTMLElement, link:import('../input/PhoneLink.js').PhoneLink, onOpen?:()=>void }} o */
  constructor({ button, root, link, onOpen }) {
    Object.assign(this, { button, root, link });
    this.$ = (k) => root.querySelector(`[data-${k}]`);
    this.address = null;
    button.addEventListener('click', () => { button.blur(); if (this.isOpen) this.close(); else { onOpen?.(); this.open(); } });
    this.$('close').addEventListener('click', () => this.close());
    this.$('again').addEventListener('click', () => link.connect());
    this.$('net').addEventListener('change', (e) => { this.address = e.target.value; this.render(); });
    this.local = canLink();
    const prev = link.onChange;
    link.onChange = () => { prev?.(); this.render(); };
    if (this.local) link.resume();
    this.render();
  }

  get isOpen() { return !this.root.hidden; }
  open() { this.root.hidden = false; if (this.local) this.link.connect(); this.render(); this.$('close').focus({ preventScroll: true }); }
  close() { this.root.hidden = true; }

  render() {
    if (this.link.phone && !this.linked && this.isOpen) { clearTimeout(this.timer); this.timer = setTimeout(() => { if (this.link.phone) this.close(); }, 1600); }   // 連上後自動收起，露出飛行畫面
    this.linked = this.link.phone;
    const { link } = this, on = link.phone, room = link.state === 'ready' ? link.room : null, lan = room?.lan ?? [];
    this.button.classList.toggle('linked', on);
    this.button.querySelector('span').textContent = on ? '手機已連線' : '手機連線';
    if (!this.isOpen) return;
    const view = !this.local ? 'cloud' : link.state === 'failed' ? 'failed' : room ? (lan.length ? 'ready' : 'offline') : 'wait';
    for (const e of this.root.querySelectorAll('[data-view]')) e.hidden = e.dataset.view !== view;
    const status = this.$('status');
    status.textContent = { cloud: '線上版無法連接手機', failed: '找不到本機伺服器', wait: '連接伺服器中', offline: '電腦沒有連上區域網路', ready: on ? '🟢 手機已連線' : '等待手機連線' }[view];
    status.classList.toggle('on', on);
    if (view !== 'ready') return;
    if (!lan.some((a) => a.address === this.address)) this.address = lan[0].address;
    const net = this.$('net');
    net.replaceChildren(...lan.map((a) => new Option(`${a.address}（${a.name}）`, a.address, false, a.address === this.address)));
    this.$('nets').hidden = lan.length < 2;
    const base = (secure) => `${secure ? 'https' : 'http'}://${this.address}:${secure ? room.securePort : room.port}/controller.html`, main = base(!!room.securePort);
    this.$('pin').textContent = room.pin;
    this.$('url').replaceChildren(main.replace('controller.html', ''), document.createElement('wbr'), 'controller.html');
    this.$('plain').textContent = base(false);
    this.$('secure').hidden = !room.securePort;
    const code = `${main}#${room.pin}`;                               // 放在 # 之後，配對碼不會出現在網路請求裡
    if (code !== this.drawn) { this.drawn = code; drawQR(this.$('qr'), code); }
  }
}
