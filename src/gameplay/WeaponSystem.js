/**
 * WeaponSystem.js — 武器艙開關、飛彈離機程序與存量（純邏輯，不引用 Three.js 或 DOM）
 *
 * 移植自 Vector Dominion 的 WeaponShow。按下發射後依序：
 *   開艙門（0.38 秒）→ 彈射器或吊臂把飛彈推離機身 → 發動機點火，交給 TargetRange 飛行 → 艙門停留 0.9 秒後關閉
 * 外掛飛彈沿滑軌直接點火。點火位置就是離機動畫的終點，因此畫面不會跳動。
 * 時間與速度都是遊戲參數。座標為模型空間，見 config/WeaponLayouts.js。
 */
import { WEAPON_LAYOUTS, weaponName } from '../config/WeaponLayouts.js';

export const BAY = Object.freeze({ open: 1 / 0.38, close: 0.7 / 0.38, hold: 0.9, heavyHold: 2.5, ready: 0.96 });
export const PUSH = Object.freeze({ rail: 0, drop: 0.26, swing: 0.3 });
export const RELOAD = Object.freeze({ range: 7, bomb: 4, free: 2.2 });    // 靶機射擊時逐枚補充；自由飛行時不消耗彈藥，短暫後恢復
export const KINDS = Object.freeze(['lrm', 'srm', 'bomb']);

const smooth = (k) => k * k * (3 - 2 * k);
const wrap = (v) => Math.min(1, Math.max(0, v));

export class WeaponSystem {
  constructor() { this.setAircraft(null); }

  setAircraft(config) {
    this.config = config; this.layout = (config?.armed && WEAPON_LAYOUTS[config.id]) || { stations: [] };
    this.stations = this.layout.stations.map((s) => ({ ...s, loaded: true, wait: 0 }));
    this.kinds = KINDS.filter((k) => this.max(k));
    this.heavy = !!this.layout.bays?.includes('ramp');
    /** 各艙開度；戰機左右分開，只打開要用的那一側 */
    this.open = {}; this.hold = {};
    for (const b of this.layout.bays ?? []) for (const k of b === 'ramp' ? [b] : [`${b}R`, `${b}L`]) this.open[k] = this.hold[k] = 0;
    this.reset();
  }

  /** 裝滿並取消進行中的發射；艙門自行關閉 */
  reset() { this.queue = []; this.refill = { lrm: 0, srm: 0, bomb: 0 }; this.demand = false; for (const s of this.stations) { s.loaded = true; s.wait = 0; } }

  get hasBay() { return Object.keys(this.open).length > 0; }
  /** 開得最大的艙門：0 關 ~ 1 開 */
  get openness() { return Math.max(0, ...Object.values(this.open)); }
  /** 機腹艙門還要幾秒才開到可以投彈；rate 為每秒開度 */
  openTime(rate = 0.28) { return 'ramp' in this.open ? Math.max(0, BAY.ready - this.open.ramp) / rate : 0; }
  max(kind) { let n = 0; for (const s of this.stations) if (s.kind === kind) n++; return n; }
  count(kind) { let n = 0; for (const s of this.stations) if (s.kind === kind && s.loaded) n++; return n; }
  name(kind) { return weaponName(this.config?.id, kind); }

  _reloadTime(kind) { return kind === 'bomb' ? RELOAD.bomb : RELOAD.range; }

  /** 開始離機程序；沒有可用的飛彈時回傳 false */
  launch(kind, data = {}) {
    const st = this.stations.findLast((s) => s.kind === kind && s.loaded);
    if (!st) return false;
    st.loaded = false; st.wait = RELOAD.free;
    this.queue.push({ st, data, t: 0, pos: [st.x, st.y, st.z] });
    if (this.refill[kind] <= 0) this.refill[kind] = this._reloadTime(kind);
    return true;
  }

  /**
   * @param {{ manual?:boolean, ramp?:number, free?:boolean, prepare?:boolean }} o  manual 手動開艙；ramp 大型軍機艙門的實際開度；free 自由飛行；prepare 即將投彈，先開啟機腹艙門
   * @returns {{ fired:object[], events:object[] }} fired 為本幀點火的飛彈 { kind, pos, data }
   */
  update(dt, { manual = false, ramp = 0, free = false, prepare = false } = {}) {
    const fired = [], events = [], need = new Set();
    if ('ramp' in this.open) this.open.ramp = ramp;
    for (const q of this.queue) {
      const { st } = q;
      if (st.bay) { need.add(st.bay); this.hold[st.bay] = this.heavy ? BAY.heavyHold : BAY.hold; if (this.open[st.bay] < BAY.ready) continue; }
      if (!q.t && PUSH[st.mode]) events.push({ type: 'release' });
      q.t += dt;
      const T = PUSH[st.mode] * (this.heavy ? 2 : 1), k = T ? Math.min(1, q.t / T) : 1, d = st.reach * (st.mode === 'drop' ? k * k : smooth(k));
      q.pos = [st.x + st.push[0] * d, st.y + st.push[1] * d, st.z];
      if (k >= 1) { q.done = true; fired.push({ kind: st.kind, pos: q.pos, data: q.data }); }
    }
    this.queue = this.queue.filter((q) => !q.done);
    this.demand = false;
    for (const b in this.open) {
      this.hold[b] = Math.max(0, this.hold[b] - dt);
      const want = need.has(b) || this.hold[b] > 0;
      if (b === 'ramp') { this.demand = want || prepare; continue; }          // 開關由物理引擎執行，才有阻力
      const was = this.open[b], now = wrap(was + ((manual || want) ? BAY.open : -BAY.close) * dt);
      this.open[b] = now;
      if ((was === 0 && now > 0) || (was > 0 && now === 0)) events.push({ type: 'bay', open: now > 0 });
    }
    if (events.filter((e) => e.type === 'bay').length > 1) events.splice(0, events.length, ...events.filter((e, i) => e.type !== 'bay' || events.findIndex((x) => x.type === 'bay') === i));   // 左右同時動作只算一次
    this._reload(dt, free);
    return { fired, events };
  }

  _reload(dt, free) {
    if (free) { for (const s of this.stations) if (!s.loaded && (s.wait -= dt) <= 0) s.loaded = true; for (const k of KINDS) this.refill[k] = 0; return; }
    for (const kind of this.kinds) {
      const empty = this.stations.find((s) => s.kind === kind && !s.loaded);
      if (!empty) { this.refill[kind] = 0; continue; }
      if ((this.refill[kind] -= dt) <= 0) { empty.loaded = true; this.refill[kind] = this.count(kind) < this.max(kind) ? this._reloadTime(kind) : 0; }
    }
  }

  /** 看得見的飛彈：外掛的、開著的艙內的，以及正在離機的 */
  stores() {
    const out = [];
    this.stations.forEach((s, i) => { if (s.loaded && (!s.bay || this.open[s.bay] > 0.002)) out.push({ kind: s.kind, pos: [s.x, s.y, s.z], inside: !!s.bay, id: i }); });
    for (const q of this.queue) if (!q.st.bay || this.open[q.st.bay] > 0.002) out.push({ kind: q.st.kind, pos: q.pos, inside: !!q.st.bay && !q.t });
    return out;
  }
}
