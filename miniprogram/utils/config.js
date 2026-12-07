/**
 * 后端接口配置
 * ------------------------------------------------------------
 * ⚠️ 上线前必须改：
 *   1. BASE_URL 改成你自己的 https 域名
 *   2. 到抖音开放平台 → 开发设置 → 服务器域名 → request 合法域名，
 *      把这个域名加进去（必须是 https，不能带端口以外的路径）
 *
 * 本地联调：开发者工具里勾选「不校验合法域名」，BASE_URL 用 http://127.0.0.1:3000
 */
const ENV = 'prod'; // 'dev' | 'prod'

const CONFIG = {
  dev: {
    BASE_URL: 'http://127.0.0.1:3000'
  },
  prod: {
    BASE_URL: 'https://your-domain.com'
  }
};

module.exports = {
  ENV,
  BASE_URL: CONFIG[ENV].BASE_URL,
  /** 请求超时（毫秒） */
  TIMEOUT: 10000,
  /** 本地缓存 token 的 key */
  TOKEN_KEY: 'yc_auth_token',
  /** 审核开关：设为 true 可临时关闭手机号验证（仅供审核期应急，上线后务必改回 false） */
  AUTH_REQUIRED: true
};
