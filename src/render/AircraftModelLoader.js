/**
 * AircraftModelLoader.js — 載入 .glb 並自動正規化；沒有檔案時改用程序化外觀
 *
 * 正規化結果：機首 -Z、右翼 +X、上方 +Y、全長等於設定檔 geometry.length、原點對齊重心。
 */
import { animateBays, animateGear } from './airframes/gear.js';
import { animateCargoBay } from './airframes/cargoBay.js';
import { animateDragChute } from './airframes/dragChute.js';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { buildProceduralAircraft } from './ProceduralAircraft.js';
import { applyAirframeShader } from './airframeShader.js';

/**
 * 特效與攝影機的掛點（模型空間，公尺）。外部模型與程序化外觀共用同一組。
 *  noseZ 機首、exhausts 噴口、tips 翼尖、eye 飛行員眼睛、chase 追尾距離
 */
const A350_SPEC = { noseZ: -35, exhausts: [{ x: 10.4, y: -3.55, z: -3.9, w: 0.82, h: 0.82 }], tips: [32.3, 4.1, 14.4], eye: [-0.55, 1.02, -31.15], chase: 92, radius: 4.8, coneZ: 2, shadow: 50 };

export const MODEL_SPECS = Object.freeze({
  rafale: { noseZ: -8.1, exhausts: [{ x: 0.48, y: 0.02, z: 7.05, w: 0.35, h: 0.35 }], tips: [5.38, 0.12, 4.4], eye: [0, 1.02, -4.65], chase: 21, radius: 1.5, coneZ: 1.2, shadow: 12 },
  typhoon: { noseZ: -8.4, exhausts: [{ x: 0.47, y: -0.05, z: 7.45, w: 0.36, h: 0.36 }], tips: [5.4, -0.1, 4.6], eye: [0, 0.98, -5.1], chase: 22, radius: 1.5, coneZ: 1.5, shadow: 12 },
  'gripen-e': { noseZ: -8, exhausts: [{ x: 0, y: 0, z: 7.1, w: 0.43, h: 0.43 }], tips: [4.25, 0.08, 3.9], eye: [0, 0.9, -4.9], chase: 20, radius: 1.3, coneZ: 1.2, shadow: 10 },
  'c-5m': { noseZ: -34.8, exhausts: [{ x: 12.2, y: 1.35, z: -4.4, w: 0.6, h: 0.6 }, { x: 18.9, y: 0.9, z: -0.9, w: 0.6, h: 0.6 }], tips: [33.9, 1.95, 11], eye: [-0.58, 2.62, -29.6], chase: 98, radius: 5.4, coneZ: 2, shadow: 52 },
  'c-17': { noseZ: -24.2, exhausts: [{ x: 7.3, y: 0.9, z: -4.2, w: 0.8, h: 0.8 }, { x: 14.5, y: 0.55, z: -0.4, w: 0.8, h: 0.8 }], tips: [25.7, 4.6, 7.6], eye: [-0.58, 1.3, -20.95], chase: 74, radius: 4.4, coneZ: 2, shadow: 40 },
  'b-1b': { noseZ: -24.7, exhausts: [{ x: 2.92, y: -1.45, z: 9.1, w: 0.62, h: 0.62 }, { x: 4.72, y: -1.45, z: 9.1, w: 0.62, h: 0.62 }], tips: [20.85, 0.13, 2.6], eye: [-0.52, 1.92, -17.35], chase: 62, radius: 3, coneZ: 0, shadow: 34 },
  'b-2': { noseZ: -10, exhausts: [{ x: 4.0, y: 0.72, z: 4.95, w: 0.95, h: 0.13, flat: true }], tips: [26.1, 0.02, 9.6], eye: [-0.55, 1.12, -7.0], chase: 62, radius: 3.2, coneZ: 1, shadow: 36 },
  'b-52h': { noseZ: -21, exhausts: [9.86, 11.34].map((x) => ({ x, y: -0.41, z: -3.65, w: 0.38, h: 0.38 })).concat([17.66, 19.14].map((x) => ({ x, y: -0.76, z: 2.35, w: 0.38, h: 0.38 }))), tips: [28.1, -0.13, 14.2], eye: [-0.52, 1.12, -17.95], chase: 74, radius: 3.2, coneZ: 2, shadow: 40 },
  'f-16c': { noseZ: -8.24, exhausts: [{ x: 0, y: -0.05, z: 5.44, w: 0.42, h: 0.42 }], tips: [4.78, 0.02, 1.9], eye: [0, 0.88, -4.56], chase: 20, radius: 1.35, coneZ: 1, shadow: 11 },
  'fa-18e': { noseZ: -10.3, exhausts: [{ x: 0.56, y: 0, z: 6.85, w: 0.35, h: 0.35 }], tips: [6.62, 0, 3.0], eye: [0, 1.08, -5.6], chase: 25, radius: 1.75, coneZ: 1.5, shadow: 14 },
  'f-15ex': { noseZ: -11, exhausts: [{ x: 0.68, y: 0.06, z: 6.96, w: 0.42, h: 0.42 }], tips: [6.5, 0.24, 3.5], eye: [0, 1.43, -6.03], chase: 26, radius: 1.85, coneZ: 1.5, shadow: 14 },
  'f-35a': { noseZ: -9.3, exhausts: [{ x: 0, y: -0.03, z: 4.72, w: 0.46, h: 0.46 }], tips: [5.33, 0.05, 2.3], eye: [0, 0.89, -5.87], chase: 22, radius: 1.75, coneZ: 1, shadow: 12 },
  'a350-1000-gold': A350_SPEC,
  'a350-1000-silver': A350_SPEC,
  'b787-9': { noseZ: -29.8, exhausts: [{ x: 9.75, y: -3.05, z: -2.4, w: 0.75, h: 0.75 }], tips: [30.0, 1.45, 13.3], eye: [-0.53, 1.12, -26.3], chase: 78, radius: 4.6, coneZ: 2, shadow: 44 },
  'f-22': { noseZ: -10, exhausts: [{ x: 0.64, y: -0.02, z: 6.5, w: 0.5, h: 0.22, flat: true, pivot: [-0.02, 5.15] }], tips: [6.78, -0.03, 3.8], eye: [0, 0.98, -5.5], chase: 25, radius: 1.9, coneZ: 1.5, shadow: 14 },
  darkstar: { noseZ: -17.2, exhausts: [{ x: 1.08, y: -0.02, z: 12.9, w: 0.92, h: 0.27, flat: true }], tips: [7.2, -0.12, 10.5], eye: [0, 0.8, -9.55], chase: 36, radius: 2.5, coneZ: 3, shadow: 20 },
  'fa-37': { noseZ: -11.5, exhausts: [{ x: 0.86, y: 0.06, z: 5.2, w: 0.48, h: 0.17, flat: true, pivot: [0.06, 4.2] }], tips: [8.4, -0.63, -1.3], eye: [0, 0.2, -8.1], chase: 25, radius: 1.9, coneZ: 0.5, shadow: 15 },
});

/**
 * 由頂點分布推斷機體軸向：
 *  - 上下軸：包圍盒最短的軸
 *  - 翼展軸：左右鏡射對稱的水平軸
 *  - 機尾：垂尾所在端，最高點較高
 * @returns {THREE.Matrix4} 轉到機首 -Z、上方 +Y 的旋轉
 */
export function detectOrientation(points) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const p of points) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], p[k]); max[k] = Math.max(max[k], p[k]); }
  const size = max.map((v, k) => v - min[k]), mid = max.map((v, k) => (v + min[k]) / 2);
  const up = size.indexOf(Math.min(...size));
  const [a, b] = [0, 1, 2].filter((k) => k !== up);
  // 對稱誤差：把點鏡射後，比較同一格的佔用是否一致
  const G = 24, cell = (p, k) => Math.min(G - 1, Math.max(0, Math.floor(((p[k] - min[k]) / size[k]) * G)));
  const occ = new Set(points.map((p) => cell(p, a) * G + cell(p, b)));
  const err = (axis) => {
    let miss = 0;
    for (const k of occ) {
      const i = Math.floor(k / G), j = k % G;
      const m = axis === a ? (G - 1 - i) * G + j : i * G + (G - 1 - j);
      if (!occ.has(m)) miss++;
    }
    return miss;
  };
  const ea = err(a), eb = err(b);
  const span = ea === eb ? (size[a] < size[b] ? a : b) : ea < eb ? a : b;
  const long = span === a ? b : a;
  // 垂尾端比另一端更凸出；上下方向以凸出機身較多的一側為上
  const height = (from, to) => {
    let hi = 0, lo = 0;
    for (const p of points) {
      const t = (p[long] - min[long]) / size[long];
      if (t < from || t > to) continue;
      hi = Math.max(hi, p[up] - mid[up]); lo = Math.max(lo, mid[up] - p[up]);
    }
    return [hi, lo];
  };
  const s0 = height(0, 0.3), s1 = height(0.7, 1);
  const spread = (h) => Math.max(...h);
  const tailAtMax = spread(s1) >= spread(s0);
  const tail = tailAtMax ? s1 : s0;
  const upSign = tail[0] >= tail[1] ? 1 : -1;
  const Y = [0, 0, 0], Z = [0, 0, 0];
  Y[up] = upSign; Z[long] = tailAtMax ? 1 : -1;     // +Z 指向機尾
  const y = new THREE.Vector3(...Y), z = new THREE.Vector3(...Z), x = new THREE.Vector3().crossVectors(y, z);
  return new THREE.Matrix4().makeBasis(x, y, z).transpose();
}

function samplePoints(object, limit = 20000) {
  let total = 0;
  object.traverse((o) => { if (o.isMesh) total += o.geometry.attributes.position.count; });
  const step = Math.max(1, Math.floor(total / limit)), out = [], v = new THREE.Vector3();
  object.updateWorldMatrix(true, true);
  object.traverse((o) => {
    if (!o.isMesh) return;
    const p = o.geometry.attributes.position;
    for (let i = 0; i < p.count; i += step) { v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld); out.push([v.x, v.y, v.z]); }
  });
  return out;
}

/** 將任意來源的模型轉成標準座標；config.model 的 rotationY、scale、offset 為額外微調 */
export function normalizeAircraft(object, config) {
  const points = samplePoints(object);
  if (!points.length) throw new Error('模型沒有網格');
  const rot = detectOrientation(points);
  rot.premultiply(new THREE.Matrix4().makeRotationY(config.model.rotationY ?? 0));
  const box = new THREE.Box3(), v = new THREE.Vector3();
  for (const p of points) box.expandByPoint(v.set(...p).applyMatrix4(rot));
  const size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
  const k = (config.geometry.length / size.z) * (config.model.scale ?? 1);
  const spec = MODEL_SPECS[config.id];
  const [ox, oy, oz] = config.model.offset ?? [0, 0, 0];
  // 前後：機首對齊設定；上下：最低點不低於機腹，避免觸地判定與外觀不符
  const belly = Math.max(...config.hull.map((h) => h[2]));
  const m = new THREE.Matrix4().makeTranslation(ox - c.x * k, oy - belly - box.min.y * k, oz + spec.noseZ - box.min.z * k)
    .multiply(new THREE.Matrix4().makeScale(k, k, k)).multiply(rot);
  const root = new THREE.Group();
  object.applyMatrix4(m);
  root.add(object);
  root.updateMatrixWorld(true);
  object.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = o.receiveShadow = true;
    const p = o.geometry.attributes.position, obj = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld).toArray(obj, i * 3);
    o.geometry.setAttribute('aObj', new THREE.BufferAttribute(obj, 3));
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const mat of mats) if (mat.isMeshStandardMaterial) applyAirframeShader(mat);
  });
  root.userData.rig = { surfaces: [], gear: [], nozzles: [], petals: [], fans: [], canopy: [], airbrakes: [], wings: [], slats: [] };
  return root;
}

export class AircraftModelLoader {
  constructor({ baseUrl = '' } = {}) {
    this.baseUrl = baseUrl;
    this.loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);   // 支援 gltfpack / meshopt 壓縮檔
  }

  /**
   * @returns {Promise<{ object: THREE.Object3D, spec: object, source: 'glb'|'procedural' }>}
   */
  async load(config) {
    const spec = MODEL_SPECS[config.id];
    const url = this.baseUrl + config.model.path;
    try {
      const res = await fetch(url);
      const type = res.headers.get('content-type') ?? '';
      if (!res.ok || type.includes('text/html')) throw new Error('no file');
      const gltf = await this.loader.parseAsync(await res.arrayBuffer(), url.slice(0, url.lastIndexOf('/') + 1));
      return { object: normalizeAircraft(gltf.scene, config), spec, source: 'glb' };
    } catch (e) {
      if (e.message !== 'no file') console.info(`${config.name}：無法使用 ${url}（${e.message}），改用程序化外觀`);
      return { object: buildProceduralAircraft(config), spec, source: 'procedural' };
    }
  }
}

/** 向量噴嘴目前的偏角（rad），供噴嘴與尾焰共用 */
export function nozzleDeflection(t, v) {
  return { pitch: t.controls.pitch * v.pitch, yaw: t.controls.yaw * v.yaw };
}

/** 翼尖在模型空間的位置（右側）；可變翼會隨收放移動 */
export function wingTip(object, spec, side, out) {
  const w = object.userData.rig?.wings?.find((k) => k.side === side);
  out.set(side * spec.tips[0], spec.tips[1], spec.tips[2]);
  return w ? out.sub(w.node.position).applyQuaternion(w.node.quaternion).add(w.node.position) : out;
}

const smoothRpm = (r) => { const x = Math.max(0, Math.min(1, (r - 0.2) / 0.5)); return x * x * (3 - 2 * x); };

/** 每幀依遙測驅動可動部件 */
export function animateAircraft(object, telemetry, config, dt, inside = false, weaponBays = null) {
  const rig = object.userData.rig, t = telemetry;
  for (const s of rig.surfaces) {
    const target = Math.max(-1, Math.min(1, s.mix(s.side, t))) * s.max;
    s.angle = (s.angle ?? 0) + (target - (s.angle ?? 0)) * Math.min(1, dt * 18);
    s.node.quaternion.setFromAxisAngle(s.axis, -s.angle);
  }
  animateGear(rig.gear, t, dt, inside);
  animateCargoBay(rig.cargo, t, dt, inside);
  animateBays(rig.bays, t, inside, weaponBays);
  animateDragChute(rig.chute, t, dt);
  const v = config.propulsion.vectoring;
  for (const n of rig.nozzles) {
    // 後燃時調節片張開；向量噴嘴上下兩片同向偏轉
    const open = (n.flap ?? 0) * (n.open ?? 0) * (t.afterburner - 0.35);
    n.node.rotation.x = -(v ? nozzleDeflection(t, v).pitch : 0) - open;
    n.node.rotation.y = v && !n.pitchOnly ? nozzleDeflection(t, v).yaw : 0;
  }
  // 圓形噴嘴：慢車時半開、軍用推力收到最小、後燃時全開
  const throat = Math.max(t.afterburner, 0.55 * (1 - smoothRpm(t.rpm)));
  for (const p of rig.petals) p.morphTargetInfluences[0] += (throat - p.morphTargetInfluences[0]) * Math.min(1, dt * 5);
  for (const a of rig.airbrakes) a.node.quaternion.setFromAxisAngle(a.axis, a.max * t.airbrake);
  const swing = config.geometry.swing;
  if (swing) for (const w of rig.wings) {
    const u = t.wing * t.wing * (3 - 2 * t.wing);
    w.node.quaternion.setFromAxisAngle(w.axis, w.side * swing.angle * u);
  }
  for (const s of rig.slats ?? []) { // 前緣縫翼：隨襟翼向前下方滑出
    s.node.position.copy(s.base).addScaledVector(s.move, t.flaps); s.node.quaternion.setFromAxisAngle(s.axis, s.angle * t.flaps);
  }
  for (const f of rig.fans) f.rotation.z += (2 + t.rpm * 60) * dt;
}
