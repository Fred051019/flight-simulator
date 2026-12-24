/** ProceduralAircraft.js — 沒有 .glb 檔時使用的程序化機體；各機型外形在 airframes/ 內 */
import { build787 } from './airframes/b787.js';
import { buildF22 } from './airframes/f22.js';
import { buildDarkstar } from './airframes/darkstar.js';
import { buildTalon } from './airframes/fa37.js';
import { buildA350 } from './airframes/a350.js';
import { buildF16 } from './airframes/f16.js';
import { buildSuperHornet } from './airframes/fa18.js';
import { buildF15 } from './airframes/f15.js';
import { buildF35 } from './airframes/f35.js';
import { buildRafale } from './airframes/rafale.js';
import { buildTyphoon } from './airframes/typhoon.js';
import { buildGripen } from './airframes/gripen.js';
import { buildC17 } from './airframes/c17.js';
import { buildB1B } from './airframes/b1b.js';
import { buildB2 } from './airframes/b2.js';
import { buildB52 } from './airframes/b52.js';
import { buildC5 } from './airframes/c5.js';

const BUILDERS = { 'b787-9': build787, 'f-22': buildF22, darkstar: buildDarkstar, 'fa-37': buildTalon,
  'a350-1000-gold': buildA350, 'a350-1000-silver': buildA350,
  'f-16c': buildF16, 'fa-18e': buildSuperHornet, 'f-15ex': buildF15, 'f-35a': buildF35,
  rafale: buildRafale, typhoon: buildTyphoon, 'gripen-e': buildGripen, 'c-17': buildC17, 'c-5m': buildC5, 'b-1b': buildB1B, 'b-2': buildB2, 'b-52h': buildB52,
};

/** 回傳的 Object3D 在 userData.rig 內帶有可動部件：舵面、起落架、噴嘴、風扇、可變翼 */
export function buildProceduralAircraft(config) {
  const make = BUILDERS[config.id];
  if (!make) throw new Error(`沒有 ${config.id} 的程序化外觀`);
  const root = make(config);
  root.name = config.name;
  return root;
}
