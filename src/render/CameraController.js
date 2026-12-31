/**
 * CameraController.js — 追尾、座艙、環繞與投彈瞄準（只有轟炸機）視角、速度視野拉伸與鏡頭震動
 *
 * 攝影機位置一律由「飛機當下位置 + 偏移」求得，只平滑姿態不平滑位置，極高速時也不會落後或抖動。
 */
import * as THREE from 'three';
import { gShake } from '../flight/PilotStrain.js';

export const CAMERA_MODES = Object.freeze(['chase', 'cockpit', 'orbit']);
export const CAMERA_NAMES = Object.freeze({ chase: '追尾', cockpit: '駕駛艙', orbit: '環繞', pilot: '飛行員', sight: '投彈瞄準', tanker: '加油機' });

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const PINCH_START = 0.18;                        // 兩指距離變化超過 18% 才算縮放手勢

export class CameraController {
  constructor(camera, dom) {
    this.camera = camera;
    this.sight = null;                          // 投彈瞄準視角注視的地面位置（場景座標）{ key, x, y, z }；由 SceneManager 指定
    this.operator = null;                       // 加油機上的觀察位置（場景座標）；空中加油時由 SceneManager 指定
    this._aim = new THREE.Vector3(); this._shift = new THREE.Vector3(); this._aimKey = null;
    this.mode = 'chase';
    this.frame = new THREE.Quaternion();        // 平滑後的追尾參考姿態
    this.orbit = { yaw: 0.7, pitch: 0.18, zoom: 1.35 };
    this.look = { yaw: 0, pitch: 0 };           // 座艙轉頭
    this.track = false;                         // 座艙視角的視線自動跟著 quarry（場景座標的目標位置）
    this.quarry = null;
    this.pilot = false;                         // 這款機型有飛行員模型，可用特寫視角；由 SceneManager 指定
    this.face = { yaw: 0.98, pitch: 0.08, dist: 0.82 };
    this.chaseZoom = 1;
    this.spin = { x: 0, y: 0 };                 // 放開手指後的滑行速度（像素／秒）
    this.turning = false;
    this.ease = 0;                              // 由追尾切到環繞時的銜接（1 → 0）
    this.trauma = 0;
    this.time = 0;
    this.surge = 0;
    this.gLag = 1;
    this.rush = 0;                              // 貼地速度感 0~1
    this.burner = 0;
    this._v = new THREE.Vector3(); this._offset = new THREE.Vector3(0, 0, 1); this._size = 1; this._start = new THREE.Quaternion(); this._u = new THREE.Vector3(); this._t = new THREE.Vector3();
    this._q = new THREE.Quaternion(); this._e = new THREE.Euler(0, 0, 0, 'YXZ'); this._m = new THREE.Matrix4();
    this._bind(dom);
  }

  _bind(dom) {
    const zoom = (k) => {
      if (this.mode === 'orbit') this.orbit.zoom = clamp(this.orbit.zoom * k, 0.45, 14);
      else if (this.mode === 'pilot') this.face.dist = clamp(this.face.dist * k, 0.5, this.cockpit?.room ?? 2.6);
      else if (this.mode === 'chase') this.chaseZoom = clamp(this.chaseZoom * k, 0.6, 4);
    };
    const turn = (this._turn = (px, py) => {
      if (this.mode === 'cockpit') this.track = false;            // 自己轉頭時停止跟隨
      const dx = px * 0.0055, dy = py * 0.0055;
      if (this.mode === 'cockpit') {
        this.look.yaw = clamp(this.look.yaw + dx, -2.7, 2.7);
        this.look.pitch = clamp(this.look.pitch + dy, -1.25, 1.35);
      } else if (this.mode === 'pilot') {
        this.face.yaw -= dx; this.face.pitch = clamp(this.face.pitch + dy, -0.12, 1.2);
      } else if (this.mode !== 'sight' && this.mode !== 'tanker') {
        if (this.mode === 'chase') this._leaveChase();
        this.orbit.yaw -= dx;
        this.orbit.pitch = clamp(this.orbit.pitch + dy, -1.45, 1.45);
      }
    });
    // 拖曳轉動視角；雙指同方向移動也是轉動，兩指距離明顯改變才拉近拉遠
    const fingers = new Map();
    let last = null, spread = 0, pinching = false;
    const middle = () => { let x = 0, y = 0; for (const f of fingers.values()) { x += f.x; y += f.y; } return { x: x / fingers.size, y: y / fingers.size }; };
    const gap = () => { const [a, b] = fingers.values(); return Math.hypot(a.x - b.x, a.y - b.y); };
    let at = 0;
    const reset = () => { last = fingers.size ? middle() : null; spread = fingers.size > 1 ? gap() : 0; pinching = false; };
    const lift = (e) => {
      if (!fingers.delete(e.pointerId)) return;
      reset();
      this.turning = fingers.size > 0;
      if (this.turning || e.timeStamp - at > 60) this.spin.x = this.spin.y = 0;     // 停住之後才放開：不滑行
    };
    dom.addEventListener('pointerdown', (e) => {
      if (e.isPrimary && e.pointerType !== 'touch') fingers.clear();
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY }); reset();
      this.turning = true; this.spin.x = this.spin.y = 0; at = e.timeStamp;
      dom.setPointerCapture(e.pointerId);
    });
    for (const k of ['pointerup', 'pointercancel', 'lostpointercapture']) dom.addEventListener(k, lift);
    dom.addEventListener('pointermove', (e) => {
      if (!fingers.has(e.pointerId)) return;
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const m = middle();
      if (fingers.size > 1) {
        const d = gap();
        if (!pinching && Math.abs(d / spread - 1) > PINCH_START) { pinching = true; spread = d; }
        if (pinching && d > 0) { zoom(spread / d); spread = d; last = m; return; }
      }
      const px = m.x - last.x, py = m.y - last.y, s = Math.max((e.timeStamp - at) / 1000, 0.004), k = Math.min(1, s * 25);
      at = e.timeStamp;
      this.spin.x += (px / s - this.spin.x) * k; this.spin.y += (py / s - this.spin.y) * k;
      turn(px, py);
      last = m;
    });
    dom.addEventListener('dblclick', () => { this.track = false; this.look.yaw = 0; this.look.pitch = this.cockpit?.look ?? 0; });
    dom.addEventListener('wheel', (e) => {
      e.preventDefault();
      zoom(Math.exp(clamp(e.deltaY, -200, 200) * 0.001));
    }, { passive: false });
  }

  /** 由追尾開始拖曳：從目前的位置與方向接續成環繞，畫面不跳 */
  _leaveChase() {
    const o = this._offset, d = o.length() || 1;
    this.setMode('orbit');
    this.orbit.yaw = Math.atan2(o.x, o.z); this.orbit.pitch = Math.asin(clamp(o.y / d, -0.99, 0.99)); this.orbit.zoom = clamp(d / this._size, 0.45, 14);
    this._start.copy(this.camera.quaternion); this.ease = 1;
  }

  setMode(mode) {
    this.spin.x = this.spin.y = 0; this.ease = 0;
    this.mode = mode; this.track = false;
    this.look.yaw = 0;
    this.look.pitch = mode === 'cockpit' ? this.cockpit?.look ?? 0 : 0;
  }

  /** 座艙內低頭看儀表 / 抬頭 */
  glance() { const up = this.cockpit?.look ?? 0; if (this.mode === 'cockpit') { this.track = false; this.look.yaw = 0; this.look.pitch = this.look.pitch > up - 0.2 ? up - 0.42 : up; } }

  /** 視線轉向目標；目標消失後回到正前方 */
  _follow(dt, aircraft) {
    const q = this.quarry, d = this._t, k = 1 - Math.exp(-dt * 6); let yaw = 0, pitch = this.cockpit?.look ?? 0;
    if (q) { d.set(q.x, q.y, q.z).sub(this.camera.position).applyQuaternion(this._start.copy(aircraft.quaternion).invert()); yaw = clamp(Math.atan2(-d.x, -d.z), -2.6, 2.6); pitch = clamp(Math.atan2(d.y, Math.hypot(d.x, d.z)), -1.1, 1.35); }
    this.look.yaw += (yaw - this.look.yaw) * k; this.look.pitch += (pitch - this.look.pitch) * k;
  }

  next() { const list = [...CAMERA_MODES, ...(this.pilot ? ['pilot'] : []), ...(this.sight ? ['sight'] : []), ...(this.operator ? ['tanker'] : [])]; this.setMode(list[(list.indexOf(this.mode) + 1) % list.length]); return this.mode; }

  /** 觸發震動，strength 0~1 */
  shake(strength) { this.trauma = Math.min(1, this.trauma + strength); }

  /** 持續震動：維持在 level，不累加 */
  rumble(level) { this.trauma = Math.max(this.trauma, level); }

  /** 立即對齊飛機姿態（重置後呼叫，避免鏡頭甩動） */
  snap(aircraft) { this.frame.copy(aircraft.quaternion); this.trauma = 0; this.surge = 0; this.gLag = 1; this.rush = 0; this.burner = 1; }

  /**
   * @param {THREE.Object3D} aircraft 已套用浮動原點的飛機
   * @param {(x:number,z:number)=>number} groundAt 場景座標的地面高度
   */
  update(dt, aircraft, telemetry, spec, groundAt) {
    const cam = this.camera, t = telemetry, p = aircraft.position, V = this._v;
    this.time += dt;
    if (!this.turning && Math.abs(this.spin.x) + Math.abs(this.spin.y) > 4) {
      this._turn(this.spin.x * dt, this.spin.y * dt);
      const k = Math.exp(-dt * 6); this.spin.x *= k; this.spin.y *= k;
    }
    this.gLag += (t.nz - this.gLag) * Math.min(1, dt * 5);
    this.surge += (clamp(t.nx, -2, 4) - this.surge) * Math.min(1, dt * 2.5);
    // 貼地：離地越低、地速越高越強；點燃後燃器的瞬間另給一次推背震動
    const rush = t.onGround || t.crashed ? 0 : clamp(1 - t.agl / 90, 0, 1) * clamp((t.groundSpeed - 90) / 200, 0, 1);
    this.rush += (rush - this.rush) * Math.min(1, dt * 4);
    if (t.afterburner - this.burner > 0.25) { this.shake(0.3); this.burner = t.afterburner; }
    else if (t.afterburner < this.burner) this.burner = t.afterburner;
    let fov = 58;
    if ((this.mode === 'sight' && !this.sight) || (this.mode === 'tanker' && !this.operator) || (this.mode === 'pilot' && !this.pilot)) this.setMode('chase');

    if (this.mode === 'cockpit') {
      const [ex, ey, ez] = spec.eye;
      V.set(ex, ey - clamp(this.gLag - 1, -3, 9) * 0.006, ez + clamp(this.surge, -1, 3) * 0.012);
      cam.position.copy(V.applyQuaternion(aircraft.quaternion)).add(p);
      if (this.track) this._follow(dt, aircraft);
      this._q.setFromEuler(this._e.set(this.look.pitch, this.look.yaw, 0));
      cam.quaternion.copy(aircraft.quaternion).multiply(this._q);
      this.frame.copy(aircraft.quaternion);
      fov = (this.cockpit?.fov ?? 72) + 4 * this.rush + clamp(t.mach * 0.8, 0, 4);
    } else if (this.mode === 'pilot') {                          // 飛行員特寫：在機體座標中繞著頭盔
      const { yaw, pitch } = this.face, d = Math.min(this.face.dist, this.cockpit?.room ?? 9), [ex, ey, ez] = spec.eye, a = this._aim.set(ex, ey - 0.02 - 0.2 * smooth((d - 0.45) / 0.8), ez + 0.06);
      cam.position.set(Math.sin(yaw) * Math.cos(pitch) * d, Math.sin(pitch) * d, -Math.cos(yaw) * Math.cos(pitch) * d).add(a).applyQuaternion(aircraft.quaternion).add(p);
      a.applyQuaternion(aircraft.quaternion).add(p); this._aimKey = null;
      cam.quaternion.setFromRotationMatrix(this._m.lookAt(cam.position, a, this._u.set(0, 1, 0).applyQuaternion(aircraft.quaternion)));
      this.frame.copy(aircraft.quaternion);
      fov = 50;
    } else if (this.mode === 'tanker') {                         // 由加油機尾部看著受油機
      cam.position.set(this.operator.x, this.operator.y, this.operator.z);
      cam.quaternion.setFromRotationMatrix(this._m.lookAt(cam.position, p, this._u.set(0, 1, 0)));
      this.frame.copy(aircraft.quaternion);
      fov = clamp(2 * Math.atan((spec.chase * 0.55) / Math.max(12, cam.position.distanceTo(p))) * 57.3, 8, 70);
    } else if (this.mode === 'sight') {
      const s = this.sight, a = this._aim;                       // 機腹下方看著落點；換注視位置時平順移過去
      if (s.key !== this._aimKey) { if (this._aimKey !== null) this._shift.copy(a).sub(V.set(s.x, s.y, s.z)); this._aimKey = s.key; }
      this._shift.multiplyScalar(Math.exp(-dt * 3.5)); a.set(s.x, s.y, s.z).add(this._shift);
      cam.position.copy(p); cam.position.y -= spec.chase * 0.16;
      cam.quaternion.setFromRotationMatrix(this._m.lookAt(cam.position, a, this._u.set(0, 0, -1).applyQuaternion(aircraft.quaternion).setY(0.001).normalize()));
      this.frame.copy(aircraft.quaternion);
      fov = clamp(2 * Math.atan(430 / Math.max(300, cam.position.distanceTo(a))) * 57.3, 12, 55);
    } else if (this.mode === 'orbit') {
      const { yaw, pitch, zoom } = this.orbit, d = spec.chase * zoom;
      cam.position.set(Math.sin(yaw) * Math.cos(pitch) * d, Math.sin(pitch) * d, Math.cos(yaw) * Math.cos(pitch) * d).add(p);
      cam.position.y = Math.max(cam.position.y, groundAt(cam.position.x, cam.position.z) + 1);
      cam.quaternion.setFromRotationMatrix(this._m.lookAt(cam.position, p, this._u.set(0, 1, 0)));
      if (this.ease > 0) { cam.quaternion.slerp(this._start, this.ease * this.ease * (3 - 2 * this.ease)); this.ease = Math.max(0, this.ease - dt * 4); }
      this.frame.slerp(aircraft.quaternion, 1 - Math.exp(-dt * 4));
      fov = 50;
    } else {
      this.frame.slerp(aircraft.quaternion, 1 - Math.exp(-dt * 4.2));
      const d = spec.chase * this.chaseZoom * (1 + clamp(this.surge, -1, 3) * 0.09);
      cam.position.copy(V.set(0, d * 0.2, d).applyQuaternion(this.frame)).add(p);
      cam.position.y = Math.max(cam.position.y, groundAt(cam.position.x, cam.position.z) + 1.2);
      this._t.set(0, d * 0.06, -d * 1.2).applyQuaternion(this.frame).add(p);
      this._u.set(0, 1, 0).applyQuaternion(this.frame);
      cam.quaternion.setFromRotationMatrix(this._m.lookAt(cam.position, this._t, this._u));
      this._offset.copy(cam.position).sub(p); this._size = spec.chase;
      fov += clamp(t.tas * 0.022, 0, 9) + clamp(t.mach - 1, 0, 9) * 0.8 + 8 * this.rush + 7 * t.afterburner;
    }

    // 震動：音爆等事件（trauma 衰減）+ 失速抖振、後燃器、滑行等持續來源
    this.trauma = Math.max(0, this.trauma - dt * 0.75);
    const near = this.mode === 'cockpit' ? 1 : this.mode === 'pilot' ? 0.3 : 0.55;
    const steady = 0.05 * t.buffet * Math.min(1, t.tas / 80) + 0.009 * t.afterburner + 0.007 * t.scramjet + 0.011 * this.rush + 0.016 * gShake(t.nz, t.onGround) + (t.onGround ? 0.004 * Math.min(1, t.groundSpeed / 70) : 0);
    const a = (this.trauma ** 2 * 0.07 + steady * 0.5) * near;
    if (a > 1e-5) {
      const n = (f, o) => Math.sin(this.time * f + o) * 0.6 + Math.sin(this.time * f * 1.73 + o * 2.1) * 0.4;
      this._q.setFromEuler(this._e.set(n(83, 0) * a, n(71, 2) * a * 0.8, n(63, 4) * a * 1.2));
      cam.quaternion.multiply(this._q);
      if (this.mode !== 'cockpit' && this.mode !== 'pilot') cam.position.add(V.set(n(77, 1), n(91, 3), n(67, 5)).multiplyScalar(a * spec.chase * 0.18));
    }
    fov += this.trauma ** 2 * 5;
    if (Math.abs(cam.fov - fov) > 0.01) { cam.fov += (fov - cam.fov) * Math.min(1, dt * 6); cam.updateProjectionMatrix(); }
    cam.updateMatrixWorld(true);
  }
}
