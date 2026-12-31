/**
 * FlightAudioEngine.js — 以 Web Audio API 即時合成的引擎、氣流與警告聲
 *
 * 爆炸、機砲與雷達警告使用 audio/ 內的 WAV（tools/media/generate.py 產生），載入失敗時退回合成樣本；其餘全部即時合成。資料流：telemetry ─soundModel→ 音量與頻率 ─▶ 節點參數（每幀平滑趨近）
 *
 *   噴流 / 爆裂 / 風扇 / 衝壓 / 脈衝 ─┬─▶ 外部路徑：指向性 → 空氣吸收 → 左右聲像 ─┐
 *                                     └─▶ 艙內路徑：機身低通 ───────────────┤
 *   風切 / 抖振 / 空調 / 滾行 / 機構 ───────────────────────────────┼─▶ 主音量 → 限幅 → 輸出
 *   單次音效（音爆、點火、觸地、光環、飛彈、爆炸）、機砲與警告 ──────────────────────────┘
 *
 * 瀏覽器規定聲音必須由使用者操作啟動：在點擊或按鍵事件中呼叫 unlock()。
 */
import { FUSE } from '../gameplay/BombRun.js';
import * as N from './noise.js';
import { mixTargets, profileOf } from './soundModel.js';
import { AlertDirector, PHRASES } from './alerts.js';
import { SoundField } from './SoundField.js';

const RATE = 48000, LOW = 24000;
/** 樣本名稱 → 音檔 */
const FILES = Object.freeze({ blast: 'audio/explosion.wav', gun: 'audio/cannon.wav', rwr: 'audio/radar_lock.wav', gunTail: 'audio/cannon_tail.wav', launch: 'audio/missile_launch.wav', airblast: 'audio/air_explosion.wav', hit1: 'audio/hit_1.wav', hit2: 'audio/hit_2.wav', hit3: 'audio/hit_3.wav' });

function toBuffer(channels, rate) {
  const b = new AudioBuffer({ length: channels[0].length, numberOfChannels: channels.length, sampleRate: rate });
  channels.forEach((d, i) => b.copyToChannel(d, i));
  return b;
}

export class FlightAudioEngine {
  /** @param {{ volume?:number, muted?:boolean, context?:BaseAudioContext, clock?:()=>number, speech?:boolean }} o context 與 clock 供離線算圖測試 */
  constructor(o = {}) {
    this.volume = o.volume ?? 0.8;
    this.muted = !!o.muted;
    this.ctx = null;
    this._given = o.context ?? null;
    this._clock = o.clock ?? null;
    this.speech = o.speech !== false && typeof speechSynthesis !== 'undefined';
    this.director = new AlertDirector();
    this.field = new SoundField();                                   // 遠處爆炸依音速延後
    this.config = null;
    this.reset();
  }

  /* ───────── 啟動與控制 ───────── */

  /** 預先算好樣本（約 0.3 秒），可在載入畫面期間呼叫；不需要使用者操作 */
  prepare() {
    if (this.buffers) return;
    const n = 4 * RATE;
    this.buffers = {
      white: toBuffer([N.white(n, 11), N.white(n, 12)], RATE),
      pink: toBuffer([N.pink(n + 7919, 13), N.pink(n + 7919, 14)], RATE),
      crackle: toBuffer([N.crackle(4 * LOW, LOW, 15, 150, 0.6), N.crackle(4 * LOW, LOW, 16, 150, 0.6)], LOW),
      boom: toBuffer([N.sonicBoom(RATE)], RATE), light: toBuffer([N.lightOff(RATE)], RATE), chirp: toBuffer([N.tyreChirp(RATE)], RATE),
      thump: toBuffer([N.thump(RATE)], RATE), clunk: toBuffer([N.clunk(RATE)], RATE),
      gun: toBuffer([N.gunLoop(RATE)], RATE), launch: toBuffer([N.missileLaunch(RATE)], RATE), blast: toBuffer([N.explosion(RATE)], RATE), ping: toBuffer([N.hitPing(RATE)], RATE),
    };
  }

  /** 必須在使用者操作（點擊、按鍵）的事件中呼叫；可重複呼叫 */
  unlock() {
    if (!this.ctx) {
      const Ctx = globalThis.AudioContext ?? globalThis.webkitAudioContext;
      if (!this._given && !Ctx) return false;
      try {
        this.prepare();
        this.ctx = this._given ?? new Ctx({ latencyHint: 'interactive' });
        this._build();
        this._files();
        if (this.config) this.setAircraft(this.config);
      } catch (e) { console.warn('無法啟動音效', e); this.ctx = null; return false; }
      if (this.speech) { speechSynthesis.getVoices(); speechSynthesis.addEventListener?.('voiceschanged', () => { this._voice = undefined; }); }
    }
    if (this.ctx.state === 'suspended' && this.ctx.resume) this.ctx.resume().catch(() => {});
    return true;
  }

  /** 載入音檔並取代同名的合成樣本 */
  async _files() {
    if (this._given || typeof fetch === 'undefined') return;
    await Promise.all(Object.entries(FILES).map(async ([name, url]) => {
      try {
        const res = await fetch(url); if (!res.ok) throw new Error(res.status);
        this.buffers[name] = await this.ctx.decodeAudioData(await res.arrayBuffer());
        if (name === 'gun') { this.n.gunSource.stop(); this.n.gunSource = this._loop(this.buffers.gun, this.n.gunLp); }
      } catch (e) { console.warn(`無法載入 ${url}，改用合成音效`, e); }
    }));
  }

  get ready() { return !!this.ctx && this.ctx.state === 'running'; }
  now() { return this._clock ? this._clock() : this.ctx.currentTime; }

  setVolume(v) { this.volume = Math.min(1, Math.max(0, v)); if (this.volume === 0) this._hush(); }
  setMuted(m) { this.muted = !!m; if (this.muted) this._hush(); }
  toggleMute() { this.setMuted(!this.muted); return this.muted; }
  _hush() { if (this.speech) speechSynthesis.cancel(); }

  setAircraft(config) {
    this.config = config;
    this.profile = profileOf(config);
    this.reset();
    if (!this.ctx) return;
    const d = this.profile.twin ?? 0;                               // 雙發轉速差，產生緩慢拍頻
    this.n.whineB.detune.value = 1200 * Math.log2(1 + d); this.n.whine2B.detune.value = 1200 * Math.log2(1 + d * 1.4);
    this.n.twin.gain.value = d ? 0.42 : 0;
  }

  /** 換機、重新開始時呼叫：清除事件記錄，避免誤觸發觸地或音爆聲 */
  reset() {
    this.prev = null; this.director.reset(); this.field?.reset(); this.inside = null; this._sink = 0; this._duck = 0;
    if (this.speech) speechSynthesis.cancel();
  }

  /* ───────── 節點圖 ───────── */

  _gain(v, to) { const g = this.ctx.createGain(); g.gain.value = v; if (to) g.connect(to); return g; }
  _filter(type, f, q, to) { const b = this.ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; b.connect(to); return b; }
  _loop(buffer, to, rate = 1, offset = 0) { const s = this.ctx.createBufferSource(); s.buffer = buffer; s.loop = true; s.playbackRate.value = rate; s.connect(to); s.start(0, offset); return s; }
  _osc(type, f, to) { const o = this.ctx.createOscillator(); if (typeof type === 'string') o.type = type; else o.setPeriodicWave(type); o.frequency.value = f; o.connect(to); o.start(); return o; }

  _build() {
    const c = this.ctx, b = this.buffers, n = this.n = {};
    n.out = c.createDynamicsCompressor();
    Object.entries({ threshold: -9, knee: 6, ratio: 14, attack: 0.003, release: 0.16 }).forEach(([k, v]) => { n.out[k].value = v; });
    n.trim = this._gain(0.8, c.destination); n.out.connect(n.trim);
    n.master = this._gain(0, n.out);                                 // 主音量與靜音
    n.world = this._gain(1, n.master);                                // 暫停時收掉
    n.shots = this._gain(1, n.world); n.ui = this._gain(1, n.master);

    // 引擎的兩條路徑：後向（噴流）與前向（風扇、進氣口）
    n.pan = c.createStereoPanner(); n.pan.connect(n.world);
    n.air = this._filter('lowpass', 18000, 0.5, n.pan); n.ext = this._gain(0, n.air);
    n.cabin = this._filter('lowpass', 600, 0.6, n.world); n.int = this._gain(0, this._filter('peaking', 95, 0.9, n.cabin));
    const bus = (g) => { const e = this._gain(g, n.ext), node = this._gain(1, e); node.connect(n.int); return [node, e.gain]; };
    [n.aft, n.aftDir] = bus(1); [n.fore, n.foreDir] = bus(1);

    // 噴流：低頻主體、中頻咆哮、爆裂
    n.jet = this._gain(0, n.aft); n.jetHi = this._filter('lowpass', 400, 0.4, n.jet); n.jetLo = this._filter('highpass', 40, 0.4, n.jetHi); this._loop(b.pink, n.jetLo);
    n.jetB = this._gain(0, n.aft); n.jetPk = this._filter('bandpass', 150, 0.7, n.jetB); this._loop(b.pink, n.jetPk, 0.83, 1.3);
    n.roar = this._gain(0, n.aft); n.roarBp = this._filter('bandpass', 700, 0.45, n.roar); this._loop(b.pink, n.roarBp, 1.21, 0.6);
    n.crackle = this._gain(0, n.aft); n.crackleRate = this._loop(b.crackle, this._filter('highpass', 70, 0.5, n.crackle)).playbackRate;

    // 風扇與壓縮機：葉片通過頻率、二次諧波、窄頻噪音、電鋸聲
    n.whine = this._gain(0, n.fore); n.twin = this._gain(0.3, n.whine);
    n.whineA = this._osc('sine', 900, this._gain(0.3, n.whine)); n.whineB = this._osc('sine', 900, n.twin);
    n.whine2A = this._osc('sine', 1800, this._gain(0.2, n.whine)); n.whine2B = this._osc('sine', 1800, this._gain(0.3, n.twin));
    n.whineN = this._filter('bandpass', 900, 5, this._gain(2.8, n.whine)); this._loop(b.white, n.whineN, 1, 0.4);
    this._loop(b.pink, this._filter('bandpass', 750, 0.35, this._gain(5.5, n.whine)), 0.91, 2.1);                    // 進氣口的寬頻氣流聲，讓怠速不只剩純音
    const r = N.rng(77), H = 40, im = new Float32Array(H + 1), re = new Float32Array(H + 1);
    for (let i = 1; i <= H; i++) im[i] = (0.25 + r()) / (1 + Math.abs(i - 9) * 0.12);
    n.buzz = this._gain(0, n.fore); n.shaft = this._osc(c.createPeriodicWave(re, im), 45, this._filter('lowpass', 1500, 0.5, n.buzz));

    // 超燃衝壓：高頻寬帶嘶聲 + 不穩定的電漿諧振；脈衝爆震：與 pulseHz 同步的壓力波
    n.scram = this._gain(0, n.aft);
    n.scramBp = this._filter('bandpass', 3800, 0.9, this._gain(1.5, n.scram)); this._loop(b.white, n.scramBp, 1.13, 0.9);
    n.scramHi = this._filter('bandpass', 7400, 5, this._gain(1.6, n.scram)); this._loop(b.white, n.scramHi, 0.94, 2.1);
    const ring = this._gain(0, n.scram); n.plasmaA = this._osc('sine', 2350, ring); n.plasmaB = this._osc('triangle', 3130, ring);
    this._osc('sine', 61, this._gain(0.10, ring.gain)); this._osc('sine', 7.3, this._gain(0.05, ring.gain));
    n.scramLow = this._filter('lowpass', 190, 0.7, this._gain(1.4, n.scram)); this._loop(b.pink, n.scramLow, 0.7, 1.9);
    const P = 24, pr = new Float32Array(P + 1), pi = new Float32Array(P + 1); for (let i = 1; i <= P; i++) pi[i] = Math.exp(-i / 11);
    const wave = c.createPeriodicWave(pr, pi);
    n.pulse = this._gain(0, n.aft); n.pulseA = this._osc(wave, 20, this._gain(0.55, n.pulse));
    const gate = this._gain(0.12, n.pulse); n.pulseB = this._osc(wave, 20, this._gain(0.9, gate.gain)); this._loop(b.pink, this._filter('lowpass', 1100, 0.5, gate), 1.05, 0.2);

    // 機身四周的氣流、艙內空調、失速抖振、滾行
    n.wind = this._gain(0, n.world); n.windBp = this._filter('bandpass', 700, 0.5, n.wind); this._loop(b.white, n.windBp, 0.9, 1.1);
    n.hiss = this._gain(0, n.world); this._loop(b.white, this._filter('highpass', 2600, 0.5, n.hiss), 1.07, 2.7);
    n.drag = this._gain(0, n.world); n.dragBp = this._filter('bandpass', 210, 0.8, n.drag); this._loop(b.pink, n.dragBp, 1.1, 0.8);
    n.ramp = this._gain(0, n.world); n.rampBp = this._filter('bandpass', 70, 1.6, n.ramp); this._loop(b.pink, n.rampBp, 0.9, 2.6);      // 貨艙門開啟的低頻轟鳴
    n.buffet = this._gain(0, n.world); this._loop(b.pink, this._filter('lowpass', 58, 1.1, n.buffet), 1, 3.1);
    n.ecs = this._gain(0, n.world); this._loop(b.pink, this._filter('bandpass', 950, 0.5, n.ecs), 0.95, 2.2);
    n.roll = this._gain(0, n.world); n.rollLp = this._filter('lowpass', 130, 0.8, n.roll); this._loop(b.pink, n.rollLp, 0.77, 0.5);

    n.fuel = this._gain(0, n.world); this._loop(b.pink, this._filter('bandpass', 420, 1.1, n.fuel), 1.05, 1.7);                             // 受油時管路的流動聲

    // 機砲：循環樣本，開火時打開音量
    n.gun = this._gain(0, n.world); n.gunLp = this._filter('lowpass', 9000, 0.5, n.gun); n.gunSource = this._loop(b.gun, n.gunLp);

    // 起落架與襟翼作動：液壓馬達聲
    n.motor = this._gain(0, n.world); n.motorF = this._osc('sawtooth', 190, this._filter('bandpass', 620, 1.4, n.motor)); this._osc('triangle', 383, this._gain(0.3, n.motor));
  }

  _to(param, v, tau = 0.06) { param.setTargetAtTime(v, this.now(), tau); }

  /** 單次播放樣本 */
  _shot(name, gain, rate = 1, { delay = 0, to = this.n.shots, lowpass = 0 } = {}) {
    if (gain < 0.004) return;
    const s = this.ctx.createBufferSource(); s.buffer = this.buffers[name]; s.playbackRate.value = rate;
    const g = this._gain(gain, lowpass ? this._filter('lowpass', lowpass, 0.6, to) : to); s.connect(g); s.start(this.now() + delay); s.onended = () => g.disconnect();
  }

  /** 純音；用於光環提示與備援警告聲 */
  _tone(f, start, len, gain, { type = 'sine', to = this.n.ui, end = f } = {}) {
    const t = this.now() + start, g = this._gain(0, to), o = this.ctx.createOscillator();
    o.type = type; o.frequency.setValueAtTime(f, t); if (end !== f) o.frequency.exponentialRampToValueAtTime(end, t + len);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.008); g.gain.setValueAtTime(gain, t + Math.max(0.01, len - 0.05)); g.gain.linearRampToValueAtTime(0, t + len);
    o.connect(g); o.start(t); o.stop(t + len + 0.02); o.onended = () => g.disconnect();
  }

  /* ───────── 每幀更新 ───────── */

  /**
   * @param {object} t telemetry
   * @param {{ mode:string, active:boolean, camera?:{x,y,z}, side?:number, ring?:string|null, gun?:boolean }} view
   *   camera：鏡頭在機體座標（+X 右、+Y 上、−Z 前）的位置；active 為飛行中（暫停與選單時淡出）
   */
  update(dt, t, view) {
    if (!this.ctx || !this.config) return;
    const n = this.n, p = this.profile, live = view.active && !t.crashed;
    this._to(n.master.gain, this.muted ? 0 : this.volume ** 1.6 * 1.25, 0.03);
    this._to(n.world.gain, view.active ? 1 : 0, 0.05);
    if (!view.active) { if (this.speech && this._talking) { speechSynthesis.cancel(); this._talking = false; } this.prev = null; return; }

    // 鏡頭：艙內比例、前後位置、距離、左右聲像
    const cam = view.camera ?? { x: 0, y: 0, z: 20 }, d = Math.hypot(cam.x, cam.y, cam.z) || 1, target = view.mode === 'cockpit' || view.mode === 'pilot' ? 1 : 0;
    this.inside = this.inside === null ? target : this.inside + (target - this.inside) * Math.min(1, dt * 9);
    this._duck = (this._duck ?? 0) * Math.exp(-dt / 0.55);            // 音爆瞬間壓低引擎聲，讓衝擊波聽得清楚
    const m = mixTargets(t, p, { inside: this.inside, front: -cam.z / d, distance: target ? 0 : d }), dead = t.crashed ? 0 : 1, engine = dead * (1 - this._duck);
    this._to(n.ext.gain, m.ext * engine, 0.03); this._to(n.int.gain, m.int * engine, 0.03);
    this._to(n.aftDir, m.extAft, 0.08); this._to(n.foreDir, m.extFore, 0.08);
    this._to(n.air.frequency, m.airHz, 0.1); this._to(n.cabin.frequency, m.cabinHz, 0.12);
    this._to(n.pan.pan, target ? 0 : Math.max(-0.6, Math.min(0.6, (view.side ?? 0) * 0.6)), 0.1);

    this._to(n.jetHi.frequency, m.jetHz * 2.4); this._to(n.jetLo.frequency, m.jetHz * 0.3); this._to(n.jet.gain, m.jet * 1.5);
    this._to(n.jetPk.frequency, m.jetHz); this._to(n.jetB.gain, m.jet * 1.7);
    this._to(n.roarBp.frequency, m.roarHz); this._to(n.roar.gain, m.roar * 2.1);
    this._to(n.crackle.gain, m.crackle); this._to(n.crackleRate, Math.max(0.7, Math.min(1.7, m.jetHz / 200)), 0.2);
    for (const o of [n.whineA, n.whineB]) this._to(o.frequency, m.bpfHz); for (const o of [n.whine2A, n.whine2B]) this._to(o.frequency, m.bpfHz * 2);
    this._to(n.whineN.frequency, m.bpfHz); this._to(n.whine.gain, m.whine);
    if (m.shaftHz) this._to(n.shaft.frequency, m.shaftHz); this._to(n.buzz.gain, m.buzz * 0.4);
    this._to(n.scram.gain, m.scram, 0.12); this._to(n.scramBp.frequency, m.scramHz); this._to(n.scramHi.frequency, m.scramHz * 1.95);
    this._to(n.plasmaA.frequency, m.scramHz * 0.63); this._to(n.plasmaB.frequency, m.scramHz * 0.85);
    this._to(n.pulse.gain, m.pulse); if (m.pulseHz) for (const o of [n.pulseA, n.pulseB]) this._to(o.frequency, m.pulseHz, 0.03);

    this._to(n.windBp.frequency, m.windHz, 0.1); this._to(n.wind.gain, m.wind * dead, 0.08); this._to(n.hiss.gain, m.hiss * dead, 0.1);
    this._to(n.drag.gain, m.drag * dead, 0.1); this._to(n.dragBp.frequency, 130 + t.tas * 0.7, 0.1);
    this._to(n.ramp.gain, m.ramp * dead, 0.15); this._to(n.rampBp.frequency, m.rampHz, 0.2);
    this._to(n.buffet.gain, m.buffet * dead * 2.2, 0.06); this._to(n.ecs.gain, m.ecs * dead); this._to(n.roll.gain, m.roll * dead * 1.8, 0.05); this._to(n.rollLp.frequency, m.rollHz);
    this._to(n.fuel.gain, view.fuelling && live ? 0.14 * (0.4 + 0.6 * this.inside) : 0, 0.4);
    this._to(n.gunLp.frequency, 12000 - 9400 * this.inside, 0.05); this._to(n.gun.gain, view.gun && live ? 0.62 : 0, 0.012);
    if (this._gunOn && !view.gun && live) { if (this.buffers.gunTail) this._shot('gunTail', 0.6, 1, { lowpass: this.inside > 0.5 ? 2400 : 0 }); else this._shot('thump', 0.4, 1.3, { lowpass: 1200 }); }       // 停火的尾音
    this._gunOn = !!view.gun;
    this._events(dt, t, view, live);
    this._sink = t.verticalSpeed;
  }

  /** 由前後兩幀的差異觸發單次音效 */
  _events(dt, t, view, live) {
    const n = this.n, q = this.prev, inside = this.inside, heavy = this.profile.kind === 'fan';
    const moving = q && live ? Math.max(Math.abs(t.gear - q.gear) / dt * 4, Math.abs(t.flaps - q.flaps) / dt * 3) > 0.01 : false;
    this._to(n.motor.gain, moving ? 0.05 * (0.35 + 0.65 * inside) : 0, 0.05); this._to(n.motorF.frequency, (heavy ? 135 : 205) + (moving ? 25 : 0), 0.2);
    if (q) {
      const lp = inside > 0.5 ? (heavy ? 700 : 1100) : 0;
      if (t.crashed && !q.crashed) { this._shot('boom', 0.9, 0.8); this._shot('thump', 0.9, 0.7); this._shot('light', 0.8, 0.6); this._hush(); }
      if (live) {
        // 音爆：向上穿越 Mach 1；降回 0.97 以下才會重新觸發
        if (!this._super && t.mach >= 1) { this._super = true; this._duck = 0.88; this._shot('boom', 0.95 - 0.35 * inside, heavy ? 0.7 : 1, { lowpass: inside > 0.5 ? 260 : 0 }); }
        else if (this._super && t.mach < 0.97) this._super = false;
        if (t.afterburner > 0.06 && q.afterburner <= 0.06) this._shot('light', 0.75 - 0.25 * inside, 1, { lowpass: lp });
        if (t.scramjet > 0.06 && q.scramjet <= 0.06) { this._shot('light', 0.8, 1.25, { lowpass: lp }); this._shot('boom', 0.4, 1.4, { lowpass: lp }); }
        // 起落架與主翼到位
        if ((t.gear > 0.995 && q.gear <= 0.995) || (t.gear < 0.005 && q.gear >= 0.005)) { this._shot('clunk', 0.5, heavy ? 0.75 : 1, { lowpass: lp && 1800 }); this._shot('clunk', 0.35, heavy ? 0.7 : 0.94, { delay: 0.17, lowpass: lp && 1800 }); }
        if ((t.ramp > 0.99 && q.ramp <= 0.99) || (t.ramp < 0.005 && q.ramp >= 0.005)) { this._shot('thump', 0.45, 0.8, { lowpass: 700 }); this._shot('clunk', 0.45, 0.6, { lowpass: 1400 }); }   // 貨艙門到位
        if ((t.wing > 0.995 && q.wing <= 0.995) || (t.wing < 0.005 && q.wing >= 0.005)) this._shot('clunk', 0.5, 0.8, { lowpass: lp && 1800 });
        // 觸地：下沉率越大越重；兩側主輪先後接地，鼻輪稍後
        if (t.onGround && !q.onGround && t.groundSpeed > 15) {
          const hit = Math.min(1, 0.22 + Math.max(0, -this._sink) / 5), k = heavy ? 0.72 : 1;
          this._shot('thump', hit, k, { lowpass: 900 }); this._shot('chirp', 0.42 * Math.min(1, t.groundSpeed / 70) * (1 - 0.4 * inside), k); this._shot('chirp', 0.32 * (1 - 0.4 * inside), k * 1.07, { delay: 0.09 }); this._shot('clunk', hit * 0.5, k * 0.8, { delay: 0.03, lowpass: 1500 });
          this.touchdown = { sink: -this._sink, time: t.time };
        }
      }
    } else this._super = t.mach >= 1;
    this.prev = { gear: t.gear, flaps: t.flaps, wing: t.wing, ramp: t.ramp, afterburner: t.afterburner, scramjet: t.scramjet, onGround: t.onGround, crashed: t.crashed };
    if (view.ring) this.ring(view.ring);
    const say = this.director.update(dt, this.now(), t, this.config);
    if (say && live) this.alert(say);
  }

  /** 貨運與空投事件：棧板滑動、離艙、張傘、落地評分、送達 */
  cargo(e, distance = 0) {
    if (!this.ctx) return;
    const near = 1 / (1 + distance / 120);
    if (e.type === 'slide') { this._shot('clunk', 0.5, 0.62, { lowpass: 1500 }); this._shot('chirp', 0.12, 0.45, { delay: 0.1, lowpass: 900 }); }
    else if (e.type === 'release') { this._shot('thump', 0.75, 0.6, { lowpass: 600 }); this._shot('clunk', 0.35, 0.5, { delay: 0.05, lowpass: 1200 }); }
    else if (e.type === 'chute') this._shot('thump', 0.5 * near, 1.5, { delay: distance / 340, lowpass: 1400 });
    else if (e.type === 'land') this.ring(e.drop.score >= 50 ? 'pass' : 'miss');
    else if (e.type === 'complete' || e.type === 'delivered') this.ring('finish');
  }

  /** 空中加油事件：接上、脫離、沒接上、加滿 */
  refuel(e) {
    if (!this.ctx) return;
    if (e.type === 'contact') { this._shot('clunk', 0.6, 0.8, { lowpass: 1900 }); this._shot('thump', 0.45, 0.9, { lowpass: 500 }); this._tone(880, 0.05, 0.09, 0.05); }
    else if (e.type === 'disconnect') { this._shot('clunk', 0.5, 1.1, { lowpass: 2200 }); this._shot('chirp', 0.1, 0.5, { delay: 0.05, lowpass: 1000 }); }
    else if (e.type === 'miss') this._shot('clunk', e.why === 'side' ? 0.2 : 0.55, 1.35, { lowpass: 2600 });
    else if (e.type === 'full') this.ring('pass');
  }

  /** 每幀呼叫：播放剛傳到鏡頭的爆炸聲；eye 為鏡頭的絕對座標 */
  hear(dt, eye) {
    for (const { data, distance } of this.field.update(dt, eye)) {
      if (!this.ctx) continue;
      const far = 1 / (1 + distance / 1400), lp = this.inside > 0.5 ? 900 : Math.max(500, 9000 * far * far);      // 越遠越小聲、越悶
      this._shot(this.buffers[data.name] ? data.name : 'blast', data.gain * (0.3 + 0.7 * far), data.rate, { lowpass: lp });
      if (distance < 900) this._shot('thump', 0.7 * data.gain * (1 - distance / 900), 0.6, { lowpass: 260 });              // 近距離爆震，胸口感覺得到
    }
  }

  /** 靶機射擊事件；distance 為事件位置到鏡頭的距離（m）。爆炸聲交給 hear()，依音速延後 */
  range(e, distance = 0) {
    if (e.type === 'blast') this.field.add(e, { gain: 1.2, rate: 0.9 }, FUSE);
    else if (e.type === 'kill') this.field.add(e, { name: 'airblast', gain: e.by === 'missile' ? 1.15 : 0.95, rate: (e.by === 'missile' ? 0.9 : 1.04) + 0.1 * Math.random() });
    else if (e.type === 'impact' || (e.type === 'lost' && !e.free)) this.field.add(e, { name: 'airblast', gain: 0.6, rate: 1.2 });
    if (!this.ctx) return;
    if (e.type === 'bay') { this._shot('thump', 0.32, e.open ? 1.25 : 1, { lowpass: 900 }); this._shot('clunk', 0.4, e.open ? 1.15 : 0.9, { delay: e.open ? 0.02 : 0, lowpass: 1800 }); }
    else if (e.type === 'release') this._shot('clunk', 0.5, 0.7, { lowpass: 1500 });
    else if (e.type === 'blast') {
      if (e.points) { this._tone(1046.5, 0, 0.08, 0.1); if (e.result !== 'near') this._tone(1568, 0.08, 0.16, 0.1); }      // 得分提示音立即響起
    } else if (e.type === 'rwr') { if (this.buffers.rwr) this._shot('rwr', e.level === 'missile' ? 0.34 : 0.22, e.level === 'missile' ? 1.12 : 1, { to: this.n.ui }); }
    else if (e.type === 'launch') { this._shot('launch', 0.95, e.kind === 'srm' ? 1.14 : 1, { lowpass: this.inside > 0.5 ? 2200 : 0 }); this._shot('thump', 0.5, 0.8, { lowpass: 400 }); this._shot('clunk', 0.3, 0.8, { lowpass: 1800 }); }
    else if (e.type === 'kill') { this._tone(1046.5, 0.05, 0.08, 0.1); this._tone(1568, 0.12, 0.16, 0.1); }
    else if (e.type === 'hit') { if (this.now() - (this._ping ?? -1) > 0.045) { this._ping = this.now(); const k = `hit${1 + Math.floor(Math.random() * 3)}`; this._shot(this.buffers[k] ? k : 'ping', 0.42 / (1 + distance / 1500), 0.9 + 0.2 * Math.random()); } }
    else if (e.type === 'locked') for (const s of [0, 0.09, 0.18]) this._tone(1480, s, 0.06, 0.09, { type: 'square' });
    else if (e.type === 'reload') { this._shot('clunk', 0.45, 1.2); this._shot('clunk', 0.4, 0.9, { delay: 0.25 }); }
    else if (e.type === 'low') for (let i = 0; i < 3; i++) this._tone(880, i * 0.2, 0.1, 0.12);
    else if (e.type === 'finish') this.ring(e.reason === 'time' ? 'finish' : 'miss');
  }

  /** 光環事件：通過、錯過、完成 */
  ring(event) {
    if (!this.ctx) return;
    if (event === 'pass') { this._tone(1318.5, 0, 0.09, 0.16); this._tone(1975.5, 0.07, 0.22, 0.15); this._tone(3951, 0.07, 0.12, 0.03); }
    else if (event === 'miss') this._tone(330, 0, 0.18, 0.12, { type: 'triangle', end: 247 });
    else if (event === 'finish') [1046.5, 1318.5, 1568, 2093].forEach((f, i) => this._tone(f, i * 0.11, i === 3 ? 0.5 : 0.14, 0.15));
  }

  /* ───────── 語音警告 ───────── */

  _pickVoice() {
    if (this._voice !== undefined) return this._voice;
    const list = speechSynthesis.getVoices().filter((v) => /^en/i.test(v.lang));
    const like = (re) => list.find((v) => re.test(v.name));
    return (this._voice = like(/zira|aria|jenny|samantha|female|victoria|google us english/i) ?? list.find((v) => v.lang === 'en-US') ?? list[0] ?? null);
  }

  /** 播報警告：先播提示音，再播語音；沒有英文語音時只用合成音 */
  alert(id) {
    const heavy = this.config.category === 'airliner', text = PHRASES[heavy ? 'airliner' : 'fighter'][id];
    if (!text) return;
    this.lastAlert = id;
    const voice = this.speech ? this._pickVoice() : null;
    if (id === 'PULL_UP') {
      if (heavy) for (const s of [0, 0.32]) this._tone(420, s, 0.28, 0.2, { type: 'triangle', end: 1050 });       // 「whoop whoop」
      else if (!voice) for (const s of [0, 0.42]) this._tone(700, s, 0.34, 0.2, { type: 'square', end: 1250 });
    } else if (id === 'STALL') for (let i = 0; i < (voice ? 4 : 12); i++) this._tone(heavy ? 2300 : 1750, i * 0.075, 0.045, 0.09, { type: 'square' }); // 蟋蟀聲
    else if (id === 'OVER_G' && !voice) for (const s of [0, 0.16, 0.32]) this._tone(1100, s, 0.1, 0.16, { type: 'square' });
    else if (id === 'SINK_RATE' && !voice) this._tone(600, 0, 0.5, 0.16, { type: 'triangle', end: 380 });
    if (!voice || this.muted || this.volume === 0) return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.voice = voice; u.lang = voice.lang; u.rate = heavy ? 1.12 : 1.22; u.pitch = heavy ? 0.85 : 1.05; u.volume = Math.min(1, this.volume * 1.15);
    u.onend = u.onerror = () => { this._talking = false; };
    this._talking = true;
    setTimeout(() => { if (this._talking && !this.muted) speechSynthesis.speak(u); }, heavy && id === 'PULL_UP' ? 620 : id === 'STALL' ? 320 : 0);
  }
}
