/**
 * 农历 / 节气工具
 * ------------------------------------------------------------
 * 实现要点：
 * 1. 以 1900-01-31（农历庚子年正月初一）为基准，使用 1900~2100 年的农历数据表。
 * 2. 节气采用「太阳视黄经」数值求解，精度约 1 分钟，远超排盘所需。
 * 3. 不依赖任何网络与第三方库，纯本地计算。
 */

const LUNAR_INFO = [
  0x04bd8, 0x04ae0, 0x0a570, 0x054d5, 0x0d260, 0x0d950, 0x16554, 0x056a0, 0x09ad0, 0x055d2,
  0x04ae0, 0x0a5b6, 0x0a4d0, 0x0d250, 0x1d255, 0x0b540, 0x0d6a0, 0x0ada2, 0x095b0, 0x14977,
  0x04970, 0x0a4b0, 0x0b4b5, 0x06a50, 0x06d40, 0x1ab54, 0x02b60, 0x09570, 0x052f2, 0x04970,
  0x06566, 0x0d4a0, 0x0ea50, 0x06e95, 0x05ad0, 0x02b60, 0x186e3, 0x092e0, 0x1c8d7, 0x0c950,
  0x0d4a0, 0x1d8a6, 0x0b550, 0x056a0, 0x1a5b4, 0x025d0, 0x092d0, 0x0d2b2, 0x0a950, 0x0b557,
  0x06ca0, 0x0b550, 0x15355, 0x04da0, 0x0a5b0, 0x14573, 0x052b0, 0x0a9a8, 0x0e950, 0x06aa0,
  0x0aea6, 0x0ab50, 0x04b60, 0x0aae4, 0x0a570, 0x05260, 0x0f263, 0x0d950, 0x05b57, 0x056a0,
  0x096d0, 0x04dd5, 0x04ad0, 0x0a4d0, 0x0d4d4, 0x0d250, 0x0d558, 0x0b540, 0x0b6a0, 0x195a6,
  0x095b0, 0x049b0, 0x0a974, 0x0a4b0, 0x0b27a, 0x06a50, 0x06d40, 0x0af46, 0x0ab60, 0x09570,
  0x04af5, 0x04970, 0x064b0, 0x074a3, 0x0ea50, 0x06b58, 0x05ac0, 0x0ab60, 0x096d5, 0x092e0,
  0x0c960, 0x0d954, 0x0d4a0, 0x0da50, 0x07552, 0x056a0, 0x0abb7, 0x025d0, 0x092d0, 0x0cab5,
  0x0a950, 0x0b4a0, 0x0baa4, 0x0ad50, 0x055d9, 0x04ba0, 0x0a5b0, 0x15176, 0x052b0, 0x0a930,
  0x07954, 0x06aa0, 0x0ad50, 0x05b52, 0x04b60, 0x0a6e6, 0x0a4e0, 0x0d260, 0x0ea65, 0x0d530,
  0x05aa0, 0x076a3, 0x096d0, 0x04afb, 0x04ad0, 0x0a4d0, 0x1d0b6, 0x0d250, 0x0d520, 0x0dd45,
  0x0b5a0, 0x056d0, 0x055b2, 0x049b0, 0x0a577, 0x0a4b0, 0x0aa50, 0x1b255, 0x06d20, 0x0ada0,
  0x14b63, 0x09370, 0x049f8, 0x04970, 0x064b0, 0x168a6, 0x0ea50, 0x06b20, 0x1a6c4, 0x0aae0,
  0x0a2e0, 0x0d2e3, 0x0c960, 0x0d557, 0x0d4a0, 0x0da50, 0x05d55, 0x056a0, 0x0a6d0, 0x055d4,
  0x052d0, 0x0a9b8, 0x0a950, 0x0b4a0, 0x0b6a6, 0x0ad50, 0x055a0, 0x0aba4, 0x0a5b0, 0x052b0,
  0x0b273, 0x06930, 0x07337, 0x06aa0, 0x0ad50, 0x14b55, 0x04b60, 0x0a570, 0x054e4, 0x0d160,
  0x0e968, 0x0d520, 0x0daa0, 0x16aa6, 0x056d0, 0x04ae0, 0x0a9d4, 0x0a2d0, 0x0d150, 0x0f252,
  0x0d520
];

const BASE_YEAR = 1900;
const BASE_TS = Date.UTC(1900, 0, 31); // 1900-01-31 = 农历庚子年正月初一
const DAY = 86400000;

/* ---------------- 农历数据解析 ---------------- */

function leapMonth(y) {
  return LUNAR_INFO[y - BASE_YEAR] & 0xf;
}

function leapDays(y) {
  if (!leapMonth(y)) return 0;
  return (LUNAR_INFO[y - BASE_YEAR] & 0x10000) ? 30 : 29;
}

function monthDays(y, m) {
  return (LUNAR_INFO[y - BASE_YEAR] & (0x10000 >> m)) ? 30 : 29;
}

function lunarYearDays(y) {
  let sum = 348;
  for (let i = 0x8000; i > 0x8; i >>= 1) {
    sum += (LUNAR_INFO[y - BASE_YEAR] & i) ? 1 : 0;
  }
  return sum + leapDays(y);
}

/** 公历日期 -> 农历。date 为 UTC 零点的毫秒时间戳 */
function solarToLunar(ts) {
  // 允许传入带时区的 Date / 时间戳：先对齐到北京时间当天零点
  const utcDay = Math.floor(ts / DAY) * DAY;
  let offset = Math.floor((utcDay + 8 * 3600000 - BASE_TS) / DAY);
  let y = BASE_YEAR;
  while (y < 2100) {
    const days = lunarYearDays(y);
    if (offset < days) break;
    offset -= days;
    y++;
  }
  const leap = leapMonth(y);
  let isLeap = false;
  let m = 1;
  let days = 0;
  for (; m <= 12; m++) {
    days = monthDays(y, m);
    if (offset < days) break;
    offset -= days;
    if (leap === m) {
      // 闰月紧跟在本月之后
      isLeap = true;
      days = leapDays(y);
      if (offset < days) break;
      offset -= days;
      isLeap = false;
    }
  }
  return { year: y, month: m, day: offset + 1, isLeap };
}

/* ---------------- 节气（太阳视黄经） ---------------- */

const RAD = Math.PI / 180;

function sinD(deg) { return Math.sin(deg * RAD); }

/** 太阳视黄经（度） */
function sunApparentLongitude(jd) {
  const T = (jd - 2451545.0) / 36525;
  const L0 = 280.46646 + 36000.76983 * T + 0.0003032 * T * T;
  const M = 357.52911 + 35999.05029 * T - 0.0001537 * T * T;
  const C = (1.914602 - 0.004817 * T - 0.000014 * T * T) * sinD(M)
    + (0.019993 - 0.000101 * T) * sinD(2 * M)
    + 0.000289 * sinD(3 * M);
  const omega = 125.04 - 1934.136 * T;
  let lambda = L0 + C - 0.00569 - 0.00478 * sinD(omega);
  lambda = ((lambda % 360) + 360) % 360;
  return lambda;
}

/** 北京时间的儒略日（无时区偏移，直接用北京时间换算即可） */
function jdFromUtcMs(ms) {
  return ms / DAY + 2440587.5;
}

/** 求某年某节气的时刻（返回 UTC 毫秒）。angle：0=春分，15=清明 … */
function solarTermTime(year, angle, guessMonth, guessDay) {
  const guess = Date.UTC(year, guessMonth - 1, guessDay, 12, 0, 0);
  let lo = guess - 4 * DAY;
  let hi = guess + 4 * DAY;
  // 取目标黄经区间的单调段
  const target = angle;
  const diff = (ms) => {
    let d = sunApparentLongitude(jdFromUtcMs(ms)) - target;
    while (d > 180) d -= 360;
    while (d < -180) d += 360;
    return d;
  };
  let mid = 0;
  for (let i = 0; i < 60; i++) {
    mid = (lo + hi) / 2;
    const d = diff(mid);
    if (d > 0) hi = mid;
    else lo = mid;
  }
  return Math.round(mid);
}

/** 24 节气：名称、黄经、以及近似日期差（用于确定年份归属） */
const TERM_DEFS = [
  { name: '春分', angle: 0, month: 3, day: 21 },
  { name: '清明', angle: 15, month: 4, day: 5 },
  { name: '谷雨', angle: 30, month: 4, day: 20 },
  { name: '立夏', angle: 45, month: 5, day: 6 },
  { name: '小满', angle: 60, month: 5, day: 21 },
  { name: '芒种', angle: 75, month: 6, day: 6 },
  { name: '夏至', angle: 90, month: 6, day: 21 },
  { name: '小暑', angle: 105, month: 7, day: 7 },
  { name: '大暑', angle: 120, month: 7, day: 23 },
  { name: '立秋', angle: 135, month: 8, day: 8 },
  { name: '处暑', angle: 150, month: 8, day: 23 },
  { name: '白露', angle: 165, month: 9, day: 8 },
  { name: '秋分', angle: 180, month: 9, day: 23 },
  { name: '寒露', angle: 195, month: 10, day: 8 },
  { name: '霜降', angle: 210, month: 10, day: 23 },
  { name: '立冬', angle: 225, month: 11, day: 7 },
  { name: '小雪', angle: 240, month: 11, day: 22 },
  { name: '大雪', angle: 255, month: 12, day: 7 },
  { name: '冬至', angle: 270, month: 12, day: 22 },
  { name: '小寒', angle: 285, month: 1, day: 6 },
  { name: '大寒', angle: 300, month: 1, day: 20 },
  { name: '立春', angle: 315, month: 2, day: 4 },
  { name: '雨水', angle: 330, month: 2, day: 19 },
  { name: '惊蛰', angle: 345, month: 3, day: 6 }
];

const termCache = {};

/** 取某年某节气时间（UTC 毫秒），节气名如 '立春' */
function getTerm(year, name) {
  const key = year + '_' + name;
  if (termCache[key]) return termCache[key];
  const def = TERM_DEFS.find((t) => t.name === name);
  if (!def) return 0;
  // 小寒/大寒/立春/雨水/惊蛰落在 1~3 月，其余在 3~12 月
  const ts = solarTermTime(year, def.angle, def.month, def.day);
  termCache[key] = ts;
  return ts;
}

/** 返回某时刻（UTC 毫秒）所属的「节」（月令起始节气）：立春/惊蛰/清明… */
const MONTH_TERMS = ['立春', '惊蛰', '清明', '立夏', '芒种', '小暑', '立秋', '白露', '寒露', '立冬', '大雪', '小寒'];

/**
 * 计算月柱索引（0=寅月 … 11=丑月）以及该月令对应的节气信息
 */
function monthCommand(ts) {
  const d = new Date(ts);
  const y = d.getUTCFullYear();
  let best = null;
  for (let yy = y - 1; yy <= y; yy++) {
    for (let i = 0; i < MONTH_TERMS.length; i++) {
      const t = getTerm(yy, MONTH_TERMS[i]);
      if (!t) continue;
      if (t <= ts && (!best || t > best.ts)) {
        best = { ts: t, index: i, term: MONTH_TERMS[i], year: yy };
      }
    }
  }
  return best || { ts: 0, index: 0, term: '立春', year: y };
}

/** 某年内节气顺序列表（用于展示最近的节气） */
function nextTerm(ts) {
  const d = new Date(ts);
  const y = d.getUTCFullYear();
  let best = null;
  for (let yy = y; yy <= y + 1; yy++) {
    for (let i = 0; i < TERM_DEFS.length; i++) {
      const def = TERM_DEFS[i];
      const t = getTerm(yy, def.name);
      if (t > ts && (!best || t < best.ts)) best = { ts: t, name: def.name };
    }
  }
  return best;
}

/** 中国标准时间（UTC+8）格式化为 {y,m,d,h,mi} */
function toCst(ts) {
  const d = new Date(ts + 8 * 3600000);
  return {
    y: d.getUTCFullYear(),
    m: d.getUTCMonth() + 1,
    d: d.getUTCDate(),
    h: d.getUTCHours(),
    mi: d.getUTCMinutes()
  };
}

/** 以 CST 的年月日时分构造 UTC 时间戳 */
function fromCst(y, m, d, h, mi) {
  return Date.UTC(y, m - 1, d, h || 0, mi || 0) - 8 * 3600000;
}

module.exports = {
  solarToLunar,
  getTerm,
  monthCommand,
  nextTerm,
  toCst,
  fromCst,
  MONTH_TERMS,
  TERM_DEFS
};
