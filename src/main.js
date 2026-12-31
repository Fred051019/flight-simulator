/**
 * main.js — 主迴圈與介面整合
 *
 * 每幀順序（資料單向流動）：
 *   1. input/InputManager（或 flight/Autopilot）──setInput──▶ 2. physics/FlightPhysicsEngine.update(dt)
 *      時間倍速 4x、16x 是把這一步重複執行，物理步長仍為 120 Hz
 *      （物理以 120 Hz 固定步前進，每步經 groundHeight 回呼查詢 world/terrainHeight）
 *   ──位置──▶ world/NavigationSystem.update（經緯度、磁航向、ILS 偏差、風）──▶ audio/ATCSystem（塔台通話）
 *   ──▶ gameplay/CargoSystem.update：棧板滑出與重心寫回 setCargo()，離艙後的降落傘下降、落點與觸地評分
 *   ──▶ gameplay/TargetRange.update：彈艙、機砲、追蹤飛彈、靶機與計分（只讀取飛機狀態）
 *   ──telemetry、姿態──▶ 3. render/SceneManager.update：
 *      浮動原點 → 飛機 → 攝影機 → 座艙儀表 → 天空 → 地形與機場 → 氣動特效 → 棧板、降落傘與煙霧 → 靶機與爆炸 → 峽谷光環計分
 *   ──▶ 4. SceneManager.render ──▶ 5. ui/HUD、ui/FlightPanel ──▶ 6. audio/FlightAudioEngine.update
 */
import { Vector3 } from 'three';
import { FlightPhysicsEngine } from './physics/FlightPhysicsEngine.js';
import { AIRCRAFT_CONFIGS, AIRCRAFT_GROUPS, getAircraftConfig } from './config/AircraftConfigs.js';
import { getSurfaceHeight, groundHeightNED, isWater } from './world/terrainHeight.js';
import { DROP_ZONES } from './world/dropZones.js';
import { CargoSystem, HARD_TOUCHDOWN } from './gameplay/CargoSystem.js';
import { SEATS, crewsOf, getCrew, sightOf, suitOf } from './config/CrewConfigs.js';
import { isBomber } from './config/WeaponLayouts.js';
import { TargetRange } from './gameplay/TargetRange.js';
import { CarrierDeck, RUNWAY as SHIP } from './carrier/carrierDeck.js';
import { CarrierOps } from './carrier/CarrierOps.js';
import { RefuelSystem, tankerCall } from './gameplay/RefuelSystem.js';
import { RefuelPilot } from './flight/RefuelPilot.js';
import { REFUEL, reach, refuelsNeeded } from './config/RefuelConfigs.js';
import { PilotStrain, blackoutGradient } from './flight/PilotStrain.js';
import { WaterContact } from './flight/WaterContact.js';
import { RING_HEIGHT } from './world/canyonCourse.js';
import { AIRPORTS, AIRPORT_IDS, getAirport } from './world/GlobalAirportDatabase.js';
import { NavigationSystem, canReach, relocate } from './world/NavigationSystem.js';
import { GeoData } from './world/GeoData.js';
import { GeoImagery } from './world/GeoImagery.js';
import { airportSpec } from './world/AirportBuilder.js';
import { Autopilot, cruiseMach } from './flight/Autopilot.js';
import { AtcController, RadioVoice, callSign } from './audio/ATCSystem.js';
import { SPAWNS, airdropInit, bombingInit, carryOver, prepareSpawn } from './flight/spawns.js';
import { SceneManager, QUALITY } from './render/SceneManager.js';
import { LoadGovernor, LOAD_LEVELS } from './render/LoadGovernor.js';
import { FrameQueue } from './render/FrameQueue.js';
import { TIMES_OF_DAY } from './render/AtmosphereSky.js';
import { FlightAudioEngine } from './audio/FlightAudioEngine.js';
import { ACTIONS, Bindings } from './input/bindings.js';
import { InputManager } from './input/InputManager.js';
import { TouchControls, isTouchDevice } from './input/TouchControls.js';
import { KeySettings } from './ui/KeySettings.js';
import { PhoneDialog } from './ui/PhoneDialog.js';
import { PhoneFeed } from './input/phoneTelemetry.js';
import { FlightPanel } from './ui/FlightPanel.js';
import { cautions, CockpitHUD, CRASH_TEXT, FCS_NAME } from './ui/HUD.js';

const TOUCH = isTouchDevice();                                  // 手機與平板：改用觸控介面
const $ = (id) => document.getElementById(id);
const el = (tag, text, props = {}) => Object.assign(document.createElement(tag), { textContent: text }, props);

const ABOUT = {
  'a350-1000-gold': '長程廣體客機，兩具 Trent XWB-97。慣性大，轉彎要提早。',
  'a350-1000-silver': '與空山金同型，換上亮銀塗裝。',
  'b787-9': '長程廣體客機，適合練習起降。',
  'fa-18e': '艦載機，低速高攻角穩定，起落架耐重落地。峽谷低飛首選。',
  'f-16c': '輕巧單發戰機，滾轉每秒約 300°，反應最靈敏。',
  'f-15ex': '重型雙發戰機，爬升最快，極速 Mach 2.5。',
  'f-35a': '單發隱形戰機，沒有抬頭顯示器，改用頭盔顯示。',
  'f-22': '向量噴嘴，低速拉滿桿可達 60° 攻角。',
  darkstar: '爬升到 18 km 以上點燃超燃衝壓，目標 Mach 10。',
  'fa-37': '超音速時主翼向前收起，15 G 機動。',
  rafale: '雙發三角翼加近耦合鴨翼，低速高攻角仍能持續轉彎。',
  typhoon: '雙發三角翼加長耦合鴨翼，不開後燃器就能超音速巡航。',
  'gripen-e': '單發輕型戰機，全動式鴨翼，短跑道就能起降。',
  'c-5m': '四發超大型運輸機，滿載超過 350 噸。轉彎與減速都要很早開始。',
  'c-17': '四發運輸機，吹氣襟翼可低速進場，適合低空空投。',
  'b-1b': '可變後掠翼，依馬赫數由 15° 收到 67.5°，四具後燃器。',
  'b-2': '沒有尾翼的飛翼，靠翼尖開裂式方向舵控制偏航。',
  'b-52h': '八具引擎、56 公尺長翼。落地後按減速板鍵會放出減速傘。',
};
const STICKS = { stick: { name: '觸控搖桿' }, tilt: { name: '傾斜手機' } };
const INVERTS = { 0: { name: '往下拉抬頭' }, 1: { name: '往上推抬頭' } };
const SIZES = { s: { name: '小' }, m: { name: '中' }, l: { name: '大' } };
const VIEWS = { cockpit: { name: '駕駛艙' }, chase: { name: '追尾' } };
const ASSISTS = { on: { name: '開啟：自動穩住飛機' }, off: { name: '關閉：全手動' } };
const CAPTIONS = { on: { name: '顯示' }, off: { name: '隱藏' } };
const RINGS = { 80: { name: '低 80 m' }, 120: { name: '中 120 m' }, 180: { name: '高 180 m' }, 240: { name: '很高 240 m' } };
const BOMBING = { name: '轟炸靶場', training: true };
const AIRDROP = { name: '低空空投', hint: '目標在正前方 7.5 公里，按 O 開貨艙門', training: true };
const CARGO_MODES = { freight: { name: '貨運' }, airdrop: { name: '空投' }, empty: { name: '空機' } };
const TRAINING = 'TRAIN', WARPS = [1, 4, 16];
const EXTRA_STARTS = Object.fromEntries(Object.entries(SPAWNS).filter(([, v]) => !v.quick || v.ship));

const store = { // 只記住偏好設定；瀏覽器不允許儲存時照常運作
  get(k, d) { try { return localStorage.getItem(`flightsim_${k}`) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(`flightsim_${k}`, v); } catch { /* 無法儲存 */ } },
};
const valid = (v, table, d) => (v in table ? v : d);
const choice = {
  aircraft: valid(store.get('aircraft', 'a350-1000-gold'), AIRCRAFT_CONFIGS, 'a350-1000-gold'),
  dep: valid(store.get('dep', 'TPE'), { ...AIRPORTS, [TRAINING]: 1 }, 'TPE'),
  arr: valid(store.get('arr', 'HND'), AIRPORTS, 'HND'),
  start: 'runway',
  time: valid(store.get('time', 'morning'), TIMES_OF_DAY, 'morning'),
  quality: valid(store.get('quality', TOUCH ? 'mobile' : 'medium'), QUALITY, 'medium'),
  caption: valid(store.get('caption', 'on'), CAPTIONS, 'on'),
  assist: valid(store.get('assist', 'on'), ASSISTS, 'on'),
  view: valid(store.get('view', 'chase'), VIEWS, 'chase'),
  cargo: valid(store.get('cargo', 'freight'), CARGO_MODES, 'freight'), load: Math.min(2, Math.max(0, Number(store.get('load', '1')) || 0)), zone: valid(store.get('zone', 'desert'), DROP_ZONES, 'desert'),
  touchMode: valid(store.get('touchMode', 'stick'), STICKS, 'stick'), touchInvert: valid(store.get('touchInvert', '0'), INVERTS, '0'),
  ring: store.get('ring', String(RING_HEIGHT.default)),
};

/** state：loading 載入中、ready 停在跑道等待開始、flying、paused、menu 設定開啟 */
const app = { sim: null, scene: null, state: 'loading', started: false, crashShown: false, overlay: { cockpit: false, pilot: false, outside: true }, bare: false, toast: null };
const hud = new CockpitHUD($('hud'));
const panel = new FlightPanel($('data'));
const audio = new FlightAudioEngine({ volume: Number(store.get('volume', '70')) / 100, muted: store.get('muted', '') === '1' });
const bindings = new Bindings(store);
const input = new InputManager(bindings, (a) => actions[a]?.(), store);
let keySettings = null;
const TOUCH_NAMES = { ramp: '艙門', autopilot: '自駕', refuel: '加油機', carrier: '彈射' };
/** 操作提示：鍵盤說按鍵，觸控說按鈕名稱 */
const how = (id) => (TOUCH ? `點「${TOUCH_NAMES[id]}」` : `按 ${bindings.short(id)}`);
const nav = new NavigationSystem(), water = new WaterContact(), autopilot = new Autopilot(groundHeightNED), atc = new AtcController(), cargo = new CargoSystem(groundHeightNED, (n, e) => isWater(e, -n)), radio = new RadioVoice(audio), range = new TargetRange(getSurfaceHeight, Math.random, isWater), geo = new GeoData(), imagery = new GeoImagery(geo);

const deck = new CarrierDeck(), ship = new CarrierOps(deck);      // 飛天航母「雲脊號」：只在試飛場世界
const strain = new PilotStrain();
const refuel = new RefuelSystem(), wingman = new RefuelPilot();   // 空中加油：狀態與隊形控制
const toast = (text, ms = 2600) => { app.toast = { text, until: performance.now() + ms }; };

/** 座艙、飛行員特寫與機外視角各自記住要不要顯示刻度 */
const overlayKey = (mode) => (mode === 'cockpit' || mode === 'pilot' ? mode : 'outside');

const actions = {
  camera: () => app.scene.cameraController.next(),
  viewCockpit: () => app.scene.cameraController.setMode('cockpit'),
  viewChase: () => app.scene.cameraController.setMode('chase'),
  viewOrbit: () => app.scene.cameraController.setMode('orbit'),
  viewPilot: () => { const c = app.scene.cameraController; if (c.pilot) c.setMode('pilot'); else toast('這款飛機沒有飛行員特寫，請改選戰機', 2200); },
  padlock: () => togglePadlock(),
  glance: () => app.scene.cameraController.glance(),
  overlay: () => { const m = overlayKey(app.scene.cameraController.mode); app.overlay[m] = !app.overlay[m]; },
  ui: () => { app.bare = !app.bare; document.body.classList.toggle('bare', app.bare); if (app.bare) toast(`按 ${bindings.short('ui')} 顯示介面`, 1800); },
  ringUp: () => setRing(app.scene.challenge.height + RING_HEIGHT.step, true),
  ringDown: () => setRing(app.scene.challenge.height - RING_HEIGHT.step, true),
  pause: () => { if (app.state === 'flying') app.state = 'paused'; else if (app.state === 'paused') app.state = 'flying'; else if (app.state === 'ready') begin(); else if (app.state === 'menu') resume(); },
  restart: () => again(),
  mute: () => { const m = audio.toggleMute(); store.set('muted', m ? '1' : ''); showSound(); if (app.state !== 'ready') toast(m ? '已靜音' : '聲音開啟', 1200); },
  fcs: () => { const m = ['NORMAL', 'UNLIMITED', 'DIRECT']; app.sim.setFcsMode(m[(m.indexOf(app.sim.fcs.mode) + 1) % 3]); toast(`飛控：${FCS_NAME[app.sim.fcs.mode]}`, 1600); },
  brake: () => { if (cargo.active && app.state === 'flying' && !app.sim.telemetry.onGround) actions.dropCargo(); },      // 地面上同一個鍵是輪煞
  dropCargo: () => { if (app.state !== 'flying' || app.sim.crashed) return; const why = cargo.release(app.sim); if (why) toast(why === '先打開貨艙門' ? `先打開貨艙門：${how('ramp')}` : why, 2200); },
  range: () => toggleRange(),
  gun: () => { if (app.state === 'flying' && !range.armed) rangeHint(); },
  ramp: () => { const w = range.weapons; if (app.state === 'flying' && range.armed && !w.hasBay) toast('這架飛機的飛彈都掛在外面，沒有彈艙', 1800); else if (app.state === 'flying' && range.armed) toast(input.state.ramp ? '彈艙開啟' : '彈艙關閉', 1400); },
  missile: () => fire(range.bombing ? 'bomb' : 'lrm'), missileShort: () => fire('srm'),
  nextTarget: () => { if (app.state === 'flying') range.next(); },
  refuel: () => callTanker(),
  autopilot: () => (refuel.active ? setAutoRefuel(!app.autoRefuel) : autopilot.on ? releaseAutopilot('自動駕駛解除') : engageAutopilot()),
  warpUp: () => setWarp(WARPS[Math.min(2, WARPS.indexOf(nav.warp) + 1)]), warpDown: () => setWarp(WARPS[Math.max(0, WARPS.indexOf(nav.warp) - 1)]),
  skip: () => skipToApproach(),
  warpNext: () => setWarp(WARPS[(WARPS.indexOf(nav.warp) + 1) % 3]),
  primary: () => { if (app.state === 'ready') begin(); else if (app.state === 'flying' && app.crashShown) again(); else if (app.state === 'paused') app.state = 'flying'; else if (app.state === 'menu') resume(); },   // 手機中央的大按鈕
  menu: () => { if (keySettings?.isOpen) keySettings.close(); else if (app.state === 'menu') resume(); else if (app.state !== 'loading') openMenu(); },
  spawn1: () => startFlight('runway'), spawn2: () => startFlight('cruise'), spawn3: () => startFlight('canyon'), spawn4: () => startFlight('strato'),
  spawn5: () => startFlight('landing'), spawn6: () => startFlight('carrier'),
  carrier: () => { if (app.state !== 'flying' || app.sim.crashed) return; const why = ship.press(app.sim); if (ship.state === 'tow') { app.sim.setInput({ throttle: 0, afterburner: false }); input.hold(app.sim.input); } if (why) toast(why, 2400); },
};

/* ───────── 航線 ───────── */

/** 建立目前選擇的世界；已是同一條航線時略過 */
async function loadWorld() {
  const key = choice.dep === TRAINING ? TRAINING : `${choice.dep}>${choice.arr}`;
  if (app.world === key) return;
  if (choice.dep === TRAINING) { app.scene.setWorld(null); nav.setRoute(null, null, null); progress('準備雲脊號', 0.1); await app.scene.carrier.build(); } else {
    const a = getAirport(choice.dep), b = getAirport(choice.arr);
    try { await buildRoute(a, b, await geo.region(a, b, (v) => progress('載入地形資料', v * 0.5)), a); } catch (e) {
      console.error(e);
      choice.dep = TRAINING; app.scene.setWorld(null); nav.setRoute(null, null, null); await app.scene.carrier.build(); deck.active = true; toast('無法載入地球資料，改用試飛場', 6000);
      app.world = TRAINING; renderRoute(); return;
    }
  }
  app.world = key; deck.active = choice.dep === TRAINING;
  renderRoute();
}

/** @param {{lat,lon}} here 全球影像視窗的中心 */
async function buildRoute(a, b, region, here) {
  progress('載入衛星影像', 0.55);
  await imagery.setRoute(a.id, b.id, region.frame);
  await imagery.follow(here.lat, here.lon, true);
  nav.setRoute(a, b, region);
  radio.voices.load([...new Set([a.id, b.id])]);                 // 在背景載入，不延後開始飛行
  const ends = a === b ? [a] : [a, b];
  app.scene.setWorld({ region, imagery, ends, specs: ends.map((q, i) => airportSpec(q, region.fields[i], nav.frame)), frame: nav.frame });
  app.north = 0; app.blocksAt = null;
}

/** 飛行途中：影像視窗、遠處地形資料與太陽方位跟著飛機走 */
function followRoute() {
  const s = nav.state;
  if (!nav.active || s.lat === undefined) return;
  imagery.follow(s.lat, s.lon).catch((e) => console.warn(e));
  if (Math.abs(s.convergence - app.north) > 0.5) { app.north = s.convergence; app.scene.atmosphere.setNorth(s.convergence); }
  if (!app.blocksAt || Math.hypot(s.x - app.blocksAt.x, s.z - app.blocksAt.z) > 200e3) {
    app.blocksAt = { x: s.x, z: s.z };
    const region = nav.region;
    geo.loadBlocks(region.blocks, GeoData.around(s.lat, s.lon)).then((added) => { if (nav.region === region && Object.keys(added).length) app.scene.terrain.addBlocks(added); }).catch((e) => { console.warn(e); app.blocksAt = null; });
  }
}

/** 空中更改目的地：以目前位置重新規劃，保留姿態、速度與系統狀態 */
async function reroute() {
  stopRefuel();
  range.stop(); renderRange();
  const { sim, scene } = app, s = { ...nav.state }, a = getAirport(choice.dep), b = getAirport(choice.arr), held = autopilot.on;
  app.state = 'loading'; radio.stop();
  try {
    const region = await geo.region(a, b, (v) => progress('重新規劃航線', v * 0.5));
    await geo.loadBlocks(region.blocks, GeoData.around(s.lat, s.lon));
    await buildRoute(a, b, region, s);
    const p = nav.frame.toWorld(s.lat, s.lon);
    relocate(sim, -p.z, p.x, s.convergence - nav.frame.convergence(p.x, p.z));
    nav.away = true; nav.update(sim); atc.reroute();
    if (held) autopilot.engage(sim);
    app.world = `${a.id}>${b.id}`;
    await scene.restart(sim, (v) => progress('生成地形', v));
    toast(`新目的地：${b.name}　${Math.round(nav.state.distance).toLocaleString('en')} NM`);
  } catch (e) { console.error(e); toast('無法載入新航線', 4000); choice.arr = nav.arr.id; } finally { progress('', 1); renderRoute(); show('flying'); }
}

async function changeAirport(end, id) {
  await until(() => app.state !== 'loading');
  const flying = app.started && !app.sim.crashed, up = flying && nav.active && !app.sim.telemetry.onGround, arrived = nav.landed;
  if (end === 'arr' && arrived) choice.dep = nav.arr.id;               // 降落後選下一站：從目前機場出發
  choice[end] = id;
  store.set('dep', choice.dep); store.set('arr', choice.arr);
  renderRoute();
  if (!app.started) { const job = (changeAircraft.job = (changeAircraft.job ?? Promise.resolve()).then(preview)); await job; return; }
  if (app.state === 'menu') resume();
  if (end === 'arr' && up) await reroute(); else await startFlight('runway');
}

function engageAutopilot(quiet) {
  const t = app.sim.telemetry;
  if (!nav.active) { toast('自動駕駛只用於真實航線'); return false; }
  if (t.onGround || t.agl < 60) { toast('離地 60 m 以上才能開啟自動駕駛'); return false; }
  autopilot.engage(app.sim);
  if (!quiet) toast(`自動駕駛：飛往${nav.arr.name}並自動降落`);
  return true;
}
function releaseAutopilot(text) { autopilot.disengage(); nav.warp = 1; input.hold(app.sim.input); if (text) toast(text, 2200); }

function setWarp(v) {
  if (!app.started || v === nav.warp) return;
  if (v > 1) {
    if (range.active) { toast(`${rangeName()}時只能用 1x`); return; }
    const why = nav.warpBlock(app.sim.telemetry);
    if (why) { toast(why); return; }
    if (refuel.active) { if (!app.autoRefuel) setAutoRefuel(true); } else if (!autopilot.on && !engageAutopilot(true)) return;               // 加速時間時由自動駕駛保持航線
  }
  nav.warp = v;
  toast(v > 1 ? `時間 ${v}x，${refuel.active ? '自動加油' : '自動駕駛保持航線'}` : '時間 1x', 1800);
}

/** 傳送到距目的地 35 NM、10,000 ft 的進場走廊，交給玩家手動降落 */
async function skipToApproach() {
  if (!app.started || app.state === 'loading') return;
  const { sim, scene } = app, why = nav.skipBlock(sim.telemetry);
  if (why) { toast(why); return; }
  if (app.state === 'menu') resume();
  range.stop(); renderRange(); stopRefuel();
  app.state = 'loading'; radio.stop();
  try {
    autopilot.disengage(); nav.warp = 1;
    const mode = sim.fcs.mode;
    sim.reset(nav.approachInit(sim.cfg)); sim.fcs.mode = mode;
    input.reset(sim.input); nav.away = true; nav.update(sim);
    atc.reset(sim.cfg, nav, 'approach');
    await imagery.follow(nav.state.lat, nav.state.lon, true);
    await scene.restart(sim, (v) => progress('前往進場走廊', v));
    audio.reset();
    toast(`距${nav.arr.name} 35 NM：沿紫色光框下降，或${how('autopilot')} 交給自動駕駛`, 6500);
  } finally { progress('', 1); show('flying'); }
}

const duration = (s) => { const m = Math.max(0, Math.round(s / 60)); return m < 1 ? '不到 1 分' : m < 60 ? `${m} 分` : `${Math.floor(m / 60)} 小時 ${String(m % 60).padStart(2, '0')} 分`; };
/** 航線列的選單與按鈕狀態 */
function renderRoute() {
  const train = choice.dep === TRAINING;
  $('dep').value = choice.dep; $('arr').value = choice.arr; $('arr').disabled = train;
  $('route').classList.toggle('local', train);
  const a = AIRPORTS[choice.dep], b = AIRPORTS[choice.arr];
  $('leg').hidden = train;
  renderHints();
  if (!train) $('leg').textContent = `${a.name} ${a.runway.name}　→　${b.name} ${b.runway.name}${nav.active && !nav.local ? `　${Math.round(nav.total).toLocaleString('en')} NM` : ''}${refuelPlan()}`;
}
let routeWait = 0;
function updateRoute(dt) {
  if ((routeWait -= dt) > 0 || !nav.active) return;
  routeWait = 0.25;
  const s = nav.state, t = app.sim.telemetry;
  $('left').textContent = `${s.distance < 20 ? s.distance.toFixed(1) : Math.round(s.distance).toLocaleString('en')} NM`;
  $('eta').textContent = nav.landed ? '已抵達' : duration(s.eta);
  for (const b of $('warp').children) b.setAttribute('aria-pressed', String(Number(b.dataset.warp) === nav.warp));
  $('ap').setAttribute('aria-pressed', String(autopilot.on || app.autoRefuel));
  $('rangeBox').hidden = !refuel.available; if (refuel.available) $('rangeLeft').textContent = `${Math.round(reach(app.sim.cfg, t.fuel) / 10) * 10} NM`;
  $('skip').title = nav.skipBlock(t) || '前往距目的地 35 NM、10,000 英尺';
}
let shownRadio = null;
function updateRadio() {
  const m = app.state === 'flying' || app.state === 'paused' ? radio.subtitle : null;
  if (m === shownRadio) return;
  shownRadio = m; $('radio').hidden = !m || choice.caption === 'off';
  if (m) { $('radioWho').textContent = m.who; $('radioText').textContent = m.text; $('radioZh').textContent = m.zh; }
}

/* ───────── 空中加油 ───────── */

/** 航線說明後面附上需要加油的次數 */
function refuelPlan() {
  const c = app.sim?.cfg; if (!c || !nav.active || nav.local || c.id !== choice.aircraft) return '';
  const n = refuelsNeeded(c, nav.total, app.started ? c.mass.maxFuel : app.sim.fuel);
  return n ? `　途中約需空中加油 ${n} 次` : '';
}

/** 同一個按鍵：呼叫加油機、接上後脫離、還沒接上時取消 */
function callTanker() {
  if (app.state !== 'flying' || app.sim.crashed) return;
  if (refuel.connected) { refuel.disconnect(); setAutoRefuel(false, true); return; }
  if (refuel.active) { refuel.leave(); return; }
  if (range.active) { toast(`請先結束${rangeName()}`); return; }
  const why = refuel.start(app.sim, nav); if (why) { toast(why); return; }
  wingman.reset(); app.resumeAuto = app.autoRefuel = autopilot.on; if (autopilot.on) autopilot.disengage();
  if (nav.warp > 4) nav.warp = 4;
  toast(app.autoRefuel ? `加油機在前方 6 公里，自動會合並加油。要自己對接就${how('autopilot')}` : `加油機在前方 6 公里：飛向藍色標記，或${how('autopilot')} 交給自動加油`, 7000);
}

function setAutoRefuel(on, quiet) {
  if (on === !!app.autoRefuel) return;
  app.autoRefuel = on; wingman.reset();
  if (!on) { nav.warp = 1; input.hold(app.sim.input); }
  if (!quiet) toast(on ? '自動加油：由程式會合、對接與脫離' : `改為自己對接${choice.assist === 'on' ? '：靠近後鬆手就會停在原處' : ''}`, 3200);
}
function stopRefuel() { refuel.reset(); wingman.reset(); app.autoRefuel = app.resumeAuto = false; app.bingo = 1; }

/** 這一幀由誰控制：'auto' 全自動、'assist' 對接輔助、'' 玩家 */
const refuelControl = () => (!refuel.active ? '' : app.autoRefuel ? 'auto' : choice.assist === 'on' && wingman.ready(refuel) ? 'assist' : '');

/** 對接輔助時，桿與油門改為移動位置。觸控推桿以目前油門為中心，往上推前進、往下拉後退 */
function refuelMove(sim) {
  const s = sim.input, touch = input.touch, lever = touch?.gripping ? Math.max(-1, Math.min(1, (touch.travel - app.leverFrom) * 4)) : 0, dead = (v) => (Math.abs(v) < 0.08 ? 0 : v);
  if (touch && !touch.gripping) app.leverFrom = touch.travel ?? 0;
  return { right: dead(s.roll), up: dead(s.pitch), ahead: dead(input.drive || lever) };
}

function refuelEvents(list) {
  for (const e of list) {
    audio.refuel(e);
    if (e.type === 'call') { const m = tankerCall(e.id, callSign(app.sim.cfg), refuel.boom); if (m) radio.play(m); }
    else if (e.type === 'contact') { app.scene.cameraController.shake(0.16); toast(refuel.boom ? '硬管已接上，保持位置' : '受油管已插入浮錨，再往前推一點開始輸油', 3200); }
    else if (e.type === 'miss') { app.scene.cameraController.shake(0.1); toast({ side: `沒對準：偏離浮錨 ${e.miss.toFixed(1)} m。退後再試`, fast: `接近太快（${e.speed.toFixed(1)} m/s），浮錨被撞開。退後再試`, slow: '接近太慢，沒有卡住。退後再試' }[e.why], 3600); }
    else if (e.type === 'full') toast(`${refuel.capacity(app.sim) > 1 ? '加油機可供油量已用完' : '已加滿'}：這次加了 ${(e.given / 1000).toFixed(1)} 噸${refuel.boom ? '' : '，後退脫離'}`, 5000);
    else if (e.type === 'disconnect' && e.why !== 'done') toast(e.why === 'limit' ? '離開對接範圍，已脫離' : `已脫離，加了 ${(e.given / 1000).toFixed(1)} 噸`, 3000);
  }
  if (refuel.phase !== 'clear' || (!app.autoRefuel && !app.resumeAuto)) return;       // 完成後交回原本的自動駕駛
  const resume = app.resumeAuto || nav.active; app.autoRefuel = app.resumeAuto = false; input.hold(app.sim.input);
  if (resume && nav.active) engageAutopilot(true);
}

/** 油量降到 35%、20% 而且到不了目的地時提醒一次，並回到 1x */
function fuelWatch() {
  const { sim } = app, t = sim.telemetry, share = t.fuel / sim.cfg.mass.maxFuel;
  if (share > 0.5) app.bingo = 1;
  if (!refuel.available || refuel.active || !nav.active || nav.local || t.onGround || nav.state.distance < 100) return;
  const step = share < 0.2 ? 0.2 : share < 0.35 ? 0.35 : 1;
  if (step >= (app.bingo ?? 1) || reach(sim.cfg, t.fuel) > nav.state.distance) return;
  app.bingo = step; nav.warp = 1;
  toast(`燃油剩 ${Math.round(share * 100)}%，飛不到${nav.arr.name}：${how('refuel')} 呼叫加油機`, 9000);
}

let shownTanker = '';
function renderTanker() {
  const key = [refuel.available, app.started, refuel.active, refuel.connected].join(); if (key === shownTanker) return;
  shownTanker = key; const b = $('aar'); b.hidden = !refuel.available || !app.started; b.textContent = refuel.connected ? '脫離加油機' : refuel.active ? '取消加油' : '呼叫加油機'; b.setAttribute('aria-pressed', String(refuel.active));
}

/* ───────── 貨運與空投 ───────── */

/** 重新裝載並寫入物理引擎；在重置飛行之後呼叫 */
function loadCargo() { cargo.local = choice.dep === TRAINING; cargo.mode = choice.cargo; cargo.loadIndex = choice.load; cargo.zoneId = choice.zone; cargo.reset(); }

/** 面板只在運輸機停在地面時出現；起飛後改由 HUD 顯示 */
let shownCargo = '';
function updateCargoPanel() {
  const t = app.sim?.telemetry, on = cargo.active && !app.bare && (app.state === 'ready' || ((app.state === 'flying' || app.state === 'paused') && t.onGround && t.groundSpeed < 3 && !app.sim.crashed));
  const f = cargo.freight, done = f.state === 'delivered' ? `已送達 ${+(cargo.mass / 1000).toFixed(1)} 噸：${f.grade}　${f.score} 分` : '';
  const key = on ? [app.state === 'ready', cargo.config.id, choice.cargo, choice.load, choice.zone, choice.dep, choice.arr, nav.total | 0, innerWidth, done].join() : '';
  if (key === shownCargo) return;
  shownCargo = key; $('cargo').hidden = !on;
  if (app.state === 'ready') { renderRoute(); if (on && choice.cargo === 'airdrop') { $('leg').hidden = false; $('leg').textContent = `空投任務：${DROP_ZONES[choice.zone].name}`; } }
  if (!on) return;
  $('load').replaceChildren(...cargo.options.map((o, i) => new Option(o.name, i, false, i === choice.load))); $('load').value = choice.load;
  $('zone').value = choice.zone;
  for (const b of $('cargoMode').children) b.setAttribute('aria-pressed', String(b.dataset.key === choice.cargo));
  $('cargo').style.top = `${Math.round($('route').getBoundingClientRect().bottom) + 10}px`;
  $('loadRow').hidden = choice.cargo === 'empty'; $('zoneRow').hidden = choice.cargo !== 'airdrop'; $('toZone').hidden = choice.cargo !== 'airdrop' || app.state === 'ready';
  $('cargoNote').textContent = done || { freight: choice.dep === TRAINING ? '試飛場沒有目的機場，請先在上方選擇起飛機場。' : `送到${AIRPORTS[choice.arr].name}。${nav.active && !canReach(cargo.config, nav.total, cargo.mass) ? '這個載重加不了足夠的油，途中需要空中加油；也可以減少貨物或改選較近的機場。' : `觸地下沉率超過 ${HARD_TOUCHDOWN} 英尺／分，貨物會受損。`}`, airdrop: '離地 50～400 m、180 節以下，對準橘紅色煙霧釋放。', empty: '不載貨，起飛距離最短。' }[choice.cargo];
}

async function changeCargo(key, value) {
  choice[key] = value; store.set(key, String(value));
  await until(() => app.state !== 'loading');
  loadCargo();
  if (nav.active && !nav.away) app.sim.fuel = prepareSpawn(app.sim.cfg, 'runway', groundHeightNED, nav, cargo.mass).init.fuel;   // 載重越重，可加的油越少
  cargo.apply(app.sim);
}

/** 貨運與空投的事件：提示、音效與鏡頭 */
function cargoEvents(list) {
  const tons = (kg) => `${+(kg / 1000).toFixed(1)} 噸`, at = app.sim.x;
  for (const e of list) {
    const d = e.drop;
    audio.cargo(e, d ? Math.hypot(d.n - at[0], d.e - at[1], d.h + at[2]) : 0);
    if (e.type === 'release') { app.scene.cameraController.shake(0.35); toast(`已釋放 ${tons(d.mass)}${e.left ? `，剩 ${e.left} 件` : '，貨艙已空'}`, 2200); }
    else if (e.type === 'land') toast(d.distance === null ? '棧板已落地' : `${d.grade}：距中心 ${Math.round(d.distance)} m，${d.score} 分`, 3600);
    else if (e.type === 'complete') toast(`空投完成：${e.summary.count} 件共 ${+e.summary.tons.toFixed(1)} 噸，平均 ${e.summary.average} 分`, 8000);
    else if (e.type === 'touchdown') toast(`觸地下沉率 ${Math.round(e.sink)} 英尺／分，${e.hurt ? `貨物受損 ${Math.ceil(e.hurt)}%` : '貨物完好'}`, 5000);
    else if (e.type === 'delivered') toast(`已送達 ${+e.tons.toFixed(1)} 噸：${e.freight.grade}，${e.freight.score} 分`, 9000);
  }
}

/* ───────── 靶機射擊 ───────── */

/** 轟炸機玩對地轟炸，其他軍用機打靶機 */
const rangeName = () => (range.bombing ? '對地轟炸' : '靶機射擊');
const rangeHint = () => toast(!range.armed ? '這架飛機沒有武器：請改選戰機或轟炸機' : TOUCH ? `點「${range.bombing ? '靶場' : '靶機'}」開始${rangeName()}` : `按 ${bindings.short('range')} 開始${rangeName()}`, 2200);

/** 發射飛彈；沒有開始靶機射擊時直飛出去，不消耗彈藥 */
function fire(kind) {
  if (app.state !== 'flying' || app.sim.crashed) return;
  if (!range.armed) { rangeHint(); return; }
  if (range.bombing && kind !== 'bomb') { toast('轟炸機沒有掛載飛彈', 1600); return; }
  if (nav.warp > 1) { toast('時間加速時不能使用武器', 1600); return; }
  const why = range.launch(kind); if (why) toast(why, 1600);
}

/** 開始或結束一局；在地面或墜毀後先傳送到空中 3,000 m */
async function toggleRange() {
  if (app.state === 'loading') return;
  if (app.state === 'menu') resume();
  if (range.active) { range.stop(); renderRange(); toast(`${rangeName()}已結束`, 1800); return; }
  if (!range.armed) { rangeHint(); return; }
  stopRefuel();
  if (range.bombing) await startFlight('bombing');                 // 靶場固定在虛構的試飛場
  else if (!app.started || app.sim.crashed || app.sim.telemetry.onGround || app.sim.telemetry.agl < 150) await startFlight('air');
  if (app.state === 'paused') app.state = 'flying';
  beginRange();
}

const bestKey = () => `${range.bombing ? 'bomb' : 'range'}_${app.sim.cfg.id}`;
function beginRange() {
  if (app.state !== 'flying' || !range.armed) return;
  if (autopilot.on) releaseAutopilot();
  nav.warp = 1; app.bestRange = Number(store.get(bestKey(), '0')) || 0;
  app.scene.range.reset(); range.start(app.sim); renderRange();
  if (range.bombing) toast(`沿航線飛越地面靶，把靶移到瞄準圈中央再投彈：${TOUCH ? '點「炸彈」' : `${bindings.short('missile')} 投彈，${bindings.short('camera')} 切換到投彈瞄準視角`}。接近時彈艙會自動開啟`, 9000);
  else toast(TOUCH ? '3 分鐘內擊落越多越好：按住「機砲」射擊，鎖定後點飛彈' : `3 分鐘內擊落越多越好：${bindings.short('gun')} 機砲、${range.weapons.kinds.map((k) => `${bindings.short(k === 'lrm' ? 'missile' : 'missileShort')} ${range.weapons.name(k)}`).join('、')}、${bindings.short('nextTarget')} 切換目標`, 7000);
}

/** 重新開始：剛才在玩靶機射擊時，直接再來一局 */
async function again() {
  const round = range.state !== 'idle';
  await startFlight(round ? (range.bombing ? 'bombing' : 'air') : undefined);
  if (round) beginRange();
}

/** 按鈕只在軍用機顯示 */
function renderRange() {
  const name = rangeName(), short = range.bombing ? '轟炸' : '靶機';
  $('goRange').hidden = !range.armed; $('goRange').textContent = name;
  const b = $('spawns').querySelector('[data-key=range]'); if (b) { b.hidden = !range.armed; b.setAttribute('aria-pressed', String(range.active)); b.setAttribute('aria-label', name); b.querySelector('.l').textContent = name; b.querySelector('.s').textContent = short; }
}

function rangeEvents(list) {
  if (!list.length) return;
  app.scene.range.events(list);
  const eye = app.scene.eye;
  for (const e of list) {
    const d = e.x === undefined ? 0 : Math.hypot(e.x - eye.x, e.y - eye.y, e.z - eye.z);
    audio.range(e, d);
    if (e.type === 'launch') app.scene.cameraController.shake(0.32);
    else if (e.type === 'drop') app.scene.cameraController.shake(0.22);
    else if (e.type === 'decoy') toast(`飛彈被${e.by === 'flare' ? '熱焰彈' : '干擾絲'}誘騙`, 1800);
    else if (e.type === 'lost' && !e.free && e.why !== 'decoy') toast(e.why === 'stall' ? '飛彈動能耗盡，自毀' : '飛彈脫靶', 1800);
    else if (e.type === 'kill') { if (d < 1600) app.scene.cameraController.shake(0.5 * (1 - d / 1600)); toast(`擊落！+${e.points}${e.combo > 1 ? `（連擊 ×${e.combo}）` : ''}`, 1800); }
    else if (e.type === 'blast') {
      if (d < 2500) app.scene.cameraController.shake(0.3 * (1 - d / 2500));
      if (range.active) toast(e.result ? `${{ direct: '正中靶心', hit: '命中', near: '近失' }[e.result]}：距中心 ${Math.round(e.distance)} m，+${e.points}${e.combo > 1 ? `（連擊 ×${e.combo}）` : ''}` : '沒有命中', 2600);
    } else if (e.type === 'finish') { if (e.score > app.bestRange) store.set(bestKey(), e.score); renderRange(); }
  }
}

/** 母艦的提示與鏡頭震動 */
function shipEvents() {
  for (const e of ship.events) {
    toast(e.text, e.ms);
    if (e.kind === 'trap' || e.kind === 'launch') app.scene.cameraController.shake(0.5);
  }
  ship.events.length = 0;
}

/** 操作提示與一般提醒：放在角落的訊息欄 */
let shownNote = '';
function updateNote(flying) {
  const list = flying ? cautions(app.sim.telemetry) : [];
  if (flying && ship.action && !app.sim.crashed) list.unshift(ship.action.hint.replace('{key}', TOUCH ? `點「${ship.action.name}」` : `按 ${bindings.short('carrier')} `));
  if (flying && app.toast && performance.now() < app.toast.until) list.unshift(app.toast.text);
  const s = list.join('\n');
  if (s !== shownNote) { shownNote = s; $('note').textContent = s; $('note').hidden = !s; }
}

/** 光環高度：設定與飛行中的按鍵共用 */
function setRing(h, notify) {
  const v = app.scene.challenge.setHeight(Number(h) || RING_HEIGHT.default);
  choice.ring = String(v);
  store.set('ring', v);
  for (const b of $('pickRing').children) b.setAttribute('aria-pressed', String(b.dataset.key === choice.ring));
  if (notify) toast(`光環離地 ${v} m`, 1600);
}

function progress(text, v) {
  $('loading').hidden = v >= 1;
  $('loadText').textContent = text;
  $('loadBar').style.width = `${Math.round(Math.max(0, v) * 100)}%`;
}

async function setAircraft(id) {
  const config = getAircraftConfig(id);
  app.sim = new FlightPhysicsEngine(config, { groundHeight: groundHeightNED, platform: deck });
  await app.scene.setAircraft(config, getCrew(id, store.get(`crew_${id}`, '')), rearManned(id));
  panel.setAircraft(config);
  audio.setAircraft(config);
  cargo.setAircraft(config);
  refuel.setAircraft(config); stopRefuel();
  range.setAircraft(config); renderRange();
  renderCrew();
  $('about').textContent = ABOUT[id] ?? '';
  renderHints();
}

/** 顯示或隱藏開始畫面、設定、數據面板 */
function show(state) {
  app.state = state;
  $('start').hidden = state !== 'ready';
  $('menu').hidden = state !== 'menu';
  $('data').hidden = state === 'ready' || !app.started;
  $('crash').hidden = !(state === 'flying' && app.crashShown);
  input.enabled = state === 'flying' || state === 'paused';
  if (!input.enabled) input.release();
  if (state !== 'flying') radio.stop();
}

/** 設定畫面顯示目前的解析度與幀數，方便回報手機效能 */
function showLoad() {
  const s = app.scene.renderer.domElement;
  $('loadNote').textContent = TOUCH ? `目前 ${s.width} × ${s.height}${load.fps ? `，約 ${load.fps} fps` : ''}` : '';
}
function openMenu() { app.back = app.state; showLoad(); show('menu'); $('resume').focus({ preventScroll: true }); }
function resume() { show(app.started ? 'flying' : 'ready'); document.activeElement?.blur?.(); }

/**
 * 開始或傳送。id 省略時從目前的出生點重來。
 * keep 為 true 時（飛行中換機）保留目前位置、高度與速度。
 */
async function startFlight(id = choice.start, keep = false) {
  if (app.state === 'loading') return;
  if (id === 'airdrop' && (!getAircraftConfig(choice.aircraft).cargo || choice.cargo !== 'airdrop')) id = 'runway';
  if (id === 'bombing' && !isBomber(choice.aircraft)) id = 'air';
  if (id === 'tanker' && !REFUEL[choice.aircraft]) { toast('只有軍用機能空中加油，改從高空巡航開始', 5000); id = 'cruise'; }
  const spawn = id === 'airdrop' ? AIRDROP : id === 'bombing' ? BOMBING : SPAWNS[id];
  audio.unlock();                                               // 由點擊或按鍵觸發，瀏覽器才允許發聲
  const from = app.sim, wasFlying = app.started && !from.crashed;
  stopRefuel();
  range.stop(); renderRange();                                  // 傳送、換機後座標不連續，結束目前這一局
  app.state = 'loading';
  $('start').hidden = true;
  radio.stop();
  if (!keep && id === 'canyon' && choice.dep !== TRAINING && choice.dep !== 'EDW') { choice.dep = 'EDW'; renderRoute(); }   // 峽谷在愛德華空軍基地北方
  if (!keep && spawn.training) { choice.dep = TRAINING; renderRoute(); }
  try {
    await loadWorld();
    const swap = keep && wasFlying && !from.telemetry.onGround && from.telemetry.agl > 30 ? { t: { ...from.telemetry }, pose: { ...from.getThreePose().position } } : null;
    if (from.cfg.id !== choice.aircraft) await setAircraft(choice.aircraft);
    loadCargo();
    const { sim, scene } = app, plan = swap ? { ...carryOver(sim.cfg, swap.t, swap.pose, cargo.mass), input: null } : id === 'airdrop' ? { init: airdropInit(sim.cfg, cargo.zone, cargo.mass), notes: [] } : id === 'bombing' ? { ...bombingInit(sim.cfg), input: null } : prepareSpawn(sim.cfg, id, groundHeightNED, nav, cargo.mass);
    if (!swap) choice.start = id;
    if (range.armed) range.load(sim);
    sim.reset({ ...plan.init, cargo: { mass: cargo.mass, x: sim.cfg.cargo?.loadX ?? 0 } });
    cargo.apply(sim);
    if (!nav.active && !plan.init.wind) sim.wind.fill(0);
    ship.reset(sim, id === 'carrier' && !swap);
    sim.fcs.mode = 'NORMAL';
    input.reset(sim.input, plan.input);
    const held = swap && autopilot.on;
    autopilot.disengage(); nav.warp = 1;
    if (!swap) { nav.landed = nav.away = false; }
    nav.update(sim, cruiseMach(sim.cfg) * 297);
    if (held) autopilot.engage(sim);
    if (!swap) atc.reset(sim.cfg, nav, id === 'runway' ? 'runway' : id === 'approach' ? 'approach' : 'air'); else atc.reset(sim.cfg, nav, nav.state.distance < 30 ? 'approach' : 'air');
    if (id === 'tanker' && !swap) refuel.start(sim, nav, true);
    if (nav.active) await imagery.follow(nav.state.lat, nav.state.lon, true);
    app.crashShown = false;
    for (const b of document.querySelectorAll('#spawns button, #pickStart button')) b.setAttribute('aria-pressed', String(!swap && b.dataset.key === id));
    if (!app.started || !keep) scene.cameraController.setMode(app.started ? scene.cameraController.mode : choice.view);
    await scene.restart(sim, (v) => progress('生成地形', v));
    audio.reset(); strain.reset();
    const need = scene.config.propulsion.scramjet && id === 'strato' && !swap ? [] : plan.notes;
    toast(need[0] ?? (swap ? sim.cfg.name : spawn.hint ? `${spawn.name}：${spawn.hint.replace('按 O', how('ramp')).replace('按 / ', TOUCH ? how('carrier') : `${how('carrier')} `)}` : spawn.name), need.length ? 6500 : 2600);
    app.started = true;
  } finally {
    progress('', 1);
    show('flying');
  }
}

/* ───────── 飛行員 ───────── */

const helmetSight = () => (range.armed && !range.bombing ? sightOf(app.scene.crew) : null);

/** 視線跟隨目標：不在駕駛艙視角時先切過去 */
function togglePadlock() {
  if (app.state !== 'flying') return;
  const c = app.scene.cameraController;
  if (!range.active || range.bombing) { toast(`視線跟隨目標用於靶機射擊。${range.armed && !range.bombing ? `${how('range')} 開始` : '請先改選戰機'}`, 2600); return; }
  if (c.mode !== 'cockpit') c.setMode('cockpit');
  c.track = !c.track; c.spin.x = c.spin.y = 0;
  const s = helmetSight(); toast(c.track ? `視線跟隨目標${s ? `：${s.name} 可用視線鎖定短程飛彈` : ''}` : '停止跟隨', 2200);
}

/** 雙座機的後座預設有人；可改為單人駕駛 */
const rearManned = (id) => store.get(`rear_${id}`, '1') !== '0';

/** 設定畫面的中隊選單；只有戰機顯示 */
function renderCrew() {
  const id = app.sim.cfg.id, list = crewsOf(id), now = app.scene.crew; $('crewBox').hidden = !now;
  if (!now) return;
  $('pickCrew').hidden = list.length < 2;
  $('pickCrew').replaceChildren(...list.map((c) => {
    const b = el('button', c.unit, { type: 'button' }); b.dataset.key = c.id; b.setAttribute('aria-pressed', String(c === now));
    b.addEventListener('click', () => { b.blur(); store.set(`crew_${id}`, c.id); app.scene.setCrew(getCrew(id, c.id), rearManned(id)); renderCrew(); }); return b;
  }));
  const two = SEATS[id] > 1; $('pickRear').hidden = !two;
  $('pickRear').replaceChildren(...(two ? [['1', '後座有人（武器系統官）'], ['0', '後座空著（單人駕駛）']] : []).map(([v, name]) => {
    const b = el('button', name, { type: 'button' }); b.dataset.key = v; b.setAttribute('aria-pressed', String((v === '1') === rearManned(id)));
    b.addEventListener('click', () => { b.blur(); store.set(`rear_${id}`, v); app.scene.setCrew(app.scene.crew, v === '1'); renderCrew(); }); return b;
  }));
  const s = sightOf(now), at = now.base ? `${now.unit}，${now.base}。` : `${now.unit}。`;
  $('crewNote').textContent = `${two ? '雙座機' : '單座機'}。${at}${suitOf(now).name}。${s ? `頭盔瞄準：${s.name}（${s.maker}）。` : now.emblem ? '現役中隊沒有頭盔瞄準系統。' : ''}`;
}

/** 開始畫面的「開始飛行」：空投任務直接從進場航段開始，其餘由跑道起飛 */
const begin = () => startFlight(cargo.active && choice.cargo === 'airdrop' ? 'airdrop' : 'runway');

/** 換機：停在開始畫面時換預覽；飛行中立即換機 */
async function changeAircraft(id) {
  choice.aircraft = id;
  store.set('aircraft', id);
  $('aircraft').value = id;
  if (app.started) { await until(() => app.state !== 'loading'); if (app.state === 'menu') resume(); await startFlight(app.sim.crashed ? choice.start : 'runway', !app.sim.crashed); return; }
  const job = (changeAircraft.job = (changeAircraft.job ?? Promise.resolve()).then(preview));   // 連續切換時依序處理
  await job;
}
const until = async (f) => { while (!f()) await new Promise((r) => setTimeout(r, 30)); };

async function preview() { // 開始畫面的背景：所選機型停在跑道頭
  if (app.started) return;
  await setAircraft(choice.aircraft);
  await loadWorld();
  loadCargo();
  app.sim.reset({ ...prepareSpawn(app.sim.cfg, 'runway', groundHeightNED, nav, cargo.mass).init, cargo: { mass: cargo.mass, x: app.sim.cfg.cargo?.loadX ?? 0 } });
  cargo.apply(app.sim);
  nav.update(app.sim, cruiseMach(app.sim.cfg) * 297);
  await app.scene.restart(app.sim);
  const c = app.scene.cameraController;
  c.setMode('orbit');
  Object.assign(c.orbit, { yaw: 2.5, pitch: 0.13, zoom: 1.0 });
}

/* ───────── 介面 ───────── */

function pills(id, table, key, apply) {
  const box = $(id);
  for (const [k, v] of Object.entries(table)) {
    const b = el('button', v.name, { type: 'button' });
    b.dataset.key = k;
    b.setAttribute('aria-pressed', String(choice[key] === k));
    b.addEventListener('click', async () => {
      if (key !== 'start') { choice[key] = k; store.set(key, k); for (const o of box.children) o.setAttribute('aria-pressed', String(o === b)); }
      await apply?.(k);
    });
    box.append(b);
  }
}

function showSound() {
  const off = audio.muted || audio.volume === 0;
  $('mute').textContent = off ? '聲音 關' : '聲音 開';
  $('mute').setAttribute('aria-pressed', String(off));
  $('volume').value = Math.round(audio.volume * 100);
  $('volumeText').textContent = `${Math.round(audio.volume * 100)}%`;
}

function buildUI() {
  const pick = $('aircraft');
  for (const g of AIRCRAFT_GROUPS) { const o = el('optgroup', ''); o.label = `【${g.label}】`; for (const i of g.items) o.append(new Option(i.label, i.id)); pick.append(o); }
  pick.value = choice.aircraft;
  pick.addEventListener('change', () => { pick.blur(); changeAircraft(pick.value); });
  for (const [id, v] of Object.entries(SPAWNS)) {
    if (!v.quick) continue;
    const b = el('button', '', { type: 'button', title: v.hint ? `${v.name}（${v.hint}）` : v.name });
    b.dataset.key = id;
    b.append(el('kbd', String(v.quick)), el('span', v.name, { className: 'l' }), el('span', v.short, { className: 's' }));
    b.setAttribute('aria-label', v.name);
    b.addEventListener('click', () => { b.blur(); startFlight(id); });
    $('spawns').append(b);
  }
  { // 靶機射擊：與出生點放在同一列，只有軍用機顯示
    const b = el('button', '', { type: 'button', title: '靶機射擊：3 分鐘計分（軍用機）' });
    b.dataset.key = 'range'; b.append(el('kbd', '8'), el('span', '靶機射擊', { className: 'l' }), el('span', '靶機', { className: 's' })); b.setAttribute('aria-label', '靶機射擊');
    b.addEventListener('click', async () => { b.blur(); audio.unlock(); await changeAircraft.job; toggleRange(); });
    $('spawns').append(b); renderRange();
  }
  $('dep').append(...AIRPORT_IDS.map((i) => new Option(`${i}　${AIRPORTS[i].name}`, i)), new Option('試飛場（四種地貌與峽谷）', TRAINING));
  $('arr').append(...AIRPORT_IDS.map((i) => new Option(`${i}　${AIRPORTS[i].name}`, i)));
  for (const k of ['dep', 'arr']) $(k).addEventListener('change', (e) => { e.target.blur(); changeAirport(k, e.target.value); });
  for (const b of $('warp').children) b.addEventListener('click', () => { b.blur(); setWarp(Number(b.dataset.warp)); });
  $('ap').addEventListener('click', () => { $('ap').blur(); if (app.started && app.state === 'flying') actions.autopilot(); });
  $('skip').addEventListener('click', () => { $('skip').blur(); skipToApproach(); });
  $('aar').addEventListener('click', () => { $('aar').blur(); callTanker(); });
  renderRoute();
  pills('pickAssist', ASSISTS, 'assist', () => wingman.reset());
  pills('pickStart', EXTRA_STARTS, 'start', (k) => startFlight(k));
  pills('pickView', VIEWS, 'view', (k) => { if (app.started) app.scene.cameraController.setMode(k); });
  pills('pickCaption', CAPTIONS, 'caption', () => { shownRadio = undefined; });
  pills('pickRing', RINGS, 'ring', (k) => setRing(k));
  setRing(choice.ring);
  pills('pickTime', TIMES_OF_DAY, 'time', (k) => app.scene.atmosphere.setTimeOfDay(k));
  pills('pickQuality', QUALITY, 'quality', (k) => { app.scene.setQuality(k); load.level = load.best = 0; load.reset(); store.set('load', 0); showLoad(); });
  for (const [k, v] of Object.entries(CARGO_MODES)) { const b = el('button', v.name, { type: 'button' }); b.dataset.key = k; b.addEventListener('click', () => { b.blur(); changeCargo('cargo', k); }); $('cargoMode').append(b); }
  $('zone').append(...Object.values(DROP_ZONES).map((z) => new Option(z.name, z.id)));
  $('load').addEventListener('change', (e) => { e.target.blur(); changeCargo('load', Number(e.target.value)); });
  $('zone').addEventListener('change', (e) => { e.target.blur(); changeCargo('zone', e.target.value); });
  $('toZone').addEventListener('click', async () => { $('toZone').blur(); audio.unlock(); await changeAircraft.job; startFlight('airdrop'); });
  $('go').addEventListener('click', async () => { audio.unlock(); if (TOUCH) enterTouch(); await changeAircraft.job; begin(); });
  $('goRange').addEventListener('click', async () => { audio.unlock(); if (TOUCH) enterTouch(); await changeAircraft.job; toggleRange(); });
  $('resume').addEventListener('click', resume);
  $('again').addEventListener('click', () => again());
  $('retry').addEventListener('click', () => again());
  $('toMenu').addEventListener('click', openMenu);
  $('openMenu').addEventListener('click', () => { $('openMenu').blur(); actions.menu(); });
  $('mute').addEventListener('click', () => { $('mute').blur(); audio.unlock(); actions.mute(); });
  $('volume').addEventListener('input', (e) => { audio.unlock(); audio.setVolume(e.target.value / 100); if (audio.muted) { audio.setMuted(false); store.set('muted', ''); } store.set('volume', e.target.value); showSound(); });
  showSound();
  // 全螢幕時可鎖定鍵盤，Ctrl+W 不會關閉分頁（Chrome、Edge）
  if (document.fullscreenEnabled) {
    $('full').hidden = false;
    $('full').addEventListener('click', async () => { $('full').blur(); try { if (document.fullscreenElement) await document.exitFullscreen(); else { await document.documentElement.requestFullscreen(); await navigator.keyboard?.lock?.(['KeyW', 'KeyT', 'KeyN', 'Tab']); } } catch (e) { console.warn('無法切換全螢幕', e); $('full').hidden = true; } });
    document.addEventListener('fullscreenchange', () => { $('full').textContent = document.fullscreenElement ? '離開全螢幕' : '全螢幕'; });
  }
  keySettings = new KeySettings({ root: $('keys'), bindings, input, onChange: renderHints });
  $('openKeys').addEventListener('click', () => keySettings.open());
  new PhoneDialog({ button: $('phone'), root: $('phoneBox'), link: input.phone });
  let linked = false;
  const redraw = input.phone.onChange;
  input.phone.onChange = () => { redraw(); if (input.phone.phone !== linked) { linked = input.phone.phone; toast(linked ? '🟢 手機已連線' : '手機已中斷，請用鍵盤接手'); } };
  input.onPad = (pad, on) => toast(`${on ? '已連接' : '已中斷'}：${pad.id.replace(/\s*\(.*$/, '')}`);
  if (TOUCH) buildTouch();
  for (const e of ['pointerdown', 'keydown']) addEventListener(e, () => audio.unlock(), { capture: true });
  addEventListener('beforeunload', (e) => { if (app.state === 'flying' && !app.sim.crashed) e.preventDefault(); });   // 避免 Ctrl+W 直接關閉分頁
  document.addEventListener('visibilitychange', () => { if (document.hidden) { if (app.state === 'flying') app.state = 'paused'; audio.ctx?.suspend?.(); } else if (audio.ctx) audio.unlock(); });
}

/** 觸控裝置：操作元件、操控方式設定、橫向與暫停 */
function buildTouch() {
  document.body.classList.add('touch');
  // iPhone 會忽略 viewport 的縮放限制，手勢要另外攔下，否則雙指或連點會放大整個網頁
  for (const k of ['gesturestart', 'gesturechange', 'dblclick']) document.addEventListener(k, (e) => e.preventDefault(), { passive: false });
  document.addEventListener('touchmove', (e) => { if (e.touches.length > 1 || !e.target.closest?.('#menu, #keys, input, select')) e.preventDefault(); }, { passive: false });
  $('touch').hidden = false; $('touchSettings').hidden = false; $('phone').hidden = true;
  input.touch = new TouchControls({ root: $('touch'), store, tip: (s) => toast(s, 3200), press: (id) => {
    if (id === 'menu') { actions.menu(); return; }
    if (id === 'pause') { actions.pause(); return; }
    if (app.state === 'flying') input._press(id);
  } });
  pills('pickStick', STICKS, 'touchMode', (k) => { input.touch.setMode(k); input.touch.start(); });
  pills('pickSize', SIZES, 'touchSize', (k) => input.touch.setSize(k));
  pills('pickInvert', INVERTS, 'touchInvert', (k) => input.touch.setInvert(k === '1'));
  matchMedia('(orientation: portrait)').addEventListener('change', (e) => { if (e.matches && app.state === 'flying') app.state = 'paused'; });
}

/** 開始飛行時：全螢幕、鎖定橫向（iPhone 不支援，改用「加入主畫面」）、感測器權限、螢幕常亮 */
function enterTouch() {
  input.touch.start();
  document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).then(() => screen.orientation?.lock?.('landscape')).catch(() => { /* 不支援時由玩家自行轉向 */ });
  const awake = () => navigator.wakeLock?.request('screen').catch(() => { /* 省電模式可能拒絕 */ });
  awake(); document.addEventListener('visibilitychange', () => { if (!document.hidden) awake(); });
}

/** 每幀：畫面狀態寫到 body，CSS 依此切換選單列與飛行按鈕 */
function updateTouch() {
  if (!TOUCH) return;
  const s = app.started && app.state !== 'menu' ? 'flight' : 'setup';
  if (document.body.dataset.phase !== s) document.body.dataset.phase = s;
  if (!app.sim?.telemetry.warnings || !input.touch) return;
  input.touch.suspended = autopilot.on || app.autoRefuel;
  input.touch.show({ t: app.sim.telemetry, input: autopilot.on ? { ...input.state, ...app.sim.input } : { ...app.sim.input, ...input.state }, config: app.sim.cfg, cargo: cargo.active, paused: app.state === 'paused', autopilot: autopilot.on || app.autoRefuel, warp: nav.warp, route: nav.active || refuel.active, range, refuel, carrier: ship.action?.name ?? null });
}

/** 按鍵提示：依目前的按鍵設定與機型產生 */
function renderHints() {
  const k = (...ids) => ids.map((i) => bindings.short(i)).join(' / '), c = app.sim?.cfg;
  const rows = [
    [k('pitchDown', 'pitchUp'), '推桿 / 拉桿'], [k('rollLeft', 'rollRight'), '左滾 / 右滾'], [k('yawLeft', 'yawRight'), '左舵 / 右舵'], [k('throttleUp', 'throttleDown'), '油門增 / 減'],
    ...(c?.propulsion.thrustWet ? [[k('afterburner'), '後燃器']] : []), ...(c?.propulsion.scramjet ? [[k('scramjet'), '超燃衝壓']] : []), ...(c?.geometry.swing ? [[k('wing'), '主翼']] : []),
    [k('gear', 'flaps', 'airbrake'), `起落架 / 襟翼 / ${c?.devices?.chute ? '減速板（落地放減速傘）' : c?.category === 'airliner' ? '擾流板' : '減速板'}`], ...(c?.cargo ? [[k('ramp', 'brake'), '貨艙門 / 空投（地面為輪煞）']] : c?.devices?.ramp ? [[k('ramp', 'brake'), '機腹艙門 / 輪煞']] : [[k('brake'), '輪煞']]), ...(c?.armed ? [[k('range', 'nextTarget'), `${rangeName()} / 換目標`], range.bombing ? [k('missile'), '投彈'] : [k('gun', 'missile', ...(range.weapons.max('srm') ? ['missileShort'] : [])), `機砲 / ${range.weapons.kinds.map((q) => range.weapons.name(q)).join(' / ')}`], ...(range.weapons.hasBay && !c.devices.ramp ? [[k('ramp'), '彈艙門']] : [])] : []), ...(refuel.available ? [[k('refuel'), '呼叫加油機 / 脫離']] : []), [k('camera', 'fcs'), '視角 / 飛控模式'], ...(crewsOf(c?.id).length ? [[k('viewPilot', ...(c.armed ? ['padlock'] : [])), c.armed ? '飛行員特寫 / 視線跟隨目標' : '飛行員特寫']] : []), ...(choice.dep === TRAINING ? [[k('carrier'), '雲脊號：牽引、升降機、彈射']] : []), ...(choice.dep === TRAINING ? [] : [[k('autopilot', 'skip'), '自動駕駛 / 跳轉進場'], [k('warpDown', 'warpUp'), '時間倍速']]), [k('mute', 'ui'), '靜音 / 隱藏介面'], ['Esc', '設定'],
  ];
  $('hintRows').replaceChildren(...rows.map(([a, b]) => { const r = el('tr', ''); r.append(el('th', a), el('td', b)); return r; }));
}

/* ───────── 主迴圈 ───────── */

/** 各機型、各光環高度的最佳成績：先比通過數，再比時間 */
function recordRun(r) {
  const key = `best_${app.sim.cfg.id}_${app.scene.challenge.height}`, old = JSON.parse(store.get(key, 'null'));
  app.best = old;
  if (app.scene.challenge.adjusted) return;
  if (!old || r.passed > old.passed || (r.passed === old.passed && r.time < old.time)) store.set(key, JSON.stringify({ passed: r.passed, time: r.time }));
}

const rel = new Vector3();
/** 鏡頭在機體座標的位置：決定聽到進氣口或噴口，以及左右聲像 */
function listener(scene) {
  const { camera, aircraft } = scene;
  rel.copy(camera.position); aircraft.worldToLocal(rel);
  const at = { x: rel.x, y: rel.y, z: rel.z };
  rel.copy(aircraft.position); camera.worldToLocal(rel);
  return { camera: at, side: rel.x / (rel.length() || 1) };
}

/** 高 G 黑視：畫面邊緣變暗的遮罩，在 HUD 底下；dt 小於 0 表示不在飛行中 */
function updateStrain(dt, t) {
  const box = $('blackout'); if (dt < 0) { box.hidden = true; return; }
  const dark = strain.update(dt, t.nz) * (app.scene.cameraController.mode === 'cockpit' ? 1 : 0.85);
  box.hidden = dark < 0.01; if (!box.hidden) box.style.background = blackoutGradient(dark);
}

const phoneFeed = new PhoneFeed();
/** 儀表與震動事件送往手機；沒有連線時不做任何事 */
function updatePhone(dt) {
  const { phone } = input;
  phone.suspended = autopilot.on || app.autoRefuel;
  if (!phone.phone || !app.sim?.telemetry.warnings) return;
  const note = app.toast && performance.now() < app.toast.until ? app.toast.text : '';
  for (const m of phoneFeed.update(dt, { state: app.state, sim: app.sim, warp: nav.warp, autopilot: autopilot.on, note, view: app.scene?.cameraController.mode, drops: cargo.drops.length, range })) phone.send(m);
}

/** 單幀；抽成函式以便測試時手動推進 */
export function frame(dt) {
  const { sim, scene } = app;
  updatePhone(dt); updateTouch();
  if (app.state === 'loading' || !scene?.aircraft) { if (audio.ctx && app.sim) audio.update(dt, app.sim.telemetry, { active: false }); return; }
  if (app.state === 'flying') {
    input.update(dt, sim);                                    // 1. 輸入
    const t = sim.telemetry;
    if (autopilot.on && Math.max(Math.abs(sim.input.pitch), Math.abs(sim.input.roll)) > 0.3) releaseAutopilot('已改為手動飛行');
    if (app.autoRefuel && Math.max(Math.abs(sim.input.pitch), Math.abs(sim.input.roll)) > 0.3) setAutoRefuel(false);
    const move = refuel.active ? refuelMove(sim) : null;
    const warp = nav.warp, parts = warp * Math.ceil(dt / 0.034), h = (dt * warp) / parts, cruise = cruiseMach(sim.cfg) * 297;
    for (let i = 0; i < parts && !sim.crashed; i++) {         // 2. 物理（內部 120 Hz 固定步）與導航
      const who = refuelControl();
      if (who === 'auto') wingman.auto(h, sim, refuel, input.state);
      else if (who === 'assist') { if (!wingman.assisting) toast(`對接輔助：${TOUCH ? '搖桿' : '方向鍵'}移動位置，油門前進後退，鬆手停住`, 4200); wingman.assist(h, sim, refuel, input.state, move); }
      else { wingman.assisting = false; if (autopilot.on) autopilot.update(h, sim, nav, input.state); }
      if (!ship.before(sim, h)) { sim.update(h); ship.after(sim, h); }
      nav.update(sim, cruise);
      refuelEvents(refuel.update(h, sim));
      if (warp > 1 && nav.warp === 1) { toast(`回到 1x：${nav.warpBlock(t) || '接近目的地'}`, 3200); break; }
    }
    if (autopilot.done) { autopilot.done = false; toast(`已降落${nav.arr.name}。選擇下一個目的地可繼續飛行`, 8000); }
    ship.refresh(sim); shipEvents();
    cargoEvents(cargo.update(dt * warp, sim, nav));             // 貨艙：棧板、降落傘、觸地評分
    range.sight = scene.cameraController.mode === 'cockpit' && helmetSight()?.cue ? scene.gaze : null;      // 頭盔瞄準：視線方向
    rangeEvents(range.update(dt, sim, { gun: range.active ? input.trigger : input.gun && warp === 1, bay: !!input.state.ramp && range.weapons.hasBay }));  // 武器與靶機射擊
    if (range.firing) scene.cameraController.rumble(0.26);       // 機砲後座力
    input.bay = range.weapons.demand;
    const call = atc.update(dt * warp, t);
    if (call) radio.play(call);
    fuelWatch();
    followRoute();
    const wet = water.update(sim, dt);                         // 水面接觸：濺水、阻力、迫降或墜海
    if (wet) scene.effects.wake.splash(wet, wet.level, { x: wet.vx, z: wet.vz }, wet.strength, sim.cfg.geometry.wingSpan);
  } else if (app.state !== 'menu' || !keySettings?.isOpen) input.poll();                 // 暫停與選單時仍可用手把的開始鍵返回
  const flying = app.state === 'flying' || app.state === 'paused', live = app.state === 'flying' && !sim.crashed;
  renderTanker(); updateRoute(dt); updateRadio(); updateNote(flying); updateCargoPanel();
  if (!app.started) scene.cameraController.orbit.yaw += dt * 0.05;
  const events = scene.update(sim, live ? dt : 0, dt);        // 3. 場景：原點 → 飛機 → 攝影機 → 座艙 → 天空 → 地形 → 特效 → 光環
  if (sim.crashed && !app.crashShown && app.state === 'flying') {
    app.crashShown = true;
    scene.cameraController.shake(1);
    $('crashText').textContent = sim.crashReason === 'CARRIER' ? `撞上雲脊號：${ship.hit}` : CRASH_TEXT[sim.crashReason] ?? sim.crashReason;
    $('crash').hidden = false;
  }
  if (events.ring === 'finish') recordRun(scene.challenge.result);
  if (live) audio.hear(dt, scene.eye);                        // 遠處爆炸聲依音速傳到鏡頭
  updateStrain(flying ? (live ? dt : 0) : -1, sim.telemetry);
  scene.render();                                             // 4. 繪製
  const mode = scene.cameraController.mode, box = $('view');  // 5. 平面介面
  if (flying) {
    const helmet = mode === 'cockpit' ? helmetSight() : null;
    hud.draw(sim.telemetry, {
      hmd: helmet && { spec: helmet, look: scene.cameraController.look },
      ...(mode === 'cockpit' ? scene.headUpGeometry(box.clientWidth, box.clientHeight) : {}), overlay: !app.bare && app.overlay[overlayKey(mode)],
      touch: TOUCH, top: app.bare || TOUCH ? 0 : $('bar').offsetHeight + $('route').offsetHeight, nav, guiding: atc.guiding && !app.bare, origin: scene.origin, mode, camera: scene.camera, config: sim.cfg, paused: app.state === 'paused', challenge: scene.challenge, best: app.best, cargo, sim, range, refuel, helper: app.autoRefuel ? '自動加油中，推桿即可接手' : wingman.assisting ? '對接輔助：鬆手停在原處' : TOUCH ? '點「自駕」交給自動加油' : `按 ${bindings.short('autopilot')} 交給自動加油`, bestRange: app.bestRange, keys: { again: TOUCH ? `點「${range.bombing ? '靶場' : '靶機'}」再來一局` : `按 ${bindings.short('range')} 再來一局` },
      carrier: deck.active && !sim.crashed ? { place: deck.place, aim: SHIP.aim, glide: SHIP.glide, distance: ship.distance ?? 1e9, guide: ship.guide(sim) } : null });
    panel.update(dt, sim.telemetry, sim.input);
  } else hud.clear();
  audio.update(dt, sim.telemetry, { mode, active: app.state === 'flying', ring: events.ring, gun: range.firing, fuelling: refuel.flowing, ...listener(scene) });   // 6. 聲音
}

/** 連續低於 24 fps 時自動降一級畫質；使用者自選後不再介入 */
const governor = { slow: 0, fps: 60 };
const load = new LoadGovernor(store.get('load', 0));          // 手機：依實際幀數調整負擔，並記住等級
function govern(dt) {
  governor.fps += (1 / Math.max(dt, 1e-3) - governor.fps) * 0.05;
  if (TOUCH) {
    if (app.state !== 'flying' || document.hidden) load.restart();
    else if (load.update(dt) && choice.quality === 'mobile') { app.scene.setLoad(LOAD_LEVELS[load.level]); store.set('load', load.level); }
    return;
  }
  if (app.state !== 'flying' || document.hidden || store.get('quality', '')) return;
  governor.slow = governor.fps < 24 ? governor.slow + dt : 0;
  if (governor.slow > 4) {
    governor.slow = -4;
    if (app.scene.quality === 'medium') {
      choice.quality = 'low';
      app.scene.setQuality('low');
      for (const b of $('pickQuality').children) b.setAttribute('aria-pressed', String(b.dataset.key === 'low'));
    }
  }
}

async function boot() {
  progress('準備場景', 0.05);
  await new Promise((r) => setTimeout(r, 30));
  try {
    app.scene = new SceneManager($('view'), { quality: choice.quality, touch: TOUCH, deck });
  } catch (e) {
    $('loadText').textContent = '無法啟動 3D 畫面：這個瀏覽器或顯示卡不支援 WebGL 2。請改用最新版 Chrome 或 Edge，並開啟硬體加速。';
    console.error(e);
    return;
  }
  if (TOUCH) { app.scene.cameraController.chaseZoom = 0.74; if (choice.quality === 'mobile') app.scene.setLoad(LOAD_LEVELS[load.level]); }   // 小螢幕：鏡頭靠近一點
  app.scene.atmosphere.setTimeOfDay(choice.time);
  app.scene.cargoSystem = cargo; app.scene.rangeSystem = range; app.scene.refuelSystem = refuel; app.scene.navSystem = nav; app.scene.carrier.ops = ship;
  buildUI();
  try { audio.prepare(); } catch (e) { console.warn('無法合成音效樣本', e); }
  progress('生成地形', 0.2);
  await preview();
  progress('', 1);
  show('ready');
  if (window.__manual) return;                                // 測試時由外部逐幀推進
  let last = performance.now();
  const queue = TOUCH ? new FrameQueue(app.scene.renderer.getContext()) : null;
  app.scene.renderer.setAnimationLoop((now) => {
    if (queue?.busy(now)) return;                             // 顯示卡還有兩幀沒畫完：先等，手指的動作才不會排在後面
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    frame(dt);
    queue?.mark(now);
    govern(dt);
  });
}

window.flightSim = { ship, deck, app, input, audio, bindings, choice, frame, startFlight, changeAircraft, nav, geo, imagery, water, cargo, range, refuel, wingman, callTanker, autopilot, atc, radio, changeAirport, skipToApproach, setWarp, governor, load, ACTIONS };
boot();
