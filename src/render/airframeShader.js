/**
 * airframeShader.js — 機體材質擴充：面板線、塗裝與氣動加熱紅光
 *
 * 需要頂點屬性 aObj（模型空間座標）。加熱 uniform 由 AeroEffects 每幀更新。
 */
export const heatUniforms = {
  uHeat: { value: 0 },            // 0 ~ 1，總溫 800 K 起算
  uNoseZ: { value: -10 },         // 機首的 z（模型空間）
  uBodyLength: { value: 20 },
  uCutLo: { value: { x: 0, y: 0, z: 0 } },  // 第一人稱時挖空座艙範圍的外皮（模型空間方盒）
  uCutHi: { value: { x: 0, y: 0, z: 0 } },
};

const PARS = /* glsl */`
varying vec3 vObj;
varying vec3 vObjN;
uniform float uHeat, uNoseZ, uBodyLength;
uniform vec3 uCutLo, uCutHi;
float airHash( vec3 p ) { p = fract( p * vec3( 0.1031, 0.1030, 0.0973 ) ); p += dot( p, p.yzx + 33.33 ); return fract( ( p.x + p.y ) * p.z ); }
float airNoise( vec3 p ) {
  vec3 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( mix( airHash( i ), airHash( i + vec3( 1, 0, 0 ) ), f.x ), mix( airHash( i + vec3( 0, 1, 0 ) ), airHash( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
    mix( mix( airHash( i + vec3( 0, 0, 1 ) ), airHash( i + vec3( 1, 0, 1 ) ), f.x ), mix( airHash( i + vec3( 0, 1, 1 ) ), airHash( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z );
}
// 凸多邊形的帶號距離（邊界外為正），圓角由平滑最大值形成；邊需逆時針
float edgeD( vec2 p, vec2 a, vec2 b ) { vec2 e = normalize( b - a ); return dot( p - a, vec2( e.y, -e.x ) ); }
float smax( float a, float b, float k ) { float h = max( k - abs( a - b ), 0.0 ) / k; return max( a, b ) + h * h * k * 0.25; }
float inside( float d ) { float w = max( fwidth( d ), 0.002 ); return 1.0 - smoothstep( -w * 0.6, w * 0.6, d ); }
float roundBox( vec2 p, vec2 b, float r ) { vec2 q = abs( p ) - b + r; return length( max( q, 0.0 ) ) + min( max( q.x, q.y ), 0.0 ) - r; }
float panelLine( float x, float period ) {
  float d = abs( fract( x / period + 0.5 ) - 0.5 ) * period, w = max( fwidth( x ), 0.004 );
  return ( 1.0 - smoothstep( 0.004, 0.004 + w * 1.3, d ) ) * min( 1.0, 0.012 / w );
}
`;

/** 輪艙開口：門打開時挖空外皮，關閉時只畫門縫。hi.w：0/1 為關/開，+2 表示寬度沿 y */
const BAY_PARS = /* glsl */`
uniform vec4 uBayLo[6], uBayHi[6], uDuct;
uniform float uDuctH;
float bayCut( vec3 o ) {
  vec3 p = vec3( abs( o.x ), o.yz ); float seam = 0.0;
  // 噴管開口：挖掉機尾蒙皮朝後的封蓋，才看得進燃燒室。uDuct = x, y, 起點 z, 半徑或半寬；uDuctH > 0 時為矩形
  vec2 q = abs( p.xy - uDuct.xy );
  float aft = uDuctH > 0.0 ? 0.0 : step( uDuct.z + 0.03, p.z );        // 噴嘴根部環之後，側面蒙皮也不能伸進噴管
  if ( p.z > uDuct.z && ( vObjN.z > 0.8 || aft > 0.5 ) && ( uDuctH > 0.0 ? q.x < uDuct.w && q.y < uDuctH : length( q ) < uDuct.w * ( 1.0 + 0.09 * aft ) ) ) discard;
  for ( int i = 0; i < 6; i++ ) {
    vec4 lo = uBayLo[i], hi = uBayHi[i];
    if ( hi.z <= lo.z || p.x < lo.x || p.x > hi.x || p.y < lo.y || p.y > hi.y ) continue;
    float side = step( 1.5, hi.w ), a = mix( p.x, p.y, side ), a0 = mix( lo.x, lo.y, side ), a1 = mix( hi.x, hi.y, side );
    float v = lo.w * abs( 2.0 * ( a - a0 ) / ( a1 - a0 ) - 1.0 );
    float d = min( min( p.z - lo.z - v, hi.z - v - p.z ), min( a - a0, a1 - a ) );
    if ( d < 0.0 ) continue;
    if ( mod( hi.w, 2.0 ) > 0.5 ) discard;
    seam = max( seam, 1.0 - smoothstep( 0.006, 0.016, d ) );
  }
  return seam;
}
`;

export function applyAirframeShader(material, { livery = '', panels = 0, noCut = false, bays = null } = {}) {
  material.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, heatUniforms, bays ?? {});
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aObj;\nvarying vec3 vObj;\nvarying vec3 vObjN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObj = aObj;\nvObjN = objectNormal;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <clipping_planes_pars_fragment>', `#include <clipping_planes_pars_fragment>\n${PARS}${bays ? BAY_PARS : ''}`)
      .replace('#include <roughnessmap_fragment>', /* glsl */`#include <roughnessmap_fragment>
        ${noCut ? '' : 'if ( all( greaterThan( vObj, uCutLo ) ) && all( lessThan( vObj, uCutHi ) ) ) discard;'}
        ${bays ? 'float baySeam = bayCut( vObj );' : ''}
        float liveryMetal = -1.0;              // 塗裝可逐像素指定金屬度（金屬漆與一般漆並存）
        {
          vec3 col = diffuseColor.rgb; float rough = roughnessFactor, metal = -1.0;
          ${livery}
          ${panels ? /* glsl */`
          vec3 an = abs( vObjN );
          float s = an.y > 0.6 ? vObj.x : vObj.y;
          float ln = max( panelLine( vObj.z + floor( s / 0.9 ) * 0.37, 1.7 ), panelLine( s, 0.9 ) );
          vec2 id = vec2( floor( ( vObj.z + floor( s / 0.9 ) * 0.37 ) / 1.7 + 0.5 ), floor( s / 0.9 + 0.5 ) );
          col *= ( 1.0 - ${(0.32 * panels).toFixed(3)} * ln ) * ( 0.965 + 0.07 * airHash( vec3( id, 3.0 ) ) );
          float grime = airNoise( vObj * vec3( 2.2, 2.2, 0.5 ) );
          col *= 0.94 + 0.1 * grime;
          rough = clamp( rough + ( grime - 0.5 ) * 0.14, 0.05, 1.0 );` : ''}
          ${bays ? 'col *= 1.0 - 0.45 * baySeam;' : ''}
          diffuseColor.rgb = col; roughnessFactor = rough; liveryMetal = metal;
        }`)
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nif ( liveryMetal >= 0.0 ) metalnessFactor = liveryMetal;')
      // 金屬漆的太陽高光：壓低峰值，避免泛光蓋掉周圍的塗裝與風擋
      .replace('#include <opaque_fragment>', 'if ( liveryMetal > 0.3 ) { vec3 hot = max( outgoingLight - 1.6, 0.0 ); outgoingLight = min( outgoingLight, 1.6 ) + hot / ( 1.0 + hot * 0.8 ); }\n#include <opaque_fragment>')
      .replace('#include <emissivemap_fragment>', /* glsl */`#include <emissivemap_fragment>
        if ( uHeat > 0.001 ) {
          // 駐點（機首）最熱，其次為迎風的前緣，向後遞減
          float back = clamp( ( vObj.z - uNoseZ ) / uBodyLength, 0.0, 1.0 );
          float windward = pow( clamp( -vObjN.z, 0.0, 1.0 ), 1.5 );
          float nose = exp( -back * 11.0 );
          float t = uHeat * clamp( nose * 1.05 + windward * ( 1.0 - 0.45 * back ) * 0.95 + 0.16 * ( 1.0 - back ), 0.0, 1.25 );
          t *= 0.92 + 0.16 * airNoise( vObj * vec3( 3.0, 3.0, 0.9 ) );
          vec3 glow = vec3( 1.0, 0.10, 0.012 ) * smoothstep( 0.08, 0.5, t ) + vec3( 0.9, 0.38, 0.05 ) * smoothstep( 0.4, 0.85, t ) + vec3( 0.5, 0.5, 0.32 ) * smoothstep( 0.85, 1.2, t );
          totalEmissiveRadiance += glow * t * t * 3.2;
        }`);
  };
  material.customProgramCacheKey = () => `airframe:${panels}:${noCut}:${!!bays}:${livery}`;
  return material;
}
