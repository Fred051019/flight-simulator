/**
 * AtmosphereSky.js — 天空、太空過渡、星空、日照、高度霧與體積雲
 *
 * 低空採 three.js 的 Sky（Preetham 模型）。隨高度上升依大氣密度減弱散射，18～35 km 之間過渡到
 * 太空黑，並以「視線穿過的大氣厚度」計算地球邊緣的藍色光暈。
 */
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { ATMOSPHERE_GLSL, EARTH_RADIUS, sharedUniforms } from './shaderPatches.js';
import { VolumetricClouds } from './VolumetricClouds.js';

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
// Preetham 輻射值換算到場景光照單位；指數壓縮天頂與地平線的亮度差，色調略偏藍
const SKY_SCALE = 0.30, SKY_POWER = 0.66, SKY_TINT = [0.62, 0.86, 1.16];
const SUN_INTENSITY = 5.2;
const MIE = 0.004, MIE_G = 0.8, TURBIDITY = 2;
const BETA_R = [5.804542996261093e-6, 1.3562911419845635e-5, 3.0265902468824876e-5];
const BETA_M = [0.686, 0.678, 0.666].map((k, i) => 0.434 * 0.2 * TURBIDITY * 10e-18 * 4.0790479543861094e14 * MIE * [0.451084, 0.681483, 1][i]);

/** 太陽時段：高度角與方位角（度） */
export const TIMES_OF_DAY = Object.freeze({
  morning: { name: '早晨', elevation: 18, azimuth: 70 },
  noon: { name: '正午', elevation: 56, azimuth: 150 },
  dusk: { name: '黃昏', elevation: 5, azimuth: 285 },
});

/** 與 Sky 著色器相同的公式，求地平線方向的顏色，供霧與雲使用 */
function horizonRadiance(sunY, cosTheta, out) {
  const zen = Math.acos(Math.min(1, Math.max(-1, sunY)));
  const oz = 1 / Math.sqrt(sunY * sunY + 0.004);
  const E = 1000 * Math.max(0, 1 - Math.exp(-(1.6110731556870734 - zen) / 1.5));
  const air = 1 / 0.02739;
  const rP = 0.0596831 * (1 + (cosTheta * 0.5 + 0.5) ** 2);
  const mP = (0.0795775 * (1 - MIE_G ** 2)) / Math.pow(1 - 2 * MIE_G * cosTheta + MIE_G ** 2, 1.5);
  const sh = Math.min(1, Math.max(0, 1 - sunY)) ** 5;
  const c = BETA_R.map((r, i) => {
    const m = BETA_M[i], sunE = E * Math.exp(-0.016 * [0.3125, 1, 0.04375][i] * oz);
    const Fex = Math.exp(-(r * 8400 + m * 1250) * air);
    const sc = (r * rP + m * mP) / (r + m);
    const L = (sunE * sc * (1 - Fex)) ** 1.5;
    return (L * (1 + sh * (Math.sqrt(sunE * sc * Fex) - 1)) * 0.04) ** SKY_POWER * SKY_SCALE * SKY_TINT[i];
  });
  return out.setRGB(c[0], c[1], c[2], THREE.LinearSRGBColorSpace);
}

function buildStars(count = 5200) {
  const pos = new Float32Array(count * 3), col = new Float32Array(count * 3), size = new Float32Array(count);
  let s = 20261;
  const rnd = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
  const pole = new THREE.Vector3(0.42, 0.55, -0.72).normalize(), v = new THREE.Vector3(), c = new THREE.Color();
  for (let i = 0; i < count; i++) {
    do v.set(rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1); while (v.lengthSq() > 1 || v.lengthSq() < 0.01);
    v.normalize();
    const milky = i > count * 0.55;
    if (milky) v.addScaledVector(pole, -v.dot(pole) * (0.82 + 0.15 * rnd())).normalize(); // 向銀道面集中
    v.toArray(pos, i * 3);
    const mag = Math.pow(rnd(), milky ? 9 : 5);  // 多數暗、少數亮
    size[i] = 1.1 + 2.6 * mag;
    c.setHSL(rnd() < 0.7 ? 0.6 : 0.08, 0.5 * rnd(), 0.85).multiplyScalar(0.16 + 2.2 * mag);
    c.toArray(col, i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  const m = new THREE.ShaderMaterial({
    uniforms: { uOpacity: { value: 0 }, uDip: { value: 0 }, uPixel: { value: 1 } },
    vertexShader: /* glsl */`
      attribute float aSize; attribute vec3 color; varying vec3 vC; uniform float uPixel, uDip;
      void main() {
        vC = color * smoothstep( -uDip, -uDip + 0.09, asin( normalize( position ).y ) );
        gl_Position = projectionMatrix * vec4( mat3( viewMatrix ) * position, 1.0 );
        gl_Position.z = gl_Position.w;
        gl_PointSize = aSize * uPixel;
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vC; uniform float uOpacity;
      void main() {
        float d = length( gl_PointCoord - 0.5 ) * 2.0;
        gl_FragColor = vec4( vC * smoothstep( 1.0, 0.1, d ) * uOpacity, 1.0 );
      }`,
    blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
  });
  const p = new THREE.Points(g, m);
  p.frustumCulled = false;
  p.renderOrder = 11;
  return p;
}

export class AtmosphereSky {
  /** @param {THREE.Scene} scene @param {THREE.WebGLRenderer} renderer */
  constructor(scene, renderer) {
    this.scene = scene;
    this.renderer = renderer;
    this.sunDir = new THREE.Vector3();
    this.space = 0;                        // 0 = 藍天、1 = 太空黑
    this.haze = 1.1e-5;                    // 海平面霾濃度

    /* 天空球 */
    const sky = (this.sky = new Sky());
    const mat = sky.material;
    this.skyUniforms = {
      uDip: { value: 0 }, uAlt: { value: 0 }, uSpace: { value: 0 }, uEnv: { value: 0 },
      uHorizon: { value: new THREE.Color() }, uGround: { value: new THREE.Color() }, ...sharedUniforms,
    };
    Object.assign(mat.uniforms, this.skyUniforms);
    mat.uniforms.mieCoefficient.value = MIE;
    mat.uniforms.mieDirectionalG.value = MIE_G;
    mat.uniforms.cloudCoverage.value = 0;  // 雲改由 VolumetricClouds 繪製
    const swap = (from, to) => {
      if (!mat.fragmentShader.includes(from)) throw new Error('three.js 的 Sky 著色器已變更，請更新 AtmosphereSky');
      mat.fragmentShader = mat.fragmentShader.replace(from, to);
    };
    swap('void main() {\n\n\t\t\tvec3 direction', /* glsl */`
      uniform float uDip, uAlt, uSpace, uEnv;
      uniform vec3 uHorizon, uGround, uSunHaze;
      ${ATMOSPHERE_GLSL}
      // 高空視線的散射：以最低點高度處的大氣密度 × 等效路徑長估計，地球邊緣自然形成藍色光暈
      vec3 limb( float elev, float cosSun ) {
        float r = EARTH_R + uAlt, tangent = r * cos( elev ) - EARTH_R;
        float s = abs( sin( elev ) );
        float up = exp( -uAlt / 7200.0 ) * 8000.0 / ( s + 0.0333 / ( 1.0 + 24.0 * s ) );  // 往上看：攝影機到太空
        // 往下看：穿過最低點的完整路徑，扣掉攝影機背後那一段
        float path = elev < 0.0 ? exp( -max( tangent, 0.0 ) / 7200.0 ) * 480000.0 - up : up;
        vec3 tau = BETA_RAYLEIGH * path;
        vec3 c = mix( uHorizon, uSunHaze, 0.6 * pow( max( cosSun, 0.0 ), 5.0 ) );
        return c * vec3( 0.75, 0.95, 1.15 ) * ( 1.0 - exp( -tau ) );
      }
      void main() {

			vec3 direction`);
    swap('normalize( vWorldPosition - cameraPosition );', /* glsl */`normalize( vWorldPosition - cameraPosition );
      vec3 rawDir = direction;
      float elev = asin( clamp( rawDir.y, -1.0, 1.0 ) );
      {   // 高處的地平線低於水平面，天空跟著下移
        float e = ( elev + uDip ) * 1.5707963 / ( 1.5707963 + uDip );
        vec2 h = normalize( rawDir.xz + vec2( 1e-6, 0.0 ) ) * cos( e );
        direction = vec3( h.x, sin( e ), h.y );
      }`);
    swap('float cosTheta = dot( direction, vSunDirection );', 'float cosTheta = dot( rawDir, vSunDirection );');
    swap('gl_FragColor = vec4( texColor, 1.0 );', /* glsl */`
      vec3 discOnly = min( sundiscColor, vec3( 900.0 ) );
      vec3 skyOnly = max( texColor - sundiscColor, vec3( 0.0 ) );
      skyOnly = pow( skyOnly, vec3( ${SKY_POWER} ) ) * ${SKY_SCALE} * vec3( ${SKY_TINT.map((v) => v.toFixed(2)).join(', ')} );
      texColor = mix( skyOnly, limb( elev, cosTheta ), uSpace ) + discOnly * 0.13;
      if ( uEnv > 0.5 ) texColor = mix( texColor, vec3( dot( texColor, vec3( 0.3, 0.5, 0.2 ) ) ), 0.5 ) * 0.8;   // 補償多次散射，避免陰影過藍
      if ( uEnv > 0.5 ) texColor = mix( uGround, texColor, smoothstep( -0.06 - uDip, 0.03 - uDip, rawDir.y ) );
      gl_FragColor = vec4( texColor, 1.0 );`);
    sky.scale.setScalar(10000);
    sky.renderOrder = 10;
    sky.frustumCulled = false;
    scene.add(sky);

    this.stars = buildStars();
    scene.add(this.stars);

    /* 日照與陰影 */
    this.sun = new THREE.DirectionalLight(0xffffff, SUN_INTENSITY);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.05;
    scene.add(this.sun, this.sun.target);

    /* 高度霧：濃度為海平面值，沿視線積分見 shaderPatches.js */
    scene.fog = new THREE.FogExp2(0xffffff, this.haze);

    /* 環境光（IBL）由天空即時烘焙 */
    this.envScene = new THREE.Scene();
    this.envSky = new THREE.Mesh(sky.geometry, mat);
    this.envSky.frustumCulled = false;
    this.envSky.scale.setScalar(50);
    this.envScene.add(this.envSky);
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.envAlt = -1e9;

    this.clouds = new VolumetricClouds();
    this._sunHaze = new THREE.Color();
    this._sunColor = new THREE.Color();
    this.setTimeOfDay('morning');
  }

  setTimeOfDay(id) {
    const t = TIMES_OF_DAY[id] ?? TIMES_OF_DAY.morning;
    this.setSun(t.elevation, t.azimuth);
  }

  /** elevation 高度角、azimuth 方位角（度，0 為北、順時針） */
  setSun(elevation, azimuth) {
    this.azimuth = azimuth;
    const e = (elevation * Math.PI) / 180, a = ((azimuth - (this.north ?? 0)) * Math.PI) / 180;
    this.elevation = elevation;
    this.sunDir.set(Math.cos(e) * Math.sin(a), Math.sin(e), -Math.cos(e) * Math.cos(a));
    this.sky.material.uniforms.sunPosition.value.copy(this.sunDir);
    Object.assign(sharedUniforms.uSunDirW.value, { x: this.sunDir.x, y: this.sunDir.y, z: this.sunDir.z });
    horizonRadiance(this.sunDir.y, 0.1, this.scene.fog.color);
    horizonRadiance(this.sunDir.y, 0.93 * Math.cos(e), this._sunHaze);
    const c = this._sunHaze;
    Object.assign(sharedUniforms.uSunHaze.value, { x: c.r, y: c.g, z: c.b });
    this.skyUniforms.uHorizon.value.copy(this.scene.fog.color);
    this.renderer.toneMappingExposure = 0.92 + 0.6 * (1 - smooth(2, 18, elevation)); // 低日照時放大曝光，如同人眼適應
    this.envAlt = -1e9;
  }

  /** 真北相對於世界座標 -z 的偏角（度）：長途航線上隨經緯度改變，太陽方位跟著修正 */
  setNorth(angle) {
    if (Math.abs(angle - (this.north ?? 0)) < 1.5 && angle !== 0) return;
    if (angle === (this.north ?? 0)) return;
    this.north = angle;
    this.setSun(this.elevation, this.azimuth);
  }

  /** 指定海拔的直射陽光顏色（含大氣消光） */
  sunColorAt(altitude, out) {
    const el = this.elevation;
    const am = (1 / (Math.sin((el * Math.PI) / 180) + 0.50572 * Math.pow(el + 6.07995, -1.6364))) * Math.exp(-Math.max(altitude, 0) / 8000);
    const t = [0.055, 0.12, 0.27].map((k) => Math.exp(-k * am));
    return out.setRGB(t[0], t[1], t[2], THREE.LinearSRGBColorSpace);
  }

  /**
   * @param {{altitude:number}} telemetry 物理遙測
   * @param {THREE.Camera} camera
   * @param {THREE.Object3D} aircraft 陰影範圍的中心
   */
  update(telemetry, camera, aircraft, time, shadowRadius = 20) {
    const alt = Math.max(telemetry.altitude, 0), camAlt = Math.max(camera.position.y, 1);
    this.space = smooth(18000, 35000, alt);
    const u = this.sky.material.uniforms, su = this.skyUniforms;
    u.rayleigh.value = Math.exp(-alt / 11000) * (1 - this.space * 0.9);
    u.mieCoefficient.value = MIE * Math.exp(-alt / 2500);
    su.uDip.value = Math.acos(EARTH_RADIUS / (EARTH_RADIUS + camAlt));
    su.uAlt.value = camAlt;
    su.uSpace.value = smooth(11000, 32000, alt);
    this.sky.position.copy(camera.position);
    this.stars.material.uniforms.uOpacity.value = this.space;
    this.stars.material.uniforms.uDip.value = su.uDip.value;
    this.stars.material.uniforms.uPixel.value = this.renderer.getPixelRatio();
    this.stars.visible = this.space > 0;

    this.sunColorAt(alt, this._sunColor);
    this.sun.color.copy(this._sunColor);
    this.sun.target.position.copy(aircraft.position);
    this.sun.position.copy(aircraft.position).addScaledVector(this.sunDir, 400);
    const sc = this.sun.shadow.camera;
    if (sc.right !== shadowRadius) {
      sc.left = sc.bottom = -shadowRadius; sc.right = sc.top = shadowRadius;
      sc.near = 100; sc.far = 900;
      sc.updateProjectionMatrix();
    }

    const fog = this.scene.fog;
    fog.density = this.haze;
    const c = this.clouds, cu = c.uniforms;
    c.update(time);
    this.sunColorAt(2500, cu.uSunColor.value).multiplyScalar(SUN_INTENSITY * 0.3);
    cu.uFogColor.value.copy(fog.color);
    cu.uHaze.value = this.haze;
    const day = smooth(-2, 25, this.elevation);
    cu.uAmbient.value.setRGB(0.26, 0.34, 0.46).multiplyScalar(0.25 + 0.95 * day);
    cu.uAmbientLow.value.setRGB(0.15, 0.17, 0.2).multiplyScalar(0.25 + 0.95 * day);

    // 高度變化夠大才重新烘焙環境光
    if (Math.abs(alt - this.envAlt) > 400 + alt * 0.12) {
      this.envAlt = alt;
      const g = 0.16 + 0.25 * smooth(2500, 6000, alt) * c.cover;
      su.uGround.value.copy(this._sunColor).multiplyScalar(g * (0.2 + SUN_INTENSITY * this.sunDir.y * 0.32));
      su.uGround.value.r *= 0.88; su.uGround.value.b *= 1.05;
      u.showSunDisc.value = 0;
      su.uEnv.value = 1;
      const old = this.env;
      this.env = this.pmrem.fromScene(this.envScene, 0.01);
      this.scene.environment = this.env.texture;
      old?.dispose();
      u.showSunDisc.value = 1;
      su.uEnv.value = 0;
    }
  }
}
