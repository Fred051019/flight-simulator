/** FlightPanel.js — 左下的即時飛行數據小面板（DOM）。每 0.1 秒更新一次，只讀 telemetry */
import { FCS_NAME } from './HUD.js';

const KT = 1.94384, FT = 3.28084;
const INHIBIT = { MACH_LOW: '需 Mach 3 以上', ALTITUDE_LOW: '需高度 18 km 以上', Q_LOW: '空氣太稀薄', Q_HIGH: '動壓過高，請爬升', INLET_UNSTART: '攻角過大' };
const ENGINE = { TURBINE: '軍用推力', AFTERBURNER: '後燃器', SCRAMJET: '超燃衝壓', PDE: '脈衝爆震', PDE_MAX: '全頻爆震', FLAMEOUT: '熄火' };
const WING = { AUTO: '自動', SPREAD: '手動', STOWED: '手動' };
const num = (v) => Math.round(v).toLocaleString('en');

export class FlightPanel {
  constructor(root) {
    this.root = root;
    this.title = root.appendChild(document.createElement('h2'));
    this.thr = root.appendChild(Object.assign(document.createElement('div'), { id: 'thr' })).appendChild(document.createElement('i'));
    this.list = root.appendChild(document.createElement('dl'));
    this.cells = {};
    this.wait = 0;
  }

  /** 依機型決定要顯示哪些欄位 */
  setAircraft(config) {
    this.config = config;
    this.title.textContent = config.name;
    this.list.replaceChildren(); this.cells = {};
    const add = (id, label, wide) => {
      const dt = document.createElement('dt'), dd = document.createElement('dd'); dt.textContent = label; if (wide) dd.className = 'wide';
      this.list.append(dt, dd); this.cells[id] = { dd, wide, text: '', tone: '' };
    };
    const airliner = config.category === 'airliner';
    [['speed', '空速'], ['mach', '馬赫'], ['alt', '高度'], ['agl', '離地'], ['g', '負載'], ['aoa', '攻角']].forEach(([a, b]) => add(a, b));
    add('engine', '引擎', true);
    if (config.propulsion.scramjet) add('scram', '衝壓', true);
    add('fuel', '燃油', true);
    [['gear', '起落架'], ['flaps', '襟翼'], ['brake', airliner ? '擾流板' : '減速板'], ['fcs', '飛控']].forEach(([a, b]) => add(a, b));
    if (config.geometry.swing) add('wing', '主翼', true);
    if (config.cargo) { add('load', '載重'); add('ramp', '貨艙門'); } else if (config.devices?.ramp) add('ramp', '機腹艙門');
    if (config.devices?.chute) add('chute', '減速傘');
    this.wait = 0;
  }

  _set(id, text, tone = '') {
    const c = this.cells[id];
    if (!c || (c.text === text && c.tone === tone)) return;
    c.text = text; c.tone = tone; c.dd.textContent = text; c.dd.className = `${c.wide ? 'wide ' : ''}${tone}`.trim();
  }

  update(dt, t, input) {
    if ((this.wait -= dt) > 0) return;
    this.wait = 0.1;
    const w = t.warnings;
    this.thr.style.width = `${Math.round(input.throttle * 100)}%`;
    this.thr.style.background = t.scramjet > 0.5 ? 'var(--live)' : t.afterburner > 0.5 ? 'var(--go)' : '';
    this._set('speed', `${num(t.eas * KT)} kt`, w.overspeed ? 'bad' : '');
    this._set('mach', t.mach.toFixed(2));
    this._set('alt', `${num(t.altitude * FT)} ft`);
    this._set('agl', t.agl < 3000 ? `${num(Math.max(0, t.agl))} m` : '—', t.agl < 60 && !t.onGround ? 'on' : '');
    this._set('g', `${t.nz.toFixed(1)} G`, w.overG ? 'bad' : '');
    this._set('aoa', `${t.alpha.toFixed(1)}°`, w.stall ? 'bad' : '');
    this._set('engine', `${this.config.category === 'airliner' && t.engineMode === 'TURBINE' ? '推力' : ENGINE[t.engineMode] ?? t.engineMode} ${Math.round(input.throttle * 100)}%　${num(t.thrust / 1000)} kN`, w.flameout ? 'bad' : t.afterburner > 0.5 ? 'on' : '');
    this._set('scram', t.scramjet > 0.5 ? '運轉中' : input.scramjet ? `待命：${INHIBIT[t.scramjetInhibit] ?? '點火中'}` : '關', t.scramjet > 0.5 ? 'cool' : input.scramjet ? 'on' : '');
    const min = t.fuelFlow > 0.01 ? t.fuel / t.fuelFlow / 60 : Infinity;
    this._set('fuel', `${(t.fuel / 1000).toFixed(1)} t${min < 600 ? `（約 ${Math.round(min)} 分）` : ''}`, t.fuel < this.config.mass.maxFuel * 0.06 ? 'bad' : '');
    this._set('gear', t.gear > 0.99 ? '放下' : t.gear < 0.01 ? '收起' : '作動中', w.gearOverspeed ? 'bad' : t.gear > 0.01 ? 'on' : '');
    this._set('flaps', `${Math.round(t.flaps * 100)}%`, w.flapOverspeed ? 'bad' : t.flaps > 0.01 ? 'on' : '');
    this._set('brake', t.airbrake > 0.05 ? '開' : '關', t.airbrake > 0.05 ? 'on' : '');
    this._set('load', t.cargoMass ? `${(t.cargoMass / 1000).toFixed(1)} t` : '空艙');
    this._set('ramp', t.ramp > 0.98 ? '開啟' : t.ramp < 0.01 ? '關閉' : '作動中', w.rampOverspeed ? 'bad' : t.ramp > 0.01 ? 'on' : '');
    this._set('fcs', FCS_NAME[t.fcsMode], t.fcsMode === 'NORMAL' ? '' : 'on');
    if (this.cells.chute) this._set('chute', t.chuteOut ? (t.chute > 0.6 ? '張開' : '拖曳中') : '已收妥', t.chuteOut ? 'on' : '');
    const swing = this.config.geometry.swing;
    if (swing?.style === 'aft') this._set('wing', `後掠 ${Math.round(swing.sweepFrom + (swing.sweepTo - swing.sweepFrom) * t.wing)}°（${WING[t.wingMode]}）`, t.wing > 0.01 ? 'cool' : '');
    else this._set('wing', `${t.wing > 0.99 ? '向前收起' : t.wing < 0.01 ? '展開' : '作動中'}（${WING[t.wingMode]}）`, t.wing > 0.01 ? 'cool' : '');
  }
}
