/**
 * 分享卡绘制
 * ------------------------------------------------------------
 * 尺寸约 620 x 1004（竖版 1:1.62），适合朋友圈/抖音分享。
 * 结构：品牌抬头 → 姓名与年份 → 总评印章 → 五域条形 → 关键词 → 底部二维码位
 */
const { drawCompass, normalizeGods } = require('./compass.js');

const C = {
  ink: '#14120F',
  ink2: '#1C1915',
  paper: '#F2EBDC',
  paperDim: '#C9BFA9',
  muted: '#8C8272',
  gold: '#C8A063',
  gold2: '#E2CB98',
  goldDeep: '#8A6B33',
  jade: '#8FA98F',
  clay: '#B4795E'
};

function rr(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.arc(x + w - radius, y + radius, radius, -Math.PI / 2, 0);
  ctx.lineTo(x + w, y + h - radius);
  ctx.arc(x + w - radius, y + h - radius, radius, 0, Math.PI / 2);
  ctx.lineTo(x + radius, y + h);
  ctx.arc(x + radius, y + h - radius, radius, Math.PI / 2, Math.PI);
  ctx.lineTo(x, y + radius);
  ctx.arc(x + radius, y + radius, radius, Math.PI, Math.PI * 1.5);
  ctx.closePath();
}

function font(px, serif) {
  return `${px}px ${serif ? '"Songti SC","Source Han Serif SC","Noto Serif SC",serif' : '-apple-system,"PingFang SC","Microsoft YaHei",sans-serif'}`;
}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} W 逻辑宽
 * @param {number} H 逻辑高
 * @param {Object} reading 分析结果
 * @param {Object} view 页面视图数据
 */
function draw(ctx, W, H, reading, view) {
  const pad = W * 0.072;

  /* ---------- 背景 ---------- */
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#1E1A14');
  bg.addColorStop(0.55, '#16130F');
  bg.addColorStop(1, '#12100D');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // 宣纸纹理感：细腻噪点用极淡圆点模拟
  ctx.save();
  ctx.globalAlpha = 0.05;
  for (let i = 0; i < 220; i++) {
    const x = pseudo(i * 7.3) * W;
    const y = pseudo(i * 13.7) * H;
    const r = pseudo(i * 3.1) * 1.6 + 0.3;
    ctx.fillStyle = i % 3 === 0 ? C.gold2 : C.paper;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // 顶部光晕
  const glow = ctx.createRadialGradient(W / 2, H * 0.16, 0, W / 2, H * 0.16, W * 0.72);
  glow.addColorStop(0, 'rgba(200,160,99,0.16)');
  glow.addColorStop(1, 'rgba(200,160,99,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H * 0.5);

  // 内边框
  ctx.strokeStyle = 'rgba(200,160,99,0.26)';
  ctx.lineWidth = 1;
  rr(ctx, pad * 0.45, pad * 0.45, W - pad * 0.9, H - pad * 0.9, 14);
  ctx.stroke();

  let y = pad * 1.5;

  /* ---------- 抬头 ---------- */
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = C.muted;
  ctx.font = font(W * 0.030, false);
  ctx.fillText('运 程 解 析 · 流 年', W / 2, y);
  y += W * 0.055;

  /* ---------- 小罗盘 ---------- */
  const compassSize = W * 0.36;
  const compassCtx = ctx;
  compassCtx.save();
  compassCtx.translate(W / 2 - compassSize / 2, y - compassSize * 0.12);
  const gods = normalizeGods([reading.year.ganGod, reading.year.zhiGod]);
  drawCompass(compassCtx, {
    size: compassSize,
    rotation: 0.22,
    tenGods: gods,
    glow: 0.55,
    pulse: 0.4,
    progress: 1,
    highlightIndex: -1
  });
  compassCtx.restore();
  y += compassSize * 0.94;

  /* ---------- 姓名与年份 ---------- */
  const name = (view && view.name) || reading.user.name || '有缘人';
  ctx.fillStyle = C.paper;
  ctx.font = font(W * 0.088, true);
  ctx.fillText(name.length > 6 ? name.slice(0, 6) : name, W / 2, y);
  y += W * 0.058;

  ctx.fillStyle = C.gold;
  ctx.font = font(W * 0.033, false);
  ctx.fillText('2027 · 丁未年 · ' + (view.genderText || reading.user.genderText), W / 2, y);
  y += W * 0.040;

  ctx.fillStyle = C.muted;
  ctx.font = font(W * 0.026, false);
  ctx.fillText(`${view.shengxiao || reading.user.shengXiao}年 · ${view.constellation || reading.user.constellation}`, W / 2, y);
  y += W * 0.062;

  /* ---------- 总评 ---------- */
  const scoreH = W * 0.19;
  ctx.save();
  rr(ctx, pad, y, W - pad * 2, scoreH, 10);
  const sg = ctx.createLinearGradient(pad, y, W - pad, y + scoreH);
  sg.addColorStop(0, 'rgba(200,160,99,0.16)');
  sg.addColorStop(1, 'rgba(200,160,99,0.04)');
  ctx.fillStyle = sg;
  ctx.fill();
  ctx.strokeStyle = 'rgba(200,160,99,0.32)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();

  ctx.textAlign = 'left';
  ctx.fillStyle = C.gold2;
  ctx.font = font(scoreH * 0.42, true);
  ctx.fillText(view.level || reading.level, pad + W * 0.045, y + scoreH * 0.62);

  ctx.fillStyle = C.muted;
  ctx.font = font(W * 0.022, false);
  ctx.fillText('流 年 总 评', pad + W * 0.045, y + scoreH * 0.84);

  ctx.textAlign = 'right';
  ctx.fillStyle = C.paper;
  ctx.font = font(scoreH * 0.52, true);
  ctx.fillText(String(view.score || reading.score), W - pad - W * 0.045, y + scoreH * 0.63);
  ctx.fillStyle = C.muted;
  ctx.font = font(W * 0.021, false);
  ctx.fillText(reading.year.comboText, W - pad - W * 0.045, y + scoreH * 0.84);

  y += scoreH + W * 0.055;

  /* ---------- 五域条 ---------- */
  const fields = reading.fields;
  const rowH = W * 0.062;
  const labelW = W * 0.105;
  const scoreW = W * 0.072;
  const barX = pad + labelW;
  const barW = W - pad * 2 - labelW - scoreW - 8;

  ctx.textAlign = 'left';
  fields.forEach((f, i) => {
    const ry = y + i * rowH;

    ctx.fillStyle = C.paperDim;
    ctx.font = font(W * 0.028, false);
    ctx.textBaseline = 'middle';
    ctx.fillText(f.name, pad, ry + rowH * 0.42);

    // 轨道
    const barY = ry + rowH * 0.42 - 3;
    ctx.fillStyle = 'rgba(200,160,99,0.10)';
    rr(ctx, barX, barY, barW, 6, 3);
    ctx.fill();

    // 填充
    const w = Math.max(6, barW * (f.score / 100));
    const color = f.tone === '上升' ? C.gold2 : (f.tone === '调整' ? C.clay : C.paperDim);
    ctx.fillStyle = color;
    rr(ctx, barX, barY, w, 6, 3);
    ctx.fill();

    ctx.textAlign = 'right';
    ctx.fillStyle = C.gold2;
    ctx.font = font(W * 0.030, true);
    ctx.fillText(String(f.score), W - pad, ry + rowH * 0.42);
    ctx.textAlign = 'left';
  });

  y += fields.length * rowH + W * 0.030;

  // 分隔
  ctx.strokeStyle = 'rgba(200,160,99,0.18)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(pad, y);
  ctx.lineTo(W - pad, y);
  ctx.stroke();
  y += W * 0.052;

  /* ---------- 关键词 ---------- */
  ctx.textAlign = 'center';
  ctx.fillStyle = C.gold;
  ctx.font = font(W * 0.024, false);
  ctx.textBaseline = 'alphabetic';
  ctx.fillText('今 年 关 键 词', W / 2, y);
  y += W * 0.045;

  const kws = reading.year.keywords || [];
  const kwW = W * 0.145;
  const gap = W * 0.028;
  const totalW = kws.length * kwW + (kws.length - 1) * gap;
  let kx = (W - totalW) / 2;
  kws.forEach((k) => {
    ctx.save();
    rr(ctx, kx, y - W * 0.030, kwW, W * 0.048, W * 0.024);
    ctx.fillStyle = 'rgba(200,160,99,0.10)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(200,160,99,0.34)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = C.gold2;
    ctx.font = font(W * 0.026, true);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(k, kx + kwW / 2, y - W * 0.006);
    kx += kwW + gap;
  });
  y += W * 0.042;

  /* ---------- 幸运提示 ---------- */
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = C.muted;
  ctx.font = font(W * 0.023, false);
  const luckyText = `幸运色 ${reading.luck.color}　·　方位 ${reading.luck.direction}　·　数字 ${reading.luck.number}`;
  ctx.fillText(luckyText, W / 2, y);
  y += W * 0.052;

  /* ---------- 底部 ---------- */
  const bottomY = H - pad * 1.25;
  ctx.strokeStyle = 'rgba(200,160,99,0.18)';
  ctx.beginPath();
  ctx.moveTo(pad, bottomY - W * 0.075);
  ctx.lineTo(W - pad, bottomY - W * 0.075);
  ctx.stroke();

  ctx.fillStyle = C.goldDeep;
  ctx.font = font(W * 0.030, true);
  ctx.textAlign = 'center';
  ctx.fillText('运 程 解 析', W / 2, bottomY - W * 0.022);

  ctx.fillStyle = '#5E5646';
  ctx.font = font(W * 0.020, false);
  ctx.fillText('抖音搜索「运程解析」体验完整版', W / 2, bottomY + W * 0.012);

  ctx.fillStyle = '#4A443A';
  ctx.font = font(W * 0.017, false);
  ctx.fillText('传统命理文化解读 · 仅供娱乐参考', W / 2, bottomY + W * 0.038);

  /* ---------- 印章 ---------- */
  const sealSize = W * 0.088;
  const sx = W - pad - sealSize * 0.2;
  const sy = pad * 1.05;
  ctx.save();
  ctx.translate(sx, sy);
  ctx.rotate(-0.06);
  ctx.globalAlpha = 0.92;
  rr(ctx, 0, 0, sealSize, sealSize, 4);
  ctx.fillStyle = 'rgba(180,121,94,0.20)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(196,138,108,0.75)';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.fillStyle = 'rgba(214,160,130,0.95)';
  ctx.font = font(sealSize * 0.52, true);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('未', sealSize / 2, sealSize / 2 + 1);
  ctx.restore();
}

/** 确定性伪随机，保证纹理每次一致 */
function pseudo(seed) {
  const x = Math.sin(seed * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

module.exports = { draw };
