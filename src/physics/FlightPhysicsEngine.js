/**
 * FlightPhysicsEngine.js — 六自由度剛體飛行物理引擎（無外部相依）
 *
 * 座標系
 *   世界：NED（x 北、y 東、z 下），平面地表 + 地球曲率的離心減重與重力遞減
 *   機體：FRD（x 前、y 右、z 下），原點為重心
 *   Three.js：x 東、y 上、-z 北；模型機首朝 -Z。轉換見 getThreePose()
 *
 * 每個固定步（預設 120 Hz）
 *   1. 大氣 → 2. 自由力矩與舵效 → 3. 飛控(FBW) → 4. 致動器 / 推進 → 5. RK4 積分
 *
 * 用法
 *   const sim = new FlightPhysicsEngine(getAircraftConfig('f-22'));
 *   sim.reset({ altitude: 3000, speed: 220 });
 *   sim.setInput({ pitch: 0.5, throttle: 1, afterburner: true });
 *   sim.update(deltaSeconds);           // 在 requestAnimationFrame 內呼叫
 *   sim.applyToObject3D(aircraftMesh);  // 任何具 position / quaternion 的物件
 *   sim.telemetry.mach;
 */

export const G0 = 9.80665;
const EARTH_RADIUS = 6356766;
const R_AIR = 287.05287;
const GAMMA = 1.4;
const RAD = Math.PI / 180;

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const approach = (cur, target, maxDelta) => cur + clamp(target - cur, -maxDelta, maxDelta);
const lookup = (table, x) => {
  if (x <= table[0][0]) return table[0][1];
  for (let i = 1; i < table.length; i++) {
    if (x <= table[i][0]) {
      const [x0, y0] = table[i - 1];
      const [x1, y1] = table[i];
      return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    }
  }
  return table[table.length - 1][1];
};

/* ───────────────────────── 1. 大氣 ───────────────────────── */

// 美國標準大氣 1976：[位勢高度 m, 溫度 K, 壓力 Pa, 溫度遞減率 K/m]
const ISA_LAYERS = [
  [0, 288.15, 101325, -0.0065],
  [11000, 216.65, 22632.06, 0],
  [20000, 216.65, 5474.889, 0.001],
  [32000, 228.65, 868.0187, 0.0028],
  [47000, 270.65, 110.9063, 0],
  [51000, 270.65, 66.93887, -0.0028],
  [71000, 214.65, 3.95642, -0.002],
];
const ISA_TOP = 84852; // 幾何高度約 86 km

export function sampleAtmosphere(altitude, out = {}) {
  const z = Math.max(altitude, -500);
  const h = (EARTH_RADIUS * z) / (EARTH_RADIUS + z);
  const hc = Math.min(h, ISA_TOP);
  let i = ISA_LAYERS.length - 1;
  while (i > 0 && hc < ISA_LAYERS[i][0]) i--;
  const [hb, Tb, Pb, L] = ISA_LAYERS[i];
  const T = Tb + L * (hc - hb);
  let P = L === 0
    ? Pb * Math.exp((-G0 * (hc - hb)) / (R_AIR * Tb))
    : Pb * Math.pow(Tb / T, G0 / (R_AIR * L));
  if (h > ISA_TOP) P *= Math.exp(-(h - ISA_TOP) / 5500); // 近太空：指數衰減
  out.temperature = T;
  out.pressure = P;
  out.density = P / (R_AIR * T);
  out.speedOfSound = Math.sqrt(GAMMA * R_AIR * T);
  out.gravity = G0 * (EARTH_RADIUS / (EARTH_RADIUS + z)) ** 2;
  return out;
}

/* ───────────────────────── 2. 氣動係數 ───────────────────────── */

export class AeroModel {
  constructor(cfg) {
    this.a = cfg.aero;
    this.g = cfg.geometry;
    this.setWing(0);
  }

  /** 可變翼位置 0（展開）~ 1（收起）：同時改變翼展、面積、後掠角、升力斜率與波阻；固定翼機型不受影響 */
  setWing(w) {
    if (w === this.wing) return;
    this.wing = w;
    const g = this.g, v = g.swing, mix = (a, b) => (v ? lerp(a, b, w) : a);
    this.S = mix(g.wingArea, v?.wingArea);
    this.b = mix(g.wingSpan, v?.wingSpan);
    this.AR = (this.b * this.b) / this.S;
    this.k0 = 1 / (Math.PI * g.oswald * this.AR);
    this.tan2 = Math.tan(mix(g.sweep, v?.sweep)) ** 2;
    this.cla = mix(this.a.clAlpha, v?.clAlpha);
    this.cd0 = mix(this.a.cd0, v?.cd0);
    this.wavePeak = mix(this.a.wave.peak, v?.wavePeak);
    this.dMargin = mix(0, v?.dMargin);
    this.rollEff = mix(1, v?.rollEff);
  }

  /** 升力線斜率：次音速用 DATCOM 壓縮性修正，超音速用線性理論 4/√(M²-1)，跨音速平滑銜接 */
  clAlpha(M) {
    const slope = (m) => {
      const b2 = 1 - m * m;
      return 1 / (2 + Math.sqrt(4 + this.AR * this.AR * (b2 + this.tan2)));
    };
    const sub = (this.cla * slope(Math.min(M, 0.92))) / slope(0);
    if (M <= 0.92) return sub;
    const sup = Math.min(sub, 4 / Math.sqrt(Math.max(M * M - 1, 0.05)));
    return lerp(sub, sup, smoothstep(0.92, 1.25, M));
  }

  /** 誘導阻力因子 k：超音速失去前緣吸力，k → 1/CLα */
  inducedK(M) {
    if (M <= 0.9) return this.k0;
    const sup = Math.max(this.k0, 1 / this.clAlpha(M));
    return lerp(this.k0, sup, smoothstep(0.9, 1.3, M));
  }

  /** 波阻：自 mStart 劇增、mPeak 達峰、Mach 1.2 之後隨馬赫數下降 */
  waveDrag(M) {
    const w = this.a.wave;
    if (M <= w.mStart) return 0;
    if (M < w.mPeak) return this.wavePeak * smoothstep(w.mStart, w.mPeak, M);
    return this.wavePeak / (1 + w.decay * Math.max(0, M - 1.2));
  }

  /** 失速程度 0（附著流）~ 1（完全分離） */
  separation(alpha, stallPos, stallNeg) {
    const s = this.a.stallSharpness;
    const up = 1 / (1 + Math.exp(-s * (alpha - stallPos)));
    const dn = 1 / (1 + Math.exp(s * (alpha - stallNeg)));
    return Math.max(up, dn);
  }

  /**
   * CL(α)、CD(α)：附著流為 CL = CL0 + CLα·α、CD = CD0 + CDw + k·CL²；
   * 超過臨界攻角後過渡到分離流平板模型（CL 驟降、CD 劇增）。
   */
  coefficients(alpha, M, opt, out) {
    const a = this.a;
    const sep = this.separation(alpha, opt.stallPos, opt.stallNeg);
    const sin = Math.sin(alpha);
    const cos = Math.cos(alpha);
    let clAtt = a.cl0 + opt.dCl + this.clAlpha(M) * alpha;
    if (a.newtonian) {
      clAtt += a.newtonian * sin * Math.abs(sin) * cos * smoothstep(3, 7, M);
    }
    if (a.vortex && alpha > a.vortex.start) { // 三角翼前緣渦流：鴨翼的渦流掠過主翼，高攻角時額外增升
      clAtt += a.vortex.dCl * smoothstep(a.vortex.start, a.vortex.full, alpha) * (1 - smoothstep(0.85, 1.2, M));
    }
    const cdAtt = this.inducedK(M) * opt.groundEffect * clAtt * clAtt;
    const clSep = 2 * a.cnPostStall * sin * cos;
    const cdSep = 2 * (a.cdPostStall ?? a.cnPostStall) * sin * sin;
    out.cl = lerp(clAtt, clSep, sep);
    out.cd = this.cd0 + opt.dCd + this.waveDrag(M) + lerp(cdAtt, cdSep, sep);
    out.sep = sep;
    return out;
  }
}

/* ───────────────────────── 3. 推進系統 ───────────────────────── */

export class PropulsionSystem {
  constructor(cfg) {
    this.p = cfg.propulsion;
    this.reset(0);
  }

  reset(throttle = 0, afterburner = false) {
    this.spool = throttle;          // 核心轉速 0~1
    this.ab = afterburner && this.p.thrustWet ? 1 : 0;
    this.scram = 0;                 // 超燃衝壓燃燒建立程度 0~1
    this.scramOn = false;
    this.scramInhibit = '';         // 無法點火的原因，供 HUD 顯示
    this.thrust = 0;
    this.fuelFlow = 0;
    this.pulsePhase = 0;
    this.pulseHz = 0;
    this.flameout = false;
  }

  /** 密度推力遞減：對流層 σ^n，平流層（溫度不再下降）改為與 σ 成正比 */
  static densityLapse(sigma, n) {
    const tropo = 0.2971;
    return sigma > tropo ? Math.pow(sigma, n) : Math.pow(tropo, n) * (sigma / tropo);
  }

  /** 各型引擎的 [軍用, 最大] 推力倍率（海平面靜止 = 1，Mattingly 遞減式） */
  lapse(M, sigma) {
    const p = this.p;
    if (p.type === 'TURBOFAN') { // 高旁通比：速度越快推力掉越多
      const f = (0.568 + 0.25 * Math.max(0, 1.2 - M) ** 3) * PropulsionSystem.densityLapse(sigma, 0.6);
      return [f, f];
    }
    // 接近渦輪 / 進氣道極速時推力收斂至 0
    const inlet = 1 - smoothstep(p.maxMach * 0.85, p.maxMach * 1.08, M);
    const d = PropulsionSystem.densityLapse(sigma, 0.7);
    if (p.type === 'PULSE_DETONATION') { // 爆震自帶增壓，衝壓效益佳且零速即可工作
      const ram = 1 + 0.12 * M + 0.16 * M * M;
      return [ram * d * inlet, ram * d * inlet];
    }
    const dry = (0.88 + 0.245 * Math.abs(M - 0.6) ** 1.4) / 0.9998;
    // 後燃推力的衝壓增益取決於進氣總溫：高空冷空氣可一路增益，海平面很快碰到渦輪前溫度上限
    const cold = smoothstep(1, 0.3, sigma);
    const wet = 0.94 + lerp(0.12, 0.62, cold) * Math.max(0, M - 0.4) ** 1.5;
    return [dry * d * inlet, wet * d * inlet];
  }

  updateScramjet(dt, inp, air) {
    const s = this.p.scramjet;
    let why = '';
    if (air.mach < (this.scramOn ? s.sustainMach : s.minMach)) why = 'MACH_LOW';
    else if (air.altitude < s.minAltitude * (this.scramOn ? 0.95 : 1)) why = 'ALTITUDE_LOW';
    else if (air.q < s.minQ) why = 'Q_LOW';
    else if (air.q > s.maxQ) why = 'Q_HIGH';
    else if (Math.abs(air.alpha) > s.maxAlpha || Math.abs(air.beta) > s.maxBeta) why = 'INLET_UNSTART';
    this.scramInhibit = why;
    this.scramOn = !!inp.scramjet && !why && air.fuel > 0;
    this.scram = approach(this.scram, this.scramOn ? 1 : 0, dt / (this.scramOn ? s.igniteTime : 0.3));
    if (this.scram <= 0) return [0, 0];
    // 推力 = 捕獲空氣流量 × 油氣比 × Isp × g0
    const airflow = air.density * air.speed * s.captureArea * lookup(s.captureTable, air.mach);
    const flow = airflow * s.fuelAirRatio * inp.throttle * this.scram;
    const isp = lookup(s.ispTable, air.mach);
    const raw = flow * isp * G0;
    const limited = Math.min(raw, s.maxThrust);
    return [limited, raw > 0 ? flow * (limited / raw) : 0];
  }

  /** air: { mach, density, altitude, speed, q, alpha, beta, fuel, onGround } */
  update(dt, inp, air) {
    const p = this.p;
    const sigma = air.density / 1.225;
    this.flameout = air.fuel <= 0;
    const cmd = this.flameout ? 0 : p.idle + (1 - p.idle) * inp.throttle;
    // 低轉速時加速較慢，與真實渦扇的轉速爬升曲線相符
    const tau = p.spoolTime * (cmd > this.spool ? 1.4 - 0.7 * this.spool : 0.8);
    this.spool += (cmd - this.spool) * (1 - Math.exp(-dt / tau));
    const abCmd = p.thrustWet && inp.afterburner && this.spool > (p.abSpool ?? 0.7) && !this.flameout ? 1 : 0;
    this.ab = approach(this.ab, abCmd, dt / (p.abTime || 1));

    const [dryK, wetK] = this.lapse(air.mach, sigma);
    const dry = p.count * p.thrustDry * dryK * this.spool;
    const wet = p.thrustWet ? p.count * p.thrustWet * wetK * lerp(0.7, 1, smoothstep(0.6, 0.97, this.spool)) : 0;
    let thrust = lerp(dry, Math.max(wet, dry), this.ab);
    const sfc = (t) => t.base + t.perMach * air.mach;
    let flow = this.flameout ? 0 : thrust * (p.tsfcWet ? lerp(sfc(p.tsfc), sfc(p.tsfcWet), this.ab) : sfc(p.tsfc));

    if (p.pulse) {
      this.pulseHz = lerp(p.pulse.minHz, p.pulse.maxHz, Math.max(this.spool * 0.6, this.ab));
      this.pulsePhase = (this.pulsePhase + this.pulseHz * dt) % 1;
      // 平均值為 1 的脈動；畫面尾焰與音效可直接使用 pulsePhase
      thrust *= 1 + p.pulse.ripple * Math.sin(2 * Math.PI * this.pulsePhase);
    }
    if (p.scramjet) {
      const [t, f] = this.updateScramjet(dt, inp, air);
      thrust += t;
      flow += f;
    }
    if (p.reverse && inp.reverse && air.onGround) thrust *= -p.reverse;

    this.thrust = this.flameout ? 0 : thrust;
    this.fuelFlow = flow;
  }

  get mode() {
    if (this.flameout) return 'FLAMEOUT';
    if (this.scram > 0.5) return 'SCRAMJET';
    if (this.p.type === 'PULSE_DETONATION') return this.ab > 0.5 ? 'PDE_MAX' : 'PDE';
    return this.ab > 0.5 ? 'AFTERBURNER' : 'TURBINE';
  }
}

/* ───────────────────────── 4. 線傳飛控 ───────────────────────── */

export const FCS_MODES = Object.freeze({
  NORMAL: 'NORMAL',       // 攻角、G 力、坡度保護全開
  UNLIMITED: 'UNLIMITED', // 保留增穩，解除攻角與 G 限制（過失速機動）
  DIRECT: 'DIRECT',       // 桿量直通舵面，無增穩
});

/**
 * 非線性動態反演（NDI）飛控。
 * 外迴路：桿量 → 目標 G / 攻角 / 側滑 → 目標角速度
 * 內迴路：目標角加速度 → 所需力矩，扣除氣動自由力矩後分配給舵面、向量噴嘴與 RCS
 * 輸出為三軸行程比例 [-1, 1]。
 */
export class FlightControlSystem {
  constructor(cfg) {
    this.cfg = cfg;
    this.mode = FCS_MODES.NORMAL;
    this.trim = 0;
    this.released = 0;
    this.gammaRef = 0;
    this.rateCmd = [0, 0, 0];
    this.out = [0, 0, 0];
  }

  setMode(mode, currentPitch = 0) {
    if (!FCS_MODES[mode]) throw new Error(`未知飛控模式 ${mode}`);
    if (mode === FCS_MODES.DIRECT && this.mode !== mode) this.trim = currentPitch; // 無縫切換
    this.mode = mode;
  }

  /** s：引擎整理好的飛行狀態（見 FlightPhysicsEngine._sense） */
  compute(inp, s) {
    const f = this.cfg.fcs;
    const out = this.out;
    if (this.mode === FCS_MODES.DIRECT) {
      out[0] = clamp(inp.roll, -1, 1);
      out[1] = clamp(inp.pitch + this.trim, -1, 1);
      out[2] = clamp(inp.yaw, -1, 1);
      return out;
    }
    const limited = this.mode === FCS_MODES.NORMAL;
    const V = Math.max(s.speed, 45);
    const cosA = Math.cos(s.alpha);
    const sinA = Math.sin(s.alpha);

    /* 俯仰 */
    let qCmd;
    if (s.onGround) {
      qCmd = inp.pitch * Math.min(f.maxPitchRate, 6 * RAD);
      if (limited) qCmd = Math.min(qCmd, 2 * (Math.min(f.alphaMax * 0.9, s.groundPitchMax) - s.alpha));
    } else {
      // 鬆桿 = 維持航跡；小坡度時補償轉彎所需升力
      const bank = Math.min(Math.abs(s.bank), f.turnCompBank);
      const neutral = f.turnCompBank > 0 && Math.abs(s.bank) < Math.PI / 2
        ? Math.cos(s.gamma) / Math.cos(bank)
        : s.gNormal;
      // 鬆桿約 1 秒後鎖定當下航跡角，之後自動維持
      this.released = Math.abs(inp.pitch) < 0.02 && Math.abs(s.bank) < Math.max(f.turnCompBank, 10 * RAD)
        && s.alpha < s.alphaStall ? this.released + s.dt : 0;
      if (this.released < 1) this.gammaRef = s.gamma;
      const pathHold = clamp(((this.gammaRef - s.gamma) * V * 0.3) / G0, -0.3, 0.3);
      const nzCmd = inp.pitch >= 0
        ? lerp(neutral + pathHold, f.nzMax, inp.pitch)
        : lerp(neutral + pathHold, f.nzMin, -inp.pitch);
      const pathRate = ((s.nNormal - s.gNormal) * G0) / V;
      const holdMax = s.alphaStall * 0.6;
      let aCmd = s.alpha + (clamp(nzCmd, f.nzMin, f.nzMax) - s.nNormal) / Math.max(s.nzPerAlpha, 0.5);
      aCmd = clamp(aCmd, f.alphaMin, limited ? Math.min(s.alphaMax, s.groundPitchMax) : holdMax);
      const qHold = clamp(pathRate + f.kAlpha * (aCmd - s.alpha), -f.maxPitchRate, f.maxPitchRate);
      // 解除限制時，桿量直接指揮俯仰角速度；鬆桿則自動回到附著流
      qCmd = limited ? qHold : lerp(qHold, inp.pitch * f.maxPitchRate, smoothstep(0.02, 0.2, Math.abs(inp.pitch)));
    }

    /* 滾轉：繞速度向量滾轉，避免高攻角時把攻角滾成側滑 */
    let pStab = inp.roll * f.maxRollRate;
    if (limited && Number.isFinite(f.bankHold) && Math.abs(inp.roll) < 0.05 && Math.abs(s.bank) > f.bankHold) {
      pStab = -Math.sign(s.bank) * clamp(Math.abs(s.bank) - f.bankHold, 0, 0.2) * 0.8;
    }
    if (!s.onGround && s.speed < 45) pStab *= s.speed / 45;
    const pCmd = pStab * Math.max(cosA, 0);

    /* 偏航：踏板指揮側滑角，鬆開則協調轉彎 */
    const betaCmd = -inp.yaw * f.maxBeta;
    let rCmd = (pCmd * sinA + s.lateralAccel / V - f.kBeta * (betaCmd - s.beta)) / Math.max(cosA, 0.35);
    rCmd = clamp(rCmd, -f.maxYawRate - Math.abs(pStab * sinA), f.maxYawRate + Math.abs(pStab * sinA));
    if (s.onGround) rCmd = 0;

    /* 內迴路：M = I·ω̇ + ω×(Iω) − M_free */
    const [p, q, r] = s.omega;
    const [Ix, Iy, Iz] = s.inertia;
    const k = f.kRate;
    const need = [
      Ix * k[0] * (pCmd - p) + (Iz - Iy) * q * r - s.freeMoment[0],
      Iy * k[1] * (qCmd - q) + (Ix - Iz) * p * r - s.freeMoment[1],
      Iz * k[2] * (rCmd - r) + (Iy - Ix) * p * q - s.freeMoment[2],
    ];
    for (let i = 0; i < 3; i++) out[i] = clamp(need[i] / Math.max(s.authority[i], 1), -1, 1);
    if (s.onGround) {
      out[2] = inp.yaw;
      if (Math.abs(inp.pitch) < 0.05 && s.noseOnGround) out[1] = 0;
    }
    this.rateCmd[0] = pCmd;
    this.rateCmd[1] = qCmd;
    this.rateCmd[2] = rCmd;
    return out;
  }
}

/* ───────────────────────── 5. 6-DOF 引擎 ───────────────────────── */

const DEFAULT_INPUT = {
  pitch: 0, roll: 0, yaw: 0,      // -1 ~ 1：拉桿 / 右滾 / 右舵為正
  throttle: 0,                    // 0 ~ 1
  afterburner: false,             // 後燃器（F/A-37 為全頻爆震）
  scramjet: false,                // 暗星：允許超燃衝壓點火
  reverse: false,                 // 民航機反推力（僅地面）
  flaps: 0, airbrake: 0, brake: 0, // 0 ~ 1
  gearDown: false,
  ramp: 0,                        // 運輸機貨艙門、大型軍機的機腹艙門：0 關 ~ 1 開
  wing: 'AUTO',                   // 可變翼（F/A-37、B-1B）：'AUTO' 依馬赫數、'SPREAD' 展開、'STOWED' 收起
};

export class FlightPhysicsEngine {
  /**
   * @param {object} config AircraftConfigs 的一筆設定
   * @param {object} [options]
   * @param {number} [options.fixedStep=1/120] 物理步長（秒）
   * @param {number} [options.maxSubSteps=12]  單次 update 最多補幾步，避免卡頓後爆衝
   * @param {(north:number, east:number)=>number} [options.groundHeight] 地形海拔（m）
   * @param {{ height(north,east,altitude):number|null, up:number }} [options.platform] 飛行甲板：腳下表面的海拔與上升速度，不在甲板上方時 height 回傳 null
   */
  constructor(config, options = {}) {
    this.cfg = config;
    this.fixedStep = options.fixedStep ?? 1 / 120;
    this.maxSubSteps = options.maxSubSteps ?? 12;
    this.groundHeight = options.groundHeight ?? (() => 0);
    this.platform = options.platform ?? null;
    this.external = null;  // 外力 (狀態向量, 引擎) => [北, 東, 下]（N，作用於重心）：攔截索、彈射器
    this.wind = [0, 0, 0]; // NED，m/s
    this.cargo = { mass: 0, x: 0 };        // 貨艙載重（kg）與其重心位置（機體 x，向前為正，m）
    this.stores = { mass: 0, drag: 0, pitch: 0 };   // 掛載：重量（kg）、艙門阻力係數、低頭角加速度（rad/s²，動壓 15 kPa 時）
    this.aero = new AeroModel(config);
    this.engine = new PropulsionSystem(config);
    this.fcs = new FlightControlSystem(config);
    this.input = { ...DEFAULT_INPUT };
    // 狀態向量：位置 0-2、速度 3-5 (NED)、四元數 6-9 (wxyz, 機體→世界)、角速度 10-12
    this.x = new Float64Array(13);
    this.prev = new Float64Array(13);
    this._k = [0, 1, 2, 3].map(() => new Float64Array(13));
    this._tmp = new Float64Array(13);
    this._air = {};
    this._opt = { stallPos: 0, stallNeg: 0, dCl: 0, dCd: 0, groundEffect: 1 };
    this._co = { cl: 0, cd: 0, sep: 0 };
    this._f = this._newForces();
    this.telemetry = {};
    // 抬輪時機尾觸地前的最大俯仰角（留 20% 餘裕），由機身與主輪幾何推得
    const [mx, , mz] = config.gear.wheels[1].pos;
    this._tailClearance = 0.8 * Math.min(...config.hull.filter((h) => h[0] < mx - 1).map((h) => Math.atan2(mz - h[2], mx - h[0])));
    this.reset();
  }

  _newForces() {
    return {
      force: [0, 0, 0], moment: [0, 0, 0],   // 機體系合力（不含重力）、合力矩
      free: [0, 0, 0], strut: this.cfg.gear.wheels.map(() => 0), authority: [0, 0, 0], // 不含舵面的力矩、三軸滿舵力矩
      aeroX: 0, aeroZ: 0, alpha: 0, beta: 0, speed: 0, mach: 0, q: 0, cl: 0, cd: 0, sepL: 0, sepR: 0, lift: 0, drag: 0,
      gBody: [0, 0, 0], onGround: false, noseOnGround: false, hullHit: false, sink: 0, agl: 0,
      stallPos: 0,
    };
  }

  /**
   * 重置飛行狀態。空中起始會自動配平攻角與油門；onGround: true 則停在跑道頭。
   * speed 為真空速 m/s，亦可改用 mach。角度皆為度。
   */
  reset({ north = 0, east = 0, altitude = 3000, speed, mach, heading = 0, onGround = false, fuel, payload, cargo, flaps = 0, gearDown, wind } = {}) {
    const c = this.cfg;
    this.fuel = clamp(fuel ?? c.mass.defaultFuel, 0, c.mass.maxFuel);
    this.payload = payload ?? c.mass.payload;
    if (cargo) this.cargo = { ...cargo };
    this._updateMass();
    if (this.mass > c.mass.maxTakeoff) console.warn(`${c.name} 超過最大起飛重量`);
    Object.assign(this.input, DEFAULT_INPUT, { flaps, gearDown: gearDown ?? onGround });
    this.pos = { flaps, gear: this.input.gearDown ? 1 : 0, airbrake: 0, wing: 0, ramp: 0, chute: 0 };
    this._chute = 'PACKED';
    this.ctrl = [0, 0, 0];
    this.time = 0;
    this._acc = 0;
    this._seed = 1234567;
    this._buffet = [0, 0, 0];
    this._wasContact = onGround;
    this._lastSink = 0;
    this.crashed = false;
    this.crashReason = '';
    this.structuralFailure = false;
    this.peakNz = 1;
    this.external = null;
    if (wind) this.wind = [...wind];
    this.engine.reset(0);
    this.fcs.trim = 0;
    this.fcs.released = 0;

    const x = this.x;
    x.fill(0);
    x[0] = north;
    x[1] = east;
    let alpha = 0;
    if (onGround) {
      const main = c.gear.wheels[1].pos;
      const nose = c.gear.wheels[0].pos;
      alpha = Math.atan2(nose[2] - main[2], nose[0] - main[0]); // 三輪著地的靜態俯仰角
      const height = main[2] * Math.cos(alpha) - main[0] * Math.sin(alpha);
      x[2] = -(this._surface(north, east, altitude) + height - c.gear.travel * 0.4);
    } else {
      const air = sampleAtmosphere(altitude, this._air);
      const V = speed ?? (mach ?? (c.category === 'airliner' ? 0.7 : 0.8)) * air.speedOfSound;
      x[2] = -altitude;
      alpha = this._trimAlpha(altitude, V);
      x[3] = V * Math.cos(heading * RAD);
      x[4] = V * Math.sin(heading * RAD);
      if (wind) for (let i = 0; i < 3; i++) x[3 + i] += wind[i];   // speed 為空速
    }
    const cy = Math.cos((heading * RAD) / 2), sy = Math.sin((heading * RAD) / 2);
    const cp = Math.cos(alpha / 2), sp = Math.sin(alpha / 2);
    x[6] = cy * cp; x[7] = -sy * sp; x[8] = cy * sp; x[9] = sy * cp;
    this.prev.set(x);
    this._evaluate(x, null);
    this._lastAgl = this._f.agl;
    if (!onGround) this._trimThrottle();
    this._updateTelemetry();
    return this;
  }

  setInput(partial) {
    Object.assign(this.input, partial);
    const i = this.input;
    for (const k of ['pitch', 'roll', 'yaw']) i[k] = clamp(+i[k] || 0, -1, 1);
    for (const k of ['throttle', 'flaps', 'airbrake', 'brake', 'ramp']) i[k] = clamp(+i[k] || 0, 0, 1);
  }

  /** 即時更新貨艙載重：總質量、慣性與重心在下一個物理步生效 */
  setCargo(mass, x = 0) { this.cargo.mass = Math.max(0, mass); this.cargo.x = x; this._updateMass(); }

  /** 武器掛載：重量、艙門開啟的寄生阻力係數（以翼面積計）與低頭角加速度（rad/s²，動壓 15 kPa 時）；下一個物理步生效 */
  setStores({ mass = 0, drag = 0, pitch = 0 } = {}) { const s = this.stores; if (s.mass !== mass) { s.mass = mass; this._updateMass(); } s.drag = drag; s.pitch = pitch; }

  /** 沿機體上方的瞬間速度變化（m/s）：投彈後重量減輕的上浮 */
  kick(up) { const [w, x, y, z] = this.x.subarray(6, 10); this.x[3] -= 2 * (x * z + w * y) * up; this.x[4] -= 2 * (y * z - w * x) * up; this.x[5] -= (1 - 2 * (x * x + y * y)) * up; }

  /** 'NORMAL' | 'UNLIMITED' | 'DIRECT' */
  setFcsMode(mode) { this.fcs.setMode(mode, this.ctrl[1]); }

  /** 推進任意時間；內部以固定步長積分，結果與畫面更新率無關 */
  update(dt) {
    if (this.crashed) return this.telemetry;
    this._acc = Math.min(this._acc + Math.max(dt, 0), this.fixedStep * this.maxSubSteps);
    while (this._acc >= this.fixedStep - 1e-9) {
      this._acc = Math.max(0, this._acc - this.fixedStep);
      this.prev.set(this.x);
      this.step(this.fixedStep);
      if (this.crashed) break;
    }
    this._updateTelemetry();
    return this.telemetry;
  }

  /** 單一固定步 */
  step(h) {
    const c = this.cfg;
    const inp = this.input;
    const f = this._evaluate(this.x, null);

    // 襟翼、起落架、減速板的收放行程
    const d = c.devices;
    this.pos.flaps = approach(this.pos.flaps, inp.flaps, d.flaps.rate * h);
    this.pos.gear = approach(this.pos.gear, inp.gearDown || f.onGround ? 1 : 0, d.gear.rate * h);
    this.pos.airbrake = approach(this.pos.airbrake, inp.airbrake, d.airbrake.rate * h);
    if (d.ramp) this.pos.ramp = approach(this.pos.ramp, inp.ramp, d.ramp.rate * h);
    if (d.chute) this._stepChute(d.chute, f, h);
    const sw = c.geometry.swing;
    if (sw) this.pos.wing = approach(this.pos.wing, this._wingTarget(sw, f), sw.rate * h);

    // 飛控 → 致動器（行程速率限制）
    const cmd = this.fcs.compute(inp, this._sense(f));
    const ax = [c.controls.roll, c.controls.pitch, c.controls.yaw];
    for (let i = 0; i < 3; i++) this.ctrl[i] = approach(this.ctrl[i], cmd[i], ax[i].rate * h);

    // 推進與油耗
    this.engine.update(h, inp, {
      mach: f.mach, density: this._air.density, altitude: -this.x[2], speed: f.speed,
      q: f.q, alpha: f.alpha, beta: f.beta, fuel: this.fuel, onGround: f.onGround,
    });
    this.fuel = Math.max(0, this.fuel - this.engine.fuelFlow * h);
    this._updateMass();

    // 失速抖振：分離流造成的隨機力矩
    const amp = Math.max(f.sepL, f.sepR) * f.q * this.aero.S * this.aero.b * 0.004;
    for (let i = 0; i < 3; i++) this._buffet[i] = (this._rand() - 0.5) * 2 * amp;

    // RK4
    const [k1, k2, k3, k4] = this._k;
    const x = this.x, t = this._tmp;
    this._evaluate(x, k1);
    for (let i = 0; i < 13; i++) t[i] = x[i] + 0.5 * h * k1[i];
    this._evaluate(t, k2);
    for (let i = 0; i < 13; i++) t[i] = x[i] + 0.5 * h * k2[i];
    this._evaluate(t, k3);
    for (let i = 0; i < 13; i++) t[i] = x[i] + h * k3[i];
    this._evaluate(t, k4);
    for (let i = 0; i < 13; i++) x[i] += (h / 6) * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]);
    const n = 1 / Math.hypot(x[6], x[7], x[8], x[9]);
    for (let i = 6; i < 10; i++) x[i] *= n;
    this.time += h;

    this._evaluate(x, null);
    this._checkDamage();
  }

  /**
   * 減速傘：觸地後按減速板鍵時拋出，空中不會開傘。
   * 傘衣充氣需要動壓，速度變慢後逐漸塌下；離地或停妥後收起，下一次落地可再用
   */
  _stepChute(d, f, h) {
    const grounded = f.onGround && this.pos.gear > 0.95;
    if (this._chute === 'PACKED' && grounded && this.input.airbrake > 0.5 && f.speed > d.minDeploy && f.speed < d.maxDeploy) this._chute = 'OUT';
    if (this._chute === 'OUT' && (!f.onGround || f.speed < 1.2 || f.speed > d.maxDeploy * 1.15)) this._chute = 'DROPPED';
    if (this._chute !== 'OUT') { this.pos.chute = 0; if (this._chute === 'DROPPED' && !f.onGround && f.agl > 30) this._chute = 'PACKED'; return; }
    this.pos.chute = approach(this.pos.chute, smoothstep(4, 24, f.speed), h / d.inflate);
  }

  /** 主翼目標位置；放輪或襟翼時一律展開，自動模式以遲滯避免在音速附近來回切換 */
  _wingTarget(sw, f) {
    const i = this.input;
    if (this.pos.gear > 0 || i.gearDown || i.flaps > 0 || f.onGround) return 0;
    if (i.wing === 'SPREAD') return f.q > sw.maxSpreadQ ? 1 : 0;   // 超過展開結構限制時強制收起
    if (i.wing === 'STOWED') return f.speed > sw.minSpeed ? 1 : 0;
    if (sw.schedule) return lookup(sw.schedule, f.mach);            // 後掠角隨馬赫數連續變化（B-1B）
    this._wingAuto = f.mach > sw.stowMach || (this._wingAuto && f.mach > sw.spreadMach);
    return this._wingAuto ? 1 : 0;
  }

  _updateMass() {
    const c = this.cfg, v = c.geometry.swing;
    this.mass = c.mass.empty + this.fuel + this.payload + this.cargo.mass + this.stores.mass;
    this.cg = (this.cargo.mass * this.cargo.x) / this.mass;              // 重心相對設計位置的前移量（m）
    this.inertia = c.geometry.gyration.map((k, i) => this.mass * (v ? lerp(k, v.gyration[i], this.pos?.wing ?? 0) : k) ** 2);
  }

  _rand() { // 可重現的亂數，方便重播與測試
    this._seed = (this._seed * 1664525 + 1013904223) >>> 0;
    return this._seed / 4294967296;
  }

  /** 腳下的支撐面：在飛行甲板上方時為甲板，否則為地形 */
  _surface(north, east, altitude) { return this.platform?.height(north, east, altitude) ?? this.groundHeight(north, east); }

  /** 計算狀態 x 的所有力與力矩；dx 不為 null 時寫入狀態導數 */
  _evaluate(x, dx) {
    const c = this.cfg, a = c.aero, g = c.geometry, F = this._f;
    const altitude = -x[2];
    const air = sampleAtmosphere(altitude, this._air);
    const w = x[6], qx = x[7], qy = x[8], qz = x[9];
    const p = x[10], q = x[11], r = x[12];

    // 旋轉矩陣（機體→世界）
    const r00 = 1 - 2 * (qy * qy + qz * qz), r01 = 2 * (qx * qy - w * qz), r02 = 2 * (qx * qz + w * qy);
    const r10 = 2 * (qx * qy + w * qz), r11 = 1 - 2 * (qx * qx + qz * qz), r12 = 2 * (qy * qz - w * qx);
    const r20 = 2 * (qx * qz - w * qy), r21 = 2 * (qy * qz + w * qx), r22 = 1 - 2 * (qx * qx + qy * qy);

    // 相對氣流（機體系）
    const an = x[3] - this.wind[0], ae = x[4] - this.wind[1], ad = x[5] - this.wind[2];
    const u = r00 * an + r10 * ae + r20 * ad;
    const v = r01 * an + r11 * ae + r21 * ad;
    const wb = r02 * an + r12 * ae + r22 * ad;
    const V = Math.hypot(u, v, wb);
    const Vs = Math.max(V, 1);
    const alpha = V > 1 ? Math.atan2(wb, u) : 0;
    const beta = V > 1 ? Math.asin(clamp(v / Vs, -1, 1)) : 0;
    const M = V / air.speedOfSound;
    const qbar = 0.5 * air.density * V * V;
    this.aero.setWing(this.pos.wing);
    const S = this.aero.S, b = this.aero.b, cb = g.chord;

    const ground = this._surface(x[0], x[1], altitude), rise = this.platform?.up ?? 0;
    F.agl = altitude - ground;

    /* 左右翼分開計算：滾轉與偏航角速度會改變各翼的攻角與空速，
       滾轉阻尼、失速自旋（autorotation）、反向偏航都由此自然產生 */
    const o = this._opt, dv = c.devices, P = this.pos;
    o.dCl = P.flaps * dv.flaps.dCl + P.airbrake * dv.airbrake.dCl;
    o.dCd = P.flaps * dv.flaps.dCd + P.gear * dv.gear.dCd + P.airbrake * dv.airbrake.dCd + (dv.ramp ? P.ramp * dv.ramp.dCd : 0) + this.stores.drag;
    const hb = (16 * Math.max(F.agl, 1)) / b;
    o.groundEffect = (hb * hb) / (1 + hb * hb);
    F.stallPos = a.alphaStall + P.flaps * dv.flaps.dAlphaStall;
    o.stallNeg = a.alphaStallNeg;

    let fx = 0, fy = 0, fz = 0, l = 0, m = 0, n = 0, lift = 0, drag = 0, cl = 0, cd = 0;
    const yArm = 0.22 * b;
    for (let s = -1; s <= 1; s += 2) {
      const uw = u - r * s * yArm;
      const ww = wb + p * s * yArm;
      const Vw = Math.max(Math.hypot(uw, v, ww), 1);
      const aw = V > 1 ? Math.atan2(ww, uw) : 0;
      o.stallPos = F.stallPos - s * a.wingDrop;
      const co = this.aero.coefficients(aw, M, o, this._co);
      const qs = 0.5 * air.density * Vw * Vw * S * 0.5;
      const L = qs * co.cl, D = qs * co.cd;
      const wx = L * Math.sin(aw) - (D * uw) / Vw;
      const wz = -L * Math.cos(aw) - (D * ww) / Vw;
      fx += wx;
      fy -= (D * v) / Vw;
      fz += wz;
      l += s * yArm * wz;
      n -= s * yArm * wx;
      lift += L; drag += D; cl += co.cl * 0.5; cd += co.cd * 0.5;
      if (s < 0) F.sepL = co.sep; else F.sepR = co.sep;
    }
    const sep = 0.5 * (F.sepL + F.sepR);

    /* 俯仰、滾轉、偏航的靜穩定與氣動阻尼 */
    const qS = qbar * S;
    const pHat = (p * b) / (2 * Vs), qHat = (q * cb) / (2 * Vs), rHat = (r * b) / (2 * Vs);
    const sm = a.staticMargin + this.aero.dMargin + a.acShiftSupersonic * smoothstep(0.9, 1.3, M); // 超音速氣動中心後移
    const cmAtt = a.cm0 - sm * this.aero.clAlpha(M) * alpha + P.flaps * dv.flaps.dCm;
    const cm = lerp(cmAtt, -a.cmPostStall * Math.sin(alpha), sep);
    const dirStab = 1 - 0.75 * sep; // 機身尾流遮蔽垂尾，失速後方向穩定性下降
    fy += qS * a.cyBeta * beta;
    l += qS * b * (a.clBeta * beta * (1 - 0.5 * sep) + a.clp * pHat);
    m += qS * cb * (cm + a.cmq * qHat);
    n += qS * b * (a.cnBeta * dirStab * beta + a.cnr * rHat + a.cnp * pHat);

    if (P.chute > 0) fx -= qbar * dv.chute.cdA * P.chute * (u / Vs);    // 減速傘拉力沿機身向後，連接點接近重心高度，不計俯仰力矩
    /* 外吹式襟翼：發動機噴流打在襟翼縫隙上向下偏折，另帶動翼面環流，升力隨推力增加 */
    const blown = dv.flaps.blown, jetT = Math.max(this.engine.thrust, 0);
    if (blown && P.flaps > 0 && jetT > 0) {
      const turn = blown.turn * P.flaps;
      fz -= jetT * Math.sin(turn) * blown.gain;
      fx -= jetT * (1 - Math.cos(turn));
      m -= jetT * Math.sin(turn) * blown.gain * blown.arm;               // 增升作用在襟翼處，產生低頭力矩
    }
    const aeroZ = fz;

    /* 控制力矩 = 行程 ×（舵面 + 向量推力 + RCS） */
    const T = this.engine.thrust, tv = c.propulsion.vectoring, C = c.controls;
    const eff = (k) => lerp(1, k.postStallEff, sep) / Math.sqrt(Math.max(1, M * M - 0.44)); // 超音速舵效下降
    let surfR = qS * b * C.roll.cl * eff(C.roll) * this.aero.rollEff;
    // 向量噴嘴分擔俯仰後，平尾可全數改作差動滾轉
    if (tv?.tailRoll) surfR += qS * b * tv.tailRoll.cl * eff(tv.tailRoll) * clamp(T / (this.mass * G0), 0, 1);
    const surfP = qS * cb * C.pitch.cm * eff(C.pitch);
    const surfY = qS * b * C.yaw.cn * eff(C.yaw);
    const A = F.authority;
    A[0] = surfR; A[1] = surfP; A[2] = surfY;
    if (tv && T > 0) {
      A[1] += T * Math.sin(tv.pitch) * tv.arm;
      A[2] += T * Math.sin(tv.yaw) * tv.arm;
    }
    if (c.rcs) {
      const fade = 1 - smoothstep(c.rcs.maxQ * 0.5, c.rcs.maxQ, qbar);
      for (let i = 0; i < 3; i++) A[i] += c.rcs.moment[i] * fade;
    }
    const [dr, de, dy] = this.ctrl;
    if (tv && T > 0) {
      const tp = tv.pitch * de, ty = tv.yaw * dy;
      fx += T * Math.cos(tp) * Math.cos(ty);
      fy -= T * Math.sin(ty);
      fz += T * Math.sin(tp);
    } else fx += T;
    // 飛控回授用的負載：不含舵面與噴嘴的瞬時側力，避免舵面動作直接回饋成震盪
    F.aeroX = fx; F.aeroZ = aeroZ;
    fz += qS * a.clElevator * de * 0.25;        // 平尾下壓力
    fy -= qS * a.cyRudder * dy;

    /* 起落架與機身觸地 */
    const free = F.free;
    free[0] = l; free[1] = m; free[2] = n;
    F.strut.fill(0);
    F.onGround = false; F.noseOnGround = false; F.hullHit = false; F.sink = x[5];
    if (F.agl < g.length + 5) {
      const contact = (pos, k, damp, wheel) => {
        const [rx, ry, rz] = pos;
        const depth = ground - (altitude - (r20 * rx + r21 * ry + r22 * rz));
        if (depth <= 0) return;
        // 接觸點世界速度 = v + R(ω×r)
        const cx = q * rz - r * ry, cy = r * rx - p * rz, cz = p * ry - q * rx;
        const vn = x[3] + r00 * cx + r01 * cy + r02 * cz;
        const ve = x[4] + r10 * cx + r11 * cy + r12 * cz;
        const vd = x[5] + rise + r20 * cx + r21 * cy + r22 * cz;        // 相對於甲板（升降機會移動）
        const N = Math.max(0, k * depth + damp * vd);
        // 地面切線方向：輪子滾動方向（含鼻輪轉向）與側向
        let hx = r00, hy = r10;
        const hl = Math.hypot(hx, hy) || 1;
        hx /= hl; hy /= hl;
        if (wheel && wheel.steer) {
          const st = wheel.steer * this.input.yaw * clamp(1 - V / 60, 0.06, 1);
          const cs = Math.cos(st), sn = Math.sin(st);
          [hx, hy] = [hx * cs - hy * sn, hx * sn + hy * cs];
        }
        const vf = vn * hx + ve * hy, vs = -vn * hy + ve * hx;
        const muF = wheel ? 0.018 + wheel.brake * this.input.brake * 0.5 : 0.45;
        const muS = wheel ? 0.75 : 0.45;
        const Ff = -muF * N * Math.tanh(vf / 0.3), Fs = -muS * N * Math.tanh(vs / Math.max(0.3, Math.abs(vf) * 0.08));
        const gx = Ff * hx - Fs * hy, gy = Ff * hy + Fs * hx, gz = -N;
        const bx = r00 * gx + r10 * gy + r20 * gz;
        const by = r01 * gx + r11 * gy + r21 * gz;
        const bz = r02 * gx + r12 * gy + r22 * gz;
        fx += bx; fy += by; fz += bz;
        const mx = ry * bz - rz * by, my = rz * bx - rx * bz, mz = rx * by - ry * bx;
        l += mx; m += my; n += mz;
        if (wheel) {
          F.onGround = true;
          if (wheel.steer) F.noseOnGround = true;
          else free[1] += my;                   // 主輪反力列入抬輪計算，鼻輪不列入
        } else F.hullHit = true;
      };
      if (P.gear > 0.95) {
        for (let i = 0; i < c.gear.wheels.length; i++) {
          const wh = c.gear.wheels[i], [wx, wy, wz] = wh.pos;
          F.strut[i] = clamp(ground - (altitude - (r20 * wx + r21 * wy + r22 * wz)), 0, c.gear.travel);   // 支柱壓縮量，供外觀使用
          const load = this.mass * G0 * wh.share;
          const k = load / (c.gear.travel * 0.4);
          contact(wh.pos, k, 2 * 0.55 * Math.sqrt(k * this.mass * wh.share), wh);
        }
      }
      const kh = (this.mass * G0) / 0.15;
      for (const h of c.hull) contact(h, kh, 0.8 * Math.sqrt(kh * this.mass), null);
    }

    if (this.cg) { // 重心前後偏移：所有外力對新重心取力矩；飛控感測得到，會自動配平
      m += this.cg * fz; n -= this.cg * fy;
      free[1] += this.cg * aeroZ;
    }
    if (this.stores.pitch) m -= this.inertia[1] * this.stores.pitch * Math.min(1.5, qbar / 15000);   // 開關艙門的俯仰擾動：飛控事先不知道，只能靠回授修正，所以機頭會微幅下沉
    l += A[0] * dr; m += A[1] * de; n += A[2] * dy;
    l += this._buffet[0]; m += this._buffet[1]; n += this._buffet[2];

    if (this.external) { // 攔截索與彈射器：世界座標的力
      const e = this.external(x, this);
      fx += r00 * e[0] + r10 * e[1] + r20 * e[2]; fy += r01 * e[0] + r11 * e[1] + r21 * e[2]; fz += r02 * e[0] + r12 * e[1] + r22 * e[2];
    }

    // 重力：隨高度遞減，並扣除高速沿地球曲面飛行的離心減重
    const horiz2 = x[3] * x[3] + x[4] * x[4];
    const gEff = air.gravity - horiz2 / (EARTH_RADIUS + altitude);
    F.gBody[0] = r20 * gEff; F.gBody[1] = r21 * gEff; F.gBody[2] = r22 * gEff;

    F.force[0] = fx; F.force[1] = fy; F.force[2] = fz;
    F.moment[0] = l; F.moment[1] = m; F.moment[2] = n;
    F.alpha = alpha; F.beta = beta; F.speed = V; F.mach = M; F.q = qbar;
    F.cl = cl; F.cd = cd; F.lift = lift; F.drag = drag;

    if (dx) {
      const im = 1 / this.mass;
      dx[0] = x[3]; dx[1] = x[4]; dx[2] = x[5];
      dx[3] = (r00 * fx + r01 * fy + r02 * fz) * im;
      dx[4] = (r10 * fx + r11 * fy + r12 * fz) * im;
      dx[5] = (r20 * fx + r21 * fy + r22 * fz) * im + gEff;
      dx[6] = 0.5 * (-qx * p - qy * q - qz * r);
      dx[7] = 0.5 * (w * p + qy * r - qz * q);
      dx[8] = 0.5 * (w * q + qz * p - qx * r);
      dx[9] = 0.5 * (w * r + qx * q - qy * p);
      const [Ix, Iy, Iz] = this.inertia; // 歐拉方程式
      dx[10] = (l - (Iz - Iy) * q * r) / Ix;
      dx[11] = (m - (Ix - Iz) * p * r) / Iy;
      dx[12] = (n - (Iy - Ix) * p * q) / Iz;
    }
    return F;
  }

  /** 組合飛控感測資料 */
  _sense(f) {
    const c = this.cfg, x = this.x, im = 1 / (this.mass * G0);
    const cosA = Math.cos(f.alpha), sinA = Math.sin(f.alpha);
    const e = this._euler();
    const known = 1 - Math.max(f.sepL, f.sepR);
    return {
      dt: this.fixedStep, speed: f.speed, alpha: f.alpha, beta: f.beta, bank: e.roll,
      gamma: Math.asin(clamp(-x[5] / Math.max(Math.hypot(x[3], x[4], x[5]), 1), -1, 1)),
      omega: [x[10], x[11], x[12]], inertia: this.inertia,
      // 垂直於航跡的負載與重力分量（G）
      nNormal: (-f.aeroZ * cosA + f.aeroX * sinA) * im,
      gNormal: (f.gBody[2] * cosA - f.gBody[0] * sinA) / G0,
      lateralAccel: f.force[1] / this.mass + f.gBody[1],
      nzPerAlpha: f.q * this.aero.S * this.aero.clAlpha(f.mach) * im,
      alphaStall: f.stallPos,
      alphaMax: this._alphaLimit(f),
      // 飛控電腦只有附著流的氣動模型：分離流造成的滾轉 / 偏航力矩無法預先抵消，所以失速會掉翼
      freeMoment: [f.free[0] * known, f.free[1], f.free[2] * known], authority: f.authority,
      groundPitchMax: f.agl < c.geometry.length * 0.5 ? this._tailClearance : Infinity,
      onGround: f.onGround, noseOnGround: f.noseOnGround,
    };
  }

  /** 攻角上限；有 postStall 設定的機型在低動壓、大推力、拉滿桿時放寬，由向量噴嘴維持俯仰控制 */
  _alphaLimit(f) {
    const c = this.cfg, ps = c.fcs.postStall, i = this.input;
    const base = c.fcs.alphaMax + this.pos.flaps * c.devices.flaps.dAlphaStall;
    if (!ps || this.pos.gear > 0 || f.agl < 60) return base;
    return lerp(base, ps.alphaMax, smoothstep(0.85, 1, i.pitch) * smoothstep(0.75, 0.95, this.engine.spool) * (1 - smoothstep(ps.fullQ, ps.maxQ, f.q)));
  }

  _checkDamage() {
    const f = this._f, c = this.cfg;
    const nz = -f.force[2] / (this.mass * G0);
    if (!f.onGround && !f.hullHit) {
      this.peakNz = Math.max(this.peakNz, nz);
      if (nz > c.fcs.nzUltimate || nz < -c.fcs.nzUltimate * 0.6) this.structuralFailure = true;
    }
    const wasAir = !this._wasContact;
    this._wasContact = f.onGround || f.hullHit;
    if (this._wasContact && wasAir && this._lastSink > c.gear.maxSink) this._crash(f.onGround ? this._impactReason('HARD_LANDING') : this._impactReason('GROUND_IMPACT'));
    else if (f.hullHit) { // 低下沉率機腹著陸可存活；大坡度或機首朝下觸地則墜毀
      const e = this._euler();
      if (this._lastSink > c.gear.maxSink || Math.abs(e.roll) > 0.45 || e.pitch < -0.2) this._crash(this._impactReason('GROUND_IMPACT'));
    }
    // 對地接近率：平地時等於下沉率，山坡則計入水平速度，平飛撞山才會判定墜毀
    this._lastSink = Math.max(this.x[5], (this._lastAgl - f.agl) / this.fixedStep);
    this._lastAgl = f.agl;
  }

  /** 接近率主要來自水平速度時，判定為撞上地形 */
  _impactReason(level) { return this._lastSink > Math.max(this.x[5], 0) + 3 ? 'TERRAIN_IMPACT' : level; }

  /** 由外部判定的墜毀（例如落水） */
  crash(reason) { if (!this.crashed) this._crash(reason); }

  _crash(reason) { this.crashed = true; this.crashReason = reason; }

  _liftAt(alpha, qS, M) {
    const o = this._opt, dv = this.cfg.devices;
    o.dCl = this.pos.flaps * dv.flaps.dCl; o.dCd = 0; o.groundEffect = 1;
    o.stallPos = this.cfg.aero.alphaStall; o.stallNeg = this.cfg.aero.alphaStallNeg;
    return qS * this.aero.coefficients(alpha, M, o, this._co).cl;
  }

  _trimAlpha(altitude, V) {
    const air = sampleAtmosphere(altitude, this._air);
    this.aero.setWing(this.pos.wing);
    const qS = 0.5 * air.density * V * V * this.aero.S;
    const W = this.mass * (air.gravity - (V * V) / (EARTH_RADIUS + altitude));
    let lo = -0.1, hi = this.cfg.aero.alphaStall * 0.85;
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      if (this._liftAt(mid, qS, V / air.speedOfSound) < W) lo = mid; else hi = mid;
    }
    return (lo + hi) / 2;
  }

  _trimThrottle() {
    const f = this._f, p = this.cfg.propulsion;
    const [dry] = this.engine.lapse(f.mach, this._air.density / 1.225);
    const spool = clamp(f.drag / Math.max(p.count * p.thrustDry * dry, 1), p.idle, 1);
    this.input.throttle = (spool - p.idle) / (1 - p.idle);
    this.engine.spool = spool;
    this.engine.thrust = p.count * p.thrustDry * dry * spool;
  }

  _euler() {
    const [w, x, y, z] = this.x.subarray(6, 10);
    return {
      roll: Math.atan2(2 * (w * x + y * z), 1 - 2 * (x * x + y * y)),
      pitch: Math.asin(clamp(2 * (w * y - z * x), -1, 1)),
      heading: Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z)),
    };
  }

  _updateTelemetry() {
    const f = this._f, x = this.x, c = this.cfg, t = this.telemetry, e = this._euler(), W = this.mass * G0;
    const air = this._air;
    t.time = this.time;
    t.altitude = -x[2];
    t.agl = f.agl;
    t.tas = f.speed;
    t.groundSpeed = Math.hypot(x[3], x[4]);
    t.strut = this._f?.strut ?? t.strut;
    t.eas = f.speed * Math.sqrt(air.density / 1.225);  // 等效空速 ≈ 儀表空速
    t.mach = f.mach;
    t.verticalSpeed = -x[5];
    t.alpha = f.alpha / RAD;
    t.beta = f.beta / RAD;
    t.pitch = e.pitch / RAD;
    t.roll = e.roll / RAD;
    t.heading = (e.heading / RAD + 360) % 360;
    t.pitchRate = x[11] / RAD;
    t.rollRate = x[10] / RAD;
    t.yawRate = x[12] / RAD;
    t.nz = -f.force[2] / W;
    t.nx = f.force[0] / W;
    t.peakNz = this.peakNz;
    t.cl = f.cl; t.cd = f.cd; t.lift = f.lift; t.drag = f.drag;
    t.dynamicPressure = f.q;
    t.density = air.density;
    t.temperature = air.temperature;
    t.speedOfSound = air.speedOfSound;
    t.stagnationTemp = air.temperature * (1 + 0.2 * f.mach * f.mach); // 理想氣體總溫，用於機首發紅特效
    t.aoa = t.alpha; t.totalTemperature = t.stagnationTemp; // 別名
    t.thrust = this.engine.thrust;
    t.engineMode = this.engine.mode;
    t.rpm = this.engine.spool;
    t.afterburner = this.engine.ab;
    t.scramjet = this.engine.scram;
    t.scramjetInhibit = this.engine.scramInhibit;
    t.pulsePhase = this.engine.pulsePhase;
    t.pulseHz = this.engine.pulseHz;
    t.fuel = this.fuel;
    t.fuelFlow = this.engine.fuelFlow;
    t.mass = this.mass;
    t.controls = { roll: this.ctrl[0], pitch: this.ctrl[1], yaw: this.ctrl[2] }; // 供舵面動畫使用，-1 ~ 1
    t.flaps = this.pos.flaps; t.gear = this.pos.gear; t.airbrake = this.pos.airbrake; t.ramp = this.pos.ramp;
    t.chute = this.pos.chute; t.chuteOut = this._chute === 'OUT';
    t.cargoMass = this.cargo.mass; t.cgShift = this.cg;
    t.wing = this.pos.wing; t.wingMode = this.input.wing; t.wingSpan = this.aero.b;
    t.alphaMax = this._alphaLimit(f) / RAD;
    t.buffet = Math.max(f.sepL, f.sepR);
    t.fcsMode = this.fcs.mode;
    t.onGround = f.onGround;
    t.crashed = this.crashed;
    t.overDeck = !!this.platform && this.platform.height(x[0], x[1], -x[2]) !== null;   // 下方是飛行甲板，不是地形
    t.crashReason = this.crashReason;
    t.structuralFailure = this.structuralFailure;
    const airborne = !f.onGround && f.speed > 20;
    t.warnings = {
      stall: airborne && t.buffet > 0.4,
      overG: t.nz > c.fcs.nzMax * 1.05 || t.nz < c.fcs.nzMin * 1.05,
      overspeed: f.mach > c.limits.maxMach || f.q > c.limits.maxQ,
      flapOverspeed: this.pos.flaps > 0.05 && t.eas > c.devices.flaps.maxSpeed,
      gearOverspeed: this.pos.gear > 0.05 && t.eas > c.devices.gear.maxSpeed,
      rampOverspeed: this.pos.ramp > 0.05 && t.eas > (c.devices.ramp?.maxSpeed ?? Infinity),
      tailStrike: f.hullHit && f.onGround,
      flameout: this.engine.flameout,
    };
    return t;
  }

  /**
   * 供渲染使用的位置與姿態（已在兩個物理步之間內插）。
   * origin 為浮動原點 {x, y, z}（Three.js 座標）：遠距或高超音速飛行時，
   * 請以飛機附近為原點，否則 GPU 的 32 位元浮點會造成抖動。
   */
  getThreePose(origin, out = { position: { x: 0, y: 0, z: 0 }, quaternion: { x: 0, y: 0, z: 0, w: 1 } }) {
    const t = clamp(this._acc / this.fixedStep, 0, 1), a = this.prev, b = this.x;
    const m = (i) => lerp(a[i], b[i], t);
    out.position.x = m(1) - (origin?.x ?? 0);
    out.position.y = -m(2) - (origin?.y ?? 0);
    out.position.z = -m(0) - (origin?.z ?? 0);
    const s = a[6] * b[6] + a[7] * b[7] + a[8] * b[8] + a[9] * b[9] < 0 ? -1 : 1;
    const w = lerp(a[6], s * b[6], t), x = lerp(a[7], s * b[7], t), y = lerp(a[8], s * b[8], t), z = lerp(a[9], s * b[9], t);
    const n = 1 / Math.hypot(w, x, y, z);
    out.quaternion.x = y * n; out.quaternion.y = -z * n; out.quaternion.z = -x * n; out.quaternion.w = w * n;
    return out;
  }

  /** 直接套用到 THREE.Object3D */
  applyToObject3D(object3D, origin) {
    const { position: p, quaternion: q } = this.getThreePose(origin, this._pose);
    this._pose ??= { position: p, quaternion: q };
    object3D.position.set(p.x, p.y, p.z);
    object3D.quaternion.set(q.x, q.y, q.z, q.w);
  }
}

export default FlightPhysicsEngine;
