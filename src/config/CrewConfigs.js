/**
 * CrewConfigs.js — 飛行員裝備：各機型的頭盔瞄準系統、使用國與中隊、頭盔與飛行服（純資料）
 *
 * 依據（公開資料，見 README「飛行員裝備的依據」）：
 *  - F-16C、F/A-18E 用 JHMCS，F-15EX 前後座都用 JHMCS II：右眼單眼、20° 視野、單色綠；F-35A 沒有 HUD，資料全在頭盔上（雙眼 40°×30°）
 *  - 颱風：Striker 頭盔，雙眼，外殼的凸點是紅外線追蹤燈；獅鷲 E：Targo，20° 圓形視野
 *  - 陣風：法國 F4.1 起使用 Scorpion（單眼、全彩），外銷型選用 Targo
 *  - F-22：現役中隊仍沒有頭盔顯示器。夏威夷國民兵的 Scorpion 整合始於 2024 年，沒有已服役的消息，因此不提供
 * 離軸角、選取範圍是為了好玩而設定的遊戲參數，不是真實性能。
 */

/** fov：可視範圍（度）；shape 圓形或矩形；eyes 1 為單眼；cue：能否用視線鎖定短程飛彈；full：取代 HUD */
export const HELMET_SIGHTS = Object.freeze({
  jhmcs: Object.freeze({ name: 'JHMCS', maker: '聯合頭盔瞄準系統', fov: [20, 20], shape: 'circle', eyes: 1, ink: '#6dffa8', alert: '#6dffa8', cue: true }),
  jhmcs2: Object.freeze({ name: 'JHMCS II', maker: '聯合頭盔瞄準系統', fov: [20, 20], shape: 'circle', eyes: 1, ink: '#6dffa8', alert: '#6dffa8', cue: true }),
  scorpion: Object.freeze({ name: 'Scorpion', maker: '單眼全彩頭盔顯示器', fov: [26, 20], shape: 'rect', eyes: 1, ink: '#7dffb0', alert: '#ff6a55', cue: true }),
  targo: Object.freeze({ name: 'Targo', maker: '頭盔顯示與瞄準系統', fov: [20, 20], shape: 'circle', eyes: 1, ink: '#7dffa0', alert: '#7dffa0', cue: true }),
  striker: Object.freeze({ name: 'Striker', maker: '雙眼頭盔顯示系統', fov: [40, 30], shape: 'rect', eyes: 2, ink: '#78ffa6', alert: '#78ffa6', cue: true }),
  gen3: Object.freeze({ name: 'Gen III HMDS', maker: 'F-35 頭盔顯示系統', fov: [40, 30], shape: 'rect', eyes: 2, ink: '#6dffa8', alert: '#6dffa8', cue: true, full: true }),
});

/** 頭盔瞄準的遊戲參數（弧度、秒） */
export const SIGHTING = Object.freeze({ limit: 1.4, window: 0.17, away: 0.2, pick: 0.35 });

/**
 * 飛行服：suit 連身服、gsuit 抗荷褲、vest 背心或胸壓背心、harness 吊帶、glove／palm 手套背與掌、boot 靴、hose 氧氣管
 * cut 'cutaway' 膝部鏤空的五囊式抗荷褲、'full' 全覆蓋式；chest 'survival' 救生背心、'pressure' 胸壓背心、'collar' 頸圈式救生衣、'jacket' F-35 夾克
 */
const SUITS = {
  usaf: { name: '美國空軍：CWU-27/P 灰綠連身服、CSU-13B/P 抗荷褲', suit: 0x646b56, gsuit: 0x59604c, vest: 0x4d543f, harness: 0x3f4636, glove: 0x59624a, palm: 0x8d8d84, boot: 0x4c4338, hose: 0x3a403a, cut: 'cutaway', chest: 'survival' },
  raptor: { name: '美國空軍 F-22：全覆蓋抗荷褲、胸壓背心', suit: 0x646b56, gsuit: 0x545b48, vest: 0x5b624e, harness: 0x3f4636, glove: 0x59624a, palm: 0x8d8d84, boot: 0x4c4338, hose: 0x3a403a, cut: 'full', chest: 'pressure' },
  f35: { name: 'F-35 專用裝備：飛行夾克、全覆蓋抗荷褲', suit: 0x5c6451, gsuit: 0x4e5645, vest: 0x57604d, harness: 0x373d33, glove: 0x4c5446, palm: 0x6f7069, boot: 0x2c2a27, hose: 0x2b2f2d, cut: 'full', chest: 'jacket' },
  usn: { name: '美國海軍：灰綠連身服、整合式吊帶與頸圈式救生衣', suit: 0x68705a, gsuit: 0x555c49, vest: 0x5b6350, harness: 0x474e3d, glove: 0x5d664d, palm: 0x97978e, boot: 0x2f2b27, hose: 0x3a403a, cut: 'cutaway', chest: 'collar' },
  rocaf: { name: '中華民國空軍：草綠連身服、CSU-13B/P 抗荷褲', suit: 0x59654a, gsuit: 0x545c48, vest: 0x47503c, harness: 0x3c4434, glove: 0x59624a, palm: 0x8d8d84, boot: 0x23211f, hose: 0x3a403a, cut: 'cutaway', chest: 'survival' },
  raf: { name: '英國皇家空軍：橄欖綠連身服、全覆蓋抗荷褲、胸壓背心', suit: 0x515b46, gsuit: 0x4b5542, vest: 0x56604a, harness: 0x3a4235, glove: 0xb7b4a6, palm: 0xc9c5b6, boot: 0x1f1e1d, hose: 0x232725, cut: 'full', chest: 'pressure' },
  gaf: { name: '德國空軍：灰橄欖連身服、全覆蓋抗荷褲、胸壓背心', suit: 0x5b5f50, gsuit: 0x4d5346, vest: 0x545a4a, harness: 0x3b4037, glove: 0x4e5447, palm: 0x7b7b72, boot: 0x1f1e1d, hose: 0x232725, cut: 'full', chest: 'pressure' },
  ami: { name: '義大利空軍：深綠連身服、全覆蓋抗荷褲、胸壓背心', suit: 0x47543f, gsuit: 0x434e3c, vest: 0x4c5744, harness: 0x343c30, glove: 0x4a5342, palm: 0x7d7d73, boot: 0x1f1e1d, hose: 0x232725, cut: 'full', chest: 'pressure' },
  adla: { name: '法國空軍：橄欖綠連身服、抗荷褲、救生背心', suit: 0x545d47, gsuit: 0x4a523f, vest: 0x414938, harness: 0x343b2f, glove: 0x3d433a, palm: 0x66665e, boot: 0x1f1e1d, hose: 0x1f2322, cut: 'full', chest: 'survival' },
  iaf: { name: '印度空軍：橄欖綠連身服、抗荷褲、救生背心', suit: 0x5f6645, gsuit: 0x515a3e, vest: 0x464e38, harness: 0x3a412f, glove: 0x59624a, palm: 0x8a897e, boot: 0x1f1e1d, hose: 0x1f2322, cut: 'full', chest: 'survival' },
  swaf: { name: '瑞典空軍：深灰綠連身服、全覆蓋抗荷褲、胸壓背心', suit: 0x4d5749, gsuit: 0x465043, vest: 0x505a4b, harness: 0x363e34, glove: 0x474f43, palm: 0x74746b, boot: 0x1f1e1d, hose: 0x232725, cut: 'full', chest: 'pressure' },
  fab: { name: '巴西空軍：橄欖綠連身服、全覆蓋抗荷褲、胸壓背心', suit: 0x586143, gsuit: 0x4c553d, vest: 0x535c44, harness: 0x3a4131, glove: 0x525b45, palm: 0x7f7e74, boot: 0x1f1e1d, hose: 0x232725, cut: 'full', chest: 'pressure' },
  pressure: { name: '虛構機：深色壓力服（推估）', suit: 0x2b2e31, gsuit: 0x26292c, vest: 0x34383b, harness: 0x1b1d1f, glove: 0x1d1f21, palm: 0x2d2f31, boot: 0x151617, hose: 0x3c4043, cut: 'full', chest: 'pressure' },
  talon: { name: '虛構機：深灰連身服（推估）', suit: 0x3f454b, gsuit: 0x363c42, vest: 0x2e3338, harness: 0x23272b, glove: 0x2b2f33, palm: 0x4a4d50, boot: 0x1b1c1e, hose: 0x2b2f33, cut: 'full', chest: 'survival' },
};
export const suitOf = (crew) => SUITS[crew.suit];

/** 頭盔：model 外形、shell 外殼色、visor 面罩色；deco 塗裝（見 render/crew/helmets.js） */
const crew = (id, nation, unit, base, emblem, suit, helmet, sight = null, flag = nation) => Object.freeze({ id, nation, unit, base, emblem, suit, helmet: Object.freeze(helmet), sight, flag });
const GREY = 0x9a9f9f, USN = 0xe4e4de;

export const CREWS = Object.freeze({
  'f-16c': [
    crew('510fs', 'us', '美國空軍 第 510 戰鬥中隊「禿鷹」', '義大利阿維亞諾', 'buzzard', 'usaf', { model: 'hgu55', shell: GREY, visor: 0x16181a, deco: ['band', 0x5b2d82] }, 'jhmcs'),
    crew('21tfg', 'tw', '中華民國空軍 第 21 作戰隊', '臺東志航基地（F-16 Block 70）', 'twentyone', 'rocaf', { model: 'hgu55', shell: 0x8d9392, visor: 0x16181a, deco: ['band', 0xb3202a] }, 'jhmcs'),
  ],
  'fa-18e': [
    crew('vfa31', 'us', '美國海軍 VFA-31「公貓」', '維吉尼亞州歐希安納', 'cat', 'usn', { model: 'hgu68', shell: USN, visor: 0x141618, deco: ['tape', 0xf2c230, 0x17181a] }, 'jhmcs'),
    crew('vfa195', 'us', '美國海軍 VFA-195「水壩剋星」', '日本岩國', 'dam', 'usn', { model: 'hgu68', shell: USN, visor: 0x141618, deco: ['tape', 0x1f7a45, 0xe4e4de] }, 'jhmcs'),
  ],
  'f-15ex': [
    crew('123fs', 'us', '奧勒岡空中國民兵 第 123 戰鬥中隊「紅鷹」', '波特蘭', 'redhawk', 'usaf', { model: 'hgu55', shell: GREY, visor: 0x16181a, deco: ['band', 0xb02a22] }, 'jhmcs2'),
    crew('85tes', 'us', '美國空軍 第 85 測試評估中隊「骷髏」', '佛羅里達州艾格林', 'test85', 'usaf', { model: 'hgu55', shell: GREY, visor: 0x16181a, deco: ['checks', 0x17181a, 0xe8e8e2] }, 'jhmcs2'),
  ],
  'f-35a': [
    crew('34fs', 'us', '美國空軍 第 34 戰鬥中隊「公羊」', '猶他州希爾', 'ram', 'f35', { model: 'gen3', shell: 0x24272a, visor: 0x10141c, deco: ['plain'] }, 'gen3'),
    crew('302hk', 'jp', '日本航空自衛隊 第 302 飛行隊', '青森縣三澤', 'eagle302', 'f35', { model: 'gen3', shell: 0x24272a, visor: 0x10141c, deco: ['plain'] }, 'gen3'),
    crew('3sqn', 'au', '澳洲皇家空軍 第 3 中隊', '新南威爾斯州威廉敦', 'lys', 'f35', { model: 'gen3', shell: 0x24272a, visor: 0x10141c, deco: ['plain'] }, 'gen3'),
  ],
  'f-22': [
    crew('94fs', 'us', '美國空軍 第 94 戰鬥中隊「帽入圈」', '維吉尼亞州蘭利', 'hatring', 'raptor', { model: 'hgu55', shell: GREY, visor: 0x131517, deco: ['band', 0x27406f] }),
    crew('27fs', 'us', '美國空軍 第 27 戰鬥中隊「戰鷹」', '維吉尼亞州蘭利', 'falcon', 'raptor', { model: 'hgu55', shell: GREY, visor: 0x131517, deco: ['band', 0xd9a521] }),
    crew('199fs', 'us', '夏威夷空中國民兵 第 199 戰鬥中隊', '檀香山', 'mytai', 'raptor', { model: 'hgu55', shell: GREY, visor: 0x131517, deco: ['band', 0xe0b020] }),
  ],
  rafale: [
    crew('ec330', 'fr', '法國空軍 3/30「洛林」戰鬥機中隊', '蒙德馬桑', 'lorraine', 'adla', { model: 'la100', shell: 0xc9ccc8, visor: 0x15171a, deco: ['plain'] }, 'scorpion'),
    crew('17sqn', 'in', '印度空軍 第 17 中隊「金箭」', '安巴拉', 'arrow', 'iaf', { model: 'la100', shell: 0xb9bdb6, visor: 0x15171a, deco: ['plain'] }, 'targo'),
  ],
  typhoon: [
    crew('1sqn', 'uk', '英國皇家空軍 第 1（F）中隊', '蘇格蘭洛西茅斯', 'wing1', 'raf', { model: 'striker', shell: 0x4a514b, visor: 0x101214, deco: ['plain'] }, 'striker'),
    crew('tlg71', 'de', '德國空軍 第 71 戰術聯隊「李希霍芬」', '維特蒙德', 'richthofen', 'gaf', { model: 'striker', shell: 0x4a514b, visor: 0x101214, deco: ['plain'] }, 'striker'),
    crew('4st', 'it', '義大利空軍 第 4 聯隊', '格羅塞托', 'cavallino', 'ami', { model: 'striker', shell: 0x4a514b, visor: 0x101214, deco: ['plain'] }, 'striker'),
  ],
  'gripen-e': [
    crew('f7', 'se', '瑞典空軍 F 7 斯卡拉堡聯隊', '索特奈斯', 'lionf7', 'swaf', { model: 'targo', shell: 0x6d7570, visor: 0x14171a, deco: ['plain'] }, 'targo'),
    crew('1gda', 'br', '巴西空軍 第 1 防空大隊「美洲豹」', '安納波利斯', 'jaguar', 'fab', { model: 'targo', shell: 0x767c78, visor: 0x14171a, deco: ['plain'] }, 'targo'),
  ],
  darkstar: [crew('fiction-d', 'none', '虛構機：沒有真實中隊', '', null, 'pressure', { model: 'full', shell: 0x1c1f22, visor: 0x2a1c08, deco: ['plain'] })],
  'fa-37': [crew('fiction-t', 'none', '虛構機：沒有真實中隊', '', null, 'talon', { model: 'hgu55', shell: 0x34393e, visor: 0x0f1113, deco: ['plain'] })],
});

/**
 * 座位數。遊戲中的型號：F-16C、F/A-18E、F-35A、F-22、陣風 C（印度為 EH）、颱風單座型、獅鷲 E 都是單座，雙座的是 F-16D、F/A-18F、陣風 B／DH、獅鷲 F，這裡沒有收錄。
 * F-15EX 全部是雙座機，可由一名飛行員單獨駕駛，或由飛行員加武器系統官（WSO）執行任務。暗星與 F/A-37 為電影中的單座機。
 */
export const SEATS = Object.freeze({ 'f-16c': 1, 'fa-18e': 1, 'f-15ex': 2, 'f-35a': 1, 'f-22': 1, rafale: 1, typhoon: 1, 'gripen-e': 1, darkstar: 1, 'fa-37': 1 });
export const crewsOf = (aircraft) => CREWS[aircraft] ?? [];
/** 找不到指定的中隊時用第一個；沒有戰機飛行員的機型為 null */
export const getCrew = (aircraft, id) => crewsOf(aircraft).find((c) => c.id === id) ?? crewsOf(aircraft)[0] ?? null;
export const sightOf = (c) => (c?.sight ? HELMET_SIGHTS[c.sight] : null);
