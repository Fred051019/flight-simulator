/**
 * dragChute.js — 落地減速傘：機尾傘艙門、牽引繩、傘繩與紅白十字形傘衣
 *
 * 由 telemetry.chute（充氣程度 0～1）與 telemetry.chuteOut 驅動。速度快時傘衣張滿並水平拖在機尾後方；
 * 減速後拉力變小，傘衣逐漸收攏、垂向地面，停妥後消失。
 */
import * as THREE from 'three';

const SPOKES = 24, clamp01 = (v) => Math.max(0, Math.min(1, v));

/** 十字形傘衣：兩條垂直相交的長帶，沿球面彎曲；u 沿長帶、v 沿寬度 */
function crossCanopy() {
  const pos = [], uv = [], idx = [], N = 28, M = 8, half = 0.33;
  const strip = (turn) => {
    const base = pos.length / 3;
    for (let i = 0; i <= N; i++) for (let j = 0; j <= M; j++) {
      const a = ((i / N) * 2 - 1) * 1.25, w = ((j / M) * 2 - 1) * half, r = Math.sin(a), z = Math.cos(a), flat = 1 + 0.05 * Math.cos((j / M) * Math.PI * 2);
      const x = turn ? w * (1 - 0.12 * Math.abs(r)) : r * flat, y = turn ? r * flat : w * (1 - 0.12 * Math.abs(r));
      pos.push(x, y, z * 0.72 - w * w * 0.35 + (turn ? 0.004 : 0)); uv.push((i / N) * 2 - 1, (j / M) * 2 - 1);
    }
    for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) { const a = base + i * (M + 1) + j, b = a + M + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  };
  strip(false); strip(true);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}

/**
 * @param b Builder
 * @param {{ at:number[], radius:number, riser:number, door:THREE.Object3D }} o 連接點、傘衣半徑、牽引繩長、傘艙門節點
 */
export function buildDragChute(b, o) {
  const root = new THREE.Group(); root.position.set(...o.at); root.visible = false; b.root.add(root);
  const cloth = new THREE.MeshStandardMaterial({ roughness: 0.9, side: THREE.DoubleSide });
  cloth.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vC;').replace('#include <uv_vertex>', '#include <uv_vertex>\nvC = uv;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vC;').replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
      float band = step( 0.5, fract( abs( vC.x ) * 3.0 + 0.25 ) ), hem = step( 0.93, abs( vC.y ) ) + step( 0.975, abs( vC.x ) );
      diffuseColor.rgb = mix( mix( vec3( 0.82, 0.82, 0.8 ), vec3( 0.62, 0.035, 0.03 ), band ), vec3( 0.7 ), clamp( hem, 0.0, 1.0 ) * 0.5 );`);
  };
  cloth.defines = { USE_UV: '' };
  const canopy = new THREE.Mesh(crossCanopy(), cloth); canopy.castShadow = true;
  const cord = new THREE.MeshStandardMaterial({ color: 0xcfcab8, roughness: 0.9 });
  const riser = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1, 8).rotateX(Math.PI / 2).translate(0, 0, 0.5), cord);
  const lines = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(SPOKES * 6), 3)), new THREE.LineBasicMaterial({ color: 0xd8d4c4 }));
  lines.frustumCulled = false;
  root.add(canopy, riser, lines);
  const chute = { root, canopy, riser, lines, o, level: 0, sway: 0, time: 0 };
  animateDragChute(chute, {}, 0);
  return chute;
}

const v = new THREE.Vector3();

export function animateDragChute(c, t, dt) {
  if (!c) return;
  const out = !!t.chuteOut, fill = clamp01(t.chute ?? 0);
  if (c.o.door) { c.lid = (c.lid ?? 0) + ((out ? 1 : 0) - (c.lid ?? 0)) * Math.min(1, dt * 5); c.o.door.node.quaternion.setFromAxisAngle(c.o.door.axis, 1.9 * c.lid); }
  // 拋出時先是一束，隨後充氣張開
  c.throw = out ? Math.min(1, (c.throw ?? 0) + dt * 1.5) : 0;
  c.root.visible = out && c.throw > 0.02;
  if (!c.root.visible) return;
  c.time += dt;
  const R = c.o.radius, open = 0.16 + 0.84 * fill, L = c.o.riser * c.throw, pull = clamp01(((t.groundSpeed ?? 0) - 3) / 26);
  // 拉力變小時垂向地面；機尾離地高度決定最大垂角
  const height = c.o.at[1] + (c.o.ground ?? 3), drop = Math.asin(Math.min(0.9, Math.max(0.05, (height - R * open * 0.55) / (L + R * 2.4))));
  const ride = -Math.asin(Math.max(0, R * open + 0.35 - height) / (L + R * 2.1)); // 張滿時傘緣剛好離地，傘心略高於機尾
  const down = THREE.MathUtils.lerp(drop, ride, pull * pull * (3 - 2 * pull)), breathe = 1 + 0.045 * Math.sin(c.time * 7.3) * pull;
  c.root.rotation.set(down + 0.02 * Math.sin(c.time * 2.1) * pull, 0.05 * Math.sin(c.time * 1.3) * pull, 0.12 * Math.sin(c.time * 0.9));
  const lead = L + R * 2.1 * (0.6 + 0.4 * c.throw);
  c.canopy.position.set(0, 0, lead);
  c.canopy.scale.set(R * open * breathe, R * open * (0.35 + 0.65 * Math.max(fill, 0.1)) * breathe, R * (0.55 + 0.55 * (1 - fill) + 0.45 * fill));
  c.riser.scale.set(1, 1, Math.max(L, 0.01));
  const p = c.lines.geometry.attributes.position;
  for (let i = 0; i < SPOKES; i++) { // 傘繩連到四個布臂的端緣
    const q = Math.floor(i / 6), k = ((i % 6) / 5) * 2 - 1, r = Math.sin(1.25), w = k * 0.33 * 0.88, z = Math.cos(1.25) * 0.72 - w * w * 0.35;
    const [x, y] = q === 0 ? [r, w] : q === 1 ? [-r, w] : q === 2 ? [w, r] : [w, -r];
    v.set(x, y, z).multiply(c.canopy.scale).add(c.canopy.position);
    p.setXYZ(i * 2, 0, 0, L); p.setXYZ(i * 2 + 1, v.x, v.y, v.z);
  }
  p.needsUpdate = true;
}
