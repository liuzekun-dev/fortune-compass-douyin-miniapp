const bazi = require('../../utils/bazi.js');
const fortune = require('../../utils/fortune.js');
const storage = require('../../utils/storage.js');
const shareCard = require('../../utils/share.js');
const auth = require('../../utils/auth.js');
const CONFIG = require('../../utils/config.js');

const WX_KEY = { 木: 'wood', 火: 'fire', 土: 'earth', 金: 'metal', 水: 'water' };
const TONE_CLASS = { 上升: 'tone-up', 平稳: 'tone-flat', 调整: 'tone-down' };
const MONTH_SHORT = ['正', '二', '三', '四', '五', '六', '七', '八', '九', '十', '冬', '腊'];

function pad(n) { return n < 10 ? '0' + n : '' + n; }

Page({
  data: {
    ready: false,
    loadingText: '正在解读命盘…',
    showShare: false,
    shareW: 300,
    shareH: 480,
    showAuth: false,
    phoneMask: ''
  },

  onLoad(options) {
    const app = getApp();
    const profile = app.globalData.profile || (storage.getLast() && storage.getLast().profile);

    if (!profile) {
      this.setData({ ready: false, loadingText: '没有找到你的信息，正在返回…' });
      setTimeout(() => tt.redirectTo({ url: '/pages/form/form' }), 900);
      return;
    }

    // ⚠️ 服务端校验：没通过手机号验证就不放行，直接回输入页
    this.gateThenInit(profile);
  },

  /** 先过服务端验证，再渲染 */
  gateThenInit(profile) {
    if (!CONFIG.AUTH_REQUIRED) {
      this.init(profile);
      return;
    }

    this.setData({ loadingText: '正在校验…' });

    auth.checkVerified()
      .then((r) => {
        if (r.verified) {
          this.setData({ phoneMask: r.phoneMask || '' });
          this.init(profile);
        } else {
          this.rejectToVerify('请先验证手机号');
        }
      })
      .catch((e) => {
        // 网络异常：也回退，避免绕过
        this.rejectToVerify(e && e.code === 'NETWORK' ? '网络异常，请检查网络' : '验证状态异常', true);
      });
  },

  rejectToVerify(reason, keepProfile) {
    const app = getApp();
    app.globalData.reading = null;
    this.setData({ ready: false, loadingText: reason + '，正在返回…' });
    tt.showToast({ title: reason, icon: 'none' });
    setTimeout(() => {
      if (keepProfile === false) {
        tt.redirectTo({ url: '/pages/form/form' });
      } else {
        // 回到转盘页，那里会弹出授权层
        tt.redirectTo({ url: '/pages/spin/spin' });
      }
    }, 900);
  },

  init(profile) {
    const app = getApp();
    let reading = app.globalData.reading;

    if (!reading) {
      try {
        const chart = bazi.buildChart(profile, {
          useTrueSolar: !!profile.useTrueSolar,
          longitude: profile.longitude || 120
        });
        reading = fortune.analyze(chart, profile);
        app.globalData.reading = reading;
      } catch (e) {
        console.error('[result] 排盘失败', e);
        this.setData({ loadingText: '解析出了点问题，请重新填写' });
        setTimeout(() => tt.redirectTo({ url: '/pages/form/form' }), 1200);
        return;
      }
    }

    this.reading = reading;
    this.profile = profile;
    this.buildView(reading);
  },

  /* ---------------- 结果页内的二次授权（token 中途失效时） ---------------- */
  onReauthSuccess() {
    this.setData({ showAuth: false });
    if (this.profile) this.gateThenInit(this.profile);
  },

  onReauthClose() {
    this.setData({ showAuth: false });
    this.rejectToVerify('未验证手机号', true);
  },

  onOpenAgreement() {
    tt.navigateTo({ url: '/pages/about/about?anchor=agreement' });
  },

  onOpenPrivacy() {
    tt.navigateTo({ url: '/pages/about/about?anchor=privacy' });
  },

  buildView(r) {
    const toneText = r.tone === '上升' ? '整体呈上升之势' : (r.tone === '调整' ? '宜蓄力调整节奏' : '宜守正稳步推进');

    // 领域卡片
    const wxMax = r.chart.wuxingMax || 1;
    const fields = r.fields.map((f, idx) => {
      const months = f.months.map((m, i) => {
        const toneClass = TONE_CLASS[fortune.levelOf(m.score).tone];
        return {
          short: MONTH_SHORT[i],
          score: m.score,
          h: Math.round(((m.score - 30) / 70) * 100),
          toneClass
        };
      });
      return {
        key: f.key,
        name: f.name,
        sub: f.sub,
        icon: f.icon,
        score: f.score,
        level: f.level,
        tone: f.tone,
        toneClass: TONE_CLASS[f.tone],
        text: f.text,
        action: f.action,
        months,
        open: idx === 0
      };
    });

    // 四柱
    const pillars = r.chart.pillars.map((p) => ({
      pos: p.pos,
      name: p.name,
      ganName: p.ganName,
      zhiName: p.zhiName,
      tenGod: p.tenGod,
      ganWxKey: WX_KEY[p.ganWuxing],
      zhiWxKey: WX_KEY[p.zhiWuxing],
      hiddenText: p.hidden.join(' '),
      changSheng: p.changSheng
    }));

    // 五行
    const wuxing = r.chart.wuxing.map((w) => ({
      name: w.name,
      key: WX_KEY[w.name],
      pct: Math.max(4, Math.round((w.value / wxMax) * 100)),
      text: w.value % 1 === 0 ? String(w.value) : w.value.toFixed(1)
    }));

    // 大运
    const yun = {
      current: r.yun.current,
      range: r.yun.range,
      startDesc: r.yun.startDesc,
      forward: r.yun.forward,
      ganGod: r.yun.ganGod,
      zhiGod: r.yun.zhiGod,
      favorText: r.yun.favor === '顺' ? '顺' : (r.yun.favor === '逆' ? '偏逆' : '平'),
      favorKey: r.yun.favor === '顺' ? 'good' : (r.yun.favor === '逆' ? 'bad' : 'flat'),
      list: r.yun.list
    };

    // 流年互动
    const interactions = (r.year.interactions || []).map((it) => ({
      type: it.type,
      typeKey: it.type === '冲' ? 'chong' : (it.type === '合' ? 'he' : 'hai'),
      title: it.title,
      text: it.text
    }));

    // 月份
    const months = r.months.map((m) => ({
      name: m.name,
      score: m.score,
      level: m.level,
      best: m.best,
      toneClass: TONE_CLASS[fortune.levelOf(m.score).tone]
    }));

    this.setData({
      ready: true,
      name: r.user.name || '有缘人',
      genderText: r.user.genderText,
      birthText: r.user.birthText,
      lunarText: r.user.lunarText,
      shengxiao: r.user.shengXiao,
      constellation: r.user.constellation,
      level: r.level,
      score: r.score,
      toneText,
      comboText: r.year.comboText,
      summary: r.year.summary,
      keywords: r.year.keywords,
      fields,
      pillars,
      dayMaster: r.chart.dayMaster,
      strength: r.chart.strength,
      wuxing,
      favorableText: r.chart.favorable.join('、'),
      unfavorableText: r.chart.unfavorable.length ? r.chart.unfavorable.join('、') : '无明显忌神',
      yongshenReason: r.chart.yongshenReason,
      yun,
      interactions,
      highlights: r.year.highlights,
      cautions: r.year.cautions.map((c) => ({ name: c.name, text: c.text })),
      luck: r.luck,
      months,
      disclaimer: r.disclaimer
    });
  },

  onToggleField(e) {
    const key = e.currentTarget.dataset.key;
    const fields = this.data.fields.map((f) => (f.key === key ? Object.assign({}, f, { open: !f.open }) : f));
    this.setData({ fields });
  },

  /* ---------------- 分享 ---------------- */
  onOpenShare() {
    if (!this.reading) return;
    const sys = tt.getSystemInfoSync();
    const ratio = sys.windowWidth / sys.windowHeight;
    const w = Math.min(620, sys.windowWidth * 0.86);
    const h = Math.round(w * 1.62);
    this.setData({ showShare: true, shareW: w, shareH: h }, () => {
      this.drawShare(w, h);
    });
  },

  onCloseShare() {
    this.setData({ showShare: false });
  },

  noop() {},

  drawShare(w, h) {
    const self = this;
    const query = tt.createSelectorQuery();
    query.select('#share').fields({ node: true, size: true }, (res) => {
      if (!res || !res.node) {
        tt.showToast({ title: '当前环境不支持生成图片', icon: 'none' });
        return;
      }
      const canvas = res.node;
      const ctx = canvas.getContext('2d');
      const dpr = sysPixelRatio();
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      ctx.scale(dpr, dpr);
      this.shareCanvas = canvas;

      shareCard.draw(ctx, w, h, this.reading, this.data);
    }).exec();
  },

  onSaveCard() {
    if (!this.shareCanvas) {
      tt.showToast({ title: '图片生成中，请稍候', icon: 'none' });
      return;
    }
    tt.showLoading({ title: '保存中' });
    tt.canvasToTempFilePath({
      canvas: this.shareCanvas,
      success: (res) => {
        tt.saveImageToPhotosAlbum({
          filePath: res.tempFilePath,
          success: () => {
            tt.hideLoading();
            tt.showToast({ title: '已保存到相册', icon: 'success' });
          },
          fail: (err) => {
            tt.hideLoading();
            const msg = (err && err.errMsg) || '';
            if (msg.indexOf('auth') >= 0 || msg.indexOf('deny') >= 0) {
              tt.showModal({
                title: '需要相册权限',
                content: '请在设置中允许保存图片到相册',
                confirmText: '去设置',
                success: (r) => { if (r.confirm) tt.openSetting && tt.openSetting(); }
              });
            } else {
              tt.showToast({ title: '保存失败，请重试', icon: 'none' });
            }
          }
        });
      },
      fail: () => {
        tt.hideLoading();
        tt.showToast({ title: '生成图片失败', icon: 'none' });
      }
    });
  },

  onShareDirect() {
    tt.showToast({ title: '点击右上角「···」分享给朋友', icon: 'none' });
  },

  onShareAppMessage() {
    return {
      title: `${this.data.name}的 2027 丁未年运势：${this.data.level} · ${this.data.score}分`,
      path: '/pages/index/index'
    };
  },

  /* ---------------- 导航 ---------------- */
  onAgain() {
    getApp().globalData.reading = null;
    tt.redirectTo({ url: '/pages/form/form' });
  },

  onBackHome() {
    tt.reLaunch({ url: '/pages/index/index' });
  }
});

function sysPixelRatio() {
  try {
    const info = tt.getSystemInfoSync();
    return info.pixelRatio || 2;
  } catch (e) {
    return 2;
  }
}
