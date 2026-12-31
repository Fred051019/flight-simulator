/**
 * SceneManager.js — 渲染器、浮動原點與繪製流程
 *
 * 每幀（update → render）：
 *   1. 浮動原點：飛機離原點超過 2 km 就把原點搬到飛機附近
 *   2. sim.applyToObject3D(aircraft, origin)：物理姿態 → 場景
 *   3. 攝影機 → 天空/日照/霧 → 地形 LOD → 機場 → 特效 → 棧板與降落傘 → 靶機與爆炸 → 峽谷光環
 *   4. 繪製：主場景（含深度）→ 體積雲合成 → 特效層 → 光暈 → ACES 色調映射
 */
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Pass } from 'three/addons/postprocessing/Pass.js';
import { FX_LAYER, softDepthUniforms } from './shaderPatches.js';
import { AtmosphereSky } from './AtmosphereSky.js';
import { AeroEffects } from './AeroEffects.js';
import { CameraController } from './CameraController.js';
import { AircraftModelLoader, animateAircraft } from './AircraftModelLoader.js';
import { CockpitInterior } from './CockpitInterior.js';
import { SEATS } from '../config/CrewConfigs.js';
import { PilotFigure } from './crew/PilotFigure.js';
import { TerrainSystem, getDetailTexture, getSurfaceHeight } from '../world/TerrainSystem.js';
import { AirportBuilder } from '../world/AirportBuilder.js';
import { AirportTrafficManager } from '../world/AirportTrafficManager.js';
import { CityScape } from '../world/CityScape.js';
import { CanyonChallenge } from '../world/CanyonChallenge.js';
import { CarrierView } from '../carrier/CarrierView.js';
import { CargoRenderer } from '../gameplay/CargoRenderer.js';
import { RangeRenderer } from '../gameplay/RangeRenderer.js';
import { StoresRenderer } from '../gameplay/StoresRenderer.js';
import { RefuelRenderer } from '../gameplay/RefuelRenderer.js';
import { WEAPON_LAYOUTS } from '../config/WeaponLayouts.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { FXAA } from './fxaa.js';
import { LOAD_LEVELS } from './LoadGovernor.js';

export const QUALITY = Object.freeze({
  mobile: { name: '自動（手機）', pixelRatio: 1.5, samples: 0, shadow: 1024, trees: true, bloom: true, clouds: { steps: 48, lightSteps: 2, scale: 0.34 } },
  low: { name: '低', pixelRatio: 0.75, touchRatio: 1.1, samples: 0, shadow: 1024, trees: false, bloom: true, clouds: { steps: 60, lightSteps: 3, scale: 0.34 } },
  medium: { name: '中', pixelRatio: 1, touchRatio: 1.5, samples: 4, shadow: 2048, trees: true, bloom: true, clouds: { steps: 96, lightSteps: 4, scale: 0.5 } },
  high: { name: '高', pixelRatio: 1.5, touchRatio: 2, samples: 4, shadow: 4096, trees: true, bloom: true, clouds: { steps: 140, lightSteps: 5, scale: 0.5 } },
});

const LITE_CLOUDS = { steps: 32, lightSteps: 1, scale: 0.28 };
const REBASE_DISTANCE = 2000;

/** 主場景 → 體積雲 → 特效層 */
class ScenePass extends Pass {
  constructor(scene, camera, clouds, samples) {
    super();
    this.scene = scene; this.camera = camera; this.clouds = clouds;
    this.target = this._target(samples);
  }

  _target(samples) {
    const t = new THREE.WebGLRenderTarget(this.width ?? 1, this.height ?? 1, { type: THREE.HalfFloatType, samples });
    t.depthTexture = new THREE.DepthTexture(this.width ?? 1, this.height ?? 1, THREE.FloatType);
    return t;
  }

  setSamples(samples) { this.target.dispose(); this.target = this._target(samples); }

  setSize(w, h) {
    this.width = w; this.height = h;
    this.target.setSize(w, h);
    this.clouds.setSize(w, h);
    softDepthUniforms.uResolution.value = { x: w, y: h };
  }

  render(renderer, writeBuffer) {
    const { camera, scene, target } = this;
    const autoClear = renderer.autoClear;
    renderer.autoClear = true;
    camera.layers.set(0);
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);

    this.clouds.render(renderer, camera, target, writeBuffer);

    softDepthUniforms.uSceneDepth.value = target.depthTexture;
    softDepthUniforms.uFar.value = camera.far;
    camera.layers.set(FX_LAYER);
    renderer.autoClear = false;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(writeBuffer);
    renderer.render(scene, camera);
    renderer.shadowMap.autoUpdate = true;
    camera.layers.set(0);
    renderer.autoClear = autoClear;
  }
}

const clampAngle = (v) => Math.min(0.6, Math.max(-0.6, v));

export class SceneManager {
  /** @param {HTMLElement} container @param {{ quality?: string, baseUrl?: string }} [options] */
  constructor(container, options = {}) {
    this.container = container;
    const r = (this.renderer = new THREE.WebGLRenderer({ antialias: false, logarithmicDepthBuffer: true, powerPreference: 'high-performance' }));
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 0.92;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    container.appendChild(r.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(58, 1, 0.1, 1.2e6);
    this.origin = { x: 0, y: 0, z: 0 };           // 浮動原點（只平移 x、z；y 恆為 0）
    this.time = 0;
    this.eye = { x: 0, y: 0, z: 0 };              // 攝影機絕對座標

    this.atmosphere = new AtmosphereSky(this.scene, r);
    this.terrain = new TerrainSystem({ lite: !!options.touch });
    this.airport = new AirportBuilder();
    this.challenge = new CanyonChallenge();
    this.airports = [this.airport];                // 試飛場一座；真實航線為起飛與目的機場
    this.scene.add(this.terrain.group, this.airport.group, this.challenge.group);
    this.effects = new AeroEffects(this.scene);
    this.cargo = new CargoRenderer(this.scene, getDetailTexture(), getSurfaceHeight);
    this.cargoSystem = null;                       // 由 main.js 指定，見 gameplay/CargoSystem.js
    this.range = new RangeRenderer(this.scene, getDetailTexture());
    this.stores = new StoresRenderer();            // 機上的飛彈與掛架
    this.refuel = new RefuelRenderer(this.scene);  // 加油機、受油管與受油口
    this.refuelSystem = null;                      // 由 main.js 指定，見 gameplay/RefuelSystem.js
    this.rangeSystem = null;                       // 由 main.js 指定，見 gameplay/TargetRange.js
    this.loader = new AircraftModelLoader({ baseUrl: options.baseUrl ?? '' });
    this.cameraController = new CameraController(this.camera, r.domElement);
    this.cockpit = new CockpitInterior();
    this.pilots = []; this.crew = null; this._gazeQ = new THREE.Quaternion();

    this.carrier = new CarrierView(this.scene, options.deck, { baseUrl: options.baseUrl, lite: !!options.touch });   // 飛天航母
    this.quality = options.quality ?? 'medium';
    this.touch = !!options.touch;
    const q = QUALITY[this.quality];
    this.composer = new EffectComposer(r, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false }));
    this.scenePass = new ScenePass(this.scene, this.camera, this.atmosphere.clouds, q.samples);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.30, 0.5, 3.0);
    if (this.touch) { const set = this.bloom.setSize.bind(this.bloom); this.bloom.setSize = (w, h) => set(w / 2, h / 2); }   // 光暈本來就模糊，手機用一半解析度
    this.composer.addPass(this.scenePass);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.fxaa = new ShaderPass(FXAA);                // 沒有多重取樣時的邊緣平滑
    this.composer.addPass(this.fxaa);
    this.setQuality(this.quality);
    // 鏡頭的地面：在母艦上方時為甲板
    this._groundAt = (x, z) => this.carrier.ops?.cameraFloor(-(z + this.origin.z), x + this.origin.x, this.camera.position.y) ?? getSurfaceHeight(x + this.origin.x, z + this.origin.z);
    this._pose = { position: { x: 0, y: 0, z: 0 }, quaternion: { x: 0, y: 0, z: 0, w: 1 } };
    addEventListener('resize', () => this.resize());
  }

  setQuality(id) {
    const q = QUALITY[id];
    this.quality = id;
    this.load = LOAD_LEVELS[0];
    this.scenePass.setSamples(q.samples);
    this.fxaa.enabled = this.touch && !q.samples;
    this.atmosphere.clouds.setQuality(q.clouds);
    this.bloom.enabled = q.bloom;
    this.terrain.treesEnabled = q.trees;
    const s = this.atmosphere.sun.shadow;
    s.mapSize.set(q.shadow, q.shadow);
    s.map?.dispose(); s.map = null;
    this.resize();
  }

  /** 手機自動畫質：依實際幀數增減負擔，等級見 LoadGovernor.js */
  setLoad(level) {
    const lite = level.lite !== this.load.lite;
    this.load = level;
    if (lite) {
      this.atmosphere.clouds.setQuality(level.lite ? LITE_CLOUDS : QUALITY[this.quality].clouds);
      this.terrain.treesEnabled = QUALITY[this.quality].trees && !level.lite;
      this.bloom.enabled = QUALITY[this.quality].bloom && !level.lite;
    }
    this.resize();
  }

  /** 實際的繪製解析度倍率。手機螢幕像素密，依密度計算，否則放大後會模糊 */
  get pixelRatio() {
    const q = QUALITY[this.quality], base = this.touch ? q.touchRatio ?? q.pixelRatio : q.pixelRatio;
    return Math.min(base, this.touch ? Math.max(devicePixelRatio, 1) : Math.max(devicePixelRatio, 1) * base) * this.load.resolution;
  }

  resize() {
    const w = this.container.clientWidth || 1, h = this.container.clientHeight || 1;
    const pr = this.pixelRatio;
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h);
    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.pixelHeight = h * pr;
    this.fxaa.uniforms.uTexel.value.set(1 / (w * pr), 1 / (h * pr));
  }

  /** 載入機型外觀並掛上特效；crew 為飛行員裝備（config/CrewConfigs.js），沒有飛行員模型的機型為 null */
  async setAircraft(config, crew = null, rear = true) {
    const { object, spec, source } = await this.loader.load(config);
    if (this.aircraft) this._dispose(this.aircraft);
    this.aircraft = object;
    this.spec = spec;
    this.config = config;
    this.modelSource = source;
    this.scene.add(object);
    object.add(this.cockpit.build(config, spec));
    this.cameraController.cockpit = this.cockpit.view;
    this.setCrew(crew, rear);
    this.effects.attach(object, spec, config);
    this.cargo.attach(object);
    this.refuel.attach(object, config);
    this.stores.attach(object, config.armed ? WEAPON_LAYOUTS[config.id] : undefined);
    return source;
  }

  /** 換上另一個中隊的飛行員；rear 為雙座機的後座是否有人（穿著相同裝備），單座機不受影響 */
  setCrew(crew, rear = true) {
    for (const p of this.pilots) p.dispose();
    this.crew = crew; this.pilots = [];
    this.cameraController.pilot = !!crew;
    if (!crew) return;
    const [ex, ey, ez] = this.spec.eye, seats = this.aircraft.userData.rig.seats ?? [];
    this.pilots = [new PilotFigure(crew, { grips: this.cockpit.kit.grips }), ...(rear ? seats.slice(1, SEATS[this.config.id]) : []).map(() => new PilotFigure(crew, { spare: true }))];
    this.pilots.forEach((p, i) => { p.group.position.set(ex + (i ? seats[i][0] - seats[0][0] : 0), ey + (i ? seats[i][1] - seats[0][1] : 0), ez + (i ? seats[i][2] - seats[0][2] : 0)); this.aircraft.add(p.group); });
  }

  /** 飛行員的頭部朝向：靶機在視野內就看著它，否則看向轉彎的方向 */
  _crewUpdate(t, dt, sim, mode) {
    if (!this.pilots.length) return;
    const d = this._gaze ??= new THREE.Vector3(), q = this.rangeSystem?.active && this.rangeSystem.target;
    let yaw = clampAngle(-t.roll * 0.0065) * (t.onGround ? 0 : 1) - sim.input.yaw * 0.3, pitch = Math.min(0.3, Math.max(0, (t.nz - 1.5) * 0.07));
    if (q) { d.set(q.x - this.origin.x, q.y, q.z - this.origin.z).sub(this.aircraft.position).applyQuaternion(this._gazeQ.copy(this.aircraft.quaternion).invert()); yaw = Math.atan2(-d.x, -d.z); pitch = Math.atan2(d.y, Math.hypot(d.x, d.z)); if (Math.abs(yaw) > 2.2) yaw = pitch = 0; }
    const near = mode === 'cockpit' || mode === 'pilot', far = !near && this.camera.position.distanceTo(this.aircraft.position) > 120;
    this.pilots.forEach((p, i) => { p.group.visible = !far; if (p.group.visible) p.update(dt, { first: mode === 'cockpit' && !i, near, yaw, pitch, nz: t.nz, rudder: sim.input.yaw, live: near && !i }); });
  }

  _dispose(o) {
    this.effects.cone.removeFromParent();
    this.cargo.detach(); this.stores.detach(); this.refuel.detach();
    this.cockpit.group.removeFromParent();
    for (const p of this.pilots) p.dispose(); this.pilots = [];
    this.scene.remove(o);
    o.traverse((m) => { if (m.isMesh) { m.geometry.dispose(); for (const x of [m.material].flat()) x.dispose(); } });
  }

  _rebase(sim) {
    const p = sim.getThreePose(null, this._pose).position;
    if (Math.hypot(p.x - this.origin.x, p.z - this.origin.z) > REBASE_DISTANCE) {
      this.origin.x = Math.round(p.x);
      this.origin.z = Math.round(p.z);
    }
  }

  /**
   * 切換世界：world 為 null 時回到試飛場，否則為真實航線
   * @param {{ region:object, imagery:object, specs:object[], ends:object[], frame:object }|null} world
   *   specs 見 airportSpec()，ends 為航線兩端的機場資料
   */
  setWorld(world) {
    this.world = world;
    this.origin.x = this.origin.z = 0;
    this.terrain.setRegion(world?.region ?? null, world?.imagery ?? null);
    this.life?.dispose();
    for (const a of this.airports) if (a !== this.airport) a.dispose();
    this.scene.remove(this.airport.group);
    this.airports = world ? world.specs.map((s) => new AirportBuilder(s)) : [this.airport];
    for (const a of this.airports) this.scene.add(a.group);
    this.life = world ? new AirportTrafficManager(this.airports, world.region.fields) : null;   // 停放與滑行中的客機
    this.city?.dispose();
    this.city = world ? new CityScape({ region: world.region, imagery: world.imagery, airports: world.ends }) : null;
    if (this.city) this.scene.add(this.city.group);
    this.challenge.relocate(world ? world.region.canyon : { x: 0, z: 0, cos: 1, sin: 0 });
    this.atmosphere.setNorth(0);
  }

  /** 重置飛行後呼叫：鏡頭對齊、清除拖尾、預先生成地形 */
  async restart(sim, onProgress) {
    this._rebase(sim);
    sim.applyToObject3D(this.aircraft, this.origin);
    this.aircraft.updateMatrixWorld(true);
    this.effects.reset();
    this.challenge.reset();
    this.range.reset();
    this.cameraController.snap(this.aircraft);
    this.cameraController.update(0.001, this.aircraft, sim.telemetry, this.spec, this._groundAt);
    this._updateEye();
    await this.terrain.prewarm(this.eye, this.origin, this.camera, onProgress);
    this.warmUp(sim);
  }

  /** 載入畫面期間朝四周各畫一次：著色器與模型先備妥，飛行中第一次轉過去才不會停頓 */
  warmUp(sim) {
    this.update(sim, 0, 0);
    this.terrain.showAll();
    const r = this.renderer, eye = (this._warmEye ??= new THREE.PerspectiveCamera(100, 1, 0.1, 1.2e6)), size = (this._warmTarget ??= new THREE.WebGLRenderTarget(64, 64, { type: THREE.HalfFloatType }));
    eye.position.copy(this.camera.position);
    r.setRenderTarget(size);
    for (let i = 0; i < 4; i++) {
      eye.rotation.set(0, (i * Math.PI) / 2, 0); eye.updateMatrixWorld(true);
      for (const layer of [0, FX_LAYER]) { eye.layers.set(layer); r.render(this.scene, eye); }
    }
    r.setRenderTarget(null);
  }

  _updateEye() {
    const c = this.camera.position;
    this.eye.x = c.x + this.origin.x; this.eye.y = c.y; this.eye.z = c.z + this.origin.z;
  }

  /** 物理推進之後呼叫；dt 為 0 時（暫停）仍可轉動鏡頭 */
  update(sim, dt, cameraDt = dt) {
    const t = sim.telemetry;
    this.time += dt;
    this._rebase(sim);
    sim.applyToObject3D(this.aircraft, this.origin);
    t.steer = sim.input.yaw;
    const inside = this.cameraController.mode === 'cockpit' || this.cameraController.mode === 'pilot';          // 兩者都顯示座艙內裝
    animateAircraft(this.aircraft, t, this.config, dt, inside, this.rangeSystem?.weapons.open);
    if (this.rangeSystem) this.stores.update(this.rangeSystem.weapons, inside);
    this.aircraft.updateMatrixWorld(true);

    const f = this.rangeSystem?.bombing?.focus;
    this.cameraController.sight = f && !t.onGround ? { key: f.key, x: f.x - this.origin.x, y: f.y, z: f.z - this.origin.z } : null;
    const prey = this.rangeSystem?.active ? this.rangeSystem.target : null;
    this.cameraController.quarry = prey ? { x: prey.x - this.origin.x, y: prey.y, z: prey.z - this.origin.z } : null;
    this.cameraController.operator = this.refuel.eye(this.refuelSystem, this.origin);
    this.cameraController.update(cameraDt, this.aircraft, t, this.spec, this._groundAt);
    this._updateEye();
    const mode = this.cameraController.mode, inCockpit = mode === 'cockpit';
    for (const c of this.aircraft.userData.rig.canopy) c.visible = !inside;
    this.cockpit.update(t, inside, {
      closeUp: mode === 'pilot',
      input: sim.input, time: this.time, x: this.aircraft.position.x + this.origin.x, z: this.aircraft.position.z + this.origin.z,
      rings: this.challenge.rings, target: this.challenge.target, cargo: this.cargoSystem?.active ? this.cargoSystem : null,
      range: this.rangeSystem?.armed ? this.rangeSystem : null, nav: this.navSystem?.active ? this.navSystem : null, refuel: this.refuelSystem?.active ? this.refuelSystem : null,
    });

    this._crewUpdate(t, cameraDt, sim, mode);

    this.atmosphere.update(t, this.camera, this.aircraft, this.time, this.spec.shadow);
    this.terrain.update(this.eye, this.origin, this.camera, this.time);
    for (const a of this.airports) a.update(this.origin, this.eye, this.time, this.camera, this.pixelHeight, this.atmosphere.elevation);
    this.carrier.update(dt, sim, this.origin, this.eye, this.atmosphere.elevation, this.camera);
    this.city?.update(this.eye, this.origin, this.atmosphere.elevation);
    this.life?.update(sim, dt, this);
    const events = this.effects.update(t, dt, this.time, this.origin, this.camera, this.atmosphere, this.pixelHeight);
    if (this.cargoSystem) this.cargo.update(this.cargoSystem, dt, this.time, this.origin, this.eye, this.effects.trailColor, this.pixelHeight, inCockpit);
    if (this.refuelSystem) this.refuel.update(this.refuelSystem, dt, this.origin);
    if (this.rangeSystem) this.range.update(this.rangeSystem, dt, this.origin, this.eye, this.effects.trailColor, this.pixelHeight);
    events.ring = this.challenge.update(sim, dt, this.origin, this.time);
    if (events.sonicBoom) this.cameraController.shake(0.9 * events.sonicBoom);
    return events;
  }

  /** 座艙視角的視線方向（世界座標單位向量），供頭盔瞄準具使用 */
  get gaze() { const m = this.camera.matrixWorld.elements; return { x: -m[8], y: -m[9], z: -m[10] }; }

  /** 供 HUD 使用：機首方向與 HUD 玻璃在畫面上的位置（CSS 像素） */
  headUpGeometry(w, h) {
    const v = (this._nose ??= new THREE.Vector3()).set(0, 0, -1).applyQuaternion(this.aircraft.quaternion).multiplyScalar(5000).add(this.camera.position).project(this.camera);
    return { nose: v.z < 1 ? { x: (v.x * 0.5 + 0.5) * w, y: (0.5 - v.y * 0.5) * h } : null, quad: this.cockpit.hudQuad(this.camera, w, h), helmet: this.cockpit.kit.helmet };
  }

  render() {
    this.effects.beforeRender();
    this.composer.render();
  }
}
