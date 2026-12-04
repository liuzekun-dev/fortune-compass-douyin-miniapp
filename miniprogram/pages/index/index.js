const storage = require('../../utils/storage.js');

Page({
  data: {
    last: null
  },

  onLoad() {
    this.refresh();
  },

  onShow() {
    this.refresh();
  },

  refresh() {
    const last = storage.getLast();
    this.setData({ last: last || null });
  },

  onStart() {
    tt.navigateTo({ url: '/pages/form/form' });
  },

  onResume() {
    const last = storage.getLast();
    if (!last) return;
    getApp().globalData.profile = last.profile;
    tt.navigateTo({ url: '/pages/spin/spin?resume=1' });
  },

  onAbout() {
    tt.navigateTo({ url: '/pages/about/about' });
  },

  onShareAppMessage() {
    return {
      title: '2027 丁未年 · 转一转命盘，看看你的流年',
      path: '/pages/index/index'
    };
  }
});
