/**
 * emblems.js — 臂章與國旗：以 Canvas 畫成的簡化圖樣，保留各中隊隊徽的主題與配色，不是官方圖檔
 * 每個圖樣的座標為 100×100，中心 (50, 50)
 */
import * as THREE from 'three';

const P = (c, pts, fill, stroke, w = 2) => { c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath(); if (fill) { c.fillStyle = fill; c.fill(); } if (stroke) { c.strokeStyle = stroke; c.lineWidth = w; c.stroke(); } };
const O = (c, x, y, rx, ry, fill, stroke, w = 2, rot = 0) => { c.beginPath(); c.ellipse(x, y, rx, ry ?? rx, rot, 0, 7); if (fill) { c.fillStyle = fill; c.fill(); } if (stroke) { c.strokeStyle = stroke; c.lineWidth = w; c.stroke(); } };
const R = (c, x, y, w, h, fill) => { c.fillStyle = fill; c.fillRect(x, y, w, h); };
const T = (c, s, x, y, size, fill, font = '800 SIZEpx Arial, sans-serif') => { c.fillStyle = fill; c.font = font.replace('SIZE', size); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(s, x, y); };
const path = (c, d, fill, stroke, w = 2) => { const p = new Path2D(d); if (fill) { c.fillStyle = fill; c.fill(p); } if (stroke) { c.strokeStyle = stroke; c.lineWidth = w; c.stroke(p); } };
const mirror = (c, fn) => { fn(); c.save(); c.translate(100, 0); c.scale(-1, 1); fn(); c.restore(); };
const disc = (fill, rim) => (c) => { O(c, 50, 50, 48, 48, rim); O(c, 50, 50, 44, 44, fill); };
const SHIELD = 'M8 6 H92 V48 C92 74 72 90 50 97 C28 90 8 74 8 48 Z';
const shield = (fill, rim) => (c) => path(c, SHIELD, fill, rim, 5);
const star = (n, r0, r1, x, y) => Array.from({ length: n * 2 }, (_, i) => { const a = (i * Math.PI) / n - Math.PI / 2, r = i % 2 ? r1 : r0; return [x + Math.cos(a) * r, y + Math.sin(a) * r]; });
const bird = (c, body, edge) => mirror(c, () => path(c, 'M50 34 C40 34 34 30 22 22 L12 20 L17 28 L9 28 L16 36 L10 38 L20 44 L16 48 C28 54 40 52 50 60 Z', body, edge, 1.5));

const EMBLEMS = {
  buzzard(c) { disc('#5b2d82', '#e9d9a0')(c); bird(c, '#17181a', '#d8c7ea'); O(c, 50, 40, 9, 13, '#17181a'); O(c, 50, 27, 7, 7, '#c4453a'); path(c, 'M50 28 L59 33 L50 35 Z', '#e8b23a'); O(c, 52, 25, 1.6, 1.6, '#fff'); path(c, 'M42 34 Q50 42 58 34 L56 40 Q50 45 44 40 Z', '#e9e6dc'); T(c, '510', 50, 76, 17, '#f0e3b0'); },
  twentyone(c) {
    disc('#f4f1e6', '#17181a')(c);
    for (const [x, r, s, ink] of [[37, -0.18, 'A', '#17181a'], [62, 0.16, 'J', '#c01f2a']]) { c.save(); c.translate(x, 50); c.rotate(r); c.beginPath(); c.roundRect(-17, -27, 34, 54, 4); c.fillStyle = '#fff'; c.fill(); c.strokeStyle = '#17181a'; c.lineWidth = 2; c.stroke(); T(c, s, -9, -18, 13, ink); if (s === 'A') path(c, 'M0 -14 C10 -2 15 4 9 11 C6 14 2 12 1 9 L4 19 H-4 L-1 9 C-2 12 -6 14 -9 11 C-15 4 -10 -2 0 -14 Z', ink); else path(c, 'M0 18 C-20 2 -14 -12 -6 -12 C-2 -12 0 -8 0 -6 C0 -8 2 -12 6 -12 C14 -12 20 2 0 18 Z', ink); c.restore(); }
    T(c, '21', 50, 87, 13, '#c01f2a');
  },
  cat(c) { disc('#f2c230', '#17181a')(c); path(c, 'M34 30 L32 14 L43 22 Q50 20 57 22 L68 14 L66 30 Q72 46 58 54 Q64 66 74 62 L78 70 Q62 78 52 66 L46 82 H36 L42 62 Q30 66 22 54 L30 50 Q28 42 34 30 Z', '#17181a'); for (const x of [43, 57]) { O(c, x, 33, 5.5, 7, '#fff'); O(c, x + 1, 35, 2, 3, '#17181a'); } path(c, 'M41 44 Q50 52 59 44', null, '#fff', 2); O(c, 76, 74, 11, 11, '#2b2d30', '#fff', 1.5); path(c, 'M82 64 Q88 56 84 50', null, '#7a4a22', 2.5); P(c, star(6, 7, 3, 84, 47), '#d8342a'); },
  dam(c) { disc('#1f7a45', '#f0ede0')(c); R(c, 14, 62, 72, 20, '#c9c6ba'); for (let i = 0; i < 6; i++) R(c, 18 + i * 12, 62, 3, 20, '#8f8d83'); P(c, [[42, 60], [58, 60], [54, 84], [46, 84]], '#5fb0e0'); bird(c, '#f4f1e6', '#17181a'); O(c, 50, 30, 7, 8, '#f4f1e6', '#17181a', 1.5); path(c, 'M50 30 L60 33 L50 37 Z', '#e8b23a'); path(c, 'M46 52 H54 V66 L50 72 L46 66 Z', '#17181a'); },
  redhawk(c) { disc('#f0ede0', '#17181a')(c); path(c, 'M20 66 C18 40 34 20 58 20 C74 20 82 30 86 44 L74 42 C74 50 70 54 62 54 C58 66 50 74 34 82 Z', '#b02a22', '#17181a', 2); path(c, 'M70 30 L90 40 C90 48 86 54 82 56 L78 46 L64 46 Z', '#e8b23a', '#17181a', 1.5); O(c, 60, 34, 3.2, 3.2, '#fff', '#17181a', 1.5); for (const y of [44, 54, 64]) path(c, `M26 ${y} Q40 ${y + 4} 50 ${y - 4}`, null, '#6e1712', 2.5); },
  test85(c) {   // 斜十字分割、黑白棋盤、劍、閃電、北極星與紅色城垛
    c.save(); c.beginPath(); c.arc(50, 50, 48, 0, 7); c.clip(); R(c, 0, 0, 100, 100, '#8cc3e6'); P(c, [[0, 100], [50, 50], [100, 100]], '#1f4f9c');
    for (const s of [0, 1]) { c.save(); P(c, s ? [[100, 0], [50, 50], [100, 100]] : [[0, 0], [50, 50], [0, 100]], '#fff'); c.clip(); for (let i = 0; i < 10; i++) for (let j = 0; j < 10; j++) if ((i + j) % 2) R(c, i * 10, j * 10, 10, 10, '#17181a'); c.restore(); }
    P(c, [[16, 92], [30, 80], [70, 80], [84, 92], [84, 100], [16, 100]], '#c22a26', '#f2c230', 2.5); c.restore();
    c.save(); c.translate(50, 50); c.rotate(0.72); R(c, -3.5, -30, 7, 58, '#cfe6f4'); P(c, [[-3.5, 28], [3.5, 28], [0, 38]], '#cfe6f4'); R(c, -11, -32, 22, 4, '#17181a'); R(c, -2.5, -43, 5, 11, '#c22a26'); c.restore();
    P(c, [[22, 24], [54, 44], [48, 50], [80, 74], [44, 56], [50, 49]], '#f7d437', '#17181a', 1.5); P(c, star(6, 10, 3, 50, 16), '#f7d437', '#1f4f9c', 1); O(c, 50, 50, 48, 48, null, '#17181a', 3);
  },
  ram(c) { disc('#1b1d20', '#c22a26')(c); mirror(c, () => path(c, 'M46 26 C30 12 8 22 10 44 C12 62 32 64 34 50 C35 42 26 40 24 46 C20 40 26 32 34 34 C42 36 44 44 42 52 Z', '#e6dcc0', '#8a6d3a', 2)); path(c, 'M38 30 Q50 22 62 30 L60 56 L54 78 Q50 82 46 78 L40 56 Z', '#f4f1e6', '#8a6d3a', 1.5); for (const x of [44, 56]) O(c, x, 46, 2.6, 2, '#c22a26'); O(c, 47, 74, 1.4, 1.4, '#17181a'); O(c, 53, 74, 1.4, 1.4, '#17181a'); },
  eagle302(c) {   // 尾白鷲：左右翼各三道、尾羽為 0、雙足成 2
    disc('#2456a8', '#f4f1e6')(c); mirror(c, () => { for (const [y, l] of [[24, 34], [33, 30], [42, 25]]) path(c, `M46 ${y + 10} Q${50 - l * 0.7} ${y + 2} ${50 - l - 6} ${y - 6} L${50 - l - 2} ${y + 3} Q${50 - l * 0.6} ${y + 10} 46 ${y + 18} Z`, '#f4f1e6'); });
    path(c, 'M44 30 Q50 18 56 30 L55 58 H45 Z', '#f4f1e6'); path(c, 'M50 24 L62 27 L52 32 Z', '#f2c230'); O(c, 52, 25, 1.5, 1.5, '#17181a'); O(c, 50, 72, 10, 14, '#fff', '#c22a26', 3); O(c, 50, 72, 4, 8, '#2456a8'); mirror(c, () => path(c, 'M42 58 L34 66 L40 66 L33 73', null, '#f2c230', 3.5));
  },
  lys(c) { disc('#20437c', '#d8b23c')(c); path(c, 'M50 12 C60 26 62 36 55 52 H45 C38 36 40 26 50 12 Z', '#f0d060'); mirror(c, () => path(c, 'M43 52 C40 36 22 28 17 42 C14 52 24 58 28 50 C32 46 36 50 35 56 L43 58 Z', '#f0d060')); R(c, 32, 56, 36, 7, '#f0d060'); path(c, 'M44 64 H56 L58 80 L50 88 L42 80 Z', '#f0d060'); },
  hatring(c) { disc('#f4f1e6', '#17181a')(c); O(c, 50, 56, 33, 22, null, '#c9a227', 7); c.save(); c.translate(52, 46); c.rotate(-0.28); P(c, [[-20, -28], [20, -28], [16, 12], [-16, 12]], '#f4f1e6', '#17181a', 2); for (const x of [-15, -5, 5, 13]) P(c, [[x, -27], [x + 5, -27], [x + 4, 0], [x, 0]], '#c22a26'); R(c, -17.5, -1, 35, 12, '#27406f'); for (const x of [-11, 0, 11]) P(c, star(5, 4, 1.7, x, 5), '#fff'); O(c, 0, 13, 28, 6, '#f4f1e6', '#17181a', 2); c.restore(); c.save(); c.beginPath(); c.rect(0, 62, 100, 40); c.clip(); O(c, 50, 56, 33, 22, null, '#c9a227', 7); c.restore(); },
  falcon(c) { disc('#e0ad2a', '#17181a')(c); c.save(); c.translate(50, 50); c.rotate(0.5); c.translate(-50, -50); path(c, 'M50 12 L57 36 C70 34 84 24 92 12 C92 38 78 54 58 58 L60 74 L68 88 L50 80 L32 88 L40 74 L42 58 C22 54 8 38 8 12 C16 24 30 34 43 36 Z', '#1f2124', '#f4f1e6', 1.5); c.restore(); },
  mytai(c) {      // 金黃盾、黑色神像、紅腰布、四道震波
    path(c, 'M50 2 C72 10 88 26 96 50 C88 74 72 90 50 98 C28 90 12 74 4 50 C12 26 28 10 50 2 Z', '#eeb422', '#17181a', 5);
    mirror(c, () => { path(c, 'M50 90 C34 84 20 72 14 52', null, '#c22a26', 5); path(c, 'M50 82 C38 76 28 66 23 52', null, '#17181a', 4); });
    path(c, 'M34 16 H66 L70 34 L64 46 H60 L68 56 L62 66 L60 80 H52 V68 H48 V80 H40 L38 66 L32 56 L40 46 H36 L30 34 Z', '#17181a'); for (const x of [42, 58]) P(c, [[x - 6, 26], [x + 6, 24], [x + 4, 31], [x - 4, 31]], '#eeb422'); P(c, [[47, 30], [53, 30], [55, 37], [45, 37]], '#eeb422'); R(c, 40, 40, 20, 4, '#eeb422'); for (const x of [44, 49, 54]) R(c, x, 40, 2, 4, '#17181a'); P(c, [[40, 60], [60, 60], [56, 74], [44, 74]], '#c22a26');
  },
  lorraine(c) { shield('#f0ece0', '#27406f')(c); P(c, [[14, 82], [82, 12], [92, 12], [92, 24], [28, 90]], '#e0b030'); c.save(); c.translate(-2, 2); R(c, 46, 14, 9, 70, '#b3202a'); R(c, 32, 27, 37, 8, '#b3202a'); R(c, 24, 45, 53, 8, '#b3202a'); c.restore(); },
  arrow(c) { disc('#1f3f80', '#e0b030')(c); c.save(); c.translate(50, 50); c.rotate(0.7); P(c, [[0, -40], [13, -18], [5, -18], [5, 24], [12, 38], [0, 30], [-12, 38], [-5, 24], [-5, -18], [-13, -18]], '#f2c230', '#17181a', 1.5); c.restore(); mirror(c, () => path(c, 'M48 62 C34 62 24 52 18 36 C30 44 40 46 48 50 Z', '#dfe8f4', '#17181a', 1)); T(c, '17', 50, 84, 13, '#f2c230'); },
  wing1(c) { disc('#24408c', '#d8b23c')(c); O(c, 50, 50, 33, 33, '#f4f1e6'); path(c, 'M42 28 L54 20 V74 H62 V80 H38 V74 H46 V34 L40 38 Z', '#b3202a', '#17181a', 1.2); mirror(c, () => { for (const [y, l] of [[38, 32], [46, 29], [54, 24]]) path(c, `M45 ${y + 6} Q30 ${y + 4} ${48 - l} ${y - 8} Q${50 - l} ${y + 8} 45 ${y + 13} Z`, '#8fa3bf', '#17181a', 1); }); },
  richthofen(c) { shield('#f4f1e6', '#17181a')(c); T(c, 'R', 50, 48, 66, '#c0141c', 'italic 900 SIZEpx Georgia, "Times New Roman", serif'); path(c, 'M22 78 Q50 90 78 76', null, '#c0141c', 4); },
  cavallino(c) { disc('#f6f4ec', '#27406f')(c); path(c, 'M58 14 L62 20 L72 26 L68 33 L60 32 L58 40 L70 38 L80 30 L82 34 L72 45 L60 50 L66 58 L62 70 L66 84 H56 L54 70 L48 62 L42 74 L30 80 L28 74 L36 68 L38 54 C30 54 24 44 18 48 C12 52 14 62 10 66 C6 52 10 38 22 38 C30 38 34 44 40 42 L48 26 Z', '#17181a'); },
  lionf7(c) {     // 斜分黑金、獅色相反、藍色盾首與雙葉螺旋槳
    c.save(); c.clip(new Path2D(SHIELD)); R(c, 0, 0, 100, 100, '#17181a'); P(c, [[100, 28], [100, 100], [0, 100]], '#e0b030');
    const lion = 'M40 34 L48 30 L56 34 L58 42 L68 38 L72 42 L62 50 L66 62 L74 76 H64 L56 66 L50 76 L38 84 L36 78 L44 70 L42 58 L30 62 L28 56 L40 48 Z M30 80 Q16 70 22 52 Q26 60 32 72 Z';
    c.save(); c.beginPath(); c.moveTo(0, 0); c.lineTo(100, 0); c.lineTo(100, 28); c.lineTo(0, 100); c.clip(); path(c, lion, '#e0b030'); c.restore(); c.save(); c.beginPath(); c.moveTo(100, 28); c.lineTo(100, 100); c.lineTo(0, 100); c.clip(); path(c, lion, '#17181a'); c.restore();
    for (const [x, y] of [[20, 38], [80, 70]]) P(c, star(6, 6, 2.4, x, y), '#e8ebee'); R(c, 0, 0, 100, 25, '#2456a8'); R(c, 0, 24, 100, 3, '#e0b030'); c.restore();
    O(c, 50, 15, 3.5, 3.5, '#f0d060'); O(c, 50, 9, 2, 7, '#f0d060'); O(c, 50, 20, 2, 5, '#f0d060'); mirror(c, () => P(c, [[46, 13], [18, 9], [26, 15], [46, 17]], '#f0d060')); path(c, SHIELD, null, '#e0b030', 4);
  },
  jaguar(c) { disc('#1f5a34', '#f2c230')(c); path(c, 'M22 28 L34 24 Q50 18 66 24 L78 28 L76 44 Q80 62 64 74 L50 84 L36 74 Q20 62 24 44 Z', '#e2a03a', '#17181a', 2); for (const [x, y] of [[36, 34], [50, 29], [64, 34], [30, 46], [70, 46], [32, 58], [68, 58]]) O(c, x, y, 3.4, 2.8, null, '#17181a', 2); mirror(c, () => { P(c, [[32, 44], [45, 49], [36, 52]], '#f4f1e6', '#17181a', 1); O(c, 39, 48.5, 1.8, 1.8, '#17181a'); }); P(c, [[44, 57], [56, 57], [50, 63]], '#17181a'); path(c, 'M38 68 Q50 62 62 68 L56 79 H44 Z', '#8c1c18', '#17181a', 1.5); for (const x of [42, 58]) P(c, [[x - 2.5, 66], [x + 2.5, 66], [x, 74]], '#fff'); },
};

const FLAGS = {    // 100×66
  us(c) { for (let i = 0; i < 13; i++) R(c, 0, i * 5.08, 100, 5.2, i % 2 ? '#f2f0ea' : '#b22234'); R(c, 0, 0, 42, 35.5, '#3c3b6e'); for (let j = 0; j < 5; j++) for (let i = 0; i < 6; i++) O(c, 4 + i * 6.8, 4 + j * 6.9, 1.2, 1.2, '#fff'); },
  tw(c) { R(c, 0, 0, 100, 66, '#d5001c'); R(c, 0, 0, 50, 33, '#1c2f8f'); P(c, star(12, 13, 7.4, 25, 16.5), '#fff'); O(c, 25, 16.5, 7.6, 7.6, '#fff', '#1c2f8f', 1.4); },
  fr(c) { R(c, 0, 0, 34, 66, '#21409a'); R(c, 33.3, 0, 34, 66, '#f4f2ec'); R(c, 66.6, 0, 34, 66, '#d6232f'); },
  it(c) { R(c, 0, 0, 34, 66, '#11854a'); R(c, 33.3, 0, 34, 66, '#f4f2ec'); R(c, 66.6, 0, 34, 66, '#c92b34'); },
  de(c) { R(c, 0, 0, 100, 22, '#17181a'); R(c, 0, 22, 100, 22, '#d0121b'); R(c, 0, 44, 100, 22, '#f5c400'); },
  in(c) { R(c, 0, 0, 100, 22, '#f59331'); R(c, 0, 22, 100, 22, '#f4f2ec'); R(c, 0, 44, 100, 22, '#15803a'); O(c, 50, 33, 8.5, 8.5, null, '#1c2f8f', 1.6); for (let i = 0; i < 12; i++) { const a = (i * Math.PI) / 12; c.beginPath(); c.moveTo(50 - Math.cos(a) * 8, 33 - Math.sin(a) * 8); c.lineTo(50 + Math.cos(a) * 8, 33 + Math.sin(a) * 8); c.lineWidth = 0.7; c.stroke(); } },
  jp(c) { R(c, 0, 0, 100, 66, '#f6f4ee'); O(c, 50, 33, 19, 19, '#bc002d'); },
  se(c) { R(c, 0, 0, 100, 66, '#1b5fa8'); R(c, 30, 0, 13, 66, '#f7c900'); R(c, 0, 26.5, 100, 13, '#f7c900'); },
  br(c) { R(c, 0, 0, 100, 66, '#159a47'); P(c, [[50, 6], [92, 33], [50, 60], [8, 33]], '#f8d61c'); O(c, 50, 33, 14.5, 14.5, '#25408f'); path(c, 'M36.5 30 Q52 27 64 38', null, '#fff', 2.6); },
  uk(c) { const w = '#f4f2ec', r = '#c8102e'; R(c, 0, 0, 100, 66, '#1c2f7a'); const X = (k, s) => { c.strokeStyle = s; c.lineWidth = k; c.beginPath(); c.moveTo(0, 0); c.lineTo(100, 66); c.moveTo(100, 0); c.lineTo(0, 66); c.stroke(); }; X(13, w); X(5, r); R(c, 39, 0, 22, 66, w); R(c, 0, 22, 100, 22, w); R(c, 43.5, 0, 13, 66, r); R(c, 0, 26.5, 100, 13, r); },
  au(c) { R(c, 0, 0, 100, 66, '#1c2f7a'); c.save(); c.beginPath(); c.rect(0, 0, 50, 33); c.clip(); c.scale(0.5, 0.5); FLAGS.uk(c); c.restore(); for (const [x, y, s] of [[25, 49, 9], [75, 11, 5], [63, 29, 5], [87, 25, 5], [75, 55, 5], [80, 36, 3]]) P(c, star(7, s, s * 0.45, x, y), '#fff'); },
};

/** 貼圖集：上半為隊徽（256²）與國旗（256×169），下半為名條；沒有中隊時留空 */
export function patchTexture(crew) {
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 256; const c = cv.getContext('2d');
  c.save(); c.scale(2.56, 2.56); if (crew.emblem) EMBLEMS[crew.emblem](c); c.restore();
  if (FLAGS[crew.flag]) { c.save(); c.translate(262, 6); c.beginPath(); c.roundRect(0, 0, 244, 161, 8); c.clip(); c.scale(2.44, 2.44); FLAGS[crew.flag](c); c.restore(); c.strokeStyle = '#1c1f1a'; c.lineWidth = 5; c.beginPath(); c.roundRect(264, 8, 240, 157, 8); c.stroke(); }
  // 刺繡的線紋
  c.globalCompositeOperation = 'source-atop'; c.strokeStyle = 'rgba(0,0,0,.10)'; c.lineWidth = 1; for (let i = -256; i < 512; i += 4) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i + 256, 256); c.stroke(); }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
/** 圖集內的範圍 [u0, v0, u1, v1] */
export const PATCH = { emblem: [0, 0, 0.5, 1], flag: [0.508, 0.345, 0.992, 0.98] };
export const EMBLEM_IDS = Object.keys(EMBLEMS), FLAG_IDS = Object.keys(FLAGS);
