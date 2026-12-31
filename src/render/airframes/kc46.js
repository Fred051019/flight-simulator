/** Boeing KC-46A Pegasus — 767 機身的加油機：尾下硬管、兩側翼下軟管莢艙（全長 50.5 m、翼展 48.1 m） */
import { Builder, MIX as M, fuselage, rib, wingPiece } from './kit.js';
import { turbofan } from './airliner.js';
import { TANKER } from '../../config/RefuelConfigs.js';

export function buildKC46() {
  const b = new Builder({ id: 'kc-46a', name: TANKER.name }, { color: 0x7d868c, roughness: 0.55, metalness: 0.1 }, /* glsl */`
    float body = step( length( vObj.xy ), 3.0 );
    // 駕駛艙風擋、機首雷達罩、前方艙門
    float ax = abs( vObj.x ), front = step( vObj.z, -21.2 );
    float pane = roundBox( vec2( vObj.z + 22.3, vObj.y - 1.02 ), vec2( 0.95, 0.3 ), 0.08 );
    float post = min( abs( ax - 0.06 ), min( abs( ax - 1.02 ), abs( ax - 1.62 ) ) ) - 0.035;
    float glassIn = front * inside( max( pane, - post ) );
    col = mix( col, vec3( 0.014, 0.018, 0.024 ), glassIn ); rough = mix( rough, 0.06, glassIn );
    col = mix( col, col * 0.75, 1.0 - smoothstep( -23.85, -23.8, vObj.z ) );
    float door = min( abs( roundBox( vec2( vObj.z + 19.0, vObj.y - 0.35 ), vec2( 0.55, 0.98 ), 0.18 ) ), abs( roundBox( vec2( vObj.z + 14.6, vObj.y - 0.75 ), vec2( 1.7, 1.35 ), 0.12 ) ) );
    col = mix( col, col * 0.55, body * step( 1.9, ax ) * inside( door - 0.02 ) );
    // 機尾下方：讓受油機飛行員判斷距離的白色中線
    float under = body * step( vObjN.y, -0.5 );
    col = mix( col, vec3( 0.75, 0.74, 0.66 ), under * inside( ax - 0.09 ) * step( -2.0, vObj.z ) * step( vObj.z, 14.0 ) );
    // 垂尾上的深藍色帶
    float fin = step( 7.6, vObj.y ) * step( vObj.y, 8.5 ) * step( 16.0, vObj.z );
    col = mix( col, vec3( 0.03, 0.07, 0.2 ), fin );
  `, null, 0.4);
  b.mesh(fuselage([
    [-25.2, -0.75, 0.01, 0.01, 0.01], [-25.1, -0.75, 0.42, 0.4, 0.4], [-24.6, -0.68, 0.95, 0.9, 0.88], [-23.6, -0.5, 1.5, 1.5, 1.4], [-22.2, -0.25, 1.98, 2.15, 1.95], [-20.2, -0.05, 2.36, 2.6, 2.42], [-17.8, 0, 2.515, 2.7, 2.7],
    [7.5, 0, 2.515, 2.7, 2.7], [12, 0.22, 2.36, 2.48, 2.3], [16, 0.62, 1.95, 2.05, 1.85], [20, 1.05, 1.35, 1.5, 1.3], [23.5, 1.4, 0.7, 0.85, 0.75], [25.2, 1.55, 0.25, 0.32, 0.3],
  ], { seg: 72, step: 0.4 }), undefined, 1.2);
  b.mesh(fuselage([[-9, -1.7, 0.4, 0.3, 0.5, 2.6], [-6, -1.75, 2.6, 0.9, 1.2, 3], [3.5, -1.75, 2.6, 0.9, 1.25, 3], [8, -1.7, 0.4, 0.3, 0.5, 2.6]], { seg: 40 }), undefined, 1.2);      // 翼根整流罩
  b.wing([rib(1.4, -1.55, -9.0, 3.4, 0.13), rib(7.6, -0.8, -4.7, 3.9, 0.115), rib(16.2, 0.2, 1.15, 6.3, 0.1), rib(23.3, 1.05, 6.0, 8.5, 0.09), rib(24.05, 1.15, 6.9, 8.6, 0.07)],
    [{ s0: 0.2, s1: 0.95, c: 0.76, mix: M.flap, max: 0.5 }, { s0: 1.06, s1: 1.9, c: 0.76, mix: M.flap, max: 0.5 }, { s0: 2.1, s1: 2.9, c: 0.76, mix: M.aileron, max: 0.4 }]);
  b.wing([rib(0.4, 1.35, 17.2, 23.4, 0.09), rib(8.9, 2.0, 22.7, 25.0, 0.08), rib(9.3, 2.03, 23.4, 25.1, 0.06)], [{ s0: 0.2, s1: 0.95, c: 0.7, mix: M.elevator, max: 0.4 }]);
  const fin = [rib(0, 2.0, 12.6, 22.8, 0.09), rib(0.0001, 3.4, 15.4, 23.3, 0.09), rib(0.0002, 10.4, 21.6, 25.3, 0.085), rib(0.0003, 10.8, 22.3, 25.4, 0.06)];
  b.mesh(wingPiece(fin, 0, 3, 0, 1));
  for (const s of [1, -1]) turbofan(b, { x: s * 7.9, y: -2.75, z: -9.6, scale: 0.78, blades: 38, wingY: 1.72 });
  // 翼下軟管莢艙與短派龍架，前端有小型衝壓渦輪
  const [hx, hy, hz] = TANKER.hose.exit, X = Math.abs(hx);
  b.both(fuselage([[hz - 5.6, hy, 0.02, 0.02, 0.02], [hz - 5.35, hy, 0.24, 0.24, 0.24], [hz - 4.6, hy, 0.44, 0.44, 0.44], [hz - 1.2, hy, 0.45, 0.45, 0.45], [hz - 0.15, hy, 0.3, 0.3, 0.3], [hz, hy, 0.2, 0.2, 0.2]], { seg: 28, x: X }), undefined, 1.2);
  b.both(fuselage([[hz - 4.9, hy + 0.9, 0.05, 0.6, 0.6, 3], [hz - 4.2, hy + 0.9, 0.12, 0.72, 0.7, 4], [hz - 1.6, hy + 0.9, 0.12, 0.72, 0.7, 4], [hz - 0.7, hy + 0.9, 0.04, 0.6, 0.6, 3]], { seg: 16, x: X }));
  b.navLights([24.0, 1.12, 7.6], [0, 1.55, 25.25], 0.09);
  return b.finish();
}
