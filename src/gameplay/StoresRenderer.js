/**
 * StoresRenderer.js — 掛在飛機上的飛彈與掛架；彈艙開啟時才畫艙內的飛彈
 *
 * 只讀取 WeaponSystem 的狀態。群組掛在機體底下，跟著飛機移動；艙門動畫見 render/airframes/gear.js 的 animateBays。
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { missileGeometry, missileMaterial, rackGeometry } from './missileShapes.js';

export class StoresRenderer {
  constructor() {
    this.group = new THREE.Group(); this.group.name = 'stores';
    this.shapes = { lrm: missileGeometry.lrm(), srm: missileGeometry.srm(), bomb: missileGeometry.bomb() }; this.skin = missileMaterial();
    this.meshes = { lrm: [], srm: [], bomb: [] };
  }

  /** @param {{racks?:number[][]}|undefined} layout config/WeaponLayouts.js 的機型資料 */
  attach(aircraft, layout) {
    this.detach();
    if (!layout) return;
    if (layout.racks) {
      const list = layout.racks.flatMap((r) => [rackGeometry(r), rackGeometry([-r[0], ...r.slice(1)])]);
      this.racks = new THREE.Mesh(mergeGeometries(list), this.skin); this.racks.castShadow = this.racks.receiveShadow = true; this.group.add(this.racks);
    }
    aircraft.add(this.group);
  }

  /** 換機前先取下；共用的飛彈外形不隨機體釋放 */
  detach() { this.group.removeFromParent(); if (this.racks) { this.racks.removeFromParent(); this.racks.geometry.dispose(); this.racks = null; } }

  /** inside：座艙視角時不畫艙內的飛彈，避免從地板下穿出 */
  update(weapons, inside = false) {
    const used = { lrm: 0, srm: 0, bomb: 0 };
    for (const s of weapons.stores()) {
      if (inside && s.inside) continue;
      const list = this.meshes[s.kind], i = used[s.kind]++;
      if (!list[i]) { list[i] = new THREE.Mesh(this.shapes[s.kind], this.skin); list[i].castShadow = list[i].receiveShadow = true; this.group.add(list[i]); }
      list[i].visible = true; list[i].position.set(...s.pos);
    }
    for (const k in used) for (let i = used[k]; i < this.meshes[k].length; i++) this.meshes[k][i].visible = false;
  }
}
