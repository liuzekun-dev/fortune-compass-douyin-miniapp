const bazi = require('../../utils/bazi.js');
const fortune = require('../../utils/fortune.js');
const { drawCompass, normalizeGods } = require('../../utils/compass.js');
const storage = require('../../utils/storage.js');
const auth = require('../../utils/auth.js');
const CONFIG = require('../../utils/config.js');

const STEPS = [
  { key: 'a', text: '起四柱 · 校准节气' },
  { key: 'b', text: '定日主 · 辨强弱喜忌' },
  { key: 'c', text: '排大运 · 推十年流转' },
  { key: 'd', text: '交流年 · 丁未落宫' },
  { key: 'e', text: '归十神 · 关照五域' }
];

const TIPS = [
  '以立春为岁首，以节气定月令',
  '天干地支，两两相配，六十为一周',
  '五行流转，取用在于平衡',
  '大运十年一转，流年一年一变',
  '命由己造，运随心转'
];

Page({
  data: {
    name: '',
    genderText: '',
    birthText: '',
    canvasSize: 320,
    phase: 'spinning',
    showDone: false,
    comboText: '',
    steps: STEPS.map((s, i) => ({ key: s.key, text: s.text, state: i === 0 ? 'active' : '' })),
    tipText: TIPS[0],
    /** 是否已通过手机号验证 */
    verified: false,
    /** 授权弹层 */
    showAuth: false,
    banner: ''
  },

  onLoad(options) {
    const app = getApp();
    const profile = app.globalData.profile || (storage.getLast() && storage.getLast().profile);

    if (!profile) {
      tt.showToast({ title: '信息缺失，请重新填写', icon: 'none' });
      setTimeout(() => tt.redirectTo({ url: '/pages/form/form' }), 800);
      return;
    }

    const birthText = `${profile.year}.${pad(profile.month)}.${pad(profile.day)} ${pad(profile.hour)}:${pad(profile.minute)}${profile.unknownTime ? '（时辰不详）' : ''}`;

    this.profile = profile;
    this.setData({
      name: profile.name || '有缘人',
      genderText: profile.gender === 'male' ? '乾造' : '坤造',
      birthText
    });

    // 先算好结果，动画只是「呈现过程」
    try {
      const chart = bazi.buildChart(profile, {
        useTrueSolar: !!profile.useTrueSolar,
        longitude: profile.longitude || 120
      });
      const reading = fortune.analyze(chart, profile);
      this.reading = reading;

      // 十神环：用「流年天干 / 流年地支 / 大运天干 / 大运地支」四组十神循环铺满 12 格
      const four = [
        reading.year.ganGod, reading.year.zhiGod,
        reading.yun.ganGod, reading.yun.zhiGod
      ].map((g) => String(g).slice(0, 2));
      const ring = [];
      for (let i = 0; i < 12; i++) ring.push(four[i % 4]);
      this.tenGods = ring;
      storage.saveLast(profile, { score: reading.score, level: reading.level });
      this.setData({ comboText: reading.year.comboText });

      // ⚠️ 关键：未通过手机号验证前，不把结果写进 globalData
      // 这样即使用户用其他方式跳到结果页，结果页也会去服务端校验并拦回
      app.globalData.reading = null;
    } catch (e) {
      console.error('[spin] 排盘失败', e);
      tt.showToast({ title: '排盘出了点问题，请重试', icon: 'none' });
      setTimeout(() => tt.navigateBack(), 1200);
      return;
    }

    this.initCanvas();
    this.checkAuth();
  },

  /** 查询当前设备是否已通过手机号验证（以服务端为准） */
  checkAuth() {
    if (!CONFIG.AUTH_REQUIRED) {
      this.setData({ verified: true });
      return;
    }
    auth.checkVerified()
      .then((r) => {
        this.setData({ verified: !!r.verified, banner: '' });
      })
      .catch(() => {
        // 网络异常不阻塞观看动画，点击时再提示
        this.setData({ verified: false });
      });
  },

  onReady() {
    this.start();
  },

  onUnload() {
    this.destroy();
  },

  onHide() {
    this.destroy();
  },

  /* ---------------- Canvas ---------------- */
  initCanvas() {
    const self = this;
    const query = tt.createSelectorQuery();
    query.select('#compass').fields({ node: true, size: true }, (res) => {
      if (!res || !res.node) {
        // 部分基础库不支持 node，退化为标记
        self.canvasReady = false;
        return;
      }
      const canvas = res.node;
      const ctx = canvas.getContext('2d');
      const dpr = (tt.getSystemInfoSync && tt.getSystemInfoSync().pixelRatio) || 2;
      const w = res.width;
      const h = res.height;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      ctx.scale(dpr, dpr);

      self.canvas = canvas;
      self.ctx = ctx;
      self.cw = w;
      self.ch = h;
      self.canvasReady = true;
      self.render(0);
    }).exec();
  },

  render(progress) {
    if (!this.canvasReady) return;
    drawCompass(this.ctx, {
      size: this.cw,
      rotation: this.rotation || 0,
      tenGods: this.tenGods,
      glow: this.glow,
      pulse: this.pulse,
      progress,
      highlightIndex: this.highlight
    });
  },

  /* ---------------- 动画 ---------------- */
  start() {
    const self = this;
    const total = 4200;
    const t0 = Date.now();

    this.rotation = 0;
    this.glow = 0.3;
    this.pulse = 0;

    // 步骤推进
    const stepTimes = [0, 800, 1560, 2320, 3080, 3800];
    stepTimes.forEach((t, idx) => {
      this.stepTimers = this.stepTimers || [];
      this.stepTimers.push(setTimeout(() => {
        if (this.destroyed) return;
        self.setData({
          steps: STEPS.map((s, i) => ({
            key: s.key,
            text: s.text,
            state: i < idx ? 'done' : 'active'
          })),
          tipText: TIPS[Math.min(idx, TIPS.length - 1)]
        });
      }, t));
    });

    const tick = () => {
      if (this.destroyed) return;
      const now = Date.now();
      const el = now - t0;
      const p = Math.min(1, el / total);

      // 缓出旋转：先快后慢，最后轻轻回正
      const ease = 1 - Math.pow(1 - p, 2.6);
      this.rotation = ease * Math.PI * 2 * 2.4;

      // 由内向外展开
      const prog = Math.min(1, p / 0.86);

      // 光晕随进度增强
      this.glow = 0.25 + p * 0.6;
      this.pulse = (Math.sin(el / 260) + 1) / 2;
      this.highlight = p > 0.6 ? Math.floor((el / 300) % 12) : -1;

      this.render(prog);
      this.lastP = p;

      if (p < 1) {
        this.raf = setTimeout(tick, 16);
      } else {
        this.finish();
      }
    };
    this.raf = setTimeout(tick, 16);
  },

  finish() {
    if (this.destroyed) return;
    this.clearTimer();
    this.rotation = Math.PI * 2 * 2.4;
    this.render(1);

    // 最后转一圈归位
    const self = this;
    const t0 = Date.now();
    const settle = () => {
      if (self.destroyed) return;
      const el = Date.now() - t0;
      const q = Math.min(1, el / 700);
      const e = 1 - Math.pow(1 - q, 3);
      self.rotation = Math.PI * 2 * 2.4 + Math.PI * 2 * 0.25 * e;
      self.glow = 0.85 - q * 0.25;
      self.highlight = -1;
      self.render(1);
      if (q < 1) {
        self.timer2 = setTimeout(settle, 16);
      }
    };
    this.timer2 = setTimeout(settle, 16);

    this.setData({
      phase: 'done',
      steps: STEPS.map((s) => ({ key: s.key, text: s.text, state: 'done' }))
    });
    setTimeout(() => this.setData({ showDone: true }), 260);
  },

  clearTimer() {
    if (this.raf) { clearTimeout(this.raf); this.raf = null; }
    if (this.timer2) { clearTimeout(this.timer2); this.timer2 = null; }
    if (this.stepTimers) {
      this.stepTimers.forEach((t) => clearTimeout(t));
      this.stepTimers = [];
    }
  },

  destroy() {
    this.destroyed = true;
    this.clearTimer();
  },

  /* ---------------- 交互 ---------------- */

  /** 点击「查看解析」：先验证，通过后才放出结果 */
  onGoResult() {
    if (!this.reading) {
      tt.redirectTo({ url: '/pages/result/result' });
      return;
    }

    if (!CONFIG.AUTH_REQUIRED || this.data.verified) {
      this.unlockAndGo();
      return;
    }

    // 未验证：打开授权弹层
    this.setData({ showAuth: true, banner: '' });
  },

  /** 验证成功后真正放行 */
  unlockAndGo() {
    const app = getApp();
    app.globalData.reading = this.reading;
    app.globalData.verified = true;
    this.setData({ verified: true, showAuth: false });
    tt.redirectTo({ url: '/pages/result/result' });
  },

  onAuthSuccess(e) {
    const detail = e && e.detail ? e.detail : {};
    this.setData({ showAuth: false, verified: true });
    tt.showToast({ title: '验证成功', icon: 'success', duration: 1200 });
    setTimeout(() => this.unlockAndGo(), 320);
  },

  onAuthClose() {
    this.setData({ showAuth: false, banner: '未验证手机号，暂时无法查看解析结果' });
    // 回到可重试状态：让底部按钮重新出现
    this.setData({ phase: 'done', showDone: true });
  },

  onOpenAgreement() {
    tt.navigateTo({ url: '/pages/about/about?anchor=agreement' });
  },

  onOpenPrivacy() {
    tt.navigateTo({ url: '/pages/about/about?anchor=privacy' });
  },

  onSkip() {
    this.clearTimer();
    this.destroyed = false;
    this.finish();
    const self = this;
    setTimeout(() => { if (!self.destroyed) self.onGoResult(); }, 400);
  },

  onShareAppMessage() {
    return {
      title: '2027 丁未年 · 转一转命盘，看看你的流年',
      path: '/pages/index/index'
    };
  }
});

function pad(n) { return n < 10 ? '0' + n : '' + n; }
