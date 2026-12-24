/**
 * alerts.js — 近地、失速、過載警告的判斷（純函式與狀態機），HUD 與語音共用
 *
 * 民航機採近地警告系統模式一（下沉率過大）的包絡線形狀：外圈「Sink Rate」、內圈「Pull Up」。
 * 戰機以「反應 1.5 秒 + 可用負載拉起所需高度」判斷是否該拉起。
 */
const FT = 3.28084, G = 9.80665;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** @returns {null|'SINK_RATE'|'PULL_UP'} */
export function groundAlert(t, config) {
  if (t.onGround || t.crashed || t.verticalSpeed > -2) return null;
  const vs = -t.verticalSpeed, wheels = Math.max(...config.gear.wheels.map((w) => w.pos[2])), h = Math.max(0, t.agl - wheels);
  if (config.category === 'airliner') {
    const fpm = vs * FT * 60, ft = h * FT;
    if (ft > 2450 || ft < 10) return null;
    const inner = ft < 284 ? 1482 + (ft - 10) * 0.832 : 1710 + (ft - 284) * 2.5;
    return fpm > inner ? 'PULL_UP' : fpm > 964 + (ft - 10) * 1.657 ? 'SINK_RATE' : null;
  }
  if (h < 3 || vs < (t.gear > 0.9 ? 11 : 7)) return null;
  const V = Math.max(t.tas, 1), cos = Math.sqrt(1 - clamp(vs / V, 0, 1) ** 2);
  // 可用負載受升力限制：低速時拉不出最大 G
  const n = clamp(Math.min(config.fcs.nzMax * 0.75, (t.eas / 60) ** 2), 1.6, 7);
  return h < vs * 1.5 + (V * V * (1 - cos)) / (G * (n - cos)) + 12 ? 'PULL_UP' : null;
}

/** 播報順序與間隔（秒）。數字小者優先，且可打斷較低優先的播報 */
export const ALERTS = Object.freeze({
  PULL_UP: { rank: 0, every: 1.7, hold: 0.15 },
  STALL: { rank: 1, every: 2.4, hold: 0.25 },
  OVER_G: { rank: 2, every: 2.6, hold: 0.08 },
  SINK_RATE: { rank: 3, every: 2.8, hold: 0.4 },
});
export const PHRASES = Object.freeze({
  fighter: { PULL_UP: 'Pull up! Pull up!', STALL: 'Stall. Stall.', OVER_G: 'Over G. Over G.' },
  airliner: { PULL_UP: 'Pull up!', STALL: 'Stall! Stall!', OVER_G: 'Over G.', SINK_RATE: 'Sink rate. Sink rate.' },
});

/** 決定此刻要不要播報、播報哪一句：需持續一小段時間才觸發，避免邊界抖動 */
export class AlertDirector {
  constructor() { this.reset(); }
  reset() { this.held = {}; this.last = {}; this.current = null; this.until = 0; }

  /** @returns {string|null} 本幀應開始播報的警告代號 */
  update(dt, now, t, config) {
    const ground = groundAlert(t, config), on = { PULL_UP: ground === 'PULL_UP', SINK_RATE: ground === 'SINK_RATE', STALL: !!t.warnings.stall && !t.onGround, OVER_G: !!t.warnings.overG && !t.onGround };
    let pick = null;
    for (const [id, a] of Object.entries(ALERTS)) {
      this.held[id] = on[id] && !t.crashed ? (this.held[id] ?? 0) + dt : 0;
      if (this.held[id] >= a.hold && (pick === null || a.rank < ALERTS[pick].rank)) pick = id;
    }
    this.active = pick;
    if (!pick) return null;
    const busy = this.current && now < this.until && ALERTS[this.current].rank <= ALERTS[pick].rank;
    if (busy || now - (this.last[pick] ?? -99) < ALERTS[pick].every) return null;
    this.last[pick] = now; this.current = pick; this.until = now + 1.3;
    return pick;
  }
}
