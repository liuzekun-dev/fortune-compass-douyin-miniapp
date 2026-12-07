/**
 * 抖音开放平台服务端接口封装
 * ------------------------------------------------------------
 * ⚠️ 接口路径以抖音开放平台官方文档为准：
 *    https://developer.open-douyin.com/docs/resource/zh-CN/mini-app/develop/server/
 *    上线前请核对一次 DOUYIN_API 中的路径与参数名。
 *
 * 已实现：
 *  - code2session   用小程序的 tt.login code 换 openid / session_key
 *  - 手机号解密      抖音 getPhoneNumber 返回的 encryptedData + iv，用 session_key 解密
 *  - access_token   部分接口需要，带缓存与提前刷新
 */
const crypto = require('crypto');

const DOUYIN_API = {
  code2session: 'https://developer.toutiao.com/api/apps/v2/jscode2session',
  accessToken: 'https://developer.toutiao.com/api/apps/v2/token'
};

class DouyinError extends Error {
  constructor(message, code, raw) {
    super(message);
    this.name = 'DouyinError';
    this.code = code;
    this.raw = raw;
  }
}

async function requestJSON(url, options, timeoutMs = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, Object.assign({}, options, { signal: controller.signal }));
    const text = await res.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch (e) {
      throw new DouyinError('开放平台返回了非 JSON 内容', 'BAD_RESPONSE', text.slice(0, 300));
    }
    return { status: res.status, data };
  } catch (e) {
    if (e.name === 'AbortError') throw new DouyinError('请求抖音开放平台超时', 'TIMEOUT');
    if (e instanceof DouyinError) throw e;
    throw new DouyinError('请求抖音开放平台失败: ' + e.message, 'NETWORK');
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 用 tt.login 拿到的 code 换 openid
 * 返回 { openid, sessionKey, anonymousOpenid, unionid }
 */
async function code2session({ appid, secret, code, anonymousCode }) {
  const body = {
    appid,
    secret,
    code,
    anonymous_code: anonymousCode || ''
  };
  const { status, data } = await requestJSON(DOUYIN_API.code2session, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body)
  });

  // 抖音该接口的返回结构：{ err_no, err_tips, data: { openid, session_key, anonymous_openid, unionid } }
  const payload = data && data.data ? data.data : data;
  const errNo = data && typeof data.err_no === 'number' ? data.err_no : 0;

  if (status !== 200 || errNo !== 0 || !payload || !payload.openid) {
    throw new DouyinError(
      (data && (data.err_tips || data.message)) || 'code2session 失败',
      'CODE2SESSION_FAILED',
      data
    );
  }

  return {
    openid: payload.openid,
    sessionKey: payload.session_key,
    anonymousOpenid: payload.anonymous_openid || null,
    unionid: payload.unionid || null
  };
}

/**
 * 解密 getPhoneNumber 下发的手机号数据
 * encryptedData 为 Base64，iv 为 Base64，sessionKey 为 Base64
 * 算法：AES-128-CBC，PKCS#7 填充
 */
function decryptPhoneData({ encryptedData, iv, sessionKey }) {
  try {
    const key = Buffer.from(sessionKey, 'base64');
    const ivBuf = Buffer.from(iv, 'base64');
    const dataBuf = Buffer.from(encryptedData, 'base64');

    const decipher = crypto.createDecipheriv('aes-128-cbc', key, ivBuf);
    decipher.setAutoPadding(true);
    const decoded = Buffer.concat([decipher.update(dataBuf), decipher.final()]).toString('utf8');
    const obj = JSON.parse(decoded);

    // 抖音返回结构：{ phoneNumber, purePhoneNumber, countryCode, watermark: { appid, timestamp } }
    const phone = obj.purePhoneNumber || obj.phoneNumber || null;
    if (!phone) throw new DouyinError('解密结果中没有手机号', 'NO_PHONE', obj);

    // 校验水印 appid，防止数据被挪用
    if (obj.watermark && obj.watermark.appid) {
      return { phone, countryCode: obj.countryCode || '86', watermarkAppid: obj.watermark.appid };
    }
    return { phone, countryCode: obj.countryCode || '86', watermarkAppid: null };
  } catch (e) {
    if (e instanceof DouyinError) throw e;
    throw new DouyinError('手机号解密失败: ' + e.message, 'DECRYPT_FAILED');
  }
}

/* ---------------- access_token（带缓存） ---------------- */
let tokenCache = { value: null, expiresAt: 0, appid: null };

async function getAccessToken({ appid, secret, forceRefresh }) {
  const now = Date.now();
  if (!forceRefresh && tokenCache.value && tokenCache.appid === appid && tokenCache.expiresAt > now) {
    return tokenCache.value;
  }

  const { status, data } = await requestJSON(DOUYIN_API.accessToken, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ appid, secret, grant_type: 'client_credential' })
  });

  const errNo = data && typeof data.err_no === 'number' ? data.err_no : 0;
  if (status !== 200 || errNo !== 0 || !data || !data.data || !data.data.access_token) {
    throw new DouyinError(
      (data && (data.err_tips || data.message)) || '获取 access_token 失败',
      'TOKEN_FAILED',
      data
    );
  }

  const expiresIn = Number(data.data.expires_in) || 7200;
  tokenCache = {
    value: data.data.access_token,
    appid,
    // 提前 5 分钟刷新
    expiresAt: now + Math.max(60, expiresIn - 300) * 1000
  };
  return tokenCache.value;
}

module.exports = {
  code2session,
  decryptPhoneData,
  getAccessToken,
  DouyinError,
  DOUYIN_API
};
