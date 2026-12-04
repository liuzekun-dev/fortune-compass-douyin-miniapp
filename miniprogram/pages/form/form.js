const lunar = require('../../utils/lunar.js');
const gz = require('../../utils/ganzhi.js');
const storage = require('../../utils/storage.js');

const CITIES = [
  { name: '北京', lng: 116.4 },
  { name: '上海', lng: 121.5 },
  { name: '广州', lng: 113.3 },
  { name: '深圳', lng: 114.1 },
  { name: '成都', lng: 104.1 },
  { name: '西安', lng: 108.9 },
  { name: '武汉', lng: 114.3 },
  { name: '杭州', lng: 120.2 },
  { name: '哈尔滨', lng: 126.6 },
  { name: '乌鲁木齐', lng: 87.6 },
  { name: '昆明', lng: 102.7 },
  { name: '香港', lng: 114.2 }
];

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function pad(n) { return n < 10 ? '0' + n : '' + n; }

Page({
  data: {
    name: '',
    gender: 'male',
    date: '1995-08-15',
    time: '12:00',
    unknownTime: false,
    trueSolar: false,
    city: '北京',
    longitude: 116.4,
    cities: CITIES,

    minDate: '1930-01-01',
    maxDate: '2026-12-31',

    dateY: '1995',
    dateM: '08',
    dateD: '15',
    weekday: '周二',
    shichen: '午时',
    lunarPreview: '',
    solarOffsetText: '0 分钟',
    focusField: '',
    canSubmit: false,
    error: ''
  },

  onLoad() {
    // 若已有上次输入，回填
    const last = storage.getLast();
    if (last && last.profile) {
      const p = last.profile;
      this.setData({
        name: p.name || '',
        gender: p.gender || 'male',
        date: `${p.year}-${pad(p.month)}-${pad(p.day)}`,
        time: `${pad(p.hour)}:${pad(p.minute)}`
      });
    }
    this.refreshDerived();
  },

  /* ---------------- 输入 ---------------- */
  onNameInput(e) {
    this.setData({ name: e.detail.value, error: '' }, () => this.refreshCanSubmit());
  },

  onClearName() {
    this.setData({ name: '', error: '' }, () => this.refreshCanSubmit());
  },

  onFocus(e) {
    this.setData({ focusField: e.currentTarget.dataset.field || '' });
  },

  onBlur() {
    this.setData({ focusField: '' });
  },

  onGender(e) {
    this.setData({ gender: e.currentTarget.dataset.g });
  },

  onDateChange(e) {
    this.setData({ date: e.detail.value, error: '' }, () => this.refreshDerived());
  },

  onTimeChange(e) {
    this.setData({ time: e.detail.value, unknownTime: false, error: '' }, () => this.refreshDerived());
  },

  onToggleUnknown() {
    this.setData({ unknownTime: !this.data.unknownTime, error: '' }, () => this.refreshDerived());
  },

  onToggleSolar(e) {
    this.setData({ trueSolar: !!e.detail.value }, () => this.refreshDerived());
  },

  onCity(e) {
    const ds = e.currentTarget.dataset;
    this.setData({ city: ds.name, longitude: ds.lng }, () => this.refreshDerived());
  },

  /* ---------------- 派生信息 ---------------- */
  refreshDerived() {
    const d = this.data;
    const [y, m, dd] = d.date.split('-').map(Number);
    const timeStr = d.unknownTime ? '12:00' : d.time;
    const [hh, mi] = timeStr.split(':').map(Number);

    const dt = new Date(Date.UTC(y, m - 1, dd));
    const weekday = WEEKDAYS[dt.getUTCDay()];

    // 时辰
    const hz = hh >= 23 || hh < 1 ? 0 : Math.floor((hh + 1) / 2) % 12;
    const shichen = d.unknownTime ? '时辰不详' : gz.ZHI_HOUR[hz].split(' ')[0];

    // 农历预览
    let lunarPreview = '';
    try {
      const L = lunar.solarToLunar(lunar.fromCst(y, m, dd, 0, 0));
      lunarPreview = `农历${L.year}年${L.isLeap ? '闰' : ''}${L.month}月${L.day}日`;
      const lichun = lunar.getTerm(y, '立春');
      const birthTs = lunar.fromCst(y, m, dd, hh, mi);
      const sxYear = birthTs >= lichun ? y : y - 1;
      const sx = gz.SHENGXIAO[(((sxYear - 4) % 60) + 60) % 60 % 12];
      lunarPreview += ` · ${sx}年`;
    } catch (e) {
      lunarPreview = '';
    }

    const offsetMin = Math.round((d.longitude - 120) * 4);
    const solarOffsetText = `${offsetMin > 0 ? '+' : ''}${offsetMin} 分钟`;

    this.setData({
      dateY: String(y),
      dateM: pad(m),
      dateD: pad(dd),
      weekday,
      shichen,
      lunarPreview,
      solarOffsetText
    }, () => this.refreshCanSubmit());
  },

  refreshCanSubmit() {
    const d = this.data;
    this.setData({ canSubmit: !!d.date && !!d.time });
  },

  /* ---------------- 提交 ---------------- */
  onSubmit() {
    const d = this.data;
    if (!d.canSubmit) {
      this.setData({ error: '请先选择出生日期与时间' });
      return;
    }
    const name = (d.name || '').trim();
    if (!name) {
      this.setData({ error: '请填写姓名或称呼，结果页会用它来称呼你' });
      return;
    }
    if (name.length > 12) {
      this.setData({ error: '姓名最多 12 个字' });
      return;
    }

    const [y, m, dd] = d.date.split('-').map(Number);
    const timeStr = d.unknownTime ? '12:00' : d.time;
    const [hh, mi] = timeStr.split(':').map(Number);

    const now = new Date();
    if (Date.UTC(y, m - 1, dd) > Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) {
      this.setData({ error: '出生日期不能晚于今天' });
      return;
    }

    const profile = {
      name,
      gender: d.gender,
      year: y,
      month: m,
      day: dd,
      hour: hh,
      minute: mi,
      unknownTime: d.unknownTime,
      useTrueSolar: d.trueSolar,
      longitude: d.longitude,
      city: d.city
    };

    getApp().globalData.profile = profile;
    getApp().globalData.reading = null;

    storage.saveLast(profile, null);

    tt.navigateTo({ url: '/pages/spin/spin' });
  },

  onAbout() {
    tt.navigateTo({ url: '/pages/about/about' });
  }
});
