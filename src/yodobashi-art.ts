export const yodoAreas = {
  yodoName: [8, 2616, 624, 96],
  yodoEntry: [648, 2616, 366, 61],
  yodoPhones: [8, 2728, 209, 522],
  yodoCamera: [233, 2728, 209, 522],
  yodoTablet: [458, 2728, 209, 522],
  yodoDirectory: [683, 2728, 333, 438],
  yodoNikon: [8, 3266, 246, 82],
  yodoCanon: [270, 3266, 246, 82],
  yodoRegza: [8, 3364, 246, 82],
  yodoBuffalo: [270, 3364, 246, 82],
  yodoAudio: [532, 3266, 136, 340],
  yodoWatch: [684, 3266, 136, 340],
  yodoMemory: [8, 3462, 246, 82],
  yodoTV: [270, 3462, 246, 82],
} as const;

type YodoPaint = (key: keyof typeof yodoAreas, ink: string) => void;
type YodoLabel = (
  text: string,
  x: number,
  y: number,
  size: number,
  width: number,
  ink: string,
) => void;

function roundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function fillGradient(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  top: string,
  bottom: string,
) {
  const gradient = ctx.createLinearGradient(x, y, x, y + height);
  gradient.addColorStop(0, top);
  gradient.addColorStop(1, bottom);
  ctx.fillStyle = gradient;
  ctx.fillRect(x, y, width, height);
}

export function paintYodo(ctx: CanvasRenderingContext2D, background: YodoPaint, label: YodoLabel) {
  // Clip oversized graphics to their own print, including the bleed.
  ctx.save();
  function paint(key: keyof typeof yodoAreas, ink: string, scale = 1) {
    ctx.restore();
    ctx.save();
    background(key, ink);
    const [, , w, h] = yodoAreas[key];
    ctx.beginPath();
    ctx.rect(-5, -5, w + 10, h + 10);
    ctx.clip();
    ctx.scale(scale, scale);
  }
  paint('yodoName', '#d9d8d8');
  const [, , nameW, nameH] = yodoAreas.yodoName;
  for (let x = 8; x < nameW; x += 7) {
    ctx.fillStyle = x % 21 === 8 ? '#f8e9ee' : x % 14 === 8 ? '#cccacc' : '#e8dfe3';
    ctx.fillRect(x, 4, 1 + (x % 4), nameH - 8);
  }
  ctx.fillStyle = 'rgba(255,255,255,0.62)';
  ctx.fillRect(0, 4, nameW, 6);
  ctx.fillStyle = '#9b1740';
  ctx.fillRect(0, nameH - 8, nameW, 8);
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'italic 900 69px Arial, "Hiragino Kaku Gothic ProN", sans-serif';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 5;
  ctx.strokeStyle = '#fff';
  ctx.strokeText('Yodobashi-Akiba', nameW / 2, 48, nameW - 36);
  ctx.fillStyle = '#171519';
  ctx.fillText('Yodobashi-Akiba', nameW / 2, 48, nameW - 36);
  ctx.restore();

  paint('yodoEntry', '#bf1022');
  ctx.fillStyle = '#fff7ee';
  ctx.fillRect(3, 3, 360, 55);
  ctx.fillStyle = '#ce1029';
  ctx.fillRect(7, 7, 352, 47);
  label('ヨドバシAkiba', 183, 30, 31, 340, '#fffdf7');

  paint('yodoPhones', '#102f82');
  fillGradient(ctx, 0, 0, 209, 522, '#0e83bb', '#10123f');
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  for (let i = 0; i < 8; i++) {
    ctx.beginPath();
    ctx.arc(22 + ((i * 73) % 180), 118 + ((i * 89) % 365), 9 + (i % 4) * 5, 0, Math.PI * 2);
    ctx.fill();
  }
  label('スマートフォン', 104, 42, 28, 195, '#ffffff');
  label('NEW 5G  /  CAMERA', 104, 79, 14, 192, '#baf7ff');
  roundedRect(ctx, 44, 119, 121, 287, 22);
  ctx.fillStyle = '#11131b';
  ctx.fill();
  roundedRect(ctx, 50, 128, 109, 269, 17);
  fillGradient(ctx, 50, 128, 109, 269, '#f875c6', '#36b8ee');
  ctx.save();
  roundedRect(ctx, 50, 128, 109, 269, 17);
  ctx.clip();
  const orb = ctx.createLinearGradient(55, 170, 143, 313);
  orb.addColorStop(0, '#ffdc65');
  orb.addColorStop(0.5, '#ff6da5');
  orb.addColorStop(1, '#6846cf');
  ctx.fillStyle = orb;
  ctx.beginPath();
  ctx.arc(107, 264, 68, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.62)';
  ctx.fillRect(61, 341, 87, 4);
  ctx.fillRect(61, 354, 58, 4);
  ctx.restore();
  roundedRect(ctx, 90, 132, 27, 4, 2);
  ctx.fillStyle = '#171922';
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(105, 419, 5, 0, Math.PI * 2);
  ctx.fill();
  label('AI  PORTRAIT', 104, 446, 16, 184, '#f8fcff');
  label('暮らしを変える一台', 104, 475, 13, 190, '#baf7ff');
  ctx.fillStyle = '#a5f3ff';
  ctx.fillRect(16, 493, 177, 3);

  paint('yodoCamera', '#411766');
  fillGradient(ctx, 0, 0, 209, 522, '#ffb33e', '#74205f');
  ctx.fillStyle = 'rgba(255,250,223,0.24)';
  ctx.beginPath();
  ctx.arc(166, 180, 119, 0, Math.PI * 2);
  ctx.fill();
  label('一眼カメラ', 104, 42, 33, 194, '#ffffff');
  label('FULL FRAME  /  4K', 104, 80, 14, 191, '#fff4bf');
  // A compact mirrorless body with a glass lens and a second lens callout.
  roundedRect(ctx, 27, 226, 155, 126, 17);
  fillGradient(ctx, 27, 226, 155, 126, '#333947', '#11141d');
  ctx.fillStyle = '#20242e';
  ctx.fillRect(53, 210, 70, 27);
  ctx.fillStyle = '#c6ccd2';
  ctx.fillRect(44, 237, 17, 4);
  ctx.fillStyle = '#f6ac4b';
  ctx.fillRect(144, 244, 20, 7);
  ctx.fillStyle = '#131722';
  ctx.beginPath();
  ctx.arc(108, 291, 53, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#596879';
  ctx.beginPath();
  ctx.arc(108, 291, 43, 0, Math.PI * 2);
  ctx.fill();
  const glass = ctx.createRadialGradient(96, 275, 4, 108, 291, 41);
  glass.addColorStop(0, '#d2faff');
  glass.addColorStop(0.27, '#4898c4');
  glass.addColorStop(0.62, '#142850');
  glass.addColorStop(1, '#050b19');
  ctx.fillStyle = glass;
  ctx.beginPath();
  ctx.arc(108, 291, 35, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.72)';
  ctx.beginPath();
  ctx.ellipse(94, 276, 8, 4, -0.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#f8e3a9';
  ctx.beginPath();
  ctx.arc(41, 253, 4, 0, Math.PI * 2);
  ctx.fill();
  label('PHOTO  /  VIDEO', 104, 391, 17, 193, '#fff8df');
  label('レンズ交換式  ●  高画質', 104, 425, 14, 193, '#ffe8ac');
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  ctx.fillRect(18, 459, 173, 2);
  label('撮る楽しさを、もっと。', 104, 483, 14, 190, '#fff');

  paint('yodoTablet', '#254b42');
  fillGradient(ctx, 0, 0, 209, 522, '#52aa81', '#132943');
  ctx.fillStyle = 'rgba(250,255,220,0.2)';
  for (let i = 0; i < 6; i++) {
    ctx.fillRect(14 + i * 38, 132 + (i % 2) * 22, 2, 260);
  }
  label('タブレット', 104, 42, 34, 194, '#ffffff');
  label('動画  /  学び  /  遊び', 104, 81, 14, 194, '#dcffcf');
  ctx.save();
  ctx.translate(104, 278);
  ctx.rotate(-0.08);
  roundedRect(ctx, -78, -119, 156, 238, 15);
  ctx.fillStyle = '#111822';
  ctx.fill();
  roundedRect(ctx, -70, -108, 140, 216, 9);
  fillGradient(ctx, -70, -108, 140, 216, '#76f1db', '#5e69ce');
  ctx.fillStyle = '#fff1a2';
  ctx.beginPath();
  ctx.arc(0, -12, 47, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ff8e78';
  ctx.beginPath();
  ctx.arc(14, -20, 34, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#193a5c';
  for (let i = 0; i < 4; i++) {
    roundedRect(ctx, -55 + (i % 2) * 59, 40 + Math.floor(i / 2) * 28, 45, 18, 5);
    ctx.fill();
  }
  ctx.restore();
  label('好きなことを、大きく。', 104, 427, 14, 194, '#ffffff');
  ctx.fillStyle = '#b6f4ce';
  ctx.fillRect(18, 455, 173, 2);
  label('DISPLAY  /  11 INCH', 104, 482, 14, 193, '#dfffe8');

  paint('yodoAudio', '#f4f5fd');
  label('SOUND', 68, 32, 29, 120, '#222642');
  label('WIRELESS AUDIO', 68, 56, 12, 110, '#626578');
  ctx.lineWidth = 13;
  ctx.strokeStyle = '#212646';
  ctx.beginPath();
  ctx.arc(68, 159, 50, Math.PI, 2 * Math.PI);
  ctx.stroke();
  for (const x of [9, 91]) {
    roundedRect(ctx, x, 150, 36, 82, 16);
    ctx.fillStyle = '#484c68';
    ctx.fill();
    ctx.fillStyle = '#d7c3ad';
    ctx.fillRect(x + 15, 157, 4, 65);
  }
  label('静寂を、まとう。', 68, 269, 16, 117, '#31324b');
  label('NOISE CANCELLING', 68, 306, 10, 120, '#555678');

  paint('yodoWatch', '#fff9ef');
  label('WATCH', 68, 34, 30, 116, '#1e1e28');
  label('SPORTS SERIES', 68, 58, 13, 114, '#eb4e23');
  ctx.save();
  ctx.translate(68, 169);
  ctx.rotate(0.34);
  roundedRect(ctx, -26, -95, 52, 190, 14);
  ctx.fillStyle = '#ff7135';
  ctx.fill();
  roundedRect(ctx, -45, -51, 90, 102, 22);
  ctx.fillStyle = '#262631';
  ctx.fill();
  for (const [i, ink] of ['#ff427b', '#b4f845', '#24dcec'].entries()) {
    ctx.beginPath();
    ctx.arc(0, 0, 34 - 9 * i, -Math.PI / 2, Math.PI * (1.37 - i * 0.28));
    ctx.strokeStyle = ink;
    ctx.lineWidth = 7;
    ctx.stroke();
  }
  ctx.restore();
  label('毎日の歩数を記録', 68, 287, 14, 115, '#212235');
  label('GPS   +   FITNESS', 68, 312, 11, 115, '#bc4921');

  paint('yodoDirectory', '#161827');
  const shops = [
    'カフェ',
    'BOOKS',
    '音楽',
    '寿司',
    'SPORTS',
    '焼肉',
    '眼鏡',
    'DINING',
    '旅行',
    '麺',
    'GOLF',
    '雑貨',
    '薬',
    'GAME',
    '書店',
    '天ぷら',
    '靴',
    'TOYS',
    '写真',
    '珈琲',
    '時計',
  ];
  shops.forEach((shop, i) => {
    const x = 12 + (i % 3) * 105,
      y = 12 + Math.floor(i / 3) * 52;
    const ink = ['#bf242a', '#17263c', '#33498d', '#0f684e', '#bd3723'][i % 5];
    ctx.fillStyle = i % 3 === Math.floor(i / 3) % 3 ? ink : '#fdfbef';
    ctx.fillRect(x, y, 96, 43);
    label(
      shop,
      x + 48,
      y + 22,
      shop.length <= 3 ? 27 : 21,
      86,
      ctx.fillStyle === ink ? '#fff' : ink,
    );
  });
  label('ヨドバシカメラ', 166, 392, 26, 294, '#ff4845');
  label('マルチメディア Akiba', 166, 418, 19, 290, '#f4f4ff');

  paint('yodoMemory', '#c6242e', 0.5);
  label('SanDisk', 246, 81, 102, 405, '#fff');
  paint('yodoTV', '#105498', 0.5);
  fillGradient(ctx, 0, 0, 492, 164, '#2398cb', '#0d245d');
  label('AQUOS', 246, 82, 94, 430, '#fff');

  paint('yodoNikon', '#f6d52f', 0.5);
  fillGradient(ctx, 0, 0, 492, 164, '#ffeb6e', '#ffc928');
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  for (let i = 0; i < 14; i++) {
    ctx.beginPath();
    ctx.moveTo(i * 39 - 30, 0);
    ctx.lineTo(i * 39 + 15, 0);
    ctx.lineTo(i * 39 - 90, 164);
    ctx.lineTo(i * 39 - 135, 164);
    ctx.closePath();
    ctx.fill();
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 italic 96px Arial, sans-serif';
  ctx.fillStyle = '#17191d';
  ctx.fillText('Nikon', 246, 77, 425);
  label('OPTICAL TECHNOLOGY', 246, 137, 17, 420, '#38361e');

  paint('yodoCanon', '#f5f5f2', 0.5);
  ctx.fillStyle = '#eeeeeb';
  ctx.fillRect(0, 0, 492, 164);
  ctx.fillStyle = '#c90023';
  ctx.beginPath();
  ctx.arc(84, 82, 50, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.arc(84, 82, 40, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#c90023';
  ctx.beginPath();
  ctx.moveTo(86, 43);
  ctx.quadraticCurveTo(120, 44, 119, 70);
  ctx.quadraticCurveTo(117, 84, 91, 85);
  ctx.lineTo(70, 100);
  ctx.lineTo(75, 77);
  ctx.quadraticCurveTo(55, 73, 60, 58);
  ctx.quadraticCurveTo(64, 44, 86, 43);
  ctx.fill();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = 'italic 900 85px Arial, sans-serif';
  ctx.fillStyle = '#bd0d27';
  ctx.fillText('Canon', 158, 76, 316);
  label('IMAGE  /  OPTICS', 326, 134, 16, 292, '#4d4042');

  paint('yodoRegza', '#141820', 0.5);
  fillGradient(ctx, 0, 0, 492, 164, '#282c36', '#080a10');
  ctx.fillStyle = '#db1428';
  ctx.fillRect(0, 0, 10, 164);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '800 83px Arial, sans-serif';
  ctx.fillStyle = '#f2f4f8';
  ctx.fillText('REGZA', 246, 72, 426);
  ctx.fillStyle = '#df2635';
  ctx.fillRect(132, 123, 228, 4);
  label('HIGH DEFINITION DISPLAY', 246, 143, 14, 420, '#bcc5d3');

  paint('yodoBuffalo', '#f1f2ef', 0.5);
  ctx.fillStyle = '#df3025';
  ctx.beginPath();
  ctx.arc(78, 82, 48, 0, Math.PI * 2);
  ctx.fill();
  // A simple, original bison silhouette keeps the familiar red network mark.
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.moveTo(39, 86);
  ctx.lineTo(48, 69);
  ctx.lineTo(66, 67);
  ctx.lineTo(75, 56);
  ctx.lineTo(96, 59);
  ctx.lineTo(108, 51);
  ctx.lineTo(114, 58);
  ctx.lineTo(104, 74);
  ctx.lineTo(109, 85);
  ctx.lineTo(98, 94);
  ctx.lineTo(91, 112);
  ctx.lineTo(80, 113);
  ctx.lineTo(78, 94);
  ctx.lineTo(65, 97);
  ctx.lineTo(61, 112);
  ctx.lineTo(50, 112);
  ctx.lineTo(52, 94);
  ctx.closePath();
  ctx.fill();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = '800 58px Arial, sans-serif';
  ctx.fillStyle = '#25272a';
  ctx.fillText('BUFFALO', 150, 73, 320);
  label('NETWORK  /  STORAGE', 320, 129, 16, 300, '#56585b');
  ctx.restore();
}
