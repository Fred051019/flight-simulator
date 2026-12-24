/**
 * CanyonChallenge.js — 低空峽谷導引光環：畫面與計分
 *
 * 路線與判定在 canyonCourse.js；這裡負責把光環畫出來並轉發結果。
 * 用法：challenge.update(sim, dt, origin, time)，再讀 challenge.result（欄位見 CourseScorer）。
 */
import * as THREE from 'three';
import { buildCourse, CourseScorer, RING_HEIGHT, setCourseHeight } from './canyonCourse.js';

export { buildCourse, CourseScorer, RING_HEIGHT } from './canyonCourse.js';

// 亮度大於 1 才會產生光暈
const COLORS = { next: [2.6, 0.62, 0.03], ahead: [0.05, 0.75, 1.3], passed: [0.08, 1.5, 0.35], missed: [0.9, 0.05, 0.03] };
const AHEAD = 5;                 // 只顯示接下來幾環，避免畫面雜亂

export class CanyonChallenge {
  constructor() {
    this.rings = buildCourse();
    this.height = RING_HEIGHT.default;
    this.adjusted = false;            // 計時途中改過高度，該次成績不列入紀錄
    this.scorer = new CourseScorer(this.rings);
    this.group = new THREE.Group();
    this.group.name = 'canyon-challenge';
    this.enabled = this.available = true;
    const n = this.rings.length;
    this.mesh = new THREE.InstancedMesh(new THREE.TorusGeometry(1, 0.032, 10, 72), new THREE.MeshBasicMaterial({ color: 0xffffff }), n);
    this.mesh.frustumCulled = false;
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
    this.group.add(this.mesh);
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._v = new THREE.Vector3(); this._s = new THREE.Vector3();
    this._z = new THREE.Vector3(0, 0, 1); this._c = new THREE.Color();
    this.flash = new Float32Array(n);                 // 通過後的擴散動畫
  }

  /** 世界切換後重建路線；frame 為 null 時這個世界沒有峽谷 */
  relocate(frame) {
    this.available = !!frame;
    if (!frame) return;
    this.rings = buildCourse(this.height, frame);
    this.scorer = new CourseScorer(this.rings);
    this.reset();
  }

  get result() { return this.scorer.result; }
  /** 下一個光環（絕對世界座標），沒有則為 null */
  get target() { const r = this.result; if (!this.available) return null; return r.state === 'idle' || r.state === 'running' ? this.rings[r.next] : null; }

  reset() { this.scorer.reset(); this.flash.fill(0); this.adjusted = false; }

  /** 光環離地高度（m） */
  setHeight(h) {
    const v = setCourseHeight(this.rings, h);
    if (v !== this.height && this.result.state === 'running') this.adjusted = true;
    return (this.height = v);
  }

  /** @returns {string|null} 'pass'、'miss'、'finish'、'abort' */
  update(sim, dt, origin, time) {
    const pose = sim.getThreePose(null, this._pose), t = sim.telemetry;
    this._pose = pose;
    const before = this.result.next;
    const event = this.enabled && this.available ? this.scorer.update(pose.position, t.agl, dt, sim.crashed) : null;
    for (let i = before; i < this.result.next; i++) this.flash[i] = 1;

    this.group.visible = this.enabled && this.available;
    this.group.position.set(-origin.x, 0, -origin.z);
    const { next, state } = this.result, live = state === 'idle' || state === 'running';
    this.rings.forEach((g, i) => {
      this.flash[i] = Math.max(0, this.flash[i] - dt * 1.4);
      const status = this.scorer.status[i];
      let kind = status, scale = 0, gain = 1;
      if (this.flash[i] > 0) { scale = g.radius * (1 + (status === 'passed' ? 0.5 * (1 - this.flash[i]) : 0)); gain = this.flash[i]; }
      else if (live && i >= next && i < next + AHEAD) {
        kind = i === next ? 'next' : 'ahead';
        scale = g.radius;
        gain = i === next ? 0.8 + 0.2 * Math.sin(time * 5) : 1 - 0.16 * (i - next);
      }
      this._q.setFromUnitVectors(this._z, this._v.set(g.dir.x, g.dir.y, g.dir.z));
      this.mesh.setMatrixAt(i, this._m.compose(this._v.set(g.x, g.y, g.z), this._q, this._s.setScalar(scale)));
      const c = COLORS[kind];
      this.mesh.setColorAt(i, this._c.setRGB(c[0] * gain, c[1] * gain, c[2] * gain));
    });
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;
    return event;
  }
}
