/**
 * Countermeasures.js — 靶機的雷達警告、熱焰彈與干擾絲（純邏輯，不引用 Three.js 或 DOM）
 *
 * 被鎖定時雷達警告器作響；飛彈接近時靶機急轉，並每隔一小段時間同時放出熱焰彈與干擾絲，用完為止。
 * 每放一次，正在追它的飛彈各有一次被誘騙的機會：短程（熱追蹤）看熱焰彈，中程（雷達）看干擾絲。
 * 被騙的飛彈改追誘餌，在誘餌附近爆炸。數值都是遊戲參數。
 */
import { airDensity, GRAVITY } from './MissileFlight.js';

/** near：剩幾秒命中時開始施放；gap：兩次施放的間隔；flares：一次放出的熱焰彈數 */
export const DECOY = Object.freeze({ near: 3.2, gap: 0.55, flares: 2, flareLife: 3.6, chaffLife: 4.5, flareDrag: 0.004, chaffDrag: 0.12 });
/** 各種靶機：bursts 可施放次數、trick 每次誘騙成功的機率、evade 閃避時的轉向率（rad/s） */
export const DEFENCE = Object.freeze({
  basic: Object.freeze({ bursts: 2, trick: Object.freeze({ srm: 0.07, lrm: 0.05 }), evade: 0 }),
  weaver: Object.freeze({ bursts: 5, trick: Object.freeze({ srm: 0.09, lrm: 0.08 }), evade: 0.24 }),
  sprint: Object.freeze({ bursts: 4, trick: Object.freeze({ srm: 0.08, lrm: 0.07 }), evade: 0.12 }),
});

/** 剩餘命中時間（秒）；沒有接近時為 Infinity */
export function timeToHit(m, d) {
  const x = d.x - m.x, y = d.y - m.y, z = d.z - m.z, r = Math.hypot(x, y, z) || 1;
  const closing = -((d.vx - m.vx) * x + (d.vy - m.vy) * y + (d.vz - m.vz) * z) / r;
  return closing > 1 ? r / closing : Infinity;
}

export class Countermeasures {
  /** @param {()=>number} random */
  constructor(random = Math.random) { this.random = random; this.reset(); }

  reset() { this.items = []; this._id = 0; }

  /** 新靶機的裝載 */
  equip(d) { Object.assign(d, { bursts: DEFENCE[d.kind].bursts, burstWait: 0, warned: '', side: this.random() < 0.5 ? -1 : 1 }); }

  /**
   * @param {object[]} drones @param {object[]} missiles @param {object|null} locked 玩家已鎖定的靶機
   * @returns {object[]} 事件：rwr { level:'lock'|'missile', drone }、flare（施放）、decoy { missile }（誘騙成功）
   */
  update(dt, drones, missiles, locked) {
    const out = [];
    for (const d of drones) {
      if (d.hp <= 0) continue;
      const chasing = missiles.filter((m) => m.target === d), level = chasing.length ? 'missile' : d === locked ? 'lock' : '';
      if (level && level !== d.warned && !(level === 'lock' && d.warned)) out.push({ type: 'rwr', level, drone: d });
      d.warned = level;
      let near = Infinity; for (const m of chasing) near = Math.min(near, timeToHit(m, d));
      d.evading = near < DECOY.near * 1.6;
      d.burstWait = Math.max(0, d.burstWait - dt);
      if (near > DECOY.near || d.bursts <= 0 || d.burstWait > 0) continue;
      d.bursts--; d.burstWait = DECOY.gap;
      const bait = this._release(d); out.push({ type: 'flare', x: d.x, y: d.y, z: d.z, left: d.bursts });
      for (const m of chasing) if (this.random() < DEFENCE[d.kind].trick[m.kind]) { m.target = bait[m.kind]; m.decoyed = true; out.push({ type: 'decoy', missile: m, by: m.kind === 'srm' ? 'flare' : 'chaff' }); }
    }
    for (const q of this.items) this._fall(q, dt);
    this.items = this.items.filter((q) => q.life > 0);
    return out;
  }

  /** 向後下方兩側拋出；回傳兩種飛彈各自會追的誘餌 */
  _release(d) {
    const v = Math.hypot(d.vx, d.vz) || 1, rx = -d.vz / v, rz = d.vx / v, r = this.random;
    const add = (kind, side, down, life) => { const q = { id: ++this._id, kind, x: d.x, y: d.y - 1, z: d.z, vx: d.vx * 0.86 + rx * side, vy: d.vy - down, vz: d.vz * 0.86 + rz * side, life, max: life, decoy: true }; this.items.push(q); return q; };
    let srm = null;
    for (let i = 0; i < DECOY.flares; i++) srm = add('flare', (i % 2 ? 1 : -1) * (20 + 12 * r()), 10 + 8 * r(), DECOY.flareLife * (0.85 + 0.3 * r()));
    return { srm, lrm: add('chaff', (r() - 0.5) * 8, 4, DECOY.chaffLife) };
  }

  _fall(q, dt) {
    const k = Math.exp(-(q.kind === 'flare' ? DECOY.flareDrag : DECOY.chaffDrag) * airDensity(q.y) * Math.hypot(q.vx, q.vy, q.vz) * dt);
    q.vx *= k; q.vz *= k; q.vy = q.vy * k - (q.kind === 'flare' ? GRAVITY : 1.2) * dt;
    q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt; q.life -= dt;
  }
}
