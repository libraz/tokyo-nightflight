// Signs are drawn at atlas creation. Give each trade its own lettering and silhouette.
function paintFascia(ctx: CanvasRenderingContext2D, style: number) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, 400, 200);
  ctx.clip();
  const rect = (ink: string, x = 0, y = 0, width = 400, height = 200) => {
    ctx.fillStyle = ink;
    ctx.fillRect(x, y, width, height);
  };
  const disc = (ink: string, x: number, y: number, r: number) => {
    ctx.fillStyle = ink;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  };
  const label = (
    text: string,
    ink: string,
    size: number,
    x: number,
    y: number,
    width: number,
    font = 'sans-serif',
  ) => {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 ${size}px ${font}`;
    ctx.fillStyle = ink;
    ctx.fillText(text, x, y, width);
  };
  switch (style) {
    case 4:
      rect('#cf071d');
      for (let i = 0; i < 20; i++) {
        ctx.save();
        ctx.translate(200, 100);
        ctx.rotate((i * Math.PI) / 10);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(270, -20);
        ctx.lineTo(270, 20);
        ctx.fillStyle = '#ff4a16';
        ctx.fill();
        ctx.restore();
      }
      for (let x = 10; x < 400; x += 20) {
        disc('#ffeb6e', x, 11, 5);
        disc('#fff8bf', x, 189, 5);
      }
      label('パチンコ', '#64102a', 97, 203, 87, 376);
      label('パチンコ', '#fff9bb', 97, 200, 80, 376);
      rect('#570426', 36, 135, 328, 39);
      label('★  SLOT   7 7 7  ★', '#ffd529', 35, 200, 157, 305);
      break;
    case 5:
      rect('#670880');
      disc('#eb168a', 65, 63, 76);
      disc('#b632cd', 350, 124, 85);
      label('カラオケ', '#fff', 94, 200, 86, 370);
      label('朝まで営業中', '#fcf344', 32, 200, 161, 350);
      break;
    case 6:
      rect('#0d1229');
      ctx.shadowColor = '#33ffcc';
      ctx.shadowBlur = 12;
      label('BAR LUNA', '#76ffea', 70, 200, 80, 360, 'serif');
      label('◆   COCKTAILS   ◆', '#ff86ac', 25, 200, 150, 344);
      break;
    case 7:
      rect('#ffdeb1');
      rect('#981d0b', 0, 0, 95);
      label('炭', '#ffeed2', 71, 48, 60, 78, 'serif');
      label('火', '#ffeed2', 71, 48, 141, 78, 'serif');
      label('居酒屋', '#351523', 86, 247, 85, 277, 'serif');
      label('串焼き・地酒', '#a81815', 32, 247, 155, 258, 'serif');
      break;
    case 8:
      rect('#ffe116');
      rect('#0041c6', 0, 133);
      label('アキバ電器', '#ce0722', 84, 200, 77, 382);
      label('パソコン・家電・カメラ', '#fff', 38, 200, 168, 380);
      break;
    case 9:
      rect('#19105a');
      for (let i = 0; i < 14; i++) {
        const y = (i % 2) * 13;
        rect('#00defa', i * 30, y, 29, 13);
        rect('#f72992', i * 30, 187 - y, 29, 13);
      }
      label('GAME', '#f52893', 105, 205, 97, 365, 'monospace');
      label('GAME', '#f4ffff', 105, 200, 90, 365, 'monospace');
      label('▶  PRESS START', '#54ffbd', 25, 200, 149, 310, 'monospace');
      break;
    case 10:
      rect('#009cc4');
      disc('#ff81a2', 330, 118, 100);
      label('★ ホビー', '#fff', 80, 200, 82, 370);
      label('プラモデル・フィギュア', '#fff7ad', 33, 200, 155, 362);
      break;
    case 11:
      rect('#fc527f');
      ctx.rotate(-0.09);
      rect('#190e22', -20, 66, 440, 103);
      label('MODE', '#fef7de', 99, 190, 121, 364, 'serif');
      label('S H I B U Y A', '#1d0c19', 24, 181, 190, 305);
      break;
    case 12:
      rect('#ff541b');
      disc('#130d30', 83, 100, 79);
      disc('#ce1958', 83, 100, 30);
      disc('#fff9ca', 83, 100, 7);
      label('MUSIC', '#fff8d9', 72, 278, 80, 220);
      label('RECORDS', '#231032', 38, 277, 144, 217);
      break;
    case 13:
      rect('#0d2f68');
      for (let x = 0; x < 400; x += 52) rect('#147abb', x, 0, 20);
      label('渋谷', '#fff', 115, 200, 85, 370);
      label('N I G H T   C L U B', '#5bffdb', 31, 200, 164, 354);
      break;
  }
  ctx.restore();
}

// Each cell keeps a second, separately lettered panel for projecting signs.
const blades = [
  ['スロット', '#db0018', '#fff493'],
  ['カラオケ', '#8c0683', '#fff'],
  ['ＢＡＲ', '#081530', '#42ffda'],
  ['焼き鳥', '#ffbf69', '#55090e'],
  ['電器館', '#1053d9', '#ffed2b'],
  ['ゲーム', '#e8196c', '#fff'],
  ['模型', '#03b0ce', '#fff'],
  ['古着', '#241632', '#ff92c8'],
  ['ライブ', '#e44710', '#ffefbb'],
  ['クラブ', '#071044', '#54ffde'],
];

export function drawNeonSign(ctx: CanvasRenderingContext2D, style: number) {
  paintFascia(ctx, style);
  const [text, background, ink] = blades[style - 4];
  ctx.fillStyle = background;
  ctx.fillRect(416, 0, 72, 200);
  ctx.strokeStyle = ink;
  ctx.lineWidth = 3;
  ctx.strokeRect(420, 4, 64, 192);
  ctx.fillStyle = ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const step = 176 / text.length;
  ctx.font = `900 ${Math.min(54, step)}px sans-serif`;
  for (let i = 0; i < text.length; i++) {
    ctx.save();
    ctx.translate(452, 12 + step * (i + 0.5));
    if (text[i] === 'ー') ctx.rotate(Math.PI / 2);
    ctx.fillText(text[i], 0, 0, 56);
    ctx.restore();
  }
}
