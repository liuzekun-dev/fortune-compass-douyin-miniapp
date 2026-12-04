/**
 * 2027 丁未年 运势分析引擎
 * ------------------------------------------------------------
 * 输入：bazi 排盘结果 + 姓名/性别
 * 输出：可直接渲染的结构化结果
 *
 * 分析逻辑（可解释、可复现）：
 *  1. 流年丁未：天干丁（阴火）对应流年十神，地支未（阴土）对应支十神
 *  2. 大运干支与流年干支的十神叠加 → 各领域基础分
 *  3. 日主强弱 × 喜用神 → 是否顺流（喜神到位加分，忌神到位减分）
 *  4. 与四柱的冲合关系 → 领域微调与提醒
 *  5. 以 60 天一次的数理序列做「区间内打散」，让分数有差异但不随机
 */

const gz = require('./ganzhi.js');
const copy = require('./copy.js');
const { GAN, ZHI, GAN_WUXING, ZHI_CANG, WUXING } = gz;

const YEAR = 2027;
const YEAR_GAN = 3;   // 丁
const YEAR_ZHI = 7;   // 未
const YEAR_WX_GAN = 1;  // 火
const YEAR_WX_ZHI = 2;  // 土
const YEAR_NAME = '丁未';

const FIELDS = [
  { key: 'wealth', name: '财运', sub: '收入 · 机会 · 取舍', icon: '财' },
  { key: 'career', name: '事业', sub: '发展 · 突破 · 责任', icon: '业' },
  { key: 'love', name: '感情', sub: '相处 · 心动 · 边界', icon: '缘' },
  { key: 'health', name: '健康', sub: '作息 · 体能 · 心绪', icon: '康' },
  { key: 'social', name: '人际', sub: '贵人 · 协作 · 是非', icon: '和' }
];

const LEVELS = [
  { min: 86, label: '大吉', title: '顺势而上', tone: '上升' },
  { min: 74, label: '吉', title: '稳中有进', tone: '上升' },
  { min: 63, label: '平吉', title: '循序推进', tone: '平稳' },
  { min: 52, label: '平', title: '守正待时', tone: '平稳' },
  { min: 0, label: '慎', title: '蓄力调整', tone: '调整' }
];

/** 确定性伪随机：同一命盘同一领域恒定 */
function hash32(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function clamp(n, min, max) { return Math.max(min, Math.min(max, n)); }

/** 十神 → 领域基础分（0~14），体现「该十神对领域的作用倾向」 */
const TEN_GOD_FIELD_SCORE = {
  正财: { wealth: 12, career: 7, love: 6, health: 3, social: 4 },
  偏财: { wealth: 9, career: 8, love: 7, health: 1, social: 8 },
  正官: { wealth: 6, career: 12, love: 8, health: 4, social: 7 },
  七杀: { wealth: 5, career: 10, love: 4, health: -2, social: 4 },
  正印: { wealth: 3, career: 8, love: 7, health: 6, social: 8 },
  偏印: { wealth: 4, career: 6, love: 2, health: 0, social: 2 },
  食神: { wealth: 7, career: 7, love: 8, health: 7, social: 7 },
  伤官: { wealth: 6, career: 9, love: 2, health: 0, social: 3 },
  比肩: { wealth: 5, career: 6, love: 5, health: 4, social: 8 },
  劫财: { wealth: 2, career: 6, love: 3, health: 1, social: 7 }
};

function levelOf(score) {
  for (let i = 0; i < LEVELS.length; i++) if (score >= LEVELS[i].min) return LEVELS[i];
  return LEVELS[LEVELS.length - 1];
}

/** 流年干支对日主的十神 */
function yearTenGods(chart) {
  const dm = chart.dayMasterGan;
  const ganGod = gz.tenGod(dm, YEAR_GAN);
  const zhiGod = gz.tenGod(dm, ZHI_CANG[YEAR_ZHI][0]);
  return { ganGod, zhiGod };
}

/** 流年与四柱的互动关系 */
function yearInteractions(chart) {
  const out = [];
  chart.pillars.forEach((pl) => {
    if (gz.isChong(pl.zhi, YEAR_ZHI)) {
      out.push({
        type: '冲',
        pos: pl.pos,
        title: `${pl.pos}柱${pl.zhiName}冲流年未`,
        text: `流年地支未与你的${pl.pos}支${pl.zhiName}相冲，${POS_MEANING[pl.pos]}相关的变动会比较明显，凡是「搬迁、换岗、交接」类的事宜留好缓冲期。`
      });
    } else if (gz.isHe(pl.zhi, YEAR_ZHI)) {
      out.push({
        type: '合',
        pos: pl.pos,
        title: `${pl.pos}柱${pl.zhiName}合流年未`,
        text: `未与你${pl.pos}支${pl.zhiName}相合，${POS_MEANING[pl.pos]}上容易遇到愿意配合你的人，主动牵线会有回响。`
      });
    } else if (gz.isHai(pl.zhi, YEAR_ZHI)) {
      out.push({
        type: '害',
        pos: pl.pos,
        title: `${pl.pos}柱${pl.zhiName}害流年未`,
        text: `未与${pl.zhiName}相害，${POS_MEANING[pl.pos]}上注意误会与信息差，重要沟通尽量留书面记录。`
      });
    }
  });
  return out;
}

const POS_MEANING = {
  年: '原生家庭与长辈',
  月: '工作环境与同辈',
  日: '亲密关系与自身',
  时: '子女、下属与长期规划'
};

/** 大运与流年的十神组合 */
function yunYearCombo(chart) {
  const cur = chart.yun.current;
  const dm = chart.dayMasterGan;
  const yunGanGod = gz.tenGod(dm, cur.gan);
  const yunZhiGod = gz.tenGod(dm, ZHI_CANG[cur.zhi][0]);
  const { ganGod, zhiGod } = yearTenGods(chart);
  const favor = chart.yongshen.favorable;
  const against = chart.yongshen.unfavorable;

  const yunWx = WUXING[GAN_WUXING[cur.gan]];
  const zhiWx = WUXING[gz.ZHI_WUXING[cur.zhi]];
  let bonus = 0;
  if (favor.indexOf(yunWx) >= 0) bonus += 4;
  if (favor.indexOf(zhiWx) >= 0) bonus += 3;
  if (against.indexOf(yunWx) >= 0) bonus -= 3;
  if (against.indexOf(zhiWx) >= 0) bonus -= 2;

  const yearFavorWx = [WUXING[YEAR_WX_GAN], WUXING[YEAR_WX_ZHI]];
  let yearBonus = 0;
  if (favor.indexOf(yearFavorWx[0]) >= 0) yearBonus += 2;
  if (favor.indexOf(yearFavorWx[1]) >= 0) yearBonus += 2;
  if (against.indexOf(yearFavorWx[0]) >= 0) yearBonus -= 2;
  if (against.indexOf(yearFavorWx[1]) >= 0) yearBonus -= 1;

  return {
    yunGanGod, yunZhiGod, ganGod, zhiGod,
    yunName: cur.name,
    yunStartYear: cur.startYear,
    yunEndYear: cur.endYear,
    yunFavorText: bonus > 0 ? '顺' : (bonus < 0 ? '逆' : '平'),
    bonus, yearBonus,
    comboText: `${yunGanGod}运遇${ganGod}年`
  };
}

/** 主分析入口 */
function analyze(chart, input) {
  const dm = chart.dayMasterGan;
  const comb = yunYearCombo(chart);
  const inter = yearInteractions(chart);
  const profile = copy.TEN_GOD_PROFILE[comb.ganGod];
  const fieldCopy = copy.TEN_GOD_FIELD[comb.ganGod];

  const seedStr = `${chart.pillars.map((p) => p.name).join('')}|${input.gender}|${input.name || ''}|${YEAR}`;
  const seed = hash32(seedStr);

  const fields = FIELDS.map((f, idx) => {
    let base = 55;
    const gScore = TEN_GOD_FIELD_SCORE[comb.ganGod][f.key] || 0;
    const yScore = TEN_GOD_FIELD_SCORE[comb.yunGanGod][f.key] || 0;
    base += gScore * 1.4 + yScore * 0.75;
    base += comb.bonus * 1.2 + comb.yearBonus;

    // 日主强弱与流年五行的配合
    const yearWxGan = WUXING[YEAR_WX_GAN];
    const yearWxZhi = WUXING[YEAR_WX_ZHI];
    const favor = chart.yongshen.favorable;
    const against = chart.yongshen.unfavorable;
    if (favor.indexOf(yearWxGan) >= 0) base += 4;
    if (favor.indexOf(yearWxZhi) >= 0) base += 3;
    if (against.indexOf(yearWxGan) >= 0) base -= 4;
    if (against.indexOf(yearWxZhi) >= 0) base -= 3;

    // 该领域主星对应的五行是否在命局中有所依托
    const dmIdx = gz.GAN_WUXING[chart.dayMasterGan];
    const relMap = { wealth: 2, career: 3, love: 3, health: 0, social: 0 };
    const wxName = WUXING[(dmIdx + relMap[f.key]) % 5];
    const wxCount = chart.wuxing.find((w) => w.name === wxName);
    if (wxCount && wxCount.value > 0) base += 1;

    // 冲合影响
    inter.forEach((it) => {
      if (it.type === '冲') base -= 5;
      if (it.type === '合') base += 3;
      if (it.type === '害') base -= 2;
    });

    // 领域内打散：±5，仅用于同分命盘之间微调，保持同盘恒定
    const jitter = ((seed >>> ((idx * 4) % 24)) % 11) - 5;
    const score = clamp(Math.round(base + jitter), 42, 95);
    const lv = levelOf(score);

    // 月度波动（12 个月，每 2 个月一个节气月）
    const months = buildMonths(chart, comb, seed, idx, score);

    return {
      key: f.key,
      name: f.name,
      sub: f.sub,
      icon: f.icon,
      score,
      level: lv.label,
      tone: lv.tone,
      headline: lv.title,
      text: fieldCopy[f.key],
      action: monthAction(f.key, comb),
      months
    };
  });

  const avg = Math.round(fields.reduce((s, f) => s + f.score, 0) / fields.length);
  const totalLevel = levelOf(avg);

  const result = {
    meta: {
      year: YEAR,
      yearName: YEAR_NAME,
      yearGanZhi: '丁未',
      yearWuxing: '天干丁火 · 地支未土',
      generatedAt: Date.now()
    },
    user: {
      name: input.name,
      gender: input.gender,
      genderText: input.gender === 'male' ? '乾造（男）' : '坤造（女）',
      birthText: `${chart.solar.year}年${chart.solar.month}月${chart.solar.day}日 ${pad(chart.solar.hour)}:${pad(chart.solar.minute)}`,
      lunarText: `${chart.lunar.year}年${chart.lunar.isLeap ? '闰' : ''}${chart.lunar.month}月${chart.lunar.day}日`,
      shengXiao: chart.shengXiao,
      constellation: chart.constellation,
      hourText: chart.hourRange
    },
    chart: {
      pillars: chart.pillars.map((p) => ({
        pos: p.pos,
        name: p.name,
        ganName: p.ganName,
        zhiName: p.zhiName,
        ganWuxing: p.ganWuxing,
        zhiWuxing: p.zhiWuxing,
        tenGod: p.tenGodOfGan,
        hidden: p.hidden.map((h) => h.name + h.tenGod),
        changSheng: p.changSheng
      })),
      dayMaster: `${chart.dayMasterName}${chart.dayMasterWuxing}`,
      dayMasterText: `${chart.dayMasterYinYang}${chart.dayMasterWuxing}`,
      strength: chart.scores.level,
      strengthRatio: chart.scores.ratio,
      wuxing: chart.wuxing,
      wuxingMax: Math.max.apply(null, chart.wuxing.map((w) => w.value)),
      favorable: chart.yongshen.favorable,
      unfavorable: chart.yongshen.unfavorable,
      yongshenReason: chart.yongshen.reason,
      missing: chart.yongshen.missing,
      colors: chart.yongshen.colors,
      directions: chart.yongshen.directions,
      numbers: chart.yongshen.numbers
    },
    yun: {
      current: comb.yunName,
      range: `${comb.yunStartYear}–${comb.yunEndYear}`,
      startDesc: chart.yun.startDesc,
      forward: chart.yun.forwardText,
      ganGod: comb.yunGanGod,
      zhiGod: comb.yunZhiGod,
      favor: comb.yunFavorText,
      list: chart.yun.list.map((d) => ({
        name: d.name,
        startYear: d.startYear,
        endYear: d.endYear,
        isCurrent: d.isCurrent
      }))
    },
    year: {
      name: YEAR_NAME,
      ganGod: comb.ganGod,
      zhiGod: comb.zhiGod,
      comboText: comb.comboText,
      keywords: profile.keywords,
      summary: buildSummary(input, chart, comb, profile, fields, avg, totalLevel),
      profile,
      interactions: inter,
      highlights: buildHighlights(fields),
      cautions: buildCautions(fields, inter, chart)
    },
    score: avg,
    level: totalLevel.label,
    tone: totalLevel.tone,
    fields,
    months: mergeMonths(fields),
    cards: buildCards(chart, comb),
    luck: buildLuck(chart, comb, inter),
    disclaimer: copy.DISCLAIMER
  };

  return result;
}

function pad(n) { return n < 10 ? '0' + n : '' + n; }

function monthAction(key, comb) {
  const map = {
    wealth: '每季度末做一次收支复盘，把收益 20% 先存再用。',
    career: '把今年最重要的三件事写下来，只保留能在一季度内推进的。',
    love: '每月安排一次不谈公事的相处时间，长期关系靠经营。',
    health: '固定一个运动时间点，哪怕每次只有二十分钟。',
    social: '每月主动联系一位久未联系的人，贵人常在意料之外。'
  };
  return map[key] || '稳扎稳打，按节奏推进。';
}

/** 12 个月（节气月）的运势趋势 */
function buildMonths(chart, comb, seed, fieldIdx, baseScore) {
  // 2027 年 12 个节气月对应的地支
  const monthZhi = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 0, 1]; // 寅..丑
  const names = ['正月', '二月', '三月', '四月', '五月', '六月', '七月', '八月', '九月', '十月', '冬月', '腊月'];
  const jam = ['小寒', '立春', '惊蛰', '清明', '立夏', '芒种', '小暑', '立秋', '白露', '寒露', '立冬', '大雪'];
  const favor = chart.yongshen.favorable;
  return monthZhi.map((zhi, i) => {
    const wx = WUXING[gz.ZHI_WUXING[zhi]];
    let v = 0;
    if (favor.indexOf(wx) >= 0) v += 6;
    if (gz.isChong(zhi, YEAR_ZHI)) v -= 3;
    if (gz.isHe(zhi, YEAR_ZHI)) v += 2;
    if (gz.isChong(zhi, chart.dayMasterZhi)) v -= 4;
    const jitter = ((seed >>> ((i + fieldIdx) % 20)) % 7) - 3;
    const score = clamp(Math.round(baseScore + v + jitter - 4), 38, 97);
    return {
      index: i + 1,
      name: names[i],
      jie: jam[i],
      zhiName: ZHI[zhi],
      wuxing: wx,
      score,
      level: levelOf(score).label
    };
  });
}

function mergeMonths(fields) {
  const out = [];
  for (let i = 0; i < 12; i++) {
    const items = fields.map((f) => ({ key: f.key, name: f.name, score: f.months[i].score, level: f.months[i].level }));
    const avg = Math.round(items.reduce((s, x) => s + x.score, 0) / items.length);
    const m0 = fields[0].months[i];
    const best = items.slice().sort((a, b) => b.score - a.score)[0];
    out.push({
      index: i + 1,
      name: m0.name,
      jie: m0.jie,
      zhiName: m0.zhiName,
      wuxing: m0.wuxing,
      score: avg,
      level: levelOf(avg).label,
      best: best.name,
      items
    });
  }
  return out;
}

function buildSummary(input, chart, comb, profile, fields, avg, lv) {
  const name = input.name || '你';
  const top = fields.slice().sort((a, b) => b.score - a.score)[0];
  const low = fields.slice().sort((a, b) => a.score - b.score)[0];
  const favor = chart.yongshen.favorable.join('、');
  return `${name}，2027 是丁未年，天干丁火、地支未土。你的日主为${chart.dayMasterName}${chart.dayMasterWuxing}，${chart.scores.level}，喜用${favor}。` +
    `今年走${comb.yunName}大运，${comb.comboText}，整体调性是「${lv.title}」。` +
    `其中${top.name}是相对最有发挥空间的方向，${low.name}则需要多留一分耐心。` +
    `流年给你的关键词是「${profile.keywords.join('、')}」——${profile.trait}`;
}

function buildHighlights(fields) {
  return fields
    .filter((f) => f.score >= 70)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map((f) => ({ name: f.name, score: f.score, text: f.text }));
}

function buildCautions(fields, inter, chart) {
  const out = [];
  fields
    .filter((f) => f.score < 66)
    .sort((a, b) => a.score - b.score)
    .slice(0, 2)
    .forEach((f) => out.push({ name: f.name, score: f.score, text: f.text, action: f.action }));
  inter.filter((i) => i.type === '冲').forEach((i) => out.push({ name: i.pos + '柱', score: 0, text: i.text, action: '重要变动提前准备备选方案。' }));
  if (!out.length) {
    out.push({ name: '节奏', score: 0, text: '整体较顺，唯一要防的是「顺」带来的松懈。', action: '给自己设一个月度检查点。' });
  }
  return out.slice(0, 3);
}

/** 四张可分享的小卡片文字 */
function buildCards(chart, comb) {
  const favor = chart.yongshen.favorable;
  return [
    { label: '今年幸运色', value: chart.yongshen.colors.join(' / '), note: '出于喜用神' },
    { label: '今年顺位方向', value: chart.yongshen.directions.join(' / '), note: '适合办公、出行、约见' },
    { label: '今年幸运数字', value: chart.yongshen.numbers.join(' · '), note: '手机壳、门牌、桌牌可选' },
    { label: '今年情绪关键词', value: comb.ganGod + ' · ' + comb.zhiGod, note: '遇事先回到这个提醒' }
  ];
}

/** 宜 / 忌 与幸运要素 */
function buildLuck(chart, comb, inter) {
  const globalGood = [
    '把年初的三件大事写下来',
    '建立固定的运动时间',
    '每月做一次收支复盘',
    '主动联系一位久未联系的人',
    '整理一次房间与桌面',
    '为长期目标留一笔预算'
  ];
  const globalBad = [
    '冲动借贷或为人担保',
    '在情绪最盛时做重大决定',
    '熬夜后连轴工作',
    '与人争一时口舌之快',
    '轻信高回报的承诺'
  ];
  const wxAdv = copy.WUXING_ADVICE[chart.yongshen.favorable[0]];
  const hasChong = inter.some((i) => i.type === '冲');
  const good = globalGood.slice(0, 4);
  if (wxAdv) good.push(wxAdv.career);
  const bad = globalBad.slice(0, 4);
  if (hasChong) bad.push('在交接期同时启动太多新任务');
  else bad.push('同时开启超过三个新项目');

  return {
    good: good.slice(0, 5),
    bad: bad.slice(0, 5),
    color: chart.yongshen.colors[0],
    direction: chart.yongshen.directions[0],
    number: chart.yongshen.numbers[0],
    wuxingText: `喜用${chart.yongshen.favorable.join('、')}｜忌${(chart.yongshen.unfavorable.join('、') || '无明显')}`
  };
}

module.exports = { analyze, FIELDS, YEAR, YEAR_NAME, hash32, levelOf };
