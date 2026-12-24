/** fxaa.js — 快速近似抗鋸齒：只在亮度落差大的邊緣沿邊取樣，手機用來代替多重取樣 */
import { Vector2 } from 'three';

export const FXAA = {
  name: 'FXAA',
  uniforms: { tDiffuse: { value: null }, uTexel: { value: new Vector2(1, 1) } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }',
  fragmentShader: /* glsl */`
varying vec2 vUv;
uniform sampler2D tDiffuse;
uniform vec2 uTexel;
float luma( vec3 c ) { return dot( c, vec3( 0.299, 0.587, 0.114 ) ); }
void main() {
  vec3 m = texture2D( tDiffuse, vUv ).rgb;
  float a = luma( texture2D( tDiffuse, vUv + vec2( -1.0, -1.0 ) * uTexel ).rgb ), b = luma( texture2D( tDiffuse, vUv + vec2( 1.0, -1.0 ) * uTexel ).rgb );
  float c = luma( texture2D( tDiffuse, vUv + vec2( -1.0, 1.0 ) * uTexel ).rgb ), d = luma( texture2D( tDiffuse, vUv + uTexel ).rgb ), l = luma( m );
  float lo = min( l, min( min( a, b ), min( c, d ) ) ), hi = max( l, max( max( a, b ), max( c, d ) ) );
  gl_FragColor = vec4( m, 1.0 );
  if ( hi - lo < max( 0.045, hi * 0.11 ) ) return;
  vec2 dir = vec2( c + d - a - b, a + c - b - d );
  dir = clamp( dir / ( min( abs( dir.x ), abs( dir.y ) ) + max( ( a + b + c + d ) * 0.03125, 0.0078 ) ), -8.0, 8.0 ) * uTexel;
  vec3 n = 0.5 * ( texture2D( tDiffuse, vUv - dir / 6.0 ).rgb + texture2D( tDiffuse, vUv + dir / 6.0 ).rgb );
  vec3 f = n * 0.5 + 0.25 * ( texture2D( tDiffuse, vUv - dir * 0.5 ).rgb + texture2D( tDiffuse, vUv + dir * 0.5 ).rgb );
  float k = luma( f );
  gl_FragColor.rgb = k < lo || k > hi ? n : f;
}`,
};
