const copy = require('../../utils/copy.js');
const storage = require('../../utils/storage.js');
const auth = require('../../utils/auth.js');

Page({
  data: {
    phoneMask: '',
    disclaimer: [
      '本结果依据传统命理排盘规则（四柱八字、十神、大运流年）生成，属于民俗文化解读，不构成任何医疗、投资、法律或人生决策建议。',
      '同一出生信息每次计算结果一致；不同流派对时辰边界、晚子时等规则处理不同，结果可能存在差异。',
      '出生信息仅保存在你的手机本地，不上传服务器；手机号仅在验证身份时使用，加密存储。',
      '人生由你自己决定，请以现实条件与专业意见为准。'
    ],
    methods: [
      {
        key: 'bazi',
        title: '四柱八字',
        text: '以立春为岁首定年柱，以节气（立春、惊蛰、清明…）为界定月柱，按历法算出日柱与时柱。出生时间位于两节气交界时，结果可能与其它工具相差一天。'
      },
      {
        key: 'tenGod',
        title: '十神与强弱',
        text: '以日柱天干为「日主」，推出生克关系形成的十神（正财、偏财、正官、七杀、正印…）；再按天干、地支藏干与月令权重综合评分，判断日主偏旺或偏弱，据此取喜用神。'
      },
      {
        key: 'dayun',
        title: '大运与流年',
        text: '阳年男、阴年女顺行，阴年男、阳年女逆行；出生到相邻节气的天数，三天折算一年得出起运时间。2027 年为丁未年，丁为阴火、未为阴土，与你的大运干支共同作用形成年度解读。'
      },
      {
        key: 'score',
        title: '分数说明',
        text: '五域分数由「流年十神 × 大运十神 × 喜用神是否到位 × 命局冲合」四部分推得，同一份出生信息每次结果完全一致，不是随机数。分数越高代表该方向相对更有发挥空间，并不代表命运好坏。'
      },
      {
        key: 'solar',
        title: '真太阳时',
        text: '北京时间以 120°E 为基准。选择真太阳时后，会按你选择的城市经度每度修正 4 分钟，更接近当地实际太阳时。'
      },
      {
        key: 'privacy',
        title: '数据在哪里跑',
        text: '命盘与运势计算 100% 在你的手机上完成，出生信息不上传。服务器只保存「手机号（加密）+ 是否已验证」，用于识别你已通过校验。'
      }
    ],
    faqs: [
      {
        q: '为什么需要验证手机号？',
        a: '用于确认是真实用户在使用，并让你在本设备上长期免重复授权。手机号加密存储，只用于身份校验，不发送营销短信。'
      },
      {
        q: '我的出生信息会被上传吗？',
        a: '不会。排盘与运势计算全部在手机本地完成，服务器拿不到你的出生日期与时辰，也拿不到你填写的姓名。'
      },
      {
        q: '同一天出生，为什么结果不一样？',
        a: '时辰不同，时柱就不同；时柱参与十神与冲合判断，所以结果会有差异。另外性别决定大运顺逆，也会影响结论。'
      },
      {
        q: '不知道自己几点出生怎么办？',
        a: '可以选择「时辰不详」，系统按午时起盘。年、月、日三柱仍然准确，时柱相关的判断仅供参考。'
      },
      {
        q: '结果会变吗？',
        a: '不会。同一份出生信息每次计算结果完全一致，是确定性推演，不是随机抽签。'
      },
      {
        q: '验证一次能管多久？',
        a: '默认 90 天。到期后需要重新授权一次。你也可以随时在下方「退出验证状态」。'
      }
    ]
  },

  onLoad(options) {
    const opt = options || {};
    // 从授权弹层跳过来时，滚动到对应区块
    if (opt.anchor === 'privacy' || opt.anchor === 'agreement') {
      this._anchor = opt.anchor;
      setTimeout(() => {
        tt.pageScrollTo && tt.pageScrollTo({ selector: '#' + opt.anchor, duration: 300, fail() {} });
      }, 400);
    }
    this.refreshMask();
  },

  onShow() {
    this.refreshMask();
  },

  refreshMask() {
    const t = auth.getToken();
    this.setData({ phoneMask: (t && t.phoneMask) || '' });
  },

  onClear() {
    tt.showModal({
      title: '清除本机记录',
      content: '将删除保存在本机的上次生日信息与访问凭证，服务器端手机号记录不受影响。',
      confirmText: '清除',
      confirmColor: '#B4795E',
      success: (res) => {
        if (!res.confirm) return;
        storage.clearLast();
        auth.clearToken();
        const app = getApp();
        app.globalData.profile = null;
        app.globalData.reading = null;
        this.setData({ phoneMask: '' });
        tt.showToast({ title: '已清除', icon: 'success' });
        setTimeout(() => tt.navigateBack(), 700);
      }
    });
  },

  onLogout() {
    tt.showModal({
      title: '退出验证状态',
      content: '退出后需要重新授权手机号才能查看解析。',
      confirmText: '退出',
      confirmColor: '#B4795E',
      success: (res) => {
        if (!res.confirm) return;
        auth.logout()
          .catch(() => {})
          .then(() => {
            this.setData({ phoneMask: '' });
            tt.showToast({ title: '已退出', icon: 'success' });
          });
      }
    });
  }
});
