/**
 * AircraftConfigs.js — 機型參數庫
 *
 * 單位一律 SI：kg、m、m²、N、秒、rad（角度用 deg() 轉換）。
 * 機體座標 FRD：x 向前、y 向右、z 向下，原點在重心。
 *
 * 資料可信度（每個機型的 dataSource 也有註明）：
 *   [公開] 公開規格      [估] 依外形與同級機推估的工程值      [虛構] 電影機型，無官方數據
 * 氣動導數（cl*, cm*, cn* ...）原廠都不公開，全部屬於 [估]。
 *
 * armed：可使用靶機射擊模式的簡化武器（見 gameplay/TargetRange.js）；民航機與運輸機不設定。
 *
 * 控制面慣例：正值 = 機首上仰 / 右滾 / 機首右偏，對應的 cm/cl/cn 效益係數皆為正。
 */

const deg = (d) => (d * Math.PI) / 180;

/** 787-9：高展弦比、重慣性、阻力對襟翼與起落架敏感 */
export const BOEING_787_9 = {
  id: 'b787-9',
  name: 'Boeing 787-9',
  category: 'airliner',
  dataSource: '重量、翼展、推力為公開規格；翼面積各來源不一（325~377 m²），採 360.5；氣動導數為推估',
  model: { path: 'assets/models/b787-9.glb', scale: 1, rotationY: 0, offset: [0, 0, 0] },

  mass: { empty: 128850, maxTakeoff: 254000, maxFuel: 101000, defaultFuel: 60000, payload: 30000 },
  geometry: {
    wingArea: 360.5,
    wingSpan: 60.12,
    chord: 6.3,               // 平均氣動弦長
    length: 62.8,
    sweep: deg(32),
    oswald: 0.83,             // Oswald 效率，k = 1/(π·e·AR)
    gyration: [7.8, 12.2, 14.3], // 迴轉半徑 kx, ky, kz：I = m·k²
  },

  aero: {
    cl0: 0.22, clAlpha: 5.5,
    alphaStall: deg(14), alphaStallNeg: deg(-10),
    stallSharpness: 32,       // 越大失速越突然
    cnPostStall: 0.95,        // 失速後平板法向力係數（可另以 cdPostStall 指定阻力）
    wingDrop: deg(1.0),       // 左右翼臨界攻角差，造成失速時掉翼
    cd0: 0.0145,
    wave: { mStart: 0.82, mPeak: 1.08, peak: 0.055, decay: 0.6 },
    cyBeta: -0.8, clBeta: -0.13, cnBeta: 0.14,
    cm0: 0.05, staticMargin: 0.2, acShiftSupersonic: 0.2,
    cmPostStall: 0.45,        // 失速後壓力中心後移，產生低頭力矩
    clp: -0.05, cmq: -22, cnr: -0.22, cnp: -0.03,
    clElevator: 0.35, cyRudder: 0.18,
  },
  // 滿舵時的力矩係數；rate 為每秒可走的行程比例；postStallEff 為失速後殘留效益
  controls: {
    pitch: { cm: 0.65, rate: 1.6, postStallEff: 0.6 },
    roll: { cl: 0.055, rate: 2.0, postStallEff: 0.15 },
    yaw: { cn: 0.05, rate: 1.8, postStallEff: 0.4 },
  },
  devices: {
    flaps: { rate: 0.05, dCl: 0.95, dCd: 0.065, dCm: -0.08, dAlphaStall: deg(-1.5), maxSpeed: 95 },
    gear: { rate: 0.1, dCd: 0.021, maxSpeed: 139 },
    airbrake: { rate: 1.0, dCd: 0.045, dCl: -0.25 },
  },
  propulsion: {
    type: 'TURBOFAN', count: 2,
    thrustDry: 331400,        // 單具海平面靜推力
    idle: 0.05, spoolTime: 3.2, reverse: 0.3,
    tsfc: { base: 0.8e-5, perMach: 0.8e-5 }, // kg/(N·s)
    maxMach: 0.98,
  },
  fcs: {
    alphaMax: deg(11.5), alphaMin: deg(-6),
    nzMax: 2.5, nzMin: -1.0, nzUltimate: 3.75,
    maxPitchRate: deg(8), maxRollRate: deg(15), maxYawRate: deg(6), maxBeta: deg(6),
    bankHold: deg(35),        // 鬆桿時超過此坡度會自動滾回
    turnCompBank: deg(33),    // 此坡度內自動補償升力
    kAlpha: 0.9, kRate: [2.2, 2.2, 1.5], kBeta: 0.7,
  },
  gear: {
    wheels: [
      { name: 'nose', pos: [24.39, 0, 5.35], steer: deg(65), brake: 0, share: 0.056 },
      { name: 'left', pos: [-1.44, -4.9, 5.6], steer: 0, brake: 1, share: 0.472 },
      { name: 'right', pos: [-1.44, 4.9, 5.6], steer: 0, brake: 1, share: 0.472 },
    ],
    travel: 0.35, maxSink: 5.0,
  },
  hull: [[29, 0, 1], [-31, 0, -1.4], [-6, -30, -1.5], [-6, 30, -1.5], [0, 0, 3]],
  limits: { maxMach: 0.90, maxQ: 21500, ceiling: 13100 },
};

/** F-22：向量推力、高推重比、靜不穩定、渦流升力帶來高臨界攻角 */
export const F22_RAPTOR = {
  id: 'f-22',
  name: 'F-22 Raptor',
  category: 'fighter',
  armed: true,
  dataSource: '重量、尺寸、推力、+9/-3G 為公開規格；向量噴嘴 ±20° 為常見引用值；氣動導數為推估',
  model: { path: 'assets/models/f-22.glb', scale: 1, rotationY: 0, offset: [0, 0, 0] },

  mass: { empty: 19700, maxTakeoff: 38000, maxFuel: 8200, defaultFuel: 5500, payload: 1200 },
  geometry: {
    wingArea: 78.04, wingSpan: 13.56, chord: 6.9, length: 18.92,
    sweep: deg(42), oswald: 0.8,
    gyration: [1.9, 4.6, 4.9],
  },
  aero: {
    cl0: 0.03, clAlpha: 3.1,
    alphaStall: deg(33), alphaStallNeg: deg(-24),
    stallSharpness: 14, cnPostStall: 1.0, wingDrop: deg(1.2),
    cd0: 0.0148,
    wave: { mStart: 0.86, mPeak: 1.1, peak: 0.0175, decay: 0.6 },
    cyBeta: -0.95, clBeta: -0.09, cnBeta: 0.16,
    cm0: 0.0, staticMargin: -0.035, acShiftSupersonic: 0.13,
    cmPostStall: 0.32,
    clp: -0.06, cmq: -5.5, cnr: -0.4, cnp: -0.02,
    clElevator: 0.3, cyRudder: 0.2,
  },
  controls: {
    pitch: { cm: 0.3, rate: 5, postStallEff: 0.6 },
    roll: { cl: 0.065, rate: 6, postStallEff: 0.35 },
    yaw: { cn: 0.07, rate: 5, postStallEff: 0.35 },
  },
  devices: {
    flaps: { rate: 0.5, dCl: 0.3, dCd: 0.03, dCm: -0.01, dAlphaStall: deg(-1), maxSpeed: 150 },
    gear: { rate: 0.25, dCd: 0.025, maxSpeed: 130 },
    airbrake: { rate: 2, dCd: 0.07, dCl: -0.05 },
  },
  propulsion: {
    type: 'AFTERBURNING_TURBOFAN', count: 2,
    thrustDry: 116000, thrustWet: 156000,
    idle: 0.04, spoolTime: 0.9, abTime: 0.45, abSpool: 0.62, // FADEC：轉速約六成即可點燃後燃器 [估]
    tsfc: { base: 1.9e-5, perMach: 0.5e-5 }, tsfcWet: { base: 5.0e-5, perMach: 0.3e-5 },
    maxMach: 2.3,
    // 二維噴嘴只有俯仰；上下偏轉分擔平尾負荷後，平尾可改作差動滾轉（tailRoll 為推估值）
    vectoring: { pitch: deg(20), yaw: 0, arm: 6.5, tailRoll: { cl: 0.035, postStallEff: 0.9 } },
  },
  fcs: {
    alphaMax: deg(28), alphaMin: deg(-12),
    nzMax: 9, nzMin: -3, nzUltimate: 13.5,
    // 低動壓拉滿桿：向量噴嘴可維持 60° 攻角的受控飛行（公開資料的常見引用值）
    postStall: { alphaMax: deg(60), fullQ: 9000, maxQ: 15000 },
    maxPitchRate: deg(70), maxRollRate: deg(220), maxYawRate: deg(35), maxBeta: deg(10),
    bankHold: Infinity, turnCompBank: 0,
    kAlpha: 3.0, kRate: [8, 7, 4], kBeta: 1.6,
  },
  gear: {
    wheels: [
      { name: 'nose', pos: [4.55, 0, 2.1], steer: deg(45), brake: 0, share: 0.263 },
      { name: 'left', pos: [-1.62, -1.62, 2.15], steer: 0, brake: 1, share: 0.3685 },
      { name: 'right', pos: [-1.62, 1.62, 2.15], steer: 0, brake: 1, share: 0.3685 },
    ],
    travel: 0.2, maxSink: 7.0,
  },
  hull: [[9.5, 0, 0.3], [-7.6, 0, 0.1], [-3.3, -6.7, 0], [-3.3, 6.7, 0], [0, 0, 0.95]],
  limits: { maxMach: 2.25, maxQ: 102000, ceiling: 19800 },
};

/** 暗星：極低展弦比乘波體，低速升力差，渦輪 + 雙模態超燃衝壓 */
export const SR72_DARKSTAR = {
  id: 'darkstar',
  name: 'SR-72 Darkstar',
  category: 'hypersonic',
  armed: true,
  dataSource: '電影虛構機型，無官方數據；全部依「Mach 10、乘波體、渦輪基組合循環」反推',
  model: { path: 'assets/models/darkstar.glb', scale: 1, rotationY: 0, offset: [0, 0, 0] },

  mass: { empty: 25000, maxTakeoff: 62000, maxFuel: 34000, defaultFuel: 34000, payload: 500 },
  geometry: {
    wingArea: 145, wingSpan: 14.5, chord: 13, length: 30,
    sweep: deg(75), oswald: 0.75,
    gyration: [2.3, 7.4, 7.6],
  },
  aero: {
    cl0: 0.0, clAlpha: 1.7,
    alphaStall: deg(24), alphaStallNeg: deg(-18),
    stallSharpness: 22, cnPostStall: 0.5, cdPostStall: 1.0, wingDrop: deg(1.5),
    newtonian: 1.6,           // 高超音速下表面撞擊升力（牛頓理論 Cn = K·sin²α）
    cd0: 0.0085,
    wave: { mStart: 0.88, mPeak: 1.1, peak: 0.013, decay: 1.1 },
    cyBeta: -0.6, clBeta: -0.07, cnBeta: 0.12,
    cm0: 0.0, staticMargin: 0.02, acShiftSupersonic: 0.04,
    cmPostStall: 0.25,
    clp: -0.08, cmq: -2.5, cnr: -0.35, cnp: -0.01,
    clElevator: 0.15, cyRudder: 0.12,
  },
  controls: {
    pitch: { cm: 0.085, rate: 3, postStallEff: 0.5 },
    roll: { cl: 0.035, rate: 3.5, postStallEff: 0.3 },
    yaw: { cn: 0.035, rate: 3, postStallEff: 0.3 },
  },
  devices: {
    flaps: { rate: 0.2, dCl: 0, dCd: 0, dCm: 0, dAlphaStall: 0, maxSpeed: 200 }, // 乘波體沒有襟翼
    gear: { rate: 0.2, dCd: 0.014, maxSpeed: 165 },
    airbrake: { rate: 1, dCd: 0.025, dCl: 0 },
  },
  propulsion: {
    type: 'TURBINE_SCRAMJET', count: 2,
    thrustDry: 125000, thrustWet: 245000,
    idle: 0.04, spoolTime: 1.3, abTime: 0.6, abSpool: 0.62,
    tsfc: { base: 2.2e-5, perMach: 0.4e-5 }, tsfcWet: { base: 4.4e-5, perMach: 0.1e-5 },
    maxMach: 3.6,             // 渦輪在此馬赫數完全關閉
    scramjet: {
      minMach: 3.0,           // 點火門檻
      sustainMach: 2.8,       // 低於此值熄火（遲滯，避免在門檻反覆點熄）
      minAltitude: 18000,
      minQ: 8000, maxQ: 130000,   // 可燃動壓走廊 (Pa)
      maxAlpha: deg(15), maxBeta: deg(6),
      igniteTime: 1.8,
      captureArea: 12.5,      // 進氣捕獲面積總和 m²
      fuelAirRatio: 0.029,    // 氫氣化學計量比
      captureTable: [[2.8, 0.42], [4, 0.6], [6, 0.88], [7, 1], [12, 1]],
      ispTable: [[2.8, 2900], [5, 3100], [7, 2700], [9, 2150], [10, 1800], [10.3, 700], [10.6, 0]],
      maxThrust: 620000,
    },
  },
  rcs: { moment: [60000, 220000, 220000], maxQ: 4000 }, // 近太空稀薄大氣的反作用噴嘴
  fcs: {
    alphaMax: deg(16), alphaMin: deg(-6),
    nzMax: 4, nzMin: -1.5, nzUltimate: 6,
    maxPitchRate: deg(12), maxRollRate: deg(60), maxYawRate: deg(8), maxBeta: deg(4),
    bankHold: Infinity, turnCompBank: deg(33),
    kAlpha: 1.4, kRate: [4, 3.5, 2.5], kBeta: 0.9,
  },
  gear: {
    wheels: [
      { name: 'nose', pos: [9.5, 0, 2.5], steer: deg(35), brake: 0, share: 0.14 },
      { name: 'left', pos: [-1.6, -1.9, 2.6], steer: 0, brake: 1, share: 0.43 },
      { name: 'right', pos: [-1.6, 1.9, 2.6], steer: 0, brake: 1, share: 0.43 },
    ],
    travel: 0.25, maxSink: 4.5,
  },
  hull: [[17, 0, 0.3], [-12.5, 0, 0], [-9, -7.2, 0], [-9, 7.2, 0], [0, 0, 1.1]],
  limits: { maxMach: 10.3, maxQ: 110000, ceiling: 40000 },
};

/** F/A-37：前掠翼（翼根先失速、副翼高攻角仍有效）、脈衝爆震引擎、15G */
export const FA37_TALON = {
  id: 'fa-37',
  name: 'F/A-37 Talon',
  category: 'fighter',
  armed: true,
  dataSource: '電影虛構機型，無官方數據；翼展依三視圖與機長的比例推得，極速依設定約 Mach 3.5',
  model: { path: 'assets/models/fa-37.glb', scale: 1, rotationY: 0, offset: [0, 0, 0] },

  mass: { empty: 14800, maxTakeoff: 32000, maxFuel: 8500, defaultFuel: 5500, payload: 1000 },
  geometry: {
    wingArea: 72, wingSpan: 16.8, chord: 6.2, length: 18,
    sweep: deg(-30), oswald: 0.86,
    gyration: [1.95, 4.2, 4.6],
    // 可變前掠翼：主翼繞翼根向前旋轉收起，原本的後緣變成三角翼前緣（外形依三視圖，氣動數值為推估）
    swing: {
      angle: deg(76), rate: 0.55, stowMach: 0.95, spreadMach: 0.85, minSpeed: 150, maxSpreadQ: 62000,
      wingArea: 63, wingSpan: 9.6, sweep: deg(62), clAlpha: 2.7, cd0: 0.0112, wavePeak: 0.0075,
      dMargin: 0.03, rollEff: 1.25, gyration: [1.45, 4.35, 4.55],
    },
  },
  aero: {
    cl0: 0.03, clAlpha: 3.6,
    alphaStall: deg(36), alphaStallNeg: deg(-26),
    stallSharpness: 12, cnPostStall: 1.1, wingDrop: deg(0.5),
    cd0: 0.0145,
    wave: { mStart: 0.88, mPeak: 1.1, peak: 0.018, decay: 0.95 },
    cyBeta: -0.85, clBeta: -0.05, cnBeta: 0.13,
    cm0: 0.0, staticMargin: -0.07, acShiftSupersonic: 0.13,
    cmPostStall: 0.28,
    clp: -0.05, cmq: -5, cnr: -0.38, cnp: -0.01,
    clElevator: 0.3, cyRudder: 0.18,
  },
  controls: {
    pitch: { cm: 0.42, rate: 7, postStallEff: 0.75 },
    roll: { cl: 0.085, rate: 8, postStallEff: 0.75 },
    yaw: { cn: 0.08, rate: 7, postStallEff: 0.5 },
  },
  devices: {
    flaps: { rate: 0.5, dCl: 0.3, dCd: 0.03, dCm: -0.01, dAlphaStall: deg(-1), maxSpeed: 150 },
    gear: { rate: 0.25, dCd: 0.025, maxSpeed: 130 },
    airbrake: { rate: 2, dCd: 0.08, dCl: -0.05 },
  },
  propulsion: {
    type: 'PULSE_DETONATION', count: 2,
    thrustDry: 120000, thrustWet: 195000,   // Wet = 全頻爆震
    idle: 0.05, spoolTime: 0.45, abTime: 0.25, abSpool: 0.6,
    tsfc: { base: 1.7e-5, perMach: 0.3e-5 }, tsfcWet: { base: 3.2e-5, perMach: 0.3e-5 },
    maxMach: 4.0,
    pulse: { minHz: 12, maxHz: 45, ripple: 0.12 }, // 頻率須低於物理步頻的一半（60 Hz）
    vectoring: { pitch: deg(20), yaw: deg(15), arm: 6.0 },
  },
  fcs: {
    alphaMax: deg(32), alphaMin: deg(-15),
    nzMax: 15, nzMin: -7, nzUltimate: 22.5,
    maxPitchRate: deg(80), maxRollRate: deg(300), maxYawRate: deg(50), maxBeta: deg(14),
    bankHold: Infinity, turnCompBank: 0,
    kAlpha: 3.8, kRate: [10, 9, 6], kBeta: 2.2,
  },
  gear: {
    wheels: [
      { name: 'nose', pos: [8.1, 0, 2.0], steer: deg(45), brake: 0, share: 0.156 },
      { name: 'left', pos: [-1.5, -1.75, 2.05], steer: 0, brake: 1, share: 0.422 },
      { name: 'right', pos: [-1.5, 1.75, 2.05], steer: 0, brake: 1, share: 0.422 },
    ],
    travel: 0.2, maxSink: 7.5,
  },
  hull: [[11, 0, 1.05], [-6, 0, 0.3], [1.3, -8.2, 0.65], [1.3, 8.2, 0.65], [0, 0, 0.72]],
  limits: { maxMach: 3.6, maxQ: 125000, ceiling: 25000 },
};

/** A350-1000 氣動基底：空山金與空山銀共用，只有塗裝不同 */
const A350_1000 = {
  category: 'airliner',
  dataSource: '尺寸、翼面積 464.3 m²、最大起飛重量 322 t、Trent XWB-97 每具 431.5 kN 為公開規格；迴轉半徑與氣動導數為推估',
  model: { path: 'assets/models/a350-1000.glb', scale: 1, rotationY: 0, offset: [0, 0, 0] },

  mass: { empty: 155000, maxTakeoff: 322000, maxFuel: 125000, defaultFuel: 70000, payload: 38000 },
  geometry: {
    wingArea: 464.3, wingSpan: 64.75, chord: 8.4, length: 73.79,
    sweep: deg(31.9), oswald: 0.87,       // 上翹翼端帆的減阻效果計入 Oswald 效率
    gyration: [8.4, 14.6, 16.6],
  },
  aero: {
    cl0: 0.22, clAlpha: 5.4,
    alphaStall: deg(14), alphaStallNeg: deg(-10),
    stallSharpness: 32, cnPostStall: 0.95, wingDrop: deg(0.9),
    cd0: 0.0132,
    wave: { mStart: 0.84, mPeak: 1.08, peak: 0.055, decay: 0.6 },
    cyBeta: -0.8, clBeta: -0.12, cnBeta: 0.15,
    cm0: 0.05, staticMargin: 0.2, acShiftSupersonic: 0.2,
    cmPostStall: 0.45,
    clp: -0.05, cmq: -24, cnr: -0.23, cnp: -0.03,
    clElevator: 0.35, cyRudder: 0.18,
  },
  controls: {
    pitch: { cm: 0.66, rate: 1.4, postStallEff: 0.6 },
    roll: { cl: 0.052, rate: 1.8, postStallEff: 0.15 },
    yaw: { cn: 0.05, rate: 1.6, postStallEff: 0.4 },
  },
  devices: {
    flaps: { rate: 0.045, dCl: 1.0, dCd: 0.062, dCm: -0.08, dAlphaStall: deg(-1.5), maxSpeed: 95 },
    gear: { rate: 0.09, dCd: 0.021, maxSpeed: 129 },
    airbrake: { rate: 1.0, dCd: 0.045, dCl: -0.25 },
  },
  propulsion: {
    type: 'TURBOFAN', count: 2,
    thrustDry: 431500,
    idle: 0.05, spoolTime: 3.6, reverse: 0.3,
    tsfc: { base: 0.75e-5, perMach: 0.78e-5 },
    maxMach: 0.98,
  },
  fcs: {
    alphaMax: deg(11.5), alphaMin: deg(-6),
    nzMax: 2.5, nzMin: -1.0, nzUltimate: 3.75,
    maxPitchRate: deg(7), maxRollRate: deg(15), maxYawRate: deg(5), maxBeta: deg(6),
    bankHold: deg(33), turnCompBank: deg(33), // 空中巴士正常法則：33° 內自動配平，放桿回到 33°
    kAlpha: 0.85, kRate: [2.0, 2.0, 1.4], kBeta: 0.65,
  },
  gear: {
    wheels: [
      { name: 'nose', pos: [30.1, 0, 5.15], steer: deg(72), brake: 0, share: 0.073 },
      { name: 'left', pos: [-2.38, -5.365, 5.35], steer: 0, brake: 1, share: 0.4635 },
      { name: 'right', pos: [-2.38, 5.365, 5.35], steer: 0, brake: 1, share: 0.4635 },
    ],
    travel: 0.4, maxSink: 5.0,
  },
  hull: [[34, 0, 1], [-37, 0, -1.6], [-9, -32, -1.8], [-9, 32, -1.8], [0, 0, 3.2]],
  limits: { maxMach: 0.89, maxQ: 21700, ceiling: 12630 },
};

/** 星宇航空 A350-1000 空山金：金屬香檳金上半部、曜石灰機腹 */
export const A350_1000_GOLD = { ...A350_1000, id: 'a350-1000-gold', name: 'STARLUX A350-1000 空山金', livery: 'gold' };

/** 星宇航空 A350-1000 空山銀：亮銀金屬漆面、深灰機腹 */
export const A350_1000_SILVER = { ...A350_1000, id: 'a350-1000-silver', name: 'STARLUX A350-1000 空山銀', livery: 'silver' };

/** F-16C：單發輕型、翼身融合、靜不穩定配線傳飛控，滾轉率為現役戰機頂尖 */
export const F16C_FALCON = {
  id: 'f-16c',
  name: 'F-16C Fighting Falcon',
  category: 'fighter',
  armed: true,
  dataSource: '尺寸、重量、F110-GE-129 推力與 +9G 為公開規格；迴轉半徑由 NASA TP-1538 的慣性矩換算；其餘氣動導數為推估',
  model: { path: 'assets/models/f-16c.glb', scale: 1, rotationY: 0, offset: [0, 0, 0] },

  mass: { empty: 8936, maxTakeoff: 19187, maxFuel: 3228, defaultFuel: 2700, payload: 300 },
  geometry: {
    wingArea: 27.87, wingSpan: 9.45, chord: 3.45, length: 15.03,
    sweep: deg(40), oswald: 0.84,
    gyration: [1.18, 2.85, 3.03],
  },
  aero: {
    cl0: 0.03, clAlpha: 3.7,
    alphaStall: deg(31), alphaStallNeg: deg(-22),
    stallSharpness: 15, cnPostStall: 1.0, wingDrop: deg(1.2),
    cd0: 0.0178,
    wave: { mStart: 0.86, mPeak: 1.1, peak: 0.0215, decay: 0.55 },
    cyBeta: -1.0, clBeta: -0.09, cnBeta: 0.2,
    cm0: 0.0, staticMargin: -0.05, acShiftSupersonic: 0.17, // 次音速靜不穩定
    cmPostStall: 0.32,
    clp: -0.09, cmq: -5, cnr: -0.42, cnp: -0.02,
    clElevator: 0.3, cyRudder: 0.18,
  },
  controls: {
    pitch: { cm: 0.42, rate: 6, postStallEff: 0.55 },
    roll: { cl: 0.092, rate: 7, postStallEff: 0.3 },
    yaw: { cn: 0.07, rate: 5, postStallEff: 0.3 },
  },
  devices: {
    flaps: { rate: 0.5, dCl: 0.35, dCd: 0.035, dCm: -0.01, dAlphaStall: deg(-1), maxSpeed: 150 },
    gear: { rate: 0.25, dCd: 0.03, maxSpeed: 154 },
    airbrake: { rate: 2, dCd: 0.075, dCl: -0.03 },
  },
  propulsion: {
    type: 'AFTERBURNING_TURBOFAN', count: 1,
    thrustDry: 76300, thrustWet: 131200,
    idle: 0.04, spoolTime: 0.9, abTime: 0.6, abSpool: 0.62,
    tsfc: { base: 1.8e-5, perMach: 0.6e-5 }, tsfcWet: { base: 5.2e-5, perMach: 0.3e-5 },
    maxMach: 2.1,             // 固定幾何進氣道
  },
  fcs: {
    alphaMax: deg(25), alphaMin: deg(-10),
    nzMax: 9, nzMin: -3, nzUltimate: 13.5,
    maxPitchRate: deg(65), maxRollRate: deg(300), maxYawRate: deg(30), maxBeta: deg(8),
    bankHold: Infinity, turnCompBank: 0,
    kAlpha: 3.6, kRate: [10, 9, 5], kBeta: 1.8,
  },
  gear: {
    wheels: [
      { name: 'nose', pos: [3.55, 0, 1.9], steer: deg(32), brake: 0, share: 0.106 },
      { name: 'left', pos: [-0.42, -1.18, 1.95], steer: 0, brake: 1, share: 0.447 },
      { name: 'right', pos: [-0.42, 1.18, 1.95], steer: 0, brake: 1, share: 0.447 },
    ],
    travel: 0.2, maxSink: 6.0,
  },
  hull: [[8.3, 0, 0.2], [-5.6, 0, 0.35], [-1.6, -4.7, 0], [-1.6, 4.7, 0], [0.8, 0, 1.1]],
  limits: { maxMach: 2.05, maxQ: 102000, ceiling: 15240 },
};

/** F/A-18E：大邊條翼、低速高攻角操控、艦載強化起落架；中線掛一具副油箱 */
export const FA18E_SUPER_HORNET = {
  id: 'fa-18e',
  name: 'F/A-18E Super Hornet',
  category: 'fighter',
  armed: true,
  dataSource: '尺寸、重量、F414-GE-400 推力與 +7.5G 為公開規格；含中線副油箱的重量與阻力；氣動導數為推估',
  model: { path: 'assets/models/fa-18e.glb', scale: 1, rotationY: 0, offset: [0, 0, 0] },

  mass: { empty: 14552, maxTakeoff: 29937, maxFuel: 8020, defaultFuel: 5600, payload: 350 },
  geometry: {
    wingArea: 46.45, wingSpan: 13.62, chord: 4.1, length: 18.31,
    sweep: deg(29), oswald: 0.82,
    gyration: [1.65, 4.0, 4.25],
  },
  aero: {
    cl0: 0.04, clAlpha: 3.8,
    alphaStall: deg(38), alphaStallNeg: deg(-26),   // 邊條翼渦流延後失速
    stallSharpness: 11, cnPostStall: 1.15, wingDrop: deg(0.5),
    cd0: 0.0195,
    wave: { mStart: 0.86, mPeak: 1.1, peak: 0.029, decay: 0.3 },
    cyBeta: -0.95, clBeta: -0.08, cnBeta: 0.15,
    cm0: 0.0, staticMargin: -0.02, acShiftSupersonic: 0.16,
    cmPostStall: 0.26,
    clp: -0.075, cmq: -6, cnr: -0.42, cnp: -0.02,
    clElevator: 0.32, cyRudder: 0.2,
  },
  controls: {
    pitch: { cm: 0.45, rate: 5.5, postStallEff: 0.8 },
    roll: { cl: 0.075, rate: 6, postStallEff: 0.6 },
    yaw: { cn: 0.085, rate: 5.5, postStallEff: 0.6 },
  },
  devices: {
    flaps: { rate: 0.45, dCl: 0.55, dCd: 0.05, dCm: -0.02, dAlphaStall: deg(-1), maxSpeed: 129 },
    gear: { rate: 0.22, dCd: 0.03, maxSpeed: 129 },
    airbrake: { rate: 2, dCd: 0.07, dCl: -0.04 },
  },
  propulsion: {
    type: 'AFTERBURNING_TURBOFAN', count: 2,
    thrustDry: 62300, thrustWet: 97900,
    idle: 0.04, spoolTime: 0.8, abTime: 0.5, abSpool: 0.62,
    tsfc: { base: 2.0e-5, perMach: 0.5e-5 }, tsfcWet: { base: 5.1e-5, perMach: 0.3e-5 },
    maxMach: 1.78,
  },
  fcs: {
    alphaMax: deg(35), alphaMin: deg(-14),
    nzMax: 7.5, nzMin: -3, nzUltimate: 11.25,
    postStall: { alphaMax: deg(48), fullQ: 5500, maxQ: 10000 }, // 邊條渦流 + 大平尾，低速拉滿桿仍可控
    maxPitchRate: deg(60), maxRollRate: deg(225), maxYawRate: deg(35), maxBeta: deg(12),
    bankHold: Infinity, turnCompBank: 0,
    kAlpha: 3.2, kRate: [8.5, 8, 5], kBeta: 1.8,
  },
  gear: {
    wheels: [
      { name: 'nose', pos: [4.4, 0, 2.15], steer: deg(75), brake: 0, share: 0.188 },
      { name: 'left', pos: [-1.02, -1.56, 2.2], steer: 0, brake: 1, share: 0.406 },
      { name: 'right', pos: [-1.02, 1.56, 2.2], steer: 0, brake: 1, share: 0.406 },
    ],
    travel: 0.4, maxSink: 10.0, // 艦載機起落架：可承受無平飄觸地
  },
  hull: [[10, 0, 0.2], [-7, 0, 0.2], [-2.8, -6.7, 0], [-2.8, 6.7, 0], [0, 0, 1.55]],
  limits: { maxMach: 1.7, maxQ: 90000, ceiling: 15240 },
};

/** F-15EX：雙發重型，推重比大於 1，大翼面積低翼負荷 */
export const F15EX_EAGLE = {
  id: 'f-15ex',
  name: 'F-15EX Eagle II',
  category: 'fighter',
  armed: true,
  dataSource: '尺寸、最大起飛重量、F110-GE-129 推力、Mach 2.5 與 +9G 為公開規格；迴轉半徑由 F-15 公開慣性矩換算；氣動導數為推估',
  model: { path: 'assets/models/f-15ex.glb', scale: 1, rotationY: 0, offset: [0, 0, 0] },

  mass: { empty: 14515, maxTakeoff: 36740, maxFuel: 6100, defaultFuel: 5200, payload: 450 },
  geometry: {
    wingArea: 56.5, wingSpan: 13.05, chord: 4.86, length: 19.43,
    sweep: deg(45), oswald: 0.82,
    gyration: [1.45, 3.7, 3.95],
  },
  aero: {
    cl0: 0.02, clAlpha: 3.5,
    alphaStall: deg(32), alphaStallNeg: deg(-22),
    stallSharpness: 12, cnPostStall: 1.0, wingDrop: deg(1.0),
    cd0: 0.0185,
    wave: { mStart: 0.86, mPeak: 1.1, peak: 0.0225, decay: 0.5 },
    cyBeta: -1.0, clBeta: -0.09, cnBeta: 0.18,
    cm0: 0.0, staticMargin: 0.01, acShiftSupersonic: 0.16,
    cmPostStall: 0.3,
    clp: -0.075, cmq: -6, cnr: -0.45, cnp: -0.02,
    clElevator: 0.3, cyRudder: 0.2,
  },
  controls: {
    pitch: { cm: 0.42, rate: 5, postStallEff: 0.6 },
    roll: { cl: 0.075, rate: 5.5, postStallEff: 0.35 },
    yaw: { cn: 0.08, rate: 5, postStallEff: 0.4 },
  },
  devices: {
    flaps: { rate: 0.4, dCl: 0.35, dCd: 0.035, dCm: -0.01, dAlphaStall: deg(-1), maxSpeed: 129 },
    gear: { rate: 0.22, dCd: 0.028, maxSpeed: 154 },
    airbrake: { rate: 1.6, dCd: 0.09, dCl: -0.03 }, // 機背大型減速板
  },
  propulsion: {
    type: 'AFTERBURNING_TURBOFAN', count: 2,
    thrustDry: 76300, thrustWet: 131200,
    idle: 0.04, spoolTime: 0.9, abTime: 0.6, abSpool: 0.62,
    tsfc: { base: 1.8e-5, perMach: 0.6e-5 }, tsfcWet: { base: 5.2e-5, perMach: 0.3e-5 },
    maxMach: 2.65,            // 可變斜板進氣道
  },
  fcs: {
    alphaMax: deg(28), alphaMin: deg(-10),
    nzMax: 9, nzMin: -3, nzUltimate: 13.5,
    maxPitchRate: deg(55), maxRollRate: deg(220), maxYawRate: deg(30), maxBeta: deg(10),
    bankHold: Infinity, turnCompBank: 0,
    kAlpha: 3.0, kRate: [8, 7, 4.5], kBeta: 1.6,
  },
  gear: {
    wheels: [
      { name: 'nose', pos: [4.47, 0, 2.12], steer: deg(45), brake: 0, share: 0.16 },
      { name: 'left', pos: [-0.85, -1.38, 2.15], steer: 0, brake: 1, share: 0.42 },
      { name: 'right', pos: [-0.85, 1.38, 2.15], steer: 0, brake: 1, share: 0.42 },
    ],
    travel: 0.22, maxSink: 6.0,
  },
  hull: [[10.6, 0, 0.3], [-8, 0, 0.1], [-3.1, -6.4, -0.35], [-3.1, 6.4, -0.35], [0, 0, 0.95]],
  limits: { maxMach: 2.55, maxQ: 102000, ceiling: 18290 },
};

/** F-35A：單發大推力匿蹤戰機，50° 攻角限制器，機體粗短、跨音速阻力大 */
export const F35A_LIGHTNING = {
  id: 'f-35a',
  name: 'F-35A Lightning II',
  category: 'fighter',
  armed: true,
  dataSource: '尺寸、翼面積、重量、F135-PW-100 推力、Mach 1.6、+9G 與 50° 攻角為公開規格；氣動導數為推估',
  model: { path: 'assets/models/f-35a.glb', scale: 1, rotationY: 0, offset: [0, 0, 0] },

  mass: { empty: 13290, maxTakeoff: 31750, maxFuel: 8278, defaultFuel: 5200, payload: 250 },
  geometry: {
    wingArea: 42.74, wingSpan: 10.67, chord: 4.9, length: 15.67,
    sweep: deg(35), oswald: 0.82,
    gyration: [1.5, 3.25, 3.5],
  },
  aero: {
    cl0: 0.03, clAlpha: 3.6,
    alphaStall: deg(36), alphaStallNeg: deg(-24),
    stallSharpness: 11, cnPostStall: 1.1, wingDrop: deg(0.6),
    cd0: 0.0172,
    wave: { mStart: 0.86, mPeak: 1.1, peak: 0.033, decay: 0.25 },
    cyBeta: -0.95, clBeta: -0.08, cnBeta: 0.16,
    cm0: 0.0, staticMargin: -0.03, acShiftSupersonic: 0.15,
    cmPostStall: 0.27,
    clp: -0.07, cmq: -5.5, cnr: -0.42, cnp: -0.02,
    clElevator: 0.3, cyRudder: 0.2,
  },
  controls: {
    pitch: { cm: 0.44, rate: 6, postStallEff: 0.8 },
    roll: { cl: 0.07, rate: 6, postStallEff: 0.55 },
    yaw: { cn: 0.08, rate: 5.5, postStallEff: 0.55 },
  },
  devices: {
    flaps: { rate: 0.45, dCl: 0.4, dCd: 0.04, dCm: -0.01, dAlphaStall: deg(-1), maxSpeed: 150 },
    gear: { rate: 0.22, dCd: 0.027, maxSpeed: 150 },
    airbrake: { rate: 2, dCd: 0.06, dCl: -0.05 }, // 沒有獨立減速板，由舵面對張產生阻力
  },
  propulsion: {
    type: 'AFTERBURNING_TURBOFAN', count: 1,
    thrustDry: 125000, thrustWet: 191000,
    idle: 0.04, spoolTime: 1.0, abTime: 0.55, abSpool: 0.62,
    tsfc: { base: 1.9e-5, perMach: 0.6e-5 }, tsfcWet: { base: 5.1e-5, perMach: 0.3e-5 },
    maxMach: 1.74,            // DSI 固定進氣道
  },
  fcs: {
    alphaMax: deg(33), alphaMin: deg(-12),
    nzMax: 9, nzMin: -3, nzUltimate: 13.5,
    postStall: { alphaMax: deg(50), fullQ: 5500, maxQ: 10000 },
    maxPitchRate: deg(60), maxRollRate: deg(220), maxYawRate: deg(35), maxBeta: deg(10),
    bankHold: Infinity, turnCompBank: 0,
    kAlpha: 3.2, kRate: [8.5, 8, 5], kBeta: 1.8,
  },
  gear: {
    wheels: [
      { name: 'nose', pos: [4.55, 0, 1.95], steer: deg(50), brake: 0, share: 0.209 },
      { name: 'left', pos: [-1.2, -2.17, 2.0], steer: 0, brake: 1, share: 0.3955 },
      { name: 'right', pos: [-1.2, 2.17, 2.0], steer: 0, brake: 1, share: 0.3955 },
    ],
    travel: 0.24, maxSink: 6.5,
  },
  hull: [[8.8, 0, 0.3], [-5.4, 0, 0.2], [-1.9, -5.3, 0], [-1.9, 5.3, 0], [0.5, 0, 1.15]],
  limits: { maxMach: 1.65, maxQ: 92000, ceiling: 15240 },
};

/* ───────── 歐洲三角翼戰機 ───────── */

/** 陣風 C：緊耦合鴨翼。鴨翼渦流緊貼主翼上方，低速高攻角的升力與可控性最好 */
export const RAFALE = {
  id: 'rafale',
  name: 'Dassault Rafale C 陣風',
  category: 'fighter',
  armed: true,
  dataSource: '翼面積、長度、空重、M88 推力與 +9/-3.2G 為公開規格；軸距與輪距未找到公開數字，為推估；氣動導數為推估',
  model: { path: 'assets/models/rafale.glb', scale: 1, rotationY: 0, offset: [0, 0, 0] },

  mass: { empty: 9850, maxTakeoff: 24500, maxFuel: 4700, defaultFuel: 3400, payload: 300 },
  geometry: {
    wingArea: 45.7, wingSpan: 10.9, chord: 5.0, length: 15.27,
    sweep: deg(48), oswald: 0.8,
    gyration: [1.35, 2.95, 3.2],
  },
  aero: {
    cl0: 0.02, clAlpha: 3.1,
    alphaStall: deg(36), alphaStallNeg: deg(-22),
    stallSharpness: 11, cnPostStall: 1.1, wingDrop: deg(0.6),
    vortex: { start: deg(10), full: deg(28), dCl: 0.34 },
    cd0: 0.0172,
    wave: { mStart: 0.88, mPeak: 1.1, peak: 0.0215, decay: 0.5 },
    cyBeta: -0.9, clBeta: -0.09, cnBeta: 0.17,
    cm0: 0.0, staticMargin: -0.06, acShiftSupersonic: 0.16,
    cmPostStall: 0.24,
    clp: -0.085, cmq: -5, cnr: -0.4, cnp: -0.02,
    clElevator: 0.25, cyRudder: 0.18,
  },
  controls: {
    pitch: { cm: 0.42, rate: 6, postStallEff: 0.8 },
    roll: { cl: 0.08, rate: 6.5, postStallEff: 0.45 },
    yaw: { cn: 0.07, rate: 5, postStallEff: 0.4 },
  },
  devices: {
    flaps: { rate: 0.5, dCl: 0.28, dCd: 0.03, dCm: -0.01, dAlphaStall: deg(-1), maxSpeed: 140 },
    gear: { rate: 0.24, dCd: 0.03, maxSpeed: 140 },
    airbrake: { rate: 2.2, dCd: 0.055, dCl: -0.02 },     // 沒有獨立減速板，鴨翼與升降副翼反向偏轉
  },
  propulsion: {
    type: 'AFTERBURNING_TURBOFAN', count: 2,
    thrustDry: 50000, thrustWet: 75000,
    idle: 0.04, spoolTime: 0.7, abTime: 0.5, abSpool: 0.62,
    tsfc: { base: 2.0e-5, perMach: 0.6e-5 }, tsfcWet: { base: 4.7e-5, perMach: 0.3e-5 },
    maxMach: 1.9,
  },
  fcs: {
    alphaMax: deg(29), alphaMin: deg(-10),
    nzMax: 9, nzMin: -3.2, nzUltimate: 13.5,
    maxPitchRate: deg(60), maxRollRate: deg(270), maxYawRate: deg(30), maxBeta: deg(8),
    bankHold: Infinity, turnCompBank: 0,
    kAlpha: 3.5, kRate: [9, 8.5, 5], kBeta: 1.8,
  },
  gear: {
    wheels: [
      { name: 'nose', pos: [4.5, 0, 2.05], steer: deg(45), brake: 0, share: 0.151 },
      { name: 'left', pos: [-0.8, -1.4, 2.05], steer: 0, brake: 1, share: 0.4245 },
      { name: 'right', pos: [-0.8, 1.4, 2.05], steer: 0, brake: 1, share: 0.4245 },
    ],
    travel: 0.22, maxSink: 6.5,
  },
  hull: [[7.9, 0, 0.2], [-6.6, 0, 0.1], [-4.2, -5.3, 0.1], [-4.2, 5.3, 0.1], [0, 0, 1.0]],
  limits: { maxMach: 1.82, maxQ: 102000, ceiling: 15240 },
};

/** 颱風：長耦合鴨翼、大推重比，擅長高空高速與超音速巡航 */
export const TYPHOON = {
  id: 'typhoon',
  name: 'Eurofighter Typhoon 颱風',
  category: 'fighter',
  armed: true,
  dataSource: '尺寸、翼面積、重量、EJ200 推力為公開規格；軸距與輪距未找到公開數字，為推估；氣動導數為推估',
  model: { path: 'assets/models/typhoon.glb', scale: 1, rotationY: 0, offset: [0, 0, 0] },

  mass: { empty: 11000, maxTakeoff: 23500, maxFuel: 4900, defaultFuel: 3600, payload: 300 },
  geometry: {
    wingArea: 51.2, wingSpan: 10.95, chord: 5.6, length: 15.96,
    sweep: deg(53), oswald: 0.79,
    gyration: [1.35, 3.05, 3.3],
  },
  aero: {
    cl0: 0.02, clAlpha: 2.95,
    alphaStall: deg(32), alphaStallNeg: deg(-22),
    stallSharpness: 13, cnPostStall: 1.05, wingDrop: deg(0.9),
    vortex: { start: deg(12), full: deg(27), dCl: 0.18 },
    cd0: 0.0152,
    wave: { mStart: 0.9, mPeak: 1.1, peak: 0.0158, decay: 0.55 },
    cyBeta: -0.95, clBeta: -0.085, cnBeta: 0.19,
    cm0: 0.0, staticMargin: -0.09, acShiftSupersonic: 0.15,
    cmPostStall: 0.28,
    clp: -0.085, cmq: -5.5, cnr: -0.42, cnp: -0.02,
    clElevator: 0.22, cyRudder: 0.18,
  },
  controls: {
    pitch: { cm: 0.45, rate: 6, postStallEff: 0.6 },
    roll: { cl: 0.075, rate: 6, postStallEff: 0.35 },
    yaw: { cn: 0.075, rate: 5, postStallEff: 0.35 },
  },
  devices: {
    flaps: { rate: 0.5, dCl: 0.25, dCd: 0.03, dCm: -0.01, dAlphaStall: deg(-1), maxSpeed: 145 },
    gear: { rate: 0.24, dCd: 0.028, maxSpeed: 150 },
    airbrake: { rate: 1.6, dCd: 0.07, dCl: -0.02 },      // 座艙後方機背減速板
  },
  propulsion: {
    type: 'AFTERBURNING_TURBOFAN', count: 2,
    thrustDry: 60000, thrustWet: 90000,
    idle: 0.04, spoolTime: 0.7, abTime: 0.5, abSpool: 0.62,
    tsfc: { base: 2.1e-5, perMach: 0.55e-5 }, tsfcWet: { base: 4.7e-5, perMach: 0.3e-5 },
    maxMach: 2.15,
  },
  fcs: {
    alphaMax: deg(25), alphaMin: deg(-10),
    nzMax: 9, nzMin: -3, nzUltimate: 13.5,
    maxPitchRate: deg(58), maxRollRate: deg(250), maxYawRate: deg(28), maxBeta: deg(8),
    bankHold: Infinity, turnCompBank: 0,
    kAlpha: 3.4, kRate: [9, 8.5, 5], kBeta: 1.8,
  },
  gear: {
    wheels: [
      { name: 'nose', pos: [3.9, 0, 2.2], steer: deg(43), brake: 0, share: 0.17 },
      { name: 'left', pos: [-0.8, -1.95, 2.2], steer: 0, brake: 1, share: 0.415 },
      { name: 'right', pos: [-0.8, 1.95, 2.2], steer: 0, brake: 1, share: 0.415 },
    ],
    travel: 0.22, maxSink: 6.0,
  },
  hull: [[8.2, 0, 0.1], [-6.6, 0, 0.1], [-4.4, -5.3, 0.1], [-4.4, 5.3, 0.1], [1.5, 0, 1.15]],
  limits: { maxMach: 2.05, maxQ: 102000, ceiling: 16760 },
};

/** 獅鷲 E：單發輕型，全動式大鴨翼，短場起降；著陸後鴨翼大角度下偏兼作減速板 */
export const GRIPEN_E = {
  id: 'gripen-e',
  name: 'Saab JAS 39E Gripen 獅鷲',
  category: 'fighter',
  armed: true,
  dataSource: '長度、翼展、重量、內部燃油與 F414G 推力為公開規格；翼面積、軸距與輪距為推估；氣動導數為推估',
  model: { path: 'assets/models/gripen-e.glb', scale: 1, rotationY: 0, offset: [0, 0, 0] },

  mass: { empty: 8000, maxTakeoff: 16500, maxFuel: 3400, defaultFuel: 2500, payload: 250 },
  geometry: {
    wingArea: 31, wingSpan: 8.6, chord: 4.3, length: 15.2,
    sweep: deg(50), oswald: 0.81,
    gyration: [1.1, 2.8, 2.95],
  },
  aero: {
    cl0: 0.02, clAlpha: 3.1,
    alphaStall: deg(33), alphaStallNeg: deg(-22),
    stallSharpness: 13, cnPostStall: 1.05, wingDrop: deg(0.9),
    vortex: { start: deg(10), full: deg(26), dCl: 0.28 },
    cd0: 0.0172,
    wave: { mStart: 0.88, mPeak: 1.1, peak: 0.0215, decay: 0.52 },
    cyBeta: -0.95, clBeta: -0.085, cnBeta: 0.19,
    cm0: 0.0, staticMargin: -0.05, acShiftSupersonic: 0.16,
    cmPostStall: 0.28,
    clp: -0.085, cmq: -5, cnr: -0.42, cnp: -0.02,
    clElevator: 0.25, cyRudder: 0.18,
  },
  controls: {
    pitch: { cm: 0.44, rate: 6.5, postStallEff: 0.65 },
    roll: { cl: 0.085, rate: 6.8, postStallEff: 0.35 },
    yaw: { cn: 0.07, rate: 5, postStallEff: 0.35 },
  },
  devices: {
    flaps: { rate: 0.5, dCl: 0.32, dCd: 0.034, dCm: -0.01, dAlphaStall: deg(-1), maxSpeed: 145 },
    gear: { rate: 0.26, dCd: 0.03, maxSpeed: 145 },
    airbrake: { rate: 2, dCd: 0.075, dCl: -0.05 },       // 後機身兩側減速板與下偏鴨翼
  },
  propulsion: {
    type: 'AFTERBURNING_TURBOFAN', count: 1,
    thrustDry: 62000, thrustWet: 98000,
    idle: 0.04, spoolTime: 0.75, abTime: 0.5, abSpool: 0.62,
    tsfc: { base: 1.9e-5, perMach: 0.6e-5 }, tsfcWet: { base: 4.9e-5, perMach: 0.3e-5 },
    maxMach: 2.1,
  },
  fcs: {
    alphaMax: deg(26), alphaMin: deg(-10),
    nzMax: 9, nzMin: -3, nzUltimate: 13.5,
    maxPitchRate: deg(62), maxRollRate: deg(280), maxYawRate: deg(30), maxBeta: deg(8),
    bankHold: Infinity, turnCompBank: 0,
    kAlpha: 3.6, kRate: [10, 9, 5], kBeta: 1.8,
  },
  gear: {
    wheels: [
      { name: 'nose', pos: [4.4, 0, 1.95], steer: deg(45), brake: 0, share: 0.137 },
      { name: 'left', pos: [-0.7, -1.55, 1.95], steer: 0, brake: 1, share: 0.4315 },
      { name: 'right', pos: [-0.7, 1.55, 1.95], steer: 0, brake: 1, share: 0.4315 },
    ],
    travel: 0.22, maxSink: 6.5,
  },
  hull: [[7.9, 0, 0.2], [-6.4, 0, 0.2], [-3.9, -4.2, 0.1], [-3.9, 4.2, 0.1], [0, 0, 0.95]],
  limits: { maxMach: 2.02, maxQ: 102000, ceiling: 16000 },
};

/* ───────── 重型運輸機 ───────── */

/**
 * 運輸機沿用民航機的飛控與警告邏輯（category 'airliner'），另有 cargo 區塊：
 *   maxPayload 最大載重；loads 起飛前可選的重量（kg）；loadX 滿艙時貨物重心（向前為正，m）
 *   pallets 棧板數；railFront、sill 為貨艙前端與艙口的機體 x；floor 為貨艙地板的機體 z（向下為正）
 */

/** C-5M：最大起飛重量 381 t 的巨型機，轉動慣性極大，操作要提早 */
export const C5M_GALAXY = {
  id: 'c-5m',
  name: 'Lockheed C-5M Super Galaxy 超級銀河',
  category: 'airliner',
  dataSource: '長寬高、最大起飛重量、最大載重與 CF6 推力為公開規格；翼面積與空重採 C-5B 的公開數字；軸距、輪距與氣動導數為推估',
  model: { path: 'assets/models/c-5m.glb', scale: 1, rotationY: 0, offset: [0, 0, 0] },

  mass: { empty: 172365, maxTakeoff: 381024, maxFuel: 150800, defaultFuel: 62000, payload: 1500 },
  geometry: {
    wingArea: 576, wingSpan: 67.91, chord: 9.4, length: 75.53,
    sweep: deg(25), oswald: 0.82,
    gyration: [10.4, 14.6, 17.4],
  },
  aero: {
    cl0: 0.26, clAlpha: 5.4,
    alphaStall: deg(15), alphaStallNeg: deg(-10),
    stallSharpness: 30, cnPostStall: 0.95, wingDrop: deg(1.0),
    cd0: 0.0165,
    wave: { mStart: 0.76, mPeak: 1.05, peak: 0.075, decay: 0.6 },
    cyBeta: -0.8, clBeta: -0.12, cnBeta: 0.13,
    cm0: 0.05, staticMargin: 0.2, acShiftSupersonic: 0.2,
    cmPostStall: 0.45,
    clp: -0.05, cmq: -24, cnr: -0.2, cnp: -0.03,
    clElevator: 0.35, cyRudder: 0.17,
  },
  controls: {
    pitch: { cm: 0.72, rate: 1.2, postStallEff: 0.6 },
    roll: { cl: 0.048, rate: 1.5, postStallEff: 0.15 },
    yaw: { cn: 0.045, rate: 1.4, postStallEff: 0.4 },
  },
  devices: {
    flaps: { rate: 0.04, dCl: 1.0, dCd: 0.075, dCm: -0.08, dAlphaStall: deg(-1.5), maxSpeed: 110 },
    gear: { rate: 0.05, dCd: 0.03, maxSpeed: 118 },      // 28 個機輪，阻力大、收放約 20 秒
    airbrake: { rate: 0.7, dCd: 0.045, dCl: -0.3 },
    ramp: { rate: 0.11, dCd: 0.012, maxSpeed: 105 },
  },
  propulsion: {
    type: 'TURBOFAN', count: 4,
    thrustDry: 227000, idle: 0.05, spoolTime: 2.8, reverse: 0.36,
    tsfc: { base: 0.95e-5, perMach: 0.65e-5 },
  },
  fcs: {
    alphaMax: deg(12), alphaMin: deg(-4),
    nzMax: 2.25, nzMin: -0.5, nzUltimate: 3.75,
    maxPitchRate: deg(4), maxRollRate: deg(11), maxYawRate: deg(5), maxBeta: deg(8),
    bankHold: deg(35), turnCompBank: deg(33),
    kAlpha: 0.75, kRate: [1.6, 1.6, 0.9], kBeta: 0.5,
  },
  gear: {
    wheels: [
      { name: 'nose', pos: [20.4, 0, 5.55], steer: deg(60), brake: 0, share: 0.081 },
      { name: 'left', pos: [-1.8, -3.95, 5.55], steer: 0, brake: 1, share: 0.4595 },
      { name: 'right', pos: [-1.8, 3.95, 5.55], steer: 0, brake: 1, share: 0.4595 },
    ],
    travel: 0.6, maxSink: 4.6,
  },
  hull: [[34, 0, 2.6], [-12, 0, 4.2], [-24, 0, 2.2], [-34, 0, -1.2], [-9, -33, -1.8], [-9, 33, -1.8], [3, 0, 4.4]],
  limits: { maxMach: 0.83, maxQ: 21500, ceiling: 12500 },
  fuelPerNm: 25,
  speeds: { approach: 73, refMass: 270000, cruiseMach: 0.77 },
  cargo: { maxPayload: 127460, loads: [20000, 60000, 110000], pallets: { 20000: 4, 60000: 6, 110000: 9 }, loadX: 1.0, railFront: 15, sill: -19.6, floor: 3.45, dropSpeed: 82 },
};

/** C-17：外吹式襟翼讓 200 噸級的飛機以約 115 節進場，反推力可在短跑道煞停 */
export const C17_GLOBEMASTER = {
  id: 'c-17',
  name: 'Boeing C-17 Globemaster III 全球霸王三世',
  category: 'airliner',
  dataSource: '尺寸、翼面積、重量、載重、貨艙尺寸、F117 推力與約 115 節進場速度為公開規格；軸距、輪距與氣動導數為推估',
  model: { path: 'assets/models/c-17.glb', scale: 1, rotationY: 0, offset: [0, 0, 0] },

  mass: { empty: 125400, maxTakeoff: 265350, maxFuel: 102600, defaultFuel: 42000, payload: 1000 },
  geometry: {
    wingArea: 353, wingSpan: 51.74, chord: 7.9, length: 53.04,
    sweep: deg(25), oswald: 0.85,
    gyration: [7.6, 10.4, 12.4],
  },
  aero: {
    cl0: 0.3, clAlpha: 5.3,
    alphaStall: deg(16), alphaStallNeg: deg(-10),
    stallSharpness: 28, cnPostStall: 0.95, wingDrop: deg(0.8),
    cd0: 0.0185,
    wave: { mStart: 0.74, mPeak: 1.05, peak: 0.075, decay: 0.6 },
    cyBeta: -0.85, clBeta: -0.11, cnBeta: 0.14,
    cm0: 0.05, staticMargin: 0.18, acShiftSupersonic: 0.2,
    cmPostStall: 0.42,
    clp: -0.05, cmq: -24, cnr: -0.22, cnp: -0.03,
    clElevator: 0.35, cyRudder: 0.18,
  },
  controls: {
    pitch: { cm: 0.85, rate: 2.0, postStallEff: 0.65 },
    roll: { cl: 0.062, rate: 2.4, postStallEff: 0.2 },
    yaw: { cn: 0.055, rate: 2.0, postStallEff: 0.45 },
  },
  devices: {
    flaps: { rate: 0.07, dCl: 1.25, dCd: 0.085, dCm: -0.09, dAlphaStall: deg(-1), maxSpeed: 106, blown: { turn: deg(38), gain: 1.45, arm: 0.8 } },
    gear: { rate: 0.09, dCd: 0.03, maxSpeed: 125 },
    airbrake: { rate: 0.9, dCd: 0.055, dCl: -0.35 },
    ramp: { rate: 0.13, dCd: 0.014, maxSpeed: 128 },
  },
  propulsion: {
    type: 'TURBOFAN', count: 4,
    thrustDry: 179900, idle: 0.05, spoolTime: 2.0, reverse: 0.5,
    tsfc: { base: 0.95e-5, perMach: 0.65e-5 },
  },
  fcs: {
    alphaMax: deg(13.5), alphaMin: deg(-5),
    nzMax: 2.5, nzMin: -0.5, nzUltimate: 3.9,
    maxPitchRate: deg(7), maxRollRate: deg(20), maxYawRate: deg(8), maxBeta: deg(10),
    bankHold: deg(45), turnCompBank: deg(40),
    kAlpha: 1.0, kRate: [2.2, 2.2, 1.1], kBeta: 0.6,
  },
  gear: {
    wheels: [
      { name: 'nose', pos: [18.4, 0, 4.45], steer: deg(65), brake: 0, share: 0.0828 },
      { name: 'left', pos: [-1.66, -4.2, 4.45], steer: 0, brake: 1, share: 0.4586 },
      { name: 'right', pos: [-1.66, 4.2, 4.45], steer: 0, brake: 1, share: 0.4586 },
    ],
    travel: 0.6, maxSink: 5.6,
  },
  hull: [[24, 0, 2.3], [-9.5, 0, 3.3], [-17, 0, 1.4], [-25, 0, -1.2], [-6, -24.5, -3], [-6, 24.5, -3], [2, 0, 3.6]],
  limits: { maxMach: 0.825, maxQ: 21000, ceiling: 13700 },
  fuelPerNm: 20,
  speeds: { approach: 61, refMass: 190000, cruiseMach: 0.74 },
  cargo: { maxPayload: 77500, loads: [20000, 60000, 77500], pallets: { 20000: 4, 60000: 6, 77500: 7 }, loadX: 0.6, railFront: 13, sill: -13.6, floor: 2.85, dropSpeed: 74 },
};

/** B-1B：可變後掠翼（15°～67.5°），四具後燃渦扇；機腹艙門只有外觀與阻力 */
export const B1B_LANCER = {
  id: 'b-1b',
  name: 'Rockwell B-1B Lancer 槍騎兵',
  category: 'airliner',         // 操縱限制、警告與航線規劃沿用大型機的規則
  armed: true,
  dataSource: '尺寸、翼展、翼面積、重量、F101 推力與極速為公開規格；軸距、輪距由三視圖量得；後掠角排程與氣動導數為推估',
  model: { path: 'assets/models/b-1b.glb', scale: 1, rotationY: 0, offset: [0, 0, 0] },

  mass: { empty: 87100, maxTakeoff: 216400, maxFuel: 120300, defaultFuel: 45000, payload: 2000 },
  geometry: {
    wingArea: 181.2, wingSpan: 41.8, chord: 4.7, length: 44.5,
    sweep: deg(15), oswald: 0.8,
    gyration: [5.6, 9.6, 10.8],
    // 主翼繞翼根向後收：起降 15°、巡航 25°、穿音速 45～55°、超音速 67.5°
    swing: {
      angle: deg(52.5), rate: 0.13, minSpeed: 150, maxSpreadQ: 24000, style: 'aft', sweepFrom: 15, sweepTo: 67.5,
      schedule: [[0.42, 0], [0.55, 0.19], [0.72, 0.19], [0.85, 0.57], [0.95, 0.8], [1.02, 1]],
      wingArea: 181.2, wingSpan: 24.1, sweep: deg(67.5), clAlpha: 2.8, cd0: 0.0128, wavePeak: 0.026,
      dMargin: 0.1, rollEff: 0.62, gyration: [4.2, 9.8, 10.4],
    },
  },
  aero: {
    cl0: 0.22, clAlpha: 5.3,
    alphaStall: deg(15), alphaStallNeg: deg(-10),
    stallSharpness: 24, cnPostStall: 0.95, wingDrop: deg(0.8),
    cd0: 0.0162,
    wave: { mStart: 0.82, mPeak: 1.1, peak: 0.06, decay: 0.5 },
    cyBeta: -0.8, clBeta: -0.09, cnBeta: 0.12,
    cm0: 0.04, staticMargin: 0.12, acShiftSupersonic: 0.12,
    cmPostStall: 0.4,
    clp: -0.05, cmq: -20, cnr: -0.25, cnp: -0.03,
    clElevator: 0.35, cyRudder: 0.18,
  },
  controls: {
    pitch: { cm: 0.95, rate: 2.6, postStallEff: 0.6 },
    roll: { cl: 0.055, rate: 3, postStallEff: 0.2 },
    yaw: { cn: 0.06, rate: 2.4, postStallEff: 0.4 },
  },
  devices: {
    flaps: { rate: 0.08, dCl: 0.9, dCd: 0.075, dCm: -0.07, dAlphaStall: deg(-1), maxSpeed: 118 },
    gear: { rate: 0.11, dCd: 0.03, maxSpeed: 130 },
    airbrake: { rate: 1.2, dCd: 0.06, dCl: -0.25 },
    ramp: { rate: 0.28, dCd: 0.012, maxSpeed: 215, kind: 'bay' },
  },
  propulsion: {
    type: 'AFTERBURNING_TURBOFAN', count: 4,
    thrustDry: 77400, thrustWet: 136900,
    idle: 0.05, spoolTime: 1.6, abTime: 0.8, abSpool: 0.66,
    tsfc: { base: 1.55e-5, perMach: 0.5e-5 }, tsfcWet: { base: 5.4e-5, perMach: 0.3e-5 },
    maxMach: 1.38,              // 固定幾何進氣道
  },
  fcs: {
    alphaMax: deg(12.5), alphaMin: deg(-6),
    nzMax: 3.0, nzMin: -1.0, nzUltimate: 4.5,
    maxPitchRate: deg(12), maxRollRate: deg(40), maxYawRate: deg(9), maxBeta: deg(8),
    bankHold: deg(60), turnCompBank: deg(40),
    kAlpha: 1.3, kRate: [3, 2.8, 1.6], kBeta: 0.8,
  },
  gear: {
    wheels: [
      { name: 'nose', pos: [15.94, 0, 3.45], steer: deg(65), brake: 0, share: 0.076 },
      { name: 'left', pos: [-1.3, -2.21, 3.45], steer: 0, brake: 1, share: 0.462 },
      { name: 'right', pos: [-1.3, 2.21, 3.45], steer: 0, brake: 1, share: 0.462 },
    ],
    travel: 0.45, maxSink: 5.2,
  },
  hull: [[24.6, 0, 0], [16, 0, 0.6], [-8, -3.9, 2.45], [-8, 3.9, 2.45], [-15, 0, -0.1], [-19.7, 0, -0.6], [-3.8, -20.8, 0.1], [-3.8, 20.8, 0.1]],
  limits: { maxMach: 1.27, maxQ: 62000, ceiling: 18000 },
  fuelPerNm: 24,
  speeds: { approach: 79, refMass: 110000, cruiseMach: 0.82, dash: { altitude: 11500, mach: 1.1 } },
};

/** B-2：無尾飛翼，偏航由翼尖開裂式方向舵的阻力差控制 */
export const B2_SPIRIT = {
  id: 'b-2',
  name: 'Northrop Grumman B-2 Spirit 幽靈',
  category: 'airliner',
  armed: true,
  dataSource: '尺寸、重量、燃油量與 F118 推力為公開規格；翼面積與重心位置取自 Virginia Tech 分析；輪距由三視圖量得；氣動導數為推估',
  model: { path: 'assets/models/b-2.glb', scale: 1, rotationY: 0, offset: [0, 0, 0] },

  mass: { empty: 71700, maxTakeoff: 152600, maxFuel: 75700, defaultFuel: 34000, payload: 2000 },
  geometry: {
    wingArea: 478, wingSpan: 52.4, chord: 12.1, length: 21.0,
    sweep: deg(34), oswald: 0.88,
    gyration: [8.6, 4.3, 9.5],
  },
  aero: {
    cl0: 0.1, clAlpha: 4.5,
    alphaStall: deg(15), alphaStallNeg: deg(-9),
    stallSharpness: 26, cnPostStall: 0.72, wingDrop: deg(0.6),
    cd0: 0.0088,
    wave: { mStart: 0.8, mPeak: 1.05, peak: 0.07, decay: 0.6 },
    cyBeta: -0.12, clBeta: -0.06, cnBeta: 0.012,       // 沒有垂尾，方向穩定性幾乎全靠飛控
    cm0: 0.01, staticMargin: 0.02, acShiftSupersonic: 0.1,
    cmPostStall: 0.3,
    clp: -0.045, cmq: -4, cnr: -0.02, cnp: -0.01,
    clElevator: 0.3, cyRudder: 0.02,
  },
  controls: {
    pitch: { cm: 0.2, rate: 4, postStallEff: 0.5 },
    roll: { cl: 0.05, rate: 4, postStallEff: 0.2 },
    yaw: { cn: 0.014, rate: 3, postStallEff: 0.5 },
  },
  devices: {
    // 飛翼沒有一般襟翼：襟翼鍵讓內側升降副翼小幅下垂
    flaps: { rate: 0.12, dCl: 0.16, dCd: 0.012, dCm: -0.01, dAlphaStall: 0, maxSpeed: 125 },
    gear: { rate: 0.1, dCd: 0.012, maxSpeed: 125 },
    airbrake: { rate: 1.4, dCd: 0.03, dCl: 0 },
    ramp: { rate: 0.3, dCd: 0.006, maxSpeed: 200, kind: 'bay' },
  },
  propulsion: {
    type: 'AFTERBURNING_TURBOFAN', count: 4,            // F118 為不帶後燃器的中旁通比渦扇，推力遞減與軍用渦扇相同
    thrustDry: 77000, idle: 0.05, spoolTime: 1.8,
    tsfc: { base: 1.35e-5, perMach: 0.6e-5 }, maxMach: 1.05,
  },
  fcs: {
    alphaMax: deg(11.5), alphaMin: deg(-4),
    nzMax: 2.0, nzMin: 0, nzUltimate: 3.2,
    maxPitchRate: deg(7), maxRollRate: deg(20), maxYawRate: deg(5), maxBeta: deg(4),
    bankHold: deg(45), turnCompBank: deg(40),
    kAlpha: 1.2, kRate: [2.6, 3, 1.0], kBeta: 0.45,
  },
  gear: {
    wheels: [
      { name: 'nose', pos: [8.55, 0, 3.15], steer: deg(60), brake: 0, share: 0.0904 },
      { name: 'left', pos: [-0.85, -6.05, 3.15], steer: 0, brake: 1, share: 0.4548 },
      { name: 'right', pos: [-0.85, 6.05, 3.15], steer: 0, brake: 1, share: 0.4548 },
    ],
    travel: 0.42, maxSink: 5.2,
  },
  hull: [[9.9, 0, 0.1], [3, 0, 1.3], [-3, 0, 1.3], [-10.1, 0, 0], [-10.8, -22, 0.1], [-10.8, 22, 0.1]],
  limits: { maxMach: 0.92, maxQ: 36000, ceiling: 15240 },
  fuelPerNm: 13,
  speeds: { approach: 73, refMass: 95000, cruiseMach: 0.78 },
};

/** B-52H：八具 TF33、自行車式主輪與翼尖輔助輪，落地可拋減速傘 */
export const B52H_STRATOFORTRESS = {
  id: 'b-52h',
  name: 'Boeing B-52H Stratofortress 同溫層堡壘',
  category: 'airliner',
  armed: true,
  dataSource: '尺寸、翼面積、重量、TF33 推力為公開規格；輪位由三視圖量得；減速傘直徑 44 ft，阻力係數與氣動導數為推估',
  model: { path: 'assets/models/b-52h.glb', scale: 1, rotationY: 0, offset: [0, 0, 0] },

  mass: { empty: 83250, maxTakeoff: 221350, maxFuel: 135800, defaultFuel: 50000, payload: 2500 },
  geometry: {
    wingArea: 371.6, wingSpan: 56.4, chord: 7.0, length: 48.5,
    sweep: deg(35), oswald: 0.82,
    gyration: [9.6, 11.2, 14.4],
  },
  aero: {
    cl0: 0.42, clAlpha: 5.0,                            // 主翼有 6° 安裝角，機身水平即可離地
    alphaStall: deg(12.5), alphaStallNeg: deg(-12),
    stallSharpness: 26, cnPostStall: 0.95, wingDrop: deg(0.9),
    cd0: 0.0158,
    wave: { mStart: 0.8, mPeak: 1.05, peak: 0.07, decay: 0.6 },
    cyBeta: -0.8, clBeta: -0.1, cnBeta: 0.13,
    cm0: 0.03, staticMargin: 0.16, acShiftSupersonic: 0.2,
    cmPostStall: 0.4,
    clp: -0.055, cmq: -24, cnr: -0.22, cnp: -0.03,
    clElevator: 0.3, cyRudder: 0.15,
  },
  controls: {
    pitch: { cm: 0.75, rate: 1.5, postStallEff: 0.6 },
    roll: { cl: 0.036, rate: 1.6, postStallEff: 0.15 }, // H 型沒有副翼，全靠翼上擾流板滾轉
    yaw: { cn: 0.035, rate: 1.4, postStallEff: 0.4 },
  },
  devices: {
    flaps: { rate: 0.03, dCl: 0.6, dCd: 0.055, dCm: -0.05, dAlphaStall: deg(-0.5), maxSpeed: 115 },
    gear: { rate: 0.1, dCd: 0.024, maxSpeed: 150 },
    airbrake: { rate: 0.9, dCd: 0.05, dCl: -0.28 },
    ramp: { rate: 0.25, dCd: 0.01, maxSpeed: 190, kind: 'bay' },
    chute: { cdA: 72, inflate: 1.6, minDeploy: 18, maxDeploy: 78 },
  },
  propulsion: {
    type: 'TURBOFAN', count: 8,
    thrustDry: 75600, idle: 0.05, spoolTime: 3.4,
    tsfc: { base: 1.3e-5, perMach: 0.75e-5 },
  },
  fcs: {
    alphaMax: deg(10.5), alphaMin: deg(-7),
    nzMax: 2.0, nzMin: -0.4, nzUltimate: 3.2,
    maxPitchRate: deg(5), maxRollRate: deg(12), maxYawRate: deg(5), maxBeta: deg(6),
    bankHold: deg(40), turnCompBank: deg(38),
    kAlpha: 0.85, kRate: [1.8, 2.0, 1.0], kBeta: 0.55,
  },
  gear: {
    // 四支雙輪主輪柱前後排列（前兩支可轉向），加上兩側翼尖輔助輪；第 1、2 筆須為前輪與主輪
    wheels: [
      { name: 'front-left', pos: [8.1, -1.25, 3.2], steer: deg(55), brake: 1, share: 0.2362, leg: 'frontLeft' },
      { name: 'rear-left', pos: [-7.2, -1.25, 3.2], steer: 0, brake: 1, share: 0.2518, leg: 'rearLeft' },
      { name: 'rear-right', pos: [-7.2, 1.25, 3.2], steer: 0, brake: 1, share: 0.2518, leg: 'rearRight' },
      { name: 'front-right', pos: [8.1, 1.25, 3.2], steer: deg(55), brake: 1, share: 0.2362, leg: 'frontRight' },
      { name: 'tip-left', pos: [-8.3, -22.55, 2.55], steer: 0, brake: 0, share: 0.012, leg: 'tip' },
      { name: 'tip-right', pos: [-8.3, 22.55, 2.55], steer: 0, brake: 0, share: 0.012, leg: 'tip' },
    ],
    travel: 0.5, maxSink: 5.2,
  },
  hull: [[20.9, 0, 0.3], [8, 0, 1.87], [-8, 0, 1.87], [-26, 0, 0.3], [-13, -28.1, -0.1], [-13, 28.1, -0.1]],
  limits: { maxMach: 0.91, maxQ: 26500, ceiling: 15150 },
  fuelPerNm: 19,
  speeds: { approach: 74, refMass: 125000, cruiseMach: 0.77 },
};

/** 選單分組與顯示名稱，順序即為選單順序 */
export const AIRCRAFT_GROUPS = Object.freeze([
  { label: '民航客機', items: [
    [A350_1000_GOLD, '星宇 A350-1000 空山金'], [A350_1000_SILVER, '星宇 A350-1000 空山銀'], [BOEING_787_9, 'Boeing 787-9'],
  ] },
  { label: '現代戰機', items: [
    [FA18E_SUPER_HORNET, 'F/A-18E 超級大黃蜂'], [F16C_FALCON, 'F-16C 戰隼'], [F15EX_EAGLE, 'F-15EX 鷹二式'], [F35A_LIGHTNING, 'F-35A 閃電二式'], [F22_RAPTOR, 'F-22 猛禽'],
  ] },
  { label: '歐洲三角翼戰機', items: [[RAFALE, 'Rafale 陣風'], [TYPHOON, 'Eurofighter Typhoon 颱風'], [GRIPEN_E, 'JAS 39E 獅鷲']] },
  { label: '重型運輸機', items: [[C17_GLOBEMASTER, 'C-17 全球霸王三世'], [C5M_GALAXY, 'C-5M 超級銀河']] },
  { label: '大型軍機', items: [[B1B_LANCER, 'B-1B 槍騎兵'], [B2_SPIRIT, 'B-2 幽靈'], [B52H_STRATOFORTRESS, 'B-52H 同溫層堡壘']] },
  { label: '極限科幻', items: [[SR72_DARKSTAR, 'SR-72 暗星 Darkstar'], [FA37_TALON, 'F/A-37 Talon']] },
].map((g) => ({ label: g.label, items: g.items.map(([config, label]) => ({ id: config.id, label, config })) })));

export const AIRCRAFT_CONFIGS = Object.freeze(Object.fromEntries(AIRCRAFT_GROUPS.flatMap((g) => g.items.map((i) => [i.id, i.config]))));

export function getAircraftConfig(id) {
  const cfg = AIRCRAFT_CONFIGS[id];
  if (!cfg) throw new Error(`未知機型 "${id}"，可用：${Object.keys(AIRCRAFT_CONFIGS).join(', ')}`);
  return cfg;
}
