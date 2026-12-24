/**
 * soundModel.js — telemetry → 各聲源的音量與頻率（純函式，可在 Node 測試）
 *
 * 依據：
 *  - 噴流混合噪音峰值頻率 f ≈ St·V/D（St ≈ 0.2），聲功率隨噴流速度的高次方增加（低速約 V⁸，超音速噴流約 V³）
 *  - 風扇葉片通過頻率 BPF = 葉片數 × 轉速 / 60；葉尖超音速時另有「電鋸聲」（軸頻的整數倍諧波）
 *  - 艙內風噪隨動壓增加；超音速時前艙聽不到向後傳的噴流聲，只剩結構傳聲與空調聲
 * 風扇葉片數與轉速：Trent XWB 22 片、2,700 rpm；GEnx-1B 18 片、約 2,560 rpm。CF6-80C2 38 片、3,280 rpm；
 * PW2040 36 片，轉速為推估。F118、TF33 的葉片數與轉速為推估。戰機壓縮機嘯音頻率為推估。
 */
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;

const fan = (blades, rpm, o = {}) => ({ kind: 'fan', blades, rpm, dDry: 2.6, dWet: 2.6, vIdle: 90, vDry: 330, vWet: 330, loud: 0.8, whine: 0.5, whineHz: 0, crackle: 0, ...o });
const fighter = (o) => ({ kind: 'fighter', blades: 0, rpm: 0, vIdle: 200, vDry: 680, vWet: 1020, crackle: 1, whine: 0.5, ...o });

export const PROFILES = Object.freeze({
  'a350-1000-gold': fan(22, 2700), 'a350-1000-silver': fan(22, 2700),
  'b787-9': fan(18, 2560, { dDry: 2.4, dWet: 2.4, loud: 0.74 }),
  'f-16c': fighter({ dDry: 0.62, dWet: 0.92, loud: 0.86, whineHz: 4200, whine: 0.62 }),                    // F110 單發
  'f-15ex': fighter({ dDry: 0.62, dWet: 0.92, loud: 1.0, whineHz: 4200, whine: 0.55, twin: 0.006 }),      // F110 雙發，兩具轉速差造成拍頻
  'fa-18e': fighter({ dDry: 0.52, dWet: 0.76, loud: 0.92, whineHz: 5200, whine: 0.75, twin: 0.008 }),     // F414 較小，音調較高
  'f-35a': fighter({ dDry: 0.8, dWet: 1.12, loud: 1.08, whineHz: 3300, whine: 0.5, vDry: 700, vWet: 1040 }), // F135 推力最大，音調最低沉
  'f-22': fighter({ dDry: 0.7, dWet: 1.0, loud: 1.04, whineHz: 3800, whine: 0.5, twin: 0.005, vDry: 720 }),
  rafale: fighter({ dDry: 0.5, dWet: 0.74, loud: 0.88, whineHz: 5600, whine: 0.72, twin: 0.007 }),         // M88 口徑最小，音調偏高
  typhoon: fighter({ dDry: 0.52, dWet: 0.78, loud: 0.93, whineHz: 5300, whine: 0.66, twin: 0.006, vDry: 700 }),  // EJ200
  'gripen-e': fighter({ dDry: 0.52, dWet: 0.76, loud: 0.8, whineHz: 5200, whine: 0.75 }),                  // F414 單發
  'c-5m': fan(38, 3280, { dDry: 2.3, dWet: 2.3, loud: 0.95, whine: 0.62, twin: 0.004 }),                  // CF6-80C2 四發
  'c-17': fan(36, 4400, { dDry: 1.9, dWet: 1.9, loud: 0.98, whine: 0.66, vDry: 345, vWet: 345, twin: 0.005 }),   // F117（PW2040）四發
  'b-1b': fighter({ dDry: 0.72, dWet: 1.02, loud: 1.12, whineHz: 3700, whine: 0.5, twin: 0.004, vDry: 640 }),           // F101 四發，後燃器最響
  'b-2': fan(28, 7000, { dDry: 1.0, dWet: 1.0, loud: 0.72, whine: 0.3, vDry: 430, vWet: 430, twin: 0.004 }),             // F118 埋入式，進氣嘯音受遮蔽
  'b-52h': fan(34, 6500, { dDry: 0.95, dWet: 0.95, loud: 1.0, whine: 0.85, vDry: 450, vWet: 450, twin: 0.009, crackle: 0.25 }), // TF33 八發，低涵道比，尖銳而粗糙
  darkstar: fighter({ dDry: 0.95, dWet: 1.25, loud: 1.0, whineHz: 2900, whine: 0.6, twin: 0.004, crackle: 0.8 }),
  'fa-37': fighter({ dDry: 0.7, dWet: 0.9, loud: 0.95, whineHz: 4600, whine: 0.55, twin: 0.006, crackle: 0.5 }),
});
export const profileOf = (config) => PROFILES[config.id] ?? (config.category === 'airliner' ? PROFILES['b787-9'] : PROFILES['f-16c']);

/** 噴流狀態：速度、等效口徑、峰值頻率、相對音量（軍用推力＝1） */
export function jet(profile, rpm, ab) {
  const p = profile, spool = clamp(rpm, 0, 1.1), v = mix(mix(p.vIdle, p.vDry, spool ** 1.4), p.vWet, ab), d = mix(p.dDry, p.dWet, ab);
  const x = v / p.vDry, power = x < 1 ? x ** 3.2 : x ** 1.5;            // 振幅；次音速噴流約 V⁴（功率 V⁸），再略為壓縮動態範圍
  return { v, d, peakHz: clamp((0.2 * v) / d, p.kind === 'fan' ? 45 : 70, 420), level: (0.045 + 0.955 * power) * (d / p.dDry) };
}

/**
 * @param {object} t telemetry
 * @param {object} view { inside 0~1 艙內比例, front −1~1 鏡頭在機首方向的程度, distance 公尺 }
 */
export function mixTargets(t, p, view) {
  const j = jet(p, t.rpm, t.afterburner), out = {}, { inside, front, distance } = view, outside = 1 - inside, q = t.dynamicPressure ?? 0, M = t.mach;
  const air = clamp((t.density ?? 1.225) / 1.225, 0, 1) ** 0.28;                                         // 空氣越稀薄，聲音越弱
  // 指向性：噴流聲往後方，風扇與進氣聲往前方
  const aft = mix(0.42, 1, smooth(0.35, -0.75, front)), fore = mix(0.3, 1, smooth(-0.35, 0.8, front)), near = 1 / (1 + distance / 70);
  // 超音速：噴流聲追不上機身，艙內只剩結構傳聲
  const sonic = smooth(0.98, 1.06, M), heard = mix(1, 0.24, sonic);
  const running = t.warnings?.flameout ? 0 : 1, scram = t.scramjet ?? 0, pulse = t.pulseHz > 0 ? mix(0.35, 1, t.afterburner) * running : 0, eng = running * p.loud * (1 - 0.6 * scram);

  out.jetHz = j.peakHz;
  out.jet = eng * j.level * (p.kind === 'fan' ? 0.62 : 0.3) * (1 - 0.42 * t.afterburner);
  out.roarHz = clamp(j.peakHz * 4.5, 260, 1500);
  out.roar = eng * j.level * (p.kind === 'fan' ? 0.24 : 0.17);
  out.crackle = eng * p.crackle * smooth(0.55, 1, j.v / 1000) * (0.1 + 1.05 * t.afterburner);
  // 風扇
  const n1 = p.kind === 'fan' ? 0.22 + 0.78 * t.rpm : 0.6 + 0.4 * t.rpm;
  out.bpfHz = p.kind === 'fan' ? (p.blades * p.rpm / 60) * n1 : p.whineHz * n1;
  out.whine = running * p.whine * (p.kind === 'fan' ? 0.05 + 0.07 * t.rpm : 0.06 * (1 - 0.55 * t.rpm)) * (1 - scram);
  out.shaftHz = p.kind === 'fan' ? (p.rpm / 60) * n1 : 0;
  out.buzz = p.kind === 'fan' ? running * 0.16 * smooth(0.72, 0.95, t.rpm) : 0;
  // 超燃衝壓與脈衝爆震
  out.scram = scram * 0.8; out.scramHz = 3600 + 900 * clamp((M - 3) / 7);
  out.pulseHz = t.pulseHz || 0; out.pulse = pulse * 0.62;
  // 外部與艙內兩條路徑
  out.ext = outside * air * near * mix(1, 0.55, sonic * smooth(-0.2, 0.5, front)); out.extAft = aft; out.extFore = fore;
  out.airHz = clamp(19000 / (1 + distance / 260), 1800, 18000);                                          // 距離越遠，高頻衰減越多
  out.int = inside * mix(0.42, 1, air) * mix(heard, 0.55, scram) * (p.kind === 'fan' ? 0.24 : 0.4);
  out.cabinHz = (p.kind === 'fan' ? 420 : 620) * mix(1, 0.6, sonic) + 260 * t.afterburner + 2600 * scram;                      // 衝壓嘶鳴經結構傳入，高頻較多
  // 氣流：動壓決定音量，速度決定頻率，攻角使氣流分離而變低沉混濁
  const aoa = clamp((Math.abs(t.alpha) - 8) / 25), qn = clamp(q / 60000, 0, 1.6);
  const trans = smooth(0.88, 0.97, M) * (1 - smooth(1.0, 1.1, M));
  out.windHz = clamp(260 + 5.2 * t.tas, 260, 2600) * mix(1, 0.45, aoa);
  out.wind = Math.sqrt(qn) * mix(0.3, 0.17, sonic) * (1 + 0.9 * aoa + 0.5 * trans + 0.25 * (t.gear ?? 0) + 0.35 * (t.airbrake ?? 0)) * mix(0.42, 1, inside);
  out.hiss = Math.sqrt(qn) * mix(0.085, 0.03, sonic) * mix(0.5, 1, inside);
  out.buffet = clamp((t.buffet ?? 0) * Math.min(1, t.tas / 90) + 0.5 * trans * qn + 0.35 * (t.airbrake ?? 0) * qn, 0, 1.2) * 0.5;
  out.drag = ((t.gear ?? 0) * 0.5 + (t.flaps ?? 0) * 0.3 + (t.airbrake ?? 0) * 0.5) * qn * 0.5;           // 起落架、襟翼、減速板的氣動噪音
  // 貨艙門：開口處的低頻氣流轟鳴（空腔共振約 25～45 Hz 的倍頻），在艙內特別明顯
  out.ramp = (t.ramp ?? 0) * Math.sqrt(qn) * mix(0.5, 1, inside) * 0.9; out.rampHz = clamp(48 + 0.55 * t.tas, 50, 130);
  out.ecs = inside * (p.kind === 'fan' ? 0.05 : 0.036);                                                // 空調與增壓系統
  out.roll = t.onGround ? clamp((t.groundSpeed ?? 0) / 75, 0, 1.2) * mix(0.3 * near, 0.17, inside) : 0; out.rollHz = 70 + 1.6 * (t.groundSpeed ?? 0);
  return out;
}

export { clamp, smooth, mix };
