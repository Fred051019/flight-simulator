// 產生 script.json：每座機場需要的全部語音片段
import { writeFileSync } from 'node:fs';
import { voiceScript } from '../../src/audio/ATCSystem.js';
import { AIRPORTS } from '../../src/world/GlobalAirportDatabase.js';
writeFileSync('script.json', JSON.stringify(Object.fromEntries(Object.values(AIRPORTS).map((a) => [a.id, voiceScript(a)]))));
