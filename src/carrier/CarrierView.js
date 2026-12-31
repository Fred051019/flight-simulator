/**
 * CarrierView.js — 建立雲脊號外觀並跟隨浮動原點；第一次進入試飛場世界時才建立
 */
import * as THREE from 'three';
import { SkyCarrier } from './SkyCarrier.js';

/** 停放機隊：由模擬器的程序化機體簡化而成（位置 1/2000 m、法線 int8、頂點色為平方根編碼） */
export function parseParked(buffer) {
  const size = new DataView(buffer).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, size))), base = 4 + size;
  const skin = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.52, metalness: 0.25, side: THREE.DoubleSide });
  return head.map(({ id, n, ni, at }) => {
    const raw = buffer.slice(base + at, base + at + n * 12 + ni * 2), color = new Uint8Array(raw, n * 9, n * 3), geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(new Int16Array(raw, 0, n * 3), (v) => v / 2000), 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(raw, n * 6, n * 3), 3, true));
    geo.setAttribute('color', new THREE.BufferAttribute(Float32Array.from(color, (v) => (v / 255) ** 2), 3));
    geo.setIndex(new THREE.BufferAttribute(new Uint16Array(raw, n * 12, ni), 1));
    const g = new THREE.Group(); g.name = id; g.add(new THREE.Mesh(geo, skin));
    return g;
  });
}

export class CarrierView {
  constructor(scene, deck, { baseUrl = '', lite = false } = {}) {
    this.scene = scene; this.deck = deck; this.baseUrl = baseUrl; this.lite = lite;
    this.ops = null; this.ship = null;
  }

  /** 建模約需一秒，只做一次 */
  build() {
    return (this.job ??= (async () => {
      let jets = [];
      try { const r = await fetch(`${this.baseUrl}assets/carrier/parked.json`); if (!r.ok) throw new Error(r.status); jets = parseParked(Uint8Array.from(atob((await r.json()).data), (c) => c.charCodeAt(0)).buffer); } catch (e) { console.warn('無法載入停放的戰機', e); }
      await new Promise((r) => setTimeout(r, 20));                 // 讓載入畫面先更新
      this.ship = new SkyCarrier({ jets });
      this.ship.setThrust(0.55);                                   // 頂著逆風保持定點
      this.ship.engines.thrust = 0.55;
      this.scene.add(this.ship);
    })());
  }

  get visible() { return !!this.ship && this.deck.active; }

  update(dt, sim, origin, eye, elevation, camera) {
    const s = this.ship;
    if (!s) return;
    s.visible = this.deck.active;
    if (!s.visible) return;
    const D = this.deck.place, ops = this.ops;
    s.position.set(D.x - origin.x, D.altitude, D.z - origin.z);
    const far = Math.hypot(eye.x - D.x, eye.y - D.altitude, eye.z - D.z);
    s.detail.visible = far < (this.lite ? 1600 : 4000);
    for (const f of s.fx) f.visible = far < 16000;
    const mode = elevation < 10 ? 'dusk' : 'day';
    if (s.timeOfDay !== mode) s.setTimeOfDay(mode);
    const p = this.deck.local(sim.x[0], sim.x[1], -sim.x[2]), st = ops?.state, c = sim.cfg;
    s.setBlastDeflectors(st === 'ready' || st === 'stroke');
    s.update(dt, this.deck, camera, {
      shuttle: ops?.shuttle,
      hook: st === 'trap' || st === 'held' ? { x: p.x, z: p.z + c.geometry.length * 0.36, wire: ops.wire } : null,
      jet: { x: p.x, y: p.y, z: p.z, span: c.geometry.wingSpan, length: c.geometry.length },
    });
  }
}
