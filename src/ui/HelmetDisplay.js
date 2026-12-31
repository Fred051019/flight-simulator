/**
 * HelmetDisplay.js — 頭盔顯示器的符號（Canvas 2D）：以視線為中心，跟著頭轉動
 *
 *  JHMCS、Targo   20° 圓形、單色：瞄準十字、空速、高度、航向、G、目標框與指向目標的引導線；不顯示俯仰刻度與航跡
 *  Scorpion       單眼全彩：目標以紅色顯示
 *  Striker        較大的矩形範圍，另有地平線
 *  Gen III HMDS   F-35 的主要顯示（數值與俯仰刻度見 HUD.headUp），這裡只加上目標引導與尋標器圈
 * 看著抬頭顯示器或低頭看儀表時自動清除，避免與後方的顯示重疊。
 */
const KT = 1.94384, FT = 3.28084, RAD = Math.PI / 180;

/** 視線離開機首的角度（弧度）小於此值時改看抬頭顯示器 */
export const HUD_CONE = 0.2;

/** 是否清除：look 為機體座標的視線 { yaw, pitch }；low 為儀表板上緣的俯角 */
export function blanked(look, spec, low = -0.4) {
  if (look.pitch < low - 0.25 * Math.min(1, Math.abs(look.yaw))) return true;
  return !spec.full && Math.acos(Math.min(1, Math.cos(look.yaw) * Math.cos(look.pitch))) < HUD_CONE;
}

/** 指向視野外目標的引導線：a 為畫面上的方向（弧度，向右為 0、向下為正），deg 為與視線的夾角 */
export function locator(v) {
  const l = Math.hypot(v.x, v.y, v.z) || 1;
  return { a: Math.atan2(-v.y, v.x), deg: Math.acos(Math.max(-1, Math.min(1, -v.z / l))) / RAD, dist: l };
}

export class HelmetDisplay {
  /** @param {import('./HUD.js').CockpitHUD} hud 借用文字與投影函式 */
  constructor(hud) { this.hud = hud; this.boxed = false; }

  /** view: { hmd: { spec, look }, camera, origin, range } */
  draw(t, view, k) {
    const { spec, look } = view.hmd, hud = this.hud, { c, w, h } = hud;
    if (blanked(look, spec)) return;
    const f = (h / 2) * view.camera.projectionMatrix.elements[5], rx = f * Math.tan((spec.fov[0] / 2) * RAD), ry = f * Math.tan((spec.fov[1] / 2) * RAD), x = w / 2, y = h / 2, ink = spec.ink, s = Math.max(9.5, Math.min(ry * 0.115, 17));
    const T = (v, a, b, size = s, align = 'left', color = ink) => hud.text(v, x + a, y + b, size, color, align, 600);
    c.save(); c.strokeStyle = ink; c.lineWidth = 1.5; if (c.shadowBlur) { c.shadowColor = 'rgba(0,20,10,.8)'; c.shadowBlur = 3; }
    const line = (...p) => { c.beginPath(); for (let i = 0; i < p.length; i += 4) { c.moveTo(x + p[i], y + p[i + 1]); c.lineTo(x + p[i + 2], y + p[i + 3]); } c.stroke(); };
    const g = s * 0.42, o = s * 0.95; line(-o, 0, -g, 0, g, 0, o, 0, 0, -o, 0, -g, 0, g, 0, o);                        // 瞄準十字
    if (!spec.full) {
      const L = -rx * 0.88, R = rx * 0.88;
      T(Math.round(t.eas * KT), L, -ry * 0.16, s * 1.12); T(Math.round(t.altitude * FT).toLocaleString('en'), R, -ry * 0.16, s * 1.12, 'right');
      T(String(Math.round(t.heading) % 360).padStart(3, '0'), 0, -ry * 0.8, s, 'center'); c.strokeRect(x - s * 1.15, y - ry * 0.8 - s * 0.95, s * 2.3, s * 1.25);
      T(`M ${t.mach.toFixed(2)}`, L * 0.88, ry * 0.42, s * 0.85); T(`G ${t.nz.toFixed(1)}`, L * 0.88, ry * 0.42 + s * 1.15, s * 0.85, 'left', t.warnings.overG ? spec.alert : ink);
      if (spec.eyes === 2) this._horizon(t, view, x, y, rx, ry, s);
    }
    this._target(view, { x, y, rx, ry, s, T, spec, k });
    c.restore();
  }

  /** 地平線：依視線方向投影，畫在顯示範圍內 */
  _horizon(t, { camera }, x, y, rx, ry, s) {
    const c = this.hud.c, m = camera.matrixWorldInverse.elements, up = [m[4], m[5], m[6]], f = (this.hud.h / 2) * camera.projectionMatrix.elements[5], n = Math.hypot(up[0], up[1]);
    if (n < 0.05) return;
    const nx = up[0] / n, ny = up[1] / n, d = (up[2] / n) * f;                    // 地平線：nx·X + ny·Y = d（Y 向上）
    if (Math.abs(d) > ry * 0.95) return;
    const px = nx * d, py = ny * d, L = rx * 0.62, q = rx * 0.14; c.beginPath();
    for (const e of [-1, 1]) { c.moveTo(x + px + e * ny * q, y - py + e * nx * q); c.lineTo(x + px + e * ny * L, y - py + e * nx * L); } c.stroke();
    if (Math.abs(t.pitch) > 0.5) this.hud.text(`${t.pitch > 0 ? '+' : '−'}${Math.abs(t.pitch).toFixed(0)}°`, x + rx * 0.88, y - ry * 0.16 + s * 1.2, s * 0.85, this.hud.c.strokeStyle, 'right');
  }

  /** 目標框、距離、引導線、尋標器圈與發射提示 */
  _target({ range: r, camera, origin }, { x, y, rx, ry, s, T, spec }) {
    if (!r?.armed || r.bombing) return;
    const c = this.hud.c, W = r.weapons, srm = W.kinds.includes('srm'), kind = srm ? 'srm' : W.kinds[0];
    if (kind) T(`${W.name(kind)} ${W.count(kind)}`, rx * 0.8, ry * (spec.full ? 0.78 : 0.42), s * 0.85, 'right');
    const t = r.active && r.target; if (!t) return;
    const m = camera.matrixWorldInverse.elements, X = t.x - origin.x, Y = t.y, Z = t.z - origin.z, v = { x: m[0] * X + m[4] * Y + m[8] * Z + m[12], y: m[1] * X + m[5] * Y + m[9] * Z + m[13], z: m[2] * X + m[6] * Y + m[10] * Z + m[14] };
    const q = locator(v), f = (this.hud.h / 2) * camera.projectionMatrix.elements[5], sx = (v.x / -v.z) * f, sy = (-v.y / -v.z) * f, inside = v.z < 0 && Math.hypot(sx / rx, sy / ry) < 0.95, lock = srm && r.locks.srm >= 1, color = lock || spec.alert !== spec.ink ? spec.alert : spec.ink;
    c.strokeStyle = color; c.lineWidth = lock ? 2.2 : 1.6;
    this.boxed = inside;
    if (inside) {
      const b = s * 0.9; c.strokeRect(x + sx - b, y + sy - b, b * 2, b * 2);
      T(`${(q.dist / 1852).toFixed(1)}`, sx, sy + b + s, s * 0.85, 'center', color);
    } else {
      const a = q.a, u = s * 1.5, l = s * 1.5 + Math.min(1, q.deg / 60) * ry * 0.4; c.beginPath(); c.moveTo(x + Math.cos(a) * u, y + Math.sin(a) * u); c.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); c.stroke();
      T(`${Math.round(q.deg)}`, s * 1.25, s * 1.6, s, 'left', color);
    }
    if (!srm) return;
    // 尋標器圈：鎖定後跟著目標，未鎖定時在瞄準十字上，鎖定進度以弧長表示
    const on = r.locks.srm > 0 && inside, cx = on ? x + sx : x, cy = on ? y + sy : y, R = s * 1.7; c.lineWidth = 1.5; c.strokeStyle = r.cued || lock ? color : spec.ink;
    c.setLineDash(r.locks.srm > 0 ? [] : [3, 4]); c.beginPath(); c.arc(cx, cy, R, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (r.locks.srm > 0 ? r.locks.srm : 1)); c.stroke(); c.setLineDash([]);
    if (lock && q.dist < r.reach('srm')) T('SHOOT', 0, ry * 0.72, s * 1.05, 'center', color);
  }
}
