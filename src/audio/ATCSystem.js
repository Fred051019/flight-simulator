/**
 * ATCSystem.js — 塔台與進場管制的無線電
 *
 * AtcController  純邏輯：依飛行階段產生通話內容（字幕與口語兩種寫法），可在 Node 測試
 * AtcVoices      預錄語音（assets/atc，由開源的 Kokoro 語音模型產生），每座機場兩位管制員
 * RadioVoice     發聲：按鍵「咔」聲、窄頻雜訊，錄音經無線電濾波後播出
 *
 * 錄音載入失敗時退回瀏覽器的 speechSynthesis（該聲音無法接進 Web Audio，因此不經濾波）。
 */
const CALLSIGNS = {
  'a350-1000-gold': ['STARLUX', '801'], 'a350-1000-silver': ['STARLUX', '802'], 'b787-9': ['SKYLINE', '787'],
  'f-16c': ['VIPER', '11'], 'fa-18e': ['RHINO', '21'], 'f-15ex': ['EAGLE', '31'], 'f-35a': ['PANTHER', '41'], 'f-22': ['RAPTOR', '51'], darkstar: ['DARKSTAR', '1'], 'fa-37': ['TALON', '71'],
  rafale: ['RAFALE', '61'], typhoon: ['TYPHOON', '81'], 'gripen-e': ['GRIPEN', '91'], 'c-5m': ['GALAXY', '5'], 'c-17': ['CARGO', '17'],
  'b-1b': ['LANCER', '1'], 'b-2': ['SPIRIT', '2'], 'b-52h': ['STRATO', '52'],
};
const DIGIT = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'niner'];
const pad = (v) => String(v).padStart(3, '0');
export const spell = (s) => [...String(s)].map((c) => DIGIT[c] ?? c).join(' ');
const SIDE = { L: 'left', R: 'right', C: 'center' };
const runwaySay = (r) => `${spell(r.replace(/\D/g, ''))}${/[LRC]$/.test(r) ? ` ${SIDE[r.slice(-1)]}` : ''}`;
/** 高度口語：5,000 → five thousand；3,500 → three thousand five hundred */
const feetSay = (v) => { const k = Math.floor(v / 1000), h = Math.round((v % 1000) / 100); return `${k ? `${spell(k)} thousand` : ''}${h ? ` ${DIGIT[h]} hundred` : ''}`.trim(); };
const headingOf = (deg) => { const v = Math.round((((deg % 360) + 360) % 360) / 5) * 5; return pad(v === 0 ? 360 : v); };

/** 語音片段：[代號, 口語文字]。代號對應 assets/atc 的錄音，每一段都在語氣停頓處切開 */
const windSay = (a) => `wind ${spell(pad(a.wind.magnetic))} at ${spell(a.wind.speed)} knots, runway ${runwaySay(a.runway.name)}`;
/** 管制通話。text 為英文字幕，parts 為口語片段（前面另加呼號），zh 為中文說明 */
export const PHRASES = {
  takeoff: (c, a) => ({
    who: `${a.facility} Tower`, text: `${c}, wind ${pad(a.wind.magnetic)} at ${a.wind.speed} knots, runway ${a.runway.name}, cleared for takeoff.`,
    parts: [['takeoff', `${windSay(a)}, cleared for takeoff.`]], zh: `風向 ${pad(a.wind.magnetic)}、${a.wind.speed} 節，跑道 ${a.runway.name} 准許起飛`,
  }),
  departure: (c, a, heading) => ({
    who: `${a.facility} Departure`, text: `${c}, contact departure, turn heading ${heading}, climb and maintain flight level 350.`,
    parts: [['contact', 'contact departure,'], [`h${heading}`, `turn heading ${spell(heading)},`], ['climb', 'climb and maintain flight level three five zero.']],
    zh: `轉向航向 ${heading}，爬升並保持 FL350（35,000 英尺）`,
  }),
  approach: (c, a, feet) => ({
    who: `${a.facility} Approach`, text: `${c}, cleared ILS runway ${a.runway.name} approach, maintain ${feet.toLocaleString('en')} feet until established.`,
    parts: [['approach', `cleared I L S runway ${runwaySay(a.runway.name)} approach, maintain ${feetSay(feet)} feet until established.`]],
    zh: `准許 ILS 跑道 ${a.runway.name} 進場，攔截下滑道前保持 ${feet.toLocaleString('en')} 英尺以上`,
  }),
  land: (c, a) => ({
    who: `${a.facility} Tower`, text: `${c}, wind ${pad(a.wind.magnetic)} at ${a.wind.speed} knots, runway ${a.runway.name}, cleared to land.`,
    parts: [['land', `${windSay(a)}, cleared to land.`]], zh: `風向 ${pad(a.wind.magnetic)}、${a.wind.speed} 節，跑道 ${a.runway.name} 准許降落`,
  }),
  around: (c, a, feet) => ({
    who: `${a.facility} Tower`, text: `${c}, go around, climb and maintain ${feet.toLocaleString('en')} feet.`,
    parts: [['around', `go around, climb and maintain ${feetSay(feet)} feet.`]], zh: `重飛，爬升並保持 ${feet.toLocaleString('en')} 英尺，再次對準跑道`,
  }),
  welcome: (c, a) => ({
    who: `${a.facility} Tower`, text: `${c}, welcome to ${a.welcome}, exit runway when able, contact ground.`,
    parts: [['welcome', `welcome to ${a.welcome}, exit runway when able, contact ground.`]], zh: `歡迎抵達${a.name}，可脫離時離開跑道並聯絡地面管制`,
  }),
};
/** 離場與進場管制（radar）和塔台（tower）是不同的管制員 */
const ROLE = { departure: 'radar', approach: 'radar' };
const callSay = ([name, number]) => `${name[0]}${name.slice(1).toLowerCase()} ${spell(number)}`.replace('Starlux', 'Star lux');

/** 一座機場需要的全部錄音，供 tools/atc-voices 產生音檔 */
export function voiceScript(a) {
  const list = [], add = (role, key, say) => list.push({ role, key: `${role}.${key}`, say }), feet = interceptAltitude(a);
  for (const role of ['tower', 'radar']) for (const c of Object.values(CALLSIGNS)) add(role, c.join(''), `${callSay(c)},`);
  for (const [id, make] of Object.entries(PHRASES)) for (const [key, say] of make('', a, id === 'departure' ? '360' : feet).parts) if (key !== 'h360') add(ROLE[id] ?? 'tower', key, say);
  for (let h = 5; h <= 360; h += 5) add('radar', `h${pad(h)}`, `turn heading ${spell(pad(h))},`);
  return list;
}

/** 進場前保持高度：一般 3,000 ft；標高較高的機場改為場面上方約 2,500 ft */
export const interceptAltitude = (a) => Math.max(3000, Math.ceil((a.elevation / 0.3048 + 2500) / 500) * 500);

/** 無線電呼號，供加油機的通話使用 */
export const callSign = (config) => (CALLSIGNS[config.id] ?? ['FLIGHT', '1']).join(' ');

export class AtcController {
  constructor() { this.phase = 'off'; this.wait = 0; }

  /** @param {'runway'|'air'|'approach'} start 開始位置 */
  reset(config, nav, start) {
    this.call = CALLSIGNS[config.id] ?? ['FLIGHT', '1'];
    this.nav = nav; this.wait = 0;
    this.phase = !nav.active ? 'off' : start === 'runway' ? 'ready' : start === 'approach' ? 'inbound' : 'enroute';
  }

  /** 換目的地後：重新等候進場 */
  reroute() { if (this.phase !== 'off' && this.phase !== 'ready' && this.phase !== 'takeoff') this.phase = 'enroute'; }

  /** @returns {null|{ id:string, who:string, text:string, say:string, zh:string, airport:string, keys:string[] }} keys 為依序播放的錄音片段 */
  update(dt, t) {
    const { nav } = this, s = nav.state;
    if (this.phase === 'off' || t.crashed || s.distance === undefined) return null;
    const say = (id, next, airport, extra) => {
      const { parts, ...m } = PHRASES[id](this.call.join(' '), airport, extra), role = ROLE[id] ?? 'tower', call = callSay(this.call);
      this.phase = next; this.wait = 0;
      return { id, ...m, airport: airport.id, say: `${call}, ${parts.map((q) => q[1]).join(' ')}`, keys: [this.call.join(''), ...parts.map((q) => q[0])].map((k) => `${role}.${k}`) };
    };
    this.wait += dt;
    if (nav.landed && this.phase !== 'done' && this.phase !== 'ready') { if ((this.down = (this.down ?? 0) + dt) > 2.5) { this.down = 0; return say('welcome', 'done', nav.arr); } return null; }
    this.down = 0;
    switch (this.phase) {
      case 'ready': if (!t.onGround) { this.phase = 'takeoff'; break; } if (this.wait > 2.2) return say('takeoff', 'takeoff', nav.dep); break;
      case 'takeoff': if (!t.onGround && t.agl > 2000 * 0.3048) return say('departure', nav.local ? 'circuit' : 'enroute', nav.dep, headingOf(s.bearing)); break;
      // 本場飛行：離開一段距離、回頭對準跑道才給進場許可
      case 'circuit': if (this.wait > 25 && s.inbound && s.out > 7000) return say('approach', 'approach', nav.arr, interceptAltitude(nav.arr)); break;
      case 'enroute': case 'inbound': if (s.distance < 30 && !t.onGround && this.wait > 3) return say('approach', 'approach', nav.arr, interceptAltitude(nav.arr)); break;
      case 'approach': if (s.inbound && s.out < 9 * 1852 && this.wait > 14) return say('land', 'final', nav.arr); break;
      case 'final': if (s.out < -900 && t.agl > 60) return say('around', 'approach', nav.arr, interceptAltitude(nav.arr)); break;
      case 'done': if (!t.onGround && t.agl > 600) this.phase = 'circuit'; break;
      default:
    }
    return null;
  }

  /** 進場階段：HUD 顯示下滑道光框 */
  get guiding() { return this.phase === 'approach' || this.phase === 'final'; }
}

const CLIP_RATE = 16000, GAP = 0.07;

/** 柔和削波：模擬無線電發射機的壓縮與失真 */
function driveCurve() { const v = new Float32Array(1024); for (let i = 0; i < v.length; i++) { const x = (i / 511.5) - 1; v[i] = Math.tanh(2.4 * x) / Math.tanh(2.4); } return v; }

/** 塔台錄音：每座機場一個音檔（兩位管制員），依片段代號取用 */
export class AtcVoices {
  constructor(base = './assets/atc/') { this.base = base; this.packs = new Map(); }

  _index() { return (this.index ??= fetch(`${this.base}index.json`).then((r) => { if (!r.ok) throw new Error(`index ${r.status}`); return r.json(); }).catch((e) => { this.index = null; throw e; })); }

  /** 載入這些機場的錄音，並釋放其他機場的 */
  async load(ids) {
    for (const id of this.packs.keys()) if (!ids.includes(id)) this.packs.delete(id);
    await Promise.all(ids.map(async (id) => {
      if (this.packs.has(id)) return;
      const pack = { clips: null, buffer: null };
      this.packs.set(id, pack);
      try {
        const [index, data] = await Promise.all([this._index(), fetch(`${this.base}${id}.mp3`).then((r) => { if (!r.ok) throw new Error(`${id} ${r.status}`); return r.arrayBuffer(); })]);
        pack.buffer = await new OfflineAudioContext(1, 1, CLIP_RATE).decodeAudioData(data);       // 以 16 kHz 解碼，節省記憶體
        pack.clips = index[id];
      } catch (e) { console.warn('無法載入塔台錄音，改用瀏覽器語音', e); if (this.packs.get(id) === pack) this.packs.delete(id); }
    }));
  }

  /** @returns {null|{ buffer:AudioBuffer, clips:[number,number][], seconds:number }} 每段為 [開始, 長度] */
  find(m) {
    const p = this.packs.get(m.airport), clips = p?.clips && m.keys.map((k) => p.clips[k]);
    return clips && clips.every(Boolean) ? { buffer: p.buffer, clips, seconds: clips.reduce((s, c) => s + c[1] + GAP, 0) } : null;
  }
}

export class RadioVoice {
  /** @param {import('./FlightAudioEngine.js').FlightAudioEngine} audio 共用音量、靜音與音訊節點 */
  constructor(audio) { this.audio = audio; this.voices = new AtcVoices(); this.message = null; this.until = 0; }

  _voice() {
    if (this._picked !== undefined && this._picked) return this._picked;
    const list = speechSynthesis.getVoices().filter((v) => /^en/i.test(v.lang)), alert = this.audio._pickVoice();
    const like = (re) => list.find((v) => re.test(v.name) && v !== alert);
    return (this._picked = like(/guy|david|mark|daniel|alex|male|ryan|google uk english male/i) ?? list.find((v) => v !== alert) ?? list[0] ?? null);
  }

  /** 無線電背景：300～3,400 Hz 的窄頻雜訊；開始與結束各一聲按鍵「滋—咔」 */
  _open(seconds) {
    const a = this.audio, c = a.ctx, now = a.now();
    this._close();
    const out = a._gain(0, a.n.ui), hi = a._filter('highpass', 380, 0.7, a._filter('lowpass', 2900, 0.8, out)), s = a._loop(a.buffers.white, hi, 1, Math.random() * 3);
    out.gain.setValueAtTime(0.11, now); out.gain.setTargetAtTime(0.02, now + 0.09, 0.05);
    this._click(now);
    this.bed = { out, s, c };
    this.timer = setTimeout(() => this._close(), seconds * 1000 + 6000);          // 語音沒有回報結束時的保險
  }
  _click(at) {
    const a = this.audio, c = a.ctx, s = c.createBufferSource(), g = a._gain(0, a.n.ui), f = a._filter('bandpass', 1900, 1.6, g);
    s.buffer = a.buffers.white; s.connect(f); g.gain.setValueAtTime(0.55, at); g.gain.exponentialRampToValueAtTime(0.001, at + 0.035);
    s.start(at, 0.7); s.stop(at + 0.05); s.onended = () => g.disconnect();
  }
  _close() {
    clearTimeout(this.timer);
    const b = this.bed; if (!b) return;
    this.bed = null;
    const now = this.audio.now();
    b.out.gain.cancelScheduledValues(now); b.out.gain.setValueAtTime(0.13, now); b.out.gain.setTargetAtTime(0, now + 0.13, 0.02);
    this._click(now + 0.13); b.s.stop(now + 0.35); b.s.onended = () => b.out.disconnect();
  }

  /** 錄音經過窄頻濾波、削波與壓縮，得到航空無線電的音色 */
  _speak(clip, at) {
    const a = this.audio, c = a.ctx, out = a._gain(0.58, a.n.ui), press = c.createDynamicsCompressor(), drive = c.createWaveShaper();
    press.threshold.value = -26; press.ratio.value = 8; press.attack.value = 0.004; press.release.value = 0.12;
    drive.curve = (this.curve ??= driveCurve());
    press.connect(a._filter('highpass', 330, 0.7, a._filter('highpass', 330, 0.7, drive)));
    drive.connect(a._filter('peaking', 1700, 0.8, a._filter('lowpass', 3100, 0.8, a._filter('lowpass', 3300, 0.7, out)))).gain.value = 4;
    const list = clip.clips.map(([from, length]) => { const s = c.createBufferSource(); s.buffer = clip.buffer; s.connect(press); s.start(at, from, length); at += length + GAP; return s; });
    const speech = (this.speech = { out, list });
    list.at(-1).onended = () => { out.disconnect(); if (this.speech === speech) { this.speech = null; this._close(); } };
  }

  /** 播出一則通話；字幕至少顯示到語音結束 */
  play(m) {
    this.stop();
    const a = this.audio, clip = this.voices.find(m), seconds = clip ? clip.seconds + 0.5 : 1.2 + m.say.length * 0.062;
    this.message = m; this.until = performance.now() + seconds * 1000 + 2500;
    if (!a.ready || a.muted || a.volume === 0) return;
    this._open(seconds);
    if (clip) { this._speak(clip, a.now() + 0.22); return; }
    const voice = a.speech ? this._voice() : null, end = () => { if (this.utterance === u) { this.utterance = null; this._close(); } };
    if (!voice) { clearTimeout(this.timer); this.timer = setTimeout(() => this._close(), Math.min(seconds, 1.4) * 1000); return; }
    const u = (this.utterance = new SpeechSynthesisUtterance(m.say));
    u.voice = voice; u.lang = voice.lang; u.rate = 1.12; u.pitch = 0.92; u.volume = Math.min(1, a.volume * 1.1);
    u.onend = u.onerror = end;
    setTimeout(() => { if (this.utterance === u && !a.muted) speechSynthesis.speak(u); }, 260);
  }

  stop() {
    this.message = null;
    if (this.speech) { const { out, list } = this.speech; this.speech = null; for (const s of list) { s.onended = null; s.stop(); } out.disconnect(); }
    if (this.utterance) { this.utterance = null; if (this.audio.speech) speechSynthesis.cancel(); } if (this.bed) this._close();
  }

  /** 目前應顯示的字幕 */
  get subtitle() { if (this.message && !this.utterance && !this.speech && performance.now() > this.until) this.message = null; return this.message; }
}
