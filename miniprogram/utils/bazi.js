/**
 * 八字排盘核心
 * ------------------------------------------------------------
 * 输入：公历年月日时分（北京时间）+ 性别
 * 输出：四柱、五行分布、十神、日主强弱、喜用神、大运、起运时间
 */

const lunar = require('./lunar.js');
const gz = require('./ganzhi.js');

const { GAN, ZHI, GAN_WUXING, ZHI_WUXING, GAN_YINYANG, WUXING, ZHI_CANG } = gz;

/* 日柱基准：1900-01-31（CST 零点）为甲辰日 */
const DAY_BASE = lunar.fromCst(1900, 1, 31, 0, 0);

function dayGanZhiIndex(ts) {
  const cst = lunar.toCst(ts);
  const base = lunar.fromCst(1900, 1, 31, 0, 0);
  const cur = lunar.fromCst(cst.y, cst.m, cst.d, 0, 0);
  const n = Math.round((cur - base) / 86400000);
  return ((n + 40) % 60 + 60) % 60;
}

function hourZhiIndex(hour, minute) {
  const h = hour + (minute || 0) / 60;
  if (h >= 23 || h < 1) return 0;
  return Math.floor((h + 1) / 2) % 12;
}

/**
 * 主排盘函数
 * @param {Object} p { year, month, day, hour, minute, gender } 出生（北京时间）
 * @param {Object} opt { useTrueSolar:boolean, longitude:number, lateZiNextDay:boolean }
 */
function buildChart(p, opt) {
  const options = Object.assign({ useTrueSolar: false, longitude: 120, lateZiNextDay: true }, opt || {});
  const minute = typeof p.minute === 'number' ? p.minute : 0;
  let ts = lunar.fromCst(p.year, p.month, p.day, p.hour, minute);

  // 真太阳时修正（经度时差，1 度 = 4 分钟）
  const solarCorrection = options.useTrueSolar ? Math.round((options.longitude - 120) * 4) : 0;
  const chartTs = ts + solarCorrection * 60000;

  const cst = lunar.toCst(chartTs);

  // ---- 年柱：以立春为界 ----
  const lichunThis = lunar.getTerm(cst.y, '立春');
  const yearForPillar = chartTs >= lichunThis ? cst.y : cst.y - 1;
  const yearGzRaw = ((yearForPillar - 4) % 60 + 60) % 60;

  // ---- 月柱：以节为界（月令） ----
  const cmd = lunar.monthCommand(chartTs);
  const monthBranch = (cmd.index + 2) % 12; // 0=寅月 → 地支索引2
  // 五虎遁：甲己之年丙作首 → 寅月天干
  const yg = yearGzRaw % 10;
  const yinMonthGan = [2, 4, 6, 8, 0, 2, 4, 6, 8, 0][yg]; // 甲2 乙4 丙6 丁8 戊0 己2 庚4 辛6 壬8 癸0
  const monthGan = (yinMonthGan + cmd.index) % 10;
  const monthGzRaw = gz.ganZhiIndex(monthGan, monthBranch);

  // ---- 日柱 ----
  const dayCenter = cst.h >= 23 && options.lateZiNextDay
    ? lunar.fromCst(cst.y, cst.m, cst.d, 12, 0) + 86400000 // 晚子时按次日
    : lunar.fromCst(cst.y, cst.m, cst.d, 12, 0);
  const dayGzRaw = dayGanZhiIndex(dayCenter);

  // ---- 时柱 ----
  const hz = hourZhiIndex(cst.h, cst.mi);
  const dayGanIdx = dayGzRaw % 10;
  const ziHourGan = [0, 2, 4, 6, 8, 0, 2, 4, 6, 8][dayGanIdx]; // 甲己起甲子
  const hourGan = (ziHourGan + hz) % 10;
  const hourGzRaw = gz.ganZhiIndex(hourGan, hz);

  const pillars = [
    makePillar('年', yearGzRaw, dayGanIdx),
    makePillar('月', monthGzRaw, dayGanIdx),
    makePillar('日', dayGzRaw, dayGanIdx),
    makePillar('时', hourGzRaw, dayGanIdx, true)
  ];
  // 日柱天干本身标记为日主
  pillars[2].isDayMaster = true;
  pillars[2].tenGodOfGan = '日主';
  pillars[2].hidden.forEach((h) => { h.tenGod = gz.tenGod(dayGanIdx, h.gan); });

  const dayMasterWx = GAN_WUXING[dayGanIdx];

  const chart = {
    input: { ...p, minute },
    solarCorrection,
    cst,
    pillars,
    dayMasterGan: dayGanIdx,
    dayMasterZhi: dayGzRaw % 12,
    dayMasterName: GAN[dayGanIdx],
    dayMasterWuxing: WUXING[dayMasterWx],
    dayMasterYinYang: GAN_YINYANG[dayGanIdx] === 0 ? '阳' : '阴',
    monthCommand: cmd,
    lichun: lichunThis,
    solar: {
      year: p.year, month: p.month, day: p.day, hour: p.hour, minute
    },
    lunar: lunar.solarToLunar(lunar.fromCst(p.year, p.month, p.day, 0, 0)),
    shengXiao: gz.SHENGXIAO[yearGzRaw % 12],
    constellation: gz.xingzuoOf(p.month, p.day),
    hourZhi: ZHI[hz],
    hourRange: gz.ZHI_HOUR[hz]
  };

  chart.wuxing = countWuxing(pillars);
  chart.scores = scoreChart(chart);
  chart.yongshen = pickYongshen(chart);
  chart.relations = analyzeRelations(pillars);
  chart.yun = computeYun(chart, chartTs, options);
  return chart;
}

function makePillar(pos, gzRaw, dayGanIdx, isHour) {
  const gan = gzRaw % 10;
  const zhi = gzRaw % 12;
  const hidden = ZHI_CANG[zhi].map((g, i) => ({
    gan: g,
    name: GAN[g],
    wuxing: WUXING[GAN_WUXING[g]],
    role: i === 0 ? '本气' : (i === 1 ? '中气' : '余气'),
    tenGod: gz.tenGod(dayGanIdx, g)
  }));
  return {
    pos,
    name: gz.ganZhiName(gzRaw),
    gan,
    zhi,
    ganName: GAN[gan],
    zhiName: ZHI[zhi],
    ganWuxing: WUXING[GAN_WUXING[gan]],
    zhiWuxing: WUXING[ZHI_WUXING[zhi]],
    tenGodOfGan: pos === '日' ? '日主' : gz.tenGod(dayGanIdx, gan),
    hidden,
    changSheng: gz.changSheng(dayGanIdx, zhi),
    shengxiao: gz.SHENGXIAO[zhi]
  };
}

/** 五行数量（天干计 1，地支本气计 1，中余气计 0.5） */
function countWuxing(pillars) {
  const w = [0, 0, 0, 0, 0];
  pillars.forEach((pl) => {
    w[GAN_WUXING[pl.gan]] += 1;
    pl.hidden.forEach((h, i) => {
      w[GAN_WUXING[h.gan]] += i === 0 ? 1 : 0.5;
    });
  });
  return WUXING.map((name, i) => ({ name, value: w[i] }));
}

/**
 * 日主强弱评分
 * 同党（比劫 + 印）vs 异党（食伤 + 财 + 官杀）
 */
function scoreChart(chart) {
  const dm = GAN_WUXING[chart.dayMasterGan];
  const w = [0, 0, 0, 0, 0];
  chart.pillars.forEach((pl, idx) => {
    let gw = 1;
    if (idx === 1) gw = 3;  // 月干权重
    if (idx === 2) gw = 1;
    w[GAN_WUXING[pl.gan]] += gw;
    pl.hidden.forEach((h, i) => {
      let hw = i === 0 ? 1.2 : 0.4;
      if (idx === 1) hw *= 1.6; // 月令
      if (idx === 2) hw *= 1.1;
      w[GAN_WUXING[h.gan]] += hw;
    });
  });

  const same = w[dm] + w[(dm + 4) % 5];        // 比劫 + 印
  const diff = w[(dm + 1) % 5] + w[(dm + 2) % 5] + w[(dm + 3) % 5]; // 食伤+财+官杀
  const total = same + diff || 1;
  const ratio = same / total;

  let level = '中和';
  if (ratio >= 0.66) level = '偏旺';
  else if (ratio >= 0.55) level = '稍旺';
  else if (ratio <= 0.34) level = '偏弱';
  else if (ratio <= 0.45) level = '稍弱';

  return {
    weights: w,
    same: Math.round(same * 10) / 10,
    diff: Math.round(diff * 10) / 10,
    ratio: Math.round(ratio * 1000) / 1000,
    level
  };
}

/** 喜用神：身弱喜印比，身旺喜财官食伤 */
function pickYongshen(chart) {
  const dm = GAN_WUXING[chart.dayMasterGan];
  const ratio = chart.scores.ratio;
  const elems = WUXING;
  const yin = elems[(dm + 4) % 5];
  const bijie = elems[dm];
  const shi = elems[(dm + 1) % 5];
  const cai = elems[(dm + 2) % 5];
  const guan = elems[(dm + 3) % 5];

  let favorable;
  let unfavorable;
  let reason;

  if (ratio < 0.45) {
    favorable = [yin, bijie];
    unfavorable = [guan, cai];
    reason = `日主${chart.dayMasterName}${chart.dayMasterWuxing}偏弱，需${yin}生身、${bijie}帮身扶助，忌${guan}${cai}过重耗身`;
  } else if (ratio > 0.58) {
    favorable = [cai, guan];
    unfavorable = [bijie, yin];
    reason = `日主${chart.dayMasterName}${chart.dayMasterWuxing}偏旺，宜用${cai}泄耗、${guan}约束，不宜再添${bijie}${yin}`;
  } else {
    favorable = [shi, cai];
    unfavorable = [];
    reason = `日主${chart.dayMasterName}${chart.dayMasterWuxing}中和，五行流通为主，喜${shi}${cai}顺势舒展`;
  }

  // 缺失五行补充判断
  const missing = chart.wuxing.filter((x) => x.value < 1.2).map((x) => x.name);

  const colors = { 木: '青绿、墨绿', 火: '赭红、琥珀', 土: '米驼、砂石', 金: '月白、银灰', 水: '黛蓝、深墨' };
  const dirs = { 木: '东方', 火: '南方', 土: '中宫/西南', 金: '西方', 水: '北方' };
  const nums = { 木: '3、8', 火: '2、7', 土: '5、10', 金: '4、9', 水: '1、6' };

  return {
    favorable,
    unfavorable,
    reason,
    missing,
    primary: favorable[0],
    colors: favorable.map((f) => colors[f]),
    directions: favorable.map((f) => dirs[f]),
    numbers: favorable.map((f) => nums[f])
  };
}

/** 地支刑冲合害 */
function analyzeRelations(pillars) {
  const list = [];
  for (let i = 0; i < 4; i++) {
    for (let j = i + 1; j < 4; j++) {
      const a = pillars[i];
      const b = pillars[j];
      if (gz.isChong(a.zhi, b.zhi)) list.push({ type: '冲', text: `${a.pos}${a.zhiName}${b.pos}${b.zhiName}`, from: a.pos, to: b.pos });
      else if (gz.isHe(a.zhi, b.zhi)) list.push({ type: '合', text: `${a.pos}${a.zhiName}${b.pos}${b.zhiName}`, from: a.pos, to: b.pos });
      else if (gz.isHai(a.zhi, b.zhi)) list.push({ type: '害', text: `${a.pos}${a.zhiName}${b.pos}${b.zhiName}`, from: a.pos, to: b.pos });
      else if (gz.isPo(a.zhi, b.zhi)) list.push({ type: '破', text: `${a.pos}${a.zhiName}${b.pos}${b.zhiName}`, from: a.pos, to: b.pos });
    }
  }
  const zhis = pillars.map((p) => p.zhi);
  const sanhe = gz.SANHE.filter((s) => s.zhi.every((z) => zhis.includes(z)));
  const sanhui = gz.SANHUI.filter((s) => s.zhi.every((z) => zhis.includes(z)));
  const sanxing = gz.SANXING.filter((s) => s.zhi.filter((z) => zhis.includes(z)).length >= 2);
  return { list, sanhe, sanhui, sanxing };
}

/* ---------------- 大运 ---------------- */

/**
 * 起运：阳男阴女顺行，阴男阳女逆行
 * 顺行 → 到下个月令节的距离；逆行 → 到上一个节的距离
 * 3 天折 1 年
 */
function computeYun(chart, birthTs, options) {
  const yearGan = chart.pillars[0].gan;
  const yangYear = GAN_YINYANG[yearGan] === 0;
  const male = chart.input.gender === 'male';
  const forward = (yangYear && male) || (!yangYear && !male);
  const monthGzRaw = gz.ganZhiIndex(chart.pillars[1].gan, chart.pillars[1].zhi);

  // 找相邻节
  const cmd = chart.monthCommand;
  let targetTs;
  let days;
  if (forward) {
    const nextIdx = (cmd.index + 1) % 12;
    const nextTermName = lunar.MONTH_TERMS[nextIdx];
    let yy = cmd.year;
    let t = lunar.getTerm(yy, nextTermName);
    if (!t || t <= birthTs) t = lunar.getTerm(yy + 1, nextTermName);
    targetTs = t;
    days = (targetTs - birthTs) / 86400000;
  } else {
    targetTs = cmd.ts;
    days = (birthTs - targetTs) / 86400000;
  }
  const startYears = days / 3;
  const startYearInt = Math.floor(startYears);
  const startMonthInt = Math.floor((startYears - startYearInt) * 12);

  const list = [];
  const startCst = lunar.toCst(targetTs);
  let age = startYearInt;
  for (let i = 1; i <= 10; i++) {
    const gzRaw = (monthGzRaw + (forward ? i : -i) * 1 + 60) % 60;
    const gan = gzRaw % 10;
    const zhi = gzRaw % 12;
    const startY = startCst.y + startYearInt + (i - 1) * 10 + Math.floor((startCst.m - 1 + startMonthInt) / 12);
    list.push({
      index: i,
      name: gz.ganZhiName(gzRaw),
      gan, zhi,
      ganName: GAN[gan],
      zhiName: ZHI[zhi],
      tenGod: gz.tenGod(chart.dayMasterGan, gan),
      zhiTenGod: gz.tenGod(chart.dayMasterGan, ZHI_CANG[zhi][0]),
      changSheng: gz.changSheng(chart.dayMasterGan, zhi),
      startAge: startYearInt + (i - 1) * 10,
      startYear: startY,
      endYear: startY + 9,
      isCurrent: false
    });
  }

  // 定位当前大运（以 2027 年为参考）
  const refYear = 2027;
  const current = list.find((d) => refYear >= d.startYear && refYear <= d.endYear) || list[0];
  current.isCurrent = true;

  return {
    forward,
    forwardText: forward ? '顺行' : '逆行',
    startAge: startYearInt,
    startMonth: startMonthInt,
    startDesc: `${startYearInt}岁${startMonthInt}个月起运`,
    startYear: startCst.y + startYearInt,
    targetTerm: lunar.toCst(targetTs),
    list,
    current
  };
}

module.exports = { buildChart, dayGanZhiIndex, countWuxing };
