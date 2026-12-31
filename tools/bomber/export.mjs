/**
 * 把遊戲內程式產生的 B-2 匯出成 models/bomber.glb，左右彈艙門各成一個節點：
 *   BombBay_L、BombBay_R，各含兩片門（Inner、Outer，原點在鉸鏈上），並附開門動畫 BombBay_Open。
 * 蒙皮的迷彩與面板線由遊戲的著色器繪製，不含在 GLB 內，只保留基本材質。
 *
 *   npm i --no-save three@0.188
 *   node tools/bomber/export.mjs
 */
import { writeFile } from 'node:fs/promises';
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { AIRCRAFT_CONFIGS } from '../../src/config/AircraftConfigs.js';
import { buildB2 } from '../../src/render/airframes/b2.js';

globalThis.FileReader ??= class { readAsArrayBuffer(b) { b.arrayBuffer().then((r) => { this.result = r; this.onloadend(); }); } };

const root = buildB2(AIRCRAFT_CONFIGS['b-2']), rig = root.userData.rig, tracks = [];
root.name = 'B2_Bomber';
root.updateMatrixWorld(true);
const half = (g) => { g.computeBoundingBox(); return (g.boundingBox.min.x + g.boundingBox.max.x) / 2; };
for (const side of ['R', 'L']) {
  const bay = new THREE.Group(); bay.name = `BombBay_${side}`; root.add(bay);
  const doors = rig.bays.doors.filter((d) => (d.node.position.x + half(d.node.children[0].geometry) > 0) === (side === 'R'));
  doors.sort((a, b) => Math.abs(a.node.position.x) - Math.abs(b.node.position.x));
  doors.forEach((d, i) => {
    d.node.name = `BombBay_${side}_${i ? 'Outer' : 'Inner'}`; bay.add(d.node);
    d.node.visible = true; d.node.quaternion.identity();
    const q = (k) => new THREE.Quaternion().setFromAxisAngle(d.axis, d.angle * k).toArray();
    tracks.push(new THREE.QuaternionKeyframeTrack(`${d.node.name}.quaternion`, [0, 1.5, 3.3], [...q(0), ...q(0.5), ...q(1)]));
  });
}
root.traverse((o) => {
  o.userData = {}; o.visible = true;
  if (!o.isMesh) return;
  for (const k of Object.keys(o.geometry.attributes)) if (!['position', 'normal', 'uv'].includes(k)) o.geometry.deleteAttribute(k);
  const m = [o.material].flat()[0];
  if (!m.isMeshStandardMaterial) o.material = new THREE.MeshStandardMaterial({ color: m.color ?? 0x222222, side: m.side });
});
const glb = await new GLTFExporter().parseAsync(root, { binary: true, onlyVisible: true, animations: [new THREE.AnimationClip('BombBay_Open', 3.3, tracks)] });
await writeFile(new URL('../../models/bomber.glb', import.meta.url), Buffer.from(glb));
console.log(`models/bomber.glb  ${(glb.byteLength / 1e6).toFixed(1)} MB`);
