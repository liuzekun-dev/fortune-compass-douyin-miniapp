/**
 * 运程解析 · 小程序入口
 * 无登录、无网络请求，全部在本机完成计算。
 */
const storage = require('./utils/storage.js');

App({
  globalData: {
    /** 本次输入信息，在 form -> spin -> result 之间传递 */
    profile: null,
    /** 本次解析结果缓存，避免结果页重复计算 */
    reading: null,
    launchTs: 0
  },

  onLaunch() {
    this.globalData.launchTs = Date.now();
    storage.touchVisit();
  },

  onShow() {},

  onError(err) {
    console.error('[app error]', err);
  }
});
