/** CockpitInterior.js — 第一人稱座艙：依機型建立配置，並分批更新即時顯示器 */
import { Vector3 } from 'three';
import { heatUniforms as airframe } from './airframeShader.js';
import { CockpitKit } from './cockpit/kit.js';
import { LAYOUTS } from './cockpit/layouts.js';

const NONE = { x: 0, y: 0, z: 0 };
const REFRESH = 1 / 12;             // 顯示器每批更新間隔（秒）

export class CockpitInterior {
  constructor() {
    this.kit = new CockpitKit();
    this.group = this.kit.group;
    this._v = new Vector3();
  }

  build(config, spec) {
    const k = this.kit;
    this.config = config;
    k.hud = null;
    k.helmet = false;
    k.begin(false);
    this.view = LAYOUTS[config.id](k, spec);
    k.finish();
    this.slow = k.screens.map((q, i) => (q.fast ? -1 : i)).filter((i) => i >= 0);
    // 雙座機型以機身中線為基準，單座以眼睛為基準
    const [ex, ey, ez] = spec.eye;
    k.group.position.set(this.view.shift ? 0 : ex, ey, ez);
    const c = this.view.cut, at = (p) => ({ x: p[0] + ex, y: p[1] + ey, z: p[2] + ez });
    this.cut = c ? { lo: at(c.lo), hi: at(c.hi) } : { lo: NONE, hi: NONE };
    this.open = this.view.open ? { lo: at(this.view.open.lo), hi: at(this.view.open.hi) } : c ? { lo: { ...this.cut.lo, x: ex - 0.42 }, hi: { ...this.cut.hi, x: ex + 0.42 } } : this.cut;
    k.group.visible = false;
    this.next = 0; this.last = -1; this.fresh = true;
    return k.group;
  }

  /** s：{ input, x, z, rings, target, time, closeUp } */
  update(t, visible, s) {
    const k = this.kit;
    if (visible && !k.group.visible) this.fresh = true;
    k.group.visible = visible;
    const cut = visible && s.closeUp ? this.open : this.cut;                    // 飛行員特寫：只挖開艙口，保留兩側的機身外皮
    airframe.uCutLo.value = visible ? cut.lo : NONE;
    airframe.uCutHi.value = visible ? cut.hi : NONE;
    if (!visible) return;
    s.config = this.config;
    for (const f of k.moving) f(t, s);
    if (this.fresh) { k.screens.forEach((_, i) => k.draw(i, t, s)); this.fresh = false; k.texture.needsUpdate = true; this.last = s.time; return; }
    if (Math.abs(s.time - this.last) < REFRESH) return;
    this.last = s.time;
    k.screens.forEach((q, i) => { if (q.fast) k.draw(i, t, s); });
    const n = Math.min(2, this.slow.length);                       // 其餘每批輪流重畫兩具，分散負擔
    for (let i = 0; i < n; i++) { k.draw(this.slow[this.next % this.slow.length], t, s); this.next++; }
    k.texture.needsUpdate = true;
  }

  /** HUD 玻璃（或頭盔面罩）在畫面上的四角（像素）；兩者皆無則回傳 null */
  hudQuad(camera, w, h) {
    const q = this.kit.hud;
    if (!this.group.visible) return null;
    if (this.kit.helmet) {                                         // 頭盔顯示：40°×30° 視野，隨頭部轉動
      const f = (h / 2) * camera.projectionMatrix.elements[5], a = f * Math.tan(20 * Math.PI / 180), b = f * Math.tan(15 * Math.PI / 180);
      return [[-a, b], [a, b], [a, -b], [-a, -b]].map(([x, y]) => ({ x: w / 2 + x, y: h / 2 + y, behind: false }));
    }
    if (!q) return null;
    return q.corners.map(([x, y]) => {
      const v = q.node.localToWorld(this._v.set(x, y, 0)).project(camera);
      return { x: (v.x * 0.5 + 0.5) * w, y: (0.5 - v.y * 0.5) * h, behind: v.z > 1 };
    });
  }
}
