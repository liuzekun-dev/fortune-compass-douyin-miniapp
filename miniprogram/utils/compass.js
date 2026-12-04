/**
 * 罗盘绘制核心（纯 Canvas 2D 指令，与宿主无关）
 * ------------------------------------------------------------
 * 抖音小程序 Canvas 2D 与浏览器 Canvas 2D 接口一致，
 * 因此这里只依赖标准 context 方法，方便在浏览器里抽测。
 *
 * 半径分层（以 size 为基准的比例）：
 *  0.970  外沿双环
 *  0.800~0.945  二十四山（24 字）
 *  0.650~0.795  十二长生（12 字）
 *  0.500~0.645  流年十神（12 字）
 *  0.330~0.495  八卦符号 + 地支刻度
 *  0.130~0.320  内圆 + 太极
 *  中心   指针（固定在正上方，指向当前解读方向）
 */

const lerp = (a, b, t) => a + (b - a) * t;

const SHAN24 = [
  '子', '癸', '丑', '艮', '寅', '甲', '卯', '乙', '辰', '巽', '巳', '丙',
  '午', '丁', '未', '坤', '申', '庚', '酉', '辛', '戌', '乾', '亥', '壬'
];

const SHENG_DI = ['长生', '沐浴', '冠带', '临官', '帝旺', '衰', '病', '死', '墓', '绝', '胎', '养'];

const BAGUA = ['乾', '兑', '离', '震', '巽', '坎', '艮', '坤'];
const BAGUA_LINES = {
  乾: [1, 1, 1], 兑: [0, 1, 1], 离: [1, 0, 1], 震: [0, 0, 1],
  巽: [1, 1, 0], 坎: [0, 1, 0], 艮: [1, 0, 0], 坤: [0, 0, 0]
};

const GOLD = 'rgba(200,160,99,';
const GOLD_SOFT = 'rgba(226,203,152,';

function fontOf(px) {
  return `${px.toFixed(1)}px "Songti SC","Source Han Serif SC","Noto Serif SC",serif`;
}

/**
 * 绘制罗盘
 * @param {CanvasRenderingContext2D} ctx
 * @param {Object} opt
 *   size         画布边长（px）
 *   rotation     外环旋转角度（弧度）
 *   tenGods      十神环 12 个字（不足 12 个会循环补齐）
 *   glow         光晕强度 0~1
 *   pulse        指针呼吸 0~1
 *   highlightIndex 十神环高亮下标
 *   progress     绘制进度 0~1（用于入场由内向外展开）
 */
function drawCompass(ctx, opt) {
  const size = opt.size || 300;
  const cx = size / 2;
  const cy = size / 2;
  const R = size / 2;
  const rotation = opt.rotation || 0;
  const glow = typeof opt.glow === 'number' ? opt.glow : 0.5;
  const pulse = typeof opt.pulse === 'number' ? opt.pulse : 0;
  const progress = typeof opt.progress === 'number' ? opt.progress : 1;
  const tenGods = normalizeGods(opt.tenGods);

  ctx.clearRect(0, 0, size, size);

  /* ---------- 光晕 ---------- */
  const bgGrad = ctx.createRadialGradient(cx, cy, R * 0.05, cx, cy, R * 0.95);
  bgGrad.addColorStop(0, `rgba(200,160,99,${(0.16 + glow * 0.10).toFixed(3)})`);
  bgGrad.addColorStop(0.50, 'rgba(150,118,64,0.055)');
  bgGrad.addColorStop(1, 'rgba(10,9,7,0)');
  ctx.fillStyle = bgGrad;
  ctx.beginPath();
  ctx.arc(cx, cy, R * 0.95, 0, Math.PI * 2);
  ctx.fill();

  /* ---------- 外沿双环 ---------- */
  ring(ctx, cx, cy, R * 0.972, GOLD + '0.26)', size * 0.003);
  ring(ctx, cx, cy, R * 0.952, GOLD + '0.62)', size * 0.007);

  // 外沿四正刻度
  ctx.save();
  ctx.strokeStyle = GOLD_SOFT + '0.55)';
  ctx.lineWidth = Math.max(1, size * 0.004);
  for (let i = 0; i < 4; i++) {
    const a = -Math.PI / 2 + i * Math.PI / 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * R * 0.948, cy + Math.sin(a) * R * 0.948);
    ctx.lineTo(cx + Math.cos(a) * R * 0.912, cy + Math.sin(a) * R * 0.912);
    ctx.stroke();
  }
  ctx.restore();

  /* ---------- 1. 二十四山 ---------- */
  if (progress > 0.05) {
    const rOut = R * 0.912;
    const rIn = R * 0.812;
    drawTicks(ctx, cx, cy, rOut, rIn, 72, 3, GOLD + '0.16)', size * 0.002);
    drawRingText(ctx, cx, cy, (rOut + rIn) / 2, SHAN24, rotation, size * 0.0330, GOLD_SOFT + '0.86)');
    ring(ctx, cx, cy, rIn, GOLD + '0.24)', size * 0.0025);
  }

  /* ---------- 2. 十二长生 ---------- */
  if (progress > 0.25) {
    const rOut = R * 0.795;
    const rIn = R * 0.700;
    drawTicks(ctx, cx, cy, rOut, rIn, 36, 3, GOLD + '0.10)', size * 0.0018);
    drawRingText(ctx, cx, cy, (rOut + rIn) / 2, SHENG_DI, -rotation * 0.55, size * 0.0255, 'rgba(201,191,169,0.62)');
    ring(ctx, cx, cy, rIn, GOLD + '0.18)', size * 0.002);
  }

  /* ---------- 3. 流年十神 ---------- */
  if (progress > 0.45) {
    const rOut = R * 0.683;
    const rIn = R * 0.572;
    drawRingText(ctx, cx, cy, (rOut + rIn) / 2, tenGods, rotation * 0.42, size * 0.0230, GOLD_SOFT + '0.92)', opt.highlightIndex);
    ring(ctx, cx, cy, rIn, GOLD + '0.28)', size * 0.0025);
    ring(ctx, cx, cy, rOut, GOLD + '0.12)', size * 0.002);
  }

  /* ---------- 4. 八卦 + 地支刻度 ---------- */
  if (progress > 0.65) {
    drawBagua(ctx, cx, cy, R * 0.470, -rotation * 0.3, R);
    // 十二地支刻度
    ctx.save();
    ctx.strokeStyle = GOLD + '0.16)';
    ctx.lineWidth = Math.max(1, size * 0.0018);
    ctx.beginPath();
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 - Math.PI / 2 + rotation * 0.15;
      const isCard = i % 3 === 0;
      const r2 = isCard ? R * 0.415 : R * 0.392;
      ctx.moveTo(cx + Math.cos(a) * R * 0.378, cy + Math.sin(a) * R * 0.378);
      ctx.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2);
    }
    ctx.stroke();
    ctx.restore();
  }

  /* ---------- 5. 内圆 + 太极 ---------- */
  if (progress > 0.82) {
    const inner = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 0.345);
    inner.addColorStop(0, GOLD + '0.15)');
    inner.addColorStop(1, 'rgba(20,18,15,0.0)');
    ctx.fillStyle = inner;
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.345, 0, Math.PI * 2);
    ctx.fill();
    ring(ctx, cx, cy, R * 0.342, GOLD + '0.34)', size * 0.003);
  }

  /* ---------- 6. 指针 ---------- */
  drawPointer(ctx, cx, cy, R, pulse, progress);

  /* ---------- 7. 太极 ---------- */
  if (progress > 0.95) {
    drawTaiji(ctx, cx, cy, R * 0.112, -rotation * 0.9);
  } else {
    ctx.save();
    ctx.fillStyle = GOLD_SOFT + '0.9)';
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.030, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function normalizeGods(gods) {
  const src = (gods && gods.length)
    ? gods.map((g) => String(g).slice(0, 2))
    : ['正财', '偏财', '七杀', '正官', '偏印', '正印', '比肩', '劫财', '食神', '伤官', '正官', '偏财'];
  const out = [];
  for (let i = 0; i < 12; i++) out.push(src[i % src.length]);
  return out;
}

function ring(ctx, cx, cy, r, color, width) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1, width);
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function drawTicks(ctx, cx, cy, rOuter, rInner, count, bigEvery, color, width) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1, width);
  ctx.beginPath();
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 - Math.PI / 2;
    const len = i % bigEvery === 0 ? 1 : 0.5;
    const r2 = lerp(rInner, rOuter, len);
    ctx.moveTo(cx + Math.cos(a) * rInner, cy + Math.sin(a) * rInner);
    ctx.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2);
  }
  ctx.stroke();
  ctx.restore();
}

function drawRingText(ctx, cx, cy, radius, labels, rotation, fontSize, color, highlight) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rotation);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = fontOf(fontSize);
  const step = (Math.PI * 2) / labels.length;
  for (let i = 0; i < labels.length; i++) {
    const a = i * step - Math.PI / 2;
    ctx.save();
    ctx.rotate(a + Math.PI / 2);
    const hot = highlight === i;
    ctx.fillStyle = hot ? 'rgba(255,245,220,1)' : color;
    if (hot) {
      ctx.shadowColor = 'rgba(226,203,152,0.95)';
      ctx.shadowBlur = fontSize * 1.1;
    }
    ctx.fillText(labels[i], 0, -radius);
    ctx.restore();
  }
  ctx.restore();
}

function drawBagua(ctx, cx, cy, radius, rotation, R) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rotation);
  const w = R * 0.062;
  const h = R * 0.0105;
  const gap = R * 0.0235;
  ctx.fillStyle = GOLD_SOFT + '0.46)';
  BAGUA.forEach((name, idx) => {
    const a = (idx / 8) * Math.PI * 2 - Math.PI / 2;
    ctx.save();
    ctx.rotate(a + Math.PI / 2);
    ctx.translate(0, -radius);
    const lines = BAGUA_LINES[name];
    for (let i = 0; i < 3; i++) {
      const y = -i * gap;
      if (lines[i] === 1) {
        ctx.fillRect(-w / 2, y - h / 2, w, h);
      } else {
        ctx.fillRect(-w / 2, y - h / 2, w * 0.36, h);
        ctx.fillRect(w / 2 - w * 0.36, y - h / 2, w * 0.36, h);
      }
    }
    ctx.restore();
  });
  ctx.restore();
}

function drawPointer(ctx, cx, cy, R, pulse, progress) {
  const p = Math.min(1, Math.max(0, (progress - 0.7) / 0.3));
  if (p <= 0) return;
  const len = R * 0.335 * p;
  const wid = R * 0.030;
  const base = R * 0.155;
  ctx.save();
  ctx.translate(cx, cy);

  const grad = ctx.createLinearGradient(0, -len, 0, -base);
  grad.addColorStop(0, 'rgba(255,244,215,0.95)');
  grad.addColorStop(1, 'rgba(200,160,99,0.10)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(0, -len);
  ctx.lineTo(wid, -base);
  ctx.lineTo(-wid, -base);
  ctx.closePath();
  ctx.fill();

  // 指针尾
  ctx.beginPath();
  ctx.moveTo(0, R * 0.135);
  ctx.lineTo(wid * 0.6, 0);
  ctx.lineTo(-wid * 0.6, 0);
  ctx.closePath();
  ctx.fillStyle = GOLD + '0.35)';
  ctx.fill();

  // 针尖光点
  if (p >= 1) {
    ctx.beginPath();
    ctx.arc(0, -len, wid * (0.55 + pulse * 0.45), 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,248,228,0.95)';
    ctx.shadowColor = 'rgba(255,240,205,0.9)';
    ctx.shadowBlur = R * 0.06;
    ctx.fill();
  }
  ctx.restore();
}

function drawTaiji(ctx, cx, cy, r, rotation) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rotation);
  const PAPER = 'rgba(240,233,218,0.94)';
  const INK = 'rgba(22,19,16,0.96)';

  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = PAPER;
  ctx.fill();

  ctx.beginPath();
  ctx.arc(0, 0, r, -Math.PI / 2, Math.PI / 2);
  ctx.fillStyle = INK;
  ctx.fill();

  ctx.beginPath();
  ctx.arc(0, -r / 2, r / 2, 0, Math.PI * 2);
  ctx.fillStyle = PAPER;
  ctx.fill();

  ctx.beginPath();
  ctx.arc(0, r / 2, r / 2, 0, Math.PI * 2);
  ctx.fillStyle = INK;
  ctx.fill();

  ctx.beginPath();
  ctx.arc(0, -r / 2, r / 6, 0, Math.PI * 2);
  ctx.fillStyle = INK;
  ctx.fill();

  ctx.beginPath();
  ctx.arc(0, r / 2, r / 6, 0, Math.PI * 2);
  ctx.fillStyle = PAPER;
  ctx.fill();

  ring(ctx, 0, 0, r, GOLD + '0.72)', Math.max(1, r * 0.07));
  ctx.restore();
}

module.exports = { drawCompass, SHAN24, SHENG_DI, normalizeGods };
