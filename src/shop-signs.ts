import * as THREE from 'three';
import {
  ARCADE_HOST_ID,
  arcadePoint,
  ELECTRONICS_HOST_ID,
  electronicsPoint,
} from './akiba-fronts.ts';
import { bladePoint, CENTRAL_EAST_ID, CENTRAL_WEST_ID, east, west } from './central-road.ts';
import type { SharedUniforms } from './environment.ts';
import { GINZA_SIX_ID, ginzaSixPoint } from './ginza-six.ts';
import { MATSUYA_FRONT, MATSUYA_ID, MITSUKOSHI_FRONT, MITSUKOSHI_ID } from './ginza-stores.ts';
import { GATE_HOST_ID, gatePoint } from './ichiban-gate.ts';
import type { Point } from './landmark-detail.ts';
import { PACHINKO_HOST_ID, pachinkoPoint } from './pachinko.ts';
import { QFRONT_GML_ID, qfrontPoint } from './qfront.ts';
import { RADIO_GML_ID, radioPoint } from './radio-kaikan.ts';
import { ATMOSPHERE_GLSL } from './shader-chunks.ts';
import {
  EKIMAE_ID,
  ekimaePoint,
  MAGNET_ID,
  magnetPoint,
  magnetWestPoint,
} from './shibuya-fronts.ts';
import { SHIBUYA109_ID, southPoint } from './shibuya109.ts';
import { CROSS_ID, cross, YUNIKA_ID, yunika } from './shinjuku-fronts.ts';
import { south, TOHO_GML_ID, tohoPoint, westPoint } from './toho-fronts.ts';
import { UDX_ID, udxSouth } from './udx.ts';
import { YODOBASHI_ID, yodoSigns } from './yodobashi.ts';
import { paintYodo, yodoAreas } from './yodobashi-art.ts';

// Printed panels remain visible in daylight. Their atlas is separate from the
// animated screens so they can dim independently and retain their lettering.
const WIDTH = 1024;
const HEIGHT = 3624;
const areas = {
  ...yodoAreas,
  radio: [8, 8, 760, 230],
  shop: [784, 8, 224, 230],
  poster: [8, 256, 592, 496],
  music: [616, 256, 240, 238],
  cards: [616, 512, 240, 238],
  cinemaPoster: [872, 256, 144, 128],
  cinemaBanner: [872, 400, 144, 132],
  cinemaTower: [872, 548, 144, 142],
  maruhan: [872, 706, 144, 46],
  front: [8, 768, 600, 146],
  books: [8, 928, 736, 88],
  gate: [624, 768, 310, 68],
  marquee: [624, 850, 310, 64],
  blade: [950, 768, 64, 248],
  cafe: [760, 928, 174, 88],
  game: [8, 1032, 432, 172],
  pixel: [8, 1220, 432, 84],
  denki: [456, 1032, 408, 202],
  camera: [456, 1250, 408, 86],
  gameFloors: [880, 1032, 60, 304],
  taxFree: [956, 1032, 60, 304],
  magnet: [8, 1352, 368, 84],
  vinyl: [8, 1452, 280, 178],
  fashion: [304, 1452, 280, 178],
  live: [600, 1352, 72, 360],
  karaoke: [688, 1352, 72, 360],
  diner: [776, 1352, 240, 256],
  contacts: [392, 1352, 192, 84],
  tickets: [776, 1624, 240, 96],
  // Fit the two Dogenzaka prints in the gutter below the record posters.
  runway: [8, 1646, 56, 78],
  dogenzaka: [80, 1646, 504, 78],
  golf: [8, 1736, 180, 176],
  outdoors: [204, 1736, 180, 176],
  sports: [400, 1736, 180, 176],
  alpen: [596, 1736, 420, 100],
  vision: [596, 1852, 420, 60],
  cross: [8, 1928, 516, 52],
  espresso: [540, 1928, 476, 52],
  ticker: [8, 1996, 568, 44],
  cinema: [592, 1996, 212, 44],
  gracery: [820, 1996, 196, 44],
  donkiRoof: [8, 2056, 304, 216],
  donkiShop: [8, 2288, 304, 86],
  happyHour: [328, 2056, 76, 318],
  skewers: [420, 2056, 76, 318],
  slots: [512, 2056, 244, 94],
  izakaya: [772, 2056, 244, 94],
  dutyFree: [512, 2166, 244, 94],
  beauty: [772, 2166, 244, 94],
  slotSide: [512, 2276, 504, 98],
  bargain: [8, 2390, 1008, 42],
  crossfield: [8, 2448, 524, 72],
  udx: [548, 2448, 468, 72],
  six: [8, 2536, 316, 56],
  mitsukoshi: [340, 2536, 284, 56],
  marumitsu: [640, 2536, 56, 56],
  matsuya: [712, 2536, 304, 56],
} as const;

export function buildShopSigns(features: ReadonlyMap<string, unknown>) {
  const positions: number[] = [],
    uv: number[] = [],
    indices: number[] = [];
  function panel(
    area: keyof typeof areas,
    at: (x: number, y: number, depth: number) => Point,
    l: number,
    r: number,
    b: number,
    t: number,
    d: number,
    u0 = 0,
    u1 = 1,
  ) {
    const [x, y, w, h] = areas[area];
    const start = positions.length / 3;
    for (const u of [0, 1]) {
      for (const v of [0, 1]) {
        positions.push(...at(u ? r : l, v ? t : b, d));
        uv.push(
          (x + 0.5 + (u ? u1 : u0) * (w - 1)) / WIDTH,
          1 - (y + 0.5 + (1 - v) * (h - 1)) / HEIGHT,
        );
      }
    }
    indices.push(start, start + 2, start + 1, start + 1, start + 2, start + 3);
  }
  if (features.has(`gml:${UDX_ID}`)) {
    panel('crossfield', udxSouth, -19, -6.45, 13, 14.8, 1);
    panel('udx', udxSouth, 6.45, 18, 13, 14.8, 1);
  }
  if (features.has(`gml:${TOHO_GML_ID}`)) {
    panel('cinemaBanner', south, 26.1, 32.9, 15.8, 40.9, 0.55);
    panel('maruhan', south, 26.1, 32.9, 13.1, 15.7, 0.55);
    panel('cinemaPoster', tohoPoint, 42.73, 45.91, 3.8, 6.85, 0.88);
    panel('cinema', tohoPoint, 35, 46, 8, 9.5, 0.85);
    panel('cinemaTower', tohoPoint, 35, 39.5, 36, 42, 0.85);
    panel('gracery', tohoPoint, 34, 47, 43.6, 45, 0.55);
    panel('cinemaPoster', westPoint, 25, 46, 22, 41, 0.8);
    panel('cinema', westPoint, 28, 43, 7, 8.6, 0.85);
  }
  if (features.has(`gml:${RADIO_GML_ID}`)) {
    panel('radio', radioPoint, -10.8, 6, 6, 11.2, 0.85);
    panel('shop', radioPoint, 6.3, 10.8, 6, 11.2, 0.85);
    panel('poster', radioPoint, -4, 8.6, 11.9, 22.25, 1);
    panel('music', radioPoint, -10.45, -4.3, 17.25, 22.25, 1);
    panel('cards', radioPoint, -10.45, -4.3, 11.9, 16.9, 1);
  }
  if (features.has(`gml:${QFRONT_GML_ID}`)) {
    panel('front', qfrontPoint, -6, 6, 41, 44, 0.68);
    panel('books', qfrontPoint, -7, 7, 4.6, 6.3, 0.68);
  }
  if (features.has(`gml:${GATE_HOST_ID}`)) {
    // Reverse the horizontal axis on the alley side to keep the lettering readable.
    panel('gate', gatePoint, -2.5, 2.5, 8.25, 9.18, 0.43);
    panel('gate', gatePoint, 2.5, -2.5, 8.25, 9.18, -0.43);
    panel('cafe', gatePoint, -11.8, -5.95, 3.9, 5.65, -0.18);
  }
  if (features.has(`gml:${PACHINKO_HOST_ID}`)) {
    panel('marquee', pachinkoPoint, -4.65, 4.65, 5.1, 8.2, 1);
    panel('blade', pachinkoPoint, -1.6, 1.6, 10, 25, 0.9);
  }
  if (features.has(`gml:${ARCADE_HOST_ID}`)) {
    panel('game', arcadePoint, -8.8, 8.8, 38, 45, 0.6);
    panel('pixel', arcadePoint, -8.8, 8.8, 5.1, 8.4, 0.6);
    panel('gameFloors', arcadePoint, -9.1, -6.25, 11, 34, 0.6);
  }
  if (features.has(`gml:${ELECTRONICS_HOST_ID}`)) {
    panel('denki', electronicsPoint, -6.9, 6.9, 39, 45.8, 0.6);
    panel('camera', electronicsPoint, -6.9, 6.9, 4.8, 8.2, 0.6);
    panel('taxFree', electronicsPoint, 4.1, 6.85, 10, 34, 0.6);
  }
  if (features.has(`gml:${MAGNET_ID}`)) {
    panel('magnet', magnetPoint, -5.6, 5.6, 24.35, 26.9, 0.52);
    panel('magnet', magnetWestPoint, 32, 44, 7.4, 10.1, 0.55);
    panel('vinyl', magnetWestPoint, 6, 17.2, 15, 22.1, 0.55);
    panel('fashion', magnetWestPoint, 18, 29.2, 15, 22.1, 0.55);
    panel('live', magnetWestPoint, 36, 39.71, 10.8, 29.05, 0.55);
  }
  if (features.has(`gml:${EKIMAE_ID}`)) {
    panel('diner', ekimaePoint, -10.6, -3.6, 20, 27.5, 0.75);
    panel('contacts', ekimaePoint, -3.1, 5.9, 23.9, 27.5, 0.75);
    panel('tickets', ekimaePoint, -3.1, 5.9, 20, 23.5, 0.75);
    panel('karaoke', ekimaePoint, 6.4, 10.6, 7, 27.5, 0.75);
  }
  if (features.has(`gml:${SHIBUYA109_ID}`)) {
    panel('runway', southPoint, 32, 39, 9, 19, 0.65);
    panel('dogenzaka', southPoint, 3, 16, 5, 8, 0.65);
  }
  if (features.has(`gml:${CROSS_ID}`)) {
    panel('cross', cross.at, 4.5, 16, 12, 13.2, 0.53);
    panel('espresso', cross.at, 5, 13, 4.35, 5.4, 0.53);
  }
  // Keep the print continuous where a corner splits the panel into several quads.
  function wrap(front: typeof east, depth: number) {
    return (key: keyof typeof areas, l: number, r: number, b: number, t: number) => {
      front.spans(l, r, (a, end) =>
        panel(key, front.at, a, end, b, t, depth, (a - l) / (r - l), (end - l) / (r - l)),
      );
    };
  }
  if (features.has(`gml:${YODOBASHI_ID}`)) {
    for (const { front, art, l, r, b, t, d } of yodoSigns) wrap(front, d)(art, l, r, b, t);
  }
  if (features.has(`gml:${CENTRAL_WEST_ID}`)) {
    const print = wrap(west, 0.68);
    print('slots', 0.3, 8.42, 4.2, 7.1);
    print('izakaya', 0.3, 8.42, 9, 12);
    print('happyHour', 0.48, 4.22, 15, 31);
    print('skewers', 4.46, 8.28, 15, 31);
    print('slotSide', 11.3, 24.5, 4.2, 7.1);
    print('diner', 19, 25, 14, 19);
    panel('skewers', bladePoint, 0.52, 2.25, 9.5, 16.7, 0.17);
    panel('skewers', bladePoint, 2.25, 0.52, 9.5, 16.7, -0.17);
  }
  if (features.has(`gml:${CENTRAL_EAST_ID}`)) {
    const print = wrap(east, 0.78);
    print('donkiRoof', 17.22, 26.9, 35.2, 42.8);
    print('donkiShop', 17.28, 26.6, 5.05, 8.95);
    print('dutyFree', 5.45, 16.98, 5, 8.9);
    print('beauty', 26.85, 33.4, 5, 8.9);
    print('bargain', 2, 32.8, 3.3, 4.65);
  }
  if (features.has(`gml:${YUNIKA_ID}`)) {
    const print = wrap(yunika, 0.6);
    print('golf', 2, 11, 33, 41.7);
    print('outdoors', 15, 24, 33, 41.7);
    print('sports', 28, 37, 33, 41.7);
    for (const start of [1, 21]) {
      print('alpen', start, start + 17, 44, 48);
      print('vision', start + 3, start + 14, 29, 30.6);
    }
    print('ticker', 0.25, yunika.length - 0.25, 19, 20.5);
  }
  if (features.has(`gml:${GINZA_SIX_ID}`)) {
    panel('six', ginzaSixPoint, -16, 16, 7.7, 10.7, 1.35);
  }
  if (features.has(`gml:${MITSUKOSHI_ID}`)) {
    panel('mitsukoshi', MITSUKOSHI_FRONT, -10, 10, 4.7, 7.3, 0.9);
    panel('marumitsu', MITSUKOSHI_FRONT, -5, 1, 22, 28, 0.9);
  }
  if (features.has(`gml:${MATSUYA_ID}`)) {
    panel('matsuya', MATSUYA_FRONT, -13, 13, 5, 8, 0.9);
  }
  if (!positions.length) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();
  return geometry;
}

function shopAtlas() {
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas 2D is required for shop lettering');
  const ctx = context;
  // Draw in local pixel coordinates with a small bleed around each print.
  function paint(key: keyof typeof areas, ink: string) {
    const [x, y, w, h] = areas[key];
    ctx.setTransform(1, 0, 0, 1, x, y);
    ctx.fillStyle = ink;
    ctx.fillRect(-5, -5, w + 10, h + 10);
  }
  function label(text: string, x: number, y: number, size: number, width: number, ink: string) {
    ctx.font = `900 ${size}px "Hiragino Kaku Gothic ProN", "Yu Gothic", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = ink;
    ctx.fillText(text, x, y, width);
  }
  paint('radio', '#ffcb05');
  ctx.fillStyle = '#de9800';
  for (let x = 0; x < 760; x += 9) ctx.fillRect(x, 0, 2, 230);
  label('世界の', 84, 118, 48, 147, '#00439c');
  label('ラジオ会館', 386, 124, 111, 440, '#84300c');
  label('ラジオ会館', 386, 115, 111, 440, '#e00717');
  label('秋葉原', 681, 117, 48, 134, '#00439c');
  paint('shop', '#0e91be');
  label('AKIBA', 112, 54, 50, 192, 'white');
  label('ホビー', 112, 121, 59, 205, '#fff84a');
  label('SHOP  1F', 112, 186, 36, 202, 'white');

  // Fictional illustrated event poster and tenant ads.
  paint('poster', '#15103f');
  const sky = ctx.createLinearGradient(0, 0, 520, 450);
  sky.addColorStop(0, '#102b62');
  sky.addColorStop(0.54, '#7636ba');
  sky.addColorStop(1, '#ff4661');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 592, 496);
  ctx.fillStyle = '#ffcb62';
  ctx.beginPath();
  ctx.arc(360, 190, 149, 0, Math.PI * 2);
  ctx.fill();
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = '#ff6d69';
    ctx.fillRect(206, 188 + i * 18, 308, 2 + i);
  }
  for (let i = 0; i < 29; i++) {
    const y = 195 + ((i * 89) % 122);
    ctx.fillStyle = '#161544';
    ctx.fillRect(i * 21, y, 21, 494 - y);
    ctx.fillStyle = '#00dcef';
    ctx.fillRect(i * 21 + 4, y + 8, 8, 6);
  }
  label('電脳都市', 294, 329, 128, 554, '#ee1964');
  label('電脳都市', 290, 321, 128, 554, 'white');
  label('A K I B A   /   S Y N T H   F E S T', 296, 439, 29, 530, '#4ffbff');
  paint('music', '#133475');
  ctx.scale(areas.music[2] / 392, 1);
  label('中古レコード', 196, 82, 64, 366, 'white');
  label('VINYL   5F', 196, 170, 61, 348, '#ffe335');
  paint('cards', '#d71132');
  ctx.scale(areas.cards[2] / 392, 1);
  label('トレカ', 196, 86, 92, 355, '#ffee36');
  label('買取・販売  3F', 196, 187, 44, 356, 'white');
  paint('front', '#152b39');
  label('QFRONT', 300, 75, 119, 556, '#d4ecff');
  paint('books', '#161b22');
  label('SHIBUYA  TSUTAYA', 368, 46, 65, 695, '#fff4d7');
  paint('gate', '#dc0027');
  ctx.fillStyle = '#fffcf1';
  ctx.fillRect(5, 5, 300, 58);
  label('歌舞伎町一番街', 155, 35, 47, 284, '#e00023');

  // Original storefronts. The gate and all three panels fit into the free
  // corners of the existing atlas, with a gutter between neighboring prints.
  paint('cafe', '#24150f');
  label('珈琲館', 87, 32, 42, 164, '#fff0ba');
  label('K I S S A   /   2 F', 87, 70, 15, 158, '#ffb354');
  paint('marquee', '#b50021');
  ctx.fillStyle = '#5e0026';
  ctx.fillRect(0, 42, 310, 23);
  label('パチンコ  明 星', 155, 22, 37, 290, '#fff4af');
  label('★   PACHINKO    &    SLOT   ★', 155, 54, 17, 282, '#ffca49');
  paint('blade', '#ffcb35');
  ctx.fillStyle = '#c10028';
  ctx.fillRect(3, 3, 58, 242);
  for (const [i, letter] of [...'パチンコ'].entries()) {
    label(letter, 32, 32 + i * 50, 50, 53, '#fff3cc');
  }
  label('777', 32, 226, 27, 53, '#ffe031');
  paint('game', '#bb0026');
  label('GAME', 220, 77, 137, 393, '#591243');
  label('GAME', 214, 70, 137, 393, 'white');
  label('★   P I X E L   A R C A D E   ★', 216, 146, 25, 390, '#fff260');
  paint('pixel', '#271246');
  label('ピクセル横丁', 216, 44, 64, 372, 'white');
  for (const x of [7, 407]) {
    for (const [i, ink] of ['#ff2665', '#fff84c', '#35eff9'].entries()) {
      ctx.fillStyle = ink;
      ctx.fillRect(x, 9 + i * 24, 18, 18);
    }
  }
  paint('gameFloors', '#fcda26');
  for (const [i, letter] of [...'クレーンゲーム'].entries()) {
    const y = 24 + i * 42;
    if (letter === 'ー') {
      ctx.fillStyle = '#be0029';
      ctx.fillRect(27, y - 16, 6, 32);
    } else {
      label(letter, 30, y, 41, 49, '#be0029');
    }
  }
  paint('denki', '#ffdc18');
  ctx.fillStyle = '#003eac';
  ctx.fillRect(0, 136, 408, 66);
  label('万世電器', 204, 74, 110, 385, '#cf0716');
  label('M A N S E I   D E N K I', 204, 171, 31, 370, 'white');
  paint('camera', '#0045b9');
  label('パソコン・家電・カメラ', 204, 45, 53, 388, 'white');
  paint('taxFree', '#e82019');
  for (const [i, letter] of [...'免税店'].entries()) {
    label(letter, 30, 31 + i * 55, 51, 56, 'white');
  }
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 172, 60, 132);
  label('TAX', 30, 210, 34, 55, '#e82019');
  label('FREE', 30, 265, 34, 55, '#e82019');
  paint('magnet', '#15131a');
  label('M A G N E T', 184, 32, 55, 345, '#fffdfa');
  label('by  SHIBUYA109', 184, 68, 20, 260, '#fd4065');

  // Two adjacent west-wall posters share a record sleeve motif.
  paint('vinyl', '#ff563d');
  for (let i = 0; i < 13; i++) {
    ctx.fillStyle = i === 12 ? '#ffe86d' : i % 2 ? '#342639' : '#110f21';
    ctx.beginPath();
    ctx.arc(185, 89, 85 - i * 5, 0, Math.PI * 2);
    ctx.fill();
  }
  label('33⅓', 186, 89, 21, 43, '#281427');
  label('VINYL', 76, 62, 56, 141, 'white');
  label('MARKET', 76, 115, 42, 140, 'white');
  paint('fashion', '#1c1552');
  for (let i = 0; i < 26; i++) {
    ctx.fillStyle = i % 2 ? '#ae78fc' : '#e85fb5';
    ctx.fillRect(i * 11, 4, 7, 74 + 50 * Math.sin(i * 0.38));
  }
  label('TOKYO MODE', 140, 123, 43, 263, 'white');
  label('S H I B U Y A   /   0 1', 140, 161, 17, 238, '#bdfaff');
  paint('live', '#f52852');
  for (const [i, c] of [...'LIVE'].entries()) label(c, 36, 44 + 76 * i, 75, 66, 'white');
  label('7 F', 36, 334, 33, 63, '#fff56f');

  paint('diner', '#9c121d');
  label('炭火焼', 120, 39, 49, 202, '#ffeaa6');
  label('酒場', 120, 128, 111, 226, 'white');
  label('駅 前 店   6F', 120, 218, 35, 221, '#ffdd70');
  paint('contacts', '#eb3c15');
  label('コンタクト', 96, 29, 43, 181, 'white');
  label('駅前レンズ  5F', 96, 66, 24, 176, '#fff484');
  paint('tickets', '#075897');
  label('チケット', 120, 31, 49, 218, 'white');
  label('高 価 買 取  3F', 120, 76, 27, 216, '#ffe858');
  paint('karaoke', '#1445ae');
  label('24H', 36, 29, 34, 65, '#ffdd67');
  for (const [i, c] of [...'カラオケ'].entries()) label(c, 36, 86 + i * 66, 65, 66, 'white');
  label('2F', 36, 334, 37, 62, '#ffdd67');
  paint('runway', '#f8e2d2');
  ctx.fillStyle = '#ea1755';
  ctx.beginPath();
  ctx.arc(28, 27, 23, 0, Math.PI * 2);
  ctx.fill();
  for (let i = 0; i < 6; i++) {
    ctx.fillStyle = '#f8e2d2';
    ctx.fillRect(0, 30 + i * 4, 56, 1 + i * 0.4);
  }
  label('109', 28, 29, 22, 44, 'white');
  label('MODE', 28, 60, 17, 52, '#320a37');
  label('S H I B U Y A', 28, 72, 7, 50, '#bb1551');
  paint('dogenzaka', '#25162c');
  label('SHIBUYA', 182, 41, 73, 310, 'white');
  label('109', 411, 41, 78, 150, '#ff5992');
  paint('cross', '#101626');
  label('✕   C R O S S    S H I N J U K U', 258, 27, 41, 484, '#f6fbff');
  paint('espresso', '#241418');
  label('東 口 珈 琲    /    E S P R E S S O', 238, 27, 36, 450, '#ffdaa3');
  paint('alpen', '#101721');
  label('Alpen', 120, 54, 83, 220, '#69c5ff');
  label('TOKYO', 321, 55, 57, 181, '#effaff');
  paint('vision', '#11131a');
  label('YUNIKA VISION', 210, 32, 51, 398, 'white');
  paint('golf', '#196238');
  label('GOLF', 90, 80, 63, 160, 'white');
  label('5', 90, 137, 53, 86, '#b7ef46');
  paint('outdoors', '#122032');
  label('Alpen', 90, 65, 58, 164, 'white');
  label('Outdoors', 90, 112, 34, 164, '#e1f1ff');
  label('T O K Y O', 90, 148, 18, 134, '#ffebc0');
  paint('sports', '#243c50');
  label('SPORTS', 90, 59, 36, 156, '#ffc738');
  label('DEPO', 90, 111, 60, 166, '#ffd847');
  paint('ticker', '#06151c');
  ctx.scale(areas.ticker[2] / 1008, 1);
  label(
    'SHINJUKU     ◆     MUSIC   /   LIVE     ◆     新宿駅東口     ◆     YUNIKA VISION',
    504,
    24,
    33,
    983,
    '#75ecff',
  );
  paint('cinema', '#151820');
  label('◉', 18, 23, 32, 34, '#ff3829');
  label('TOHO CINEMAS', 122, 23, 30, 172, '#fffaf4');
  paint('gracery', '#141519');
  label('HOTEL GRACERY', 98, 23, 31, 187, '#fff6dc');
  paint('maruhan', '#201719');
  label('●', 18, 21, 31, 32, '#ff2920');
  label('MARUHAN', 89, 23, 25, 106, '#fff7ea');
  paint('cinemaTower', '#19202a');
  label('◉', 72, 26, 47, 60, '#ff4331');
  label('T O H O', 72, 60, 21, 112, 'white');
  label('CINEMAS', 72, 83, 21, 120, 'white');
  label('IMAX', 72, 120, 34, 132, '#4ac7ff');

  // A fictional film campaign shared by the banner and the plaza screen.
  for (const format of ['cinemaPoster', 'cinemaBanner'] as const) {
    paint(format, '#061525');
    const vertical = format === 'cinemaBanner';
    // Work in the proportions of the mounted print, including the tall fold.
    const w = vertical ? 64 : 240;
    ctx.scale(144 / w, areas[format][3] / 220);
    const horizon = ctx.createLinearGradient(0, 0, 0, 190);
    horizon.addColorStop(0, '#071425');
    horizon.addColorStop(0.6, '#057589');
    horizon.addColorStop(1, '#fd5033');
    ctx.fillStyle = horizon;
    ctx.fillRect(0, 0, w, 190);
    ctx.fillStyle = '#ffe2b0';
    ctx.beginPath();
    ctx.arc(w * 0.62, vertical ? 130 : 110, vertical ? 22 : 54, 0, Math.PI * 2);
    ctx.fill();
    for (let x = 0; x < w; x += 4) {
      const h = 14 + ((x * 37) % 41);
      ctx.fillStyle = '#0a1425';
      ctx.fillRect(x, 180 - h, 4, h + 10);
      ctx.fillStyle = '#fc905a';
      ctx.fillRect(x + 1, 185 - h, 1, 3);
    }
    if (vertical) {
      [...'東京残響'].forEach((c, i) => {
        label(c, 24, 18 + i * 25, 24, 26, 'white');
      });
      label('ROADSHOW', 32, 205, 10, 61, '#ff8368');
    } else {
      label('東京残響', 120, 36, 45, 208, 'white');
      label('T O K Y O    E C H O', 120, 205, 17, 206, '#ff8368');
    }
  }
  paint('donkiRoof', '#1a1518');
  label('★', 152, 43, 70, 104, '#ffd630');
  label('驚安の殿堂', 152, 104, 47, 276, 'white');
  label('ドン・キホーテ', 152, 171, 67, 292, '#ffdb1c');
  paint('donkiShop', '#bb1317');
  label('驚安の殿堂', 152, 18, 24, 200, 'white');
  label('ドン・キホーテ', 152, 57, 55, 295, '#ffef32');
  paint('dutyFree', '#f9f5db');
  label('免 税', 122, 32, 51, 201, '#c2231c');
  label('TAX FREE', 122, 74, 36, 217, '#1e3468');
  paint('beauty', '#df2863');
  label('コスメ', 122, 33, 52, 221, 'white');
  label('化粧品・日用品', 122, 75, 26, 219, '#ffed9e');
  paint('bargain', '#d50a13');
  label(
    '★  24時間営業    ◆    食品・お酒・おみやげ    ◆    OPEN 24 HOURS    ◆    歌舞伎町店  ★',
    504,
    22,
    34,
    984,
    '#fff6a4',
  );
  paint('slots', '#ffefc2');
  label('スロット', 122, 38, 62, 230, '#ca0727');
  label('★  7 7 7  ★', 122, 78, 25, 191, '#481457');
  paint('slotSide', '#890733');
  label('SLOT    ★    777', 252, 51, 78, 461, '#fff49c');
  paint('izakaya', '#ffd03b');
  label('大衆酒場', 122, 33, 51, 223, '#b70820');
  label('炭火焼き    6F', 122, 74, 28, 213, '#4a1922');
  paint('happyHour', '#bc0a23');
  label('生', 38, 40, 65, 68, '#ffe573');
  label('390', 38, 94, 43, 71, 'white');
  label('円', 38, 138, 40, 55, 'white');
  ctx.fillStyle = '#fff6da';
  ctx.fillRect(3, 166, 70, 149);
  for (const [i, c] of [...'毎日営業'].entries()) label(c, 38, 185 + i * 36, 34, 60, '#b7101d');
  paint('skewers', '#fff5df');
  for (const [i, c] of [...'串焼酒場'].entries()) label(c, 38, 35 + i * 63, 59, 67, '#b40920');
  ctx.fillStyle = '#2e1221';
  ctx.fillRect(0, 256, 76, 62);
  label('6F', 38, 289, 47, 71, '#ffe190');
  paint('crossfield', '#e1ebee');
  label('AKIHABARA  CROSSFIELD', 262, 38, 50, 500, '#163b68');
  paint('udx', '#e1ebee');
  label('AKIHABARA', 145, 39, 47, 267, '#324868');
  label('UDX', 372, 38, 68, 155, '#162e54');
  ctx.fillStyle = '#159ca9';
  ctx.fillRect(289, 10, 5, 52);
  paint('six', '#171717');
  ctx.font = '36px Georgia, serif';
  ctx.fillStyle = '#fff1d5';
  ctx.fillText('G I N Z A   S I X', 158, 30, 294);
  paint('mitsukoshi', '#302421');
  ctx.font = 'bold 34px Georgia, serif';
  ctx.fillStyle = '#ffeacd';
  ctx.fillText('MITSUKOSHI', 142, 30, 268);
  paint('marumitsu', '#f2e8d7');
  ctx.beginPath();
  ctx.arc(28, 28, 24, 0, 2 * Math.PI);
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#ab1323';
  ctx.stroke();
  label('三', 28, 29, 35, 36, '#ab1323');
  paint('matsuya', '#faf9fa');
  label('MATSUYA  GINZA', 152, 29, 37, 284, '#242328');
  paintYodo(ctx, paint, label);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

export function createShopSignMaterial(uniforms: SharedUniforms) {
  return new THREE.ShaderMaterial({
    uniforms: { ...uniforms, uPrint: { value: shopAtlas() } },
    vertexShader: /* glsl */ `
    varying vec2 vUv;
    varying vec3 vWorld;
    void main(){
      vUv=uv;
      vec4 world=modelMatrix*vec4(position,1.0);
      vWorld=world.xyz;
      gl_Position=projectionMatrix*(viewMatrix*world);
    }
  `,
    fragmentShader: /* glsl */ `
    ${ATMOSPHERE_GLSL}
    uniform sampler2D uPrint;
    varying vec2 vUv;
    varying vec3 vWorld;
    void main(){
      float dist=distance(cameraPosition,vWorld);
      vec3 ink=texture2D(uPrint,vUv).rgb;
      vec3 lit=ink*mix(uAmbient+0.22,vec3(0.58)*lightFog(dist),uLights);
      gl_FragColor=vec4(mix(lit,hazeColor(vWorld),surfaceFog(dist)),1.0);
    }
  `,
  });
}
