/**
 * shaderPatches.js — 全域著色器修補，須在任何材質編譯前載入
 *
 *  1. 地球曲率：所有物件的頂點依與攝影機的水平距離下沉 d²/2R，地平線自然彎曲。
 *     物理採平面地表，因此只改畫面、不影響飛行。
 *  2. 高度霧：沿用 scene.fog = FogExp2 的 color / density，但改為沿視線積分的指數高度霧，
 *     並加上瑞利散射（遠山偏藍）。高空往下看清澈，低空水平看朦朧。
 *
 * 約定：攝影機的 y 是真實海拔（浮動原點只平移 x、z）。
 */
import { ShaderChunk, ShaderLib } from 'three';

export const EARTH_RADIUS = 6356766;

/**
 * 全場景共用的 uniform。刻意使用普通物件而非 THREE.Vector3：
 * 內建材質複製 uniform 時只會複製 THREE 物件，普通物件保持同一個參考。
 */
export const sharedUniforms = {
  uSunDirW: { value: { x: 0, y: 1, z: 0 } },   // 指向太陽（世界座標）
  uSunHaze: { value: { x: 1, y: 1, z: 1 } },   // 朝太陽方向的霾色
};

export const ATMOSPHERE_GLSL = /* glsl */`
#ifndef ATMOSPHERE_GLSL
#define ATMOSPHERE_GLSL
const float EARTH_R = ${EARTH_RADIUS}.0;
const vec3 BETA_RAYLEIGH = vec3( 5.8e-6, 13.5e-6, 33.1e-6 );
// 指數大氣沿視線的平均相對密度；a、b 為兩端海拔，H 為尺度高
float meanDensity( float a, float b, float H ) {
  float d = b - a;
  return abs( d ) < 1.0 ? exp( -a / H ) : H * ( exp( -a / H ) - exp( -b / H ) ) / d;
}
// rel：相對攝影機、已套用曲率的世界向量
void aerial( vec3 rel, float camAlt, vec3 hazeColor, vec3 sunHaze, vec3 sunDir, float hazeDensity, out vec3 trans, out vec3 inscatter ) {
  float dist = length( rel );
  float endAlt = max( camAlt + rel.y + dot( rel.xz, rel.xz ) / ( 2.0 * EARTH_R ), -500.0 );
  vec3 tau = BETA_RAYLEIGH * dist * meanDensity( camAlt, endAlt, 8000.0 );
  tau += hazeDensity * dist * meanDensity( camAlt, endAlt, 1500.0 );
  trans = exp( -tau );
  float s = pow( max( dot( rel / max( dist, 1e-3 ), sunDir ), 0.0 ), 5.0 );
  inscatter = mix( hazeColor, sunHaze, s * 0.8 ) * ( 1.0 - trans );
}
#endif
`;

const BEND = /* glsl */`
{
  vec3 bendRel = transpose( mat3( viewMatrix ) ) * mvPosition.xyz;
  bendRel.y -= dot( bendRel.xz, bendRel.xz ) / ${2 * EARTH_RADIUS}.0;
  mvPosition.xyz = mat3( viewMatrix ) * bendRel;
}
`;

ShaderChunk.project_vertex = ShaderChunk.project_vertex.replace(
  'gl_Position = projectionMatrix * mvPosition;',
  `#if ! defined( DISTANCE ) && ! defined( DEPTH_PACKING )\n${BEND}\n#endif\ngl_Position = projectionMatrix * mvPosition;`,
);

ShaderChunk.fog_pars_vertex = /* glsl */`
#ifdef USE_FOG
  varying vec3 vFogRel;
#endif
`;
ShaderChunk.fog_vertex = /* glsl */`
#ifdef USE_FOG
  vFogRel = transpose( mat3( viewMatrix ) ) * mvPosition.xyz;
#endif
`;
ShaderChunk.fog_pars_fragment = /* glsl */`
#ifdef USE_FOG
  uniform vec3 fogColor;
  uniform float fogDensity;
  uniform vec3 uSunDirW;
  uniform vec3 uSunHaze;
  varying vec3 vFogRel;
  ${ATMOSPHERE_GLSL}
#endif
`;
ShaderChunk.fog_fragment = /* glsl */`
#ifdef USE_FOG
  vec3 fogTrans, fogScatter;
  aerial( vFogRel, cameraPosition.y, fogColor, uSunHaze, uSunDirW, fogDensity, fogTrans, fogScatter );
  gl_FragColor.rgb = gl_FragColor.rgb * fogTrans + fogScatter * gl_FragColor.a;
#endif
`;

for (const lib of [ShaderLib.standard, ShaderLib.physical, ShaderLib.basic, ShaderLib.lambert]) {
  Object.assign(lib.uniforms, sharedUniforms);
}

/** 特效材質的手動深度測試：特效在體積雲之後繪製，改讀主畫面深度判斷遮擋 */
export const SOFT_DEPTH_GLSL = /* glsl */`
uniform sampler2D uSceneDepth;
uniform vec2 uResolution;
uniform float uFar;
float sceneViewDepth() {
  float d = texture2D( uSceneDepth, gl_FragCoord.xy / uResolution ).r;
  return exp2( d * log2( uFar + 1.0 ) ) - 1.0;   // 還原對數深度
}
// fade：與實體表面交會處的柔化距離（m）
float softOcclusion( float viewDepth, float fade ) {
  return clamp( ( sceneViewDepth() - viewDepth ) / fade, 0.0, 1.0 );
}
`;
export const softDepthUniforms = {
  uSceneDepth: { value: null },
  uResolution: { value: { x: 1, y: 1 } },
  uFar: { value: 1e6 },
};

/** 特效專用圖層：在體積雲合成之後才繪製 */
export const FX_LAYER = 1;
