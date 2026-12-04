/**
 * 干支 / 五行 / 十神 基础表
 */

const GAN = ['甲', '乙', '丙', '丁', '戊', '己', '庚', '辛', '壬', '癸'];
const ZHI = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'];

/** 天干五行 */
const GAN_WUXING = [0, 0, 1, 1, 2, 2, 3, 3, 4, 4]; // 0木 1火 2土 3金 4水
const ZHI_WUXING = [4, 2, 0, 0, 2, 1, 1, 2, 3, 3, 2, 4];

/** 天干阴阳：0 阳 1 阴 */
const GAN_YINYANG = [0, 1, 0, 1, 0, 1, 0, 1, 0, 1];

const WUXING = ['木', '火', '土', '金', '水'];

const SHENGXIAO = ['鼠', '牛', '虎', '兔', '龙', '蛇', '马', '羊', '猴', '鸡', '狗', '猪'];

const XINGZUO = [
  { name: '摩羯座', from: [12, 22], to: [1, 19] },
  { name: '水瓶座', from: [1, 20], to: [2, 18] },
  { name: '双鱼座', from: [2, 19], to: [3, 20] },
  { name: '白羊座', from: [3, 21], to: [4, 19] },
  { name: '金牛座', from: [4, 20], to: [5, 20] },
  { name: '双子座', from: [5, 21], to: [6, 21] },
  { name: '巨蟹座', from: [6, 22], to: [7, 22] },
  { name: '狮子座', from: [7, 23], to: [8, 22] },
  { name: '处女座', from: [8, 23], to: [9, 22] },
  { name: '天秤座', from: [9, 23], to: [10, 23] },
  { name: '天蝎座', from: [10, 24], to: [11, 22] },
  { name: '射手座', from: [11, 23], to: [12, 21] }
];

const ZHI_HOUR = ['子时 23:00-00:59', '丑时 01:00-02:59', '寅时 03:00-04:59', '卯时 05:00-06:59',
  '辰时 07:00-08:59', '巳时 09:00-10:59', '午时 11:00-12:59', '未时 13:00-14:59',
  '申时 15:00-16:59', '酉时 17:00-18:59', '戌时 19:00-20:59', '亥时 21:00-22:59'];

/** 地支长生 12 阶段 */
const CHANGSHENG = ['长生', '沐浴', '冠带', '临官', '帝旺', '衰', '病', '死', '墓', '绝', '胎', '养'];

/** 地支藏干：[主气, 中气, 余气] */
const ZHI_CANG = [
  [9],           // 子 癸
  [5, 9, 7],     // 丑 己癸辛
  [0, 2, 4],     // 寅 甲丙戊
  [1],           // 卯 乙
  [4, 1, 9],     // 辰 戊乙癸
  [2, 4, 6],     // 巳 丙戊庚
  [3, 5],        // 午 丁己
  [5, 3, 1],     // 未 己丁乙
  [6, 8, 4],     // 申 庚壬戊
  [7],           // 酉 辛
  [4, 7, 3],     // 戌 戊辛丁
  [8, 0]         // 亥 壬甲
];

/** 十二地支对应的月份（数字月份，节气区间） */
const JIEQI_MONTH = ['1月小寒', '2月立春', '3月惊蛰', '4月清明', '5月立夏', '6月芒种',
  '7月小暑', '8月立秋', '9月白露', '10月寒露', '11月立冬', '12月大雪'];

/* ---------------- 计算函数 ---------------- */

/** 六十甲子序号（0=甲子） */
function ganZhiIndex(g, z) {
  for (let i = 0; i < 60; i++) {
    if (i % 10 === g && i % 12 === z) return i;
  }
  return 0;
}

/** 六十甲子名称 */
function ganZhiName(index) {
  const i = ((index % 60) + 60) % 60;
  return GAN[i % 10] + ZHI[i % 12];
}

/** 十神：日主干 vs 目标干 */
function tenGod(dayGan, targetGan) {
  const dW = GAN_WUXING[dayGan];
  const tW = GAN_WUXING[targetGan];
  const same = GAN_YINYANG[dayGan] === GAN_YINYANG[targetGan];
  const rel = (tW - dW + 5) % 5;
  // 0:同(比劫) 1:我生(食伤) 2:我克(财) 3:克我(官杀) 4:生我(印)
  const mapping = [
    ['比肩', '劫财'],
    ['食神', '伤官'],
    ['偏财', '正财'],
    ['七杀', '正官'],
    ['偏印', '正印']
  ];
  return mapping[rel][same ? 0 : 1];
}

/** 十二长生：dayGan 在 targetZhi 的状态 */
function changSheng(gan, zhi) {
  // 阳干顺行，阴干逆行。起点：甲亥 乙午 丙寅 丁酉 戊寅 己酉 庚巳 辛子 壬申 癸卯
  const start = [11, 6, 2, 9, 2, 9, 5, 0, 8, 3];
  const yang = GAN_YINYANG[gan] === 0;
  const offset = yang ? (zhi - start[gan] + 12) % 12 : (start[gan] - zhi + 12) % 12;
  return CHANGSHENG[offset];
}

/** 地支六冲 */
function isChong(a, b) { return (a - b + 12) % 12 === 6; }
/** 地支六合 */
const LIUHE = [[0, 1], [2, 11], [3, 10], [4, 9], [5, 8], [6, 7]];
function isHe(a, b) { return LIUHE.some((p) => (p[0] === a && p[1] === b) || (p[1] === a && p[0] === b)); }
/** 地支三合局 */
const SANHE = [
  { zhi: [8, 0, 4], wuxing: 4, name: '申子辰 水局' },
  { zhi: [11, 3, 7], wuxing: 0, name: '亥卯未 木局' },
  { zhi: [2, 6, 10], wuxing: 1, name: '寅午戌 火局' },
  { zhi: [5, 9, 1], wuxing: 3, name: '巳酉丑 金局' }
];
/** 地支三会 */
const SANHUI = [
  { zhi: [2, 3, 4], wuxing: 0, name: '寅卯辰 会木' },
  { zhi: [5, 6, 7], wuxing: 1, name: '巳午未 会火' },
  { zhi: [8, 9, 10], wuxing: 3, name: '申酉戌 会金' },
  { zhi: [11, 0, 1], wuxing: 4, name: '亥子丑 会水' }
];
/** 地支相刑 */
const SANXING = [
  { zhi: [2, 5, 8], name: '寅巳申 无恩之刑' },
  { zhi: [1, 10, 7], name: '丑戌未 恃势之刑' },
  { zhi: [0, 3], name: '子卯 无礼之刑' }
];
/** 地支相害 */
const LIUHAI = [[0, 7], [1, 6], [2, 5], [3, 4], [8, 11], [9, 10]];
function isHai(a, b) { return LIUHAI.some((p) => (p[0] === a && p[1] === b) || (p[1] === a && p[0] === b)); }
/** 地支相破 */
const LIUPO = [[0, 9], [1, 4], [2, 11], [3, 6], [5, 8], [7, 10]];
function isPo(a, b) { return LIUPO.some((p) => (p[0] === a && p[1] === b) || (p[1] === a && p[0] === b)); }

function xingzuoOf(month, day) {
  for (let i = 0; i < XINGZUO.length; i++) {
    const z = XINGZUO[i];
    const [fm, fd] = z.from;
    const [tm, td] = z.to;
    if (fm <= tm) {
      if ((month > fm || (month === fm && day >= fd)) && (month < tm || (month === tm && day <= td))) return z.name;
    } else {
      if ((month === fm && day >= fd) || (month === tm && day <= td)) return z.name;
    }
  }
  return '摩羯座';
}

module.exports = {
  GAN, ZHI, GAN_WUXING, ZHI_WUXING, GAN_YINYANG, WUXING, SHENGXIAO, XINGZUO,
  ZHI_HOUR, CHANGSHENG, ZHI_CANG, JIEQI_MONTH,
  ganZhiIndex, ganZhiName, tenGod, changSheng,
  isChong, isHe, isHai, isPo, SANHE, SANHUI, SANXING, LIUHE,
  xingzuoOf
};
