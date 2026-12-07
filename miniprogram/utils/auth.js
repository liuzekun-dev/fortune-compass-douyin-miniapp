/**
 * 认证模块
 * ------------------------------------------------------------
 * 流程：
 *   1. tt.login() 拿 code
 *   2. POST /api/auth/login  → 服务端 code2session → 换 openid → 下发 token
 *   3. 用户在按钮上授权手机号 → 拿 encryptedData/iv
 *   4. POST /api/auth/verify-phone → 服务端解密手机号、入库、把 token 升级为已验证
 *   5. 之后每台设备只需带 token，服务端 /api/auth/session 校验即可
 *
 * 安全要点：
 *  - 本地只存 token，不存手机号明文
 *  - 是否「已通过验证」以服务端返回为准，不信任本地标记
 */
const CONFIG = require('./config.js');

const TOKEN_KEY = CONFIG.TOKEN_KEY;

/* ---------------- 本地 token ---------------- */

function getToken() {
  try {
    const v = tt.getStorageSync(TOKEN_KEY);
    return v && v.token ? v : null;
  } catch (e) {
    return null;
  }
}

function setToken(token, expiresAt, phoneMask) {
  try {
    tt.setStorageSync(TOKEN_KEY, {
      token,
      expiresAt: expiresAt || 0,
      phoneMask: phoneMask || null
    });
  } catch (e) {}
}

function clearToken() {
  try {
    tt.removeStorageSync(TOKEN_KEY);
  } catch (e) {}
}

function isTokenFresh() {
  const t = getToken();
  if (!t) return false;
  if (!t.expiresAt) return true;
  // 提前 1 天视为过期
  return t.expiresAt - Date.now() > 86400000;
}

/* ---------------- HTTP ---------------- */

function request(path, method, data, token) {
  return new Promise((resolve, reject) => {
    const header = { 'content-type': 'application/json' };
    if (token) header.authorization = 'Bearer ' + token;

    tt.request({
      url: CONFIG.BASE_URL + path,
      method: method || 'GET',
      data: data || {},
      header,
      timeout: CONFIG.TIMEOUT,
      success(res) {
        const body = res.data || {};
        if (res.statusCode >= 200 && res.statusCode < 300 && body.ok) {
          resolve(body.data || {});
        } else {
          reject({
            statusCode: res.statusCode,
            code: body.code || 'UNKNOWN',
            message: body.message || '请求失败'
          });
        }
      },
      fail(err) {
        reject({
          statusCode: 0,
          code: 'NETWORK',
          message: (err && err.errMsg) || '网络异常，请检查网络后重试'
        });
      }
    });
  });
}

/* ---------------- tt.login ---------------- */

function login() {
  return new Promise((resolve, reject) => {
    tt.login({
      force: false,
      success(res) {
        if (res && res.code) resolve(res);
        else reject({ code: 'LOGIN_FAILED', message: '登录失败，请重试' });
      },
      fail(err) {
        reject({ code: 'LOGIN_FAILED', message: (err && err.errMsg) || '登录失败，请重试' });
      }
    });
  });
}

/* ---------------- 对外 API ---------------- */

/**
 * 建立会话：拿 token（不代表已通过手机号验证）
 * @returns {Promise<{token, expiresAt, verified, phoneMask}>}
 */
async function establishSession() {
  const loginRes = await login();
  const data = await request('/api/auth/login', 'POST', {
    code: loginRes.code,
    anonymousCode: loginRes.anonymousCode || ''
  });
  setToken(data.token, data.expiresAt, data.phoneMask);
  return data;
}

/**
 * 确保有可用的 token，并返回真实验证状态（以服务端为准）
 * @returns {Promise<{verified:boolean, phoneMask:string|null}>}
 */
async function ensureSession() {
  let cached = getToken();

  // 本地有 token：先问服务端是否还有效
  if (cached && isTokenFresh()) {
    try {
      const s = await request('/api/auth/session', 'GET', null, cached.token);
      if (s.phoneMask) setToken(cached.token, cached.expiresAt, s.phoneMask);
      return { verified: !!s.verified, phoneMask: s.phoneMask || null };
    } catch (e) {
      if (e.statusCode !== 401 && e.statusCode !== 0) {
        // 服务端明确拒绝且不是网络问题，清掉本地 token 重新登录
        clearToken();
      } else if (e.statusCode === 0) {
        // 网络异常：不误判，交给上层提示
        throw e;
      } else {
        clearToken();
      }
    }
  } else if (cached) {
    clearToken();
  }

  // 重新建立会话
  const data = await establishSession();
  return { verified: !!data.verified, phoneMask: data.phoneMask || null };
}

/**
 * 提交手机号授权数据
 * @param {{encryptedData, iv, errMsg}} detail 来自 bindgetphonenumber
 */
async function verifyPhone(detail) {
  if (!detail) throw { code: 'NO_DATA', message: '没有获取到授权信息' };
  if (!detail.encryptedData || !detail.iv) {
    // 用户点了拒绝
    const msg = detail.errMsg || '';
    if (msg.indexOf('deny') >= 0 || msg.indexOf('cancel') >= 0) {
      throw { code: 'USER_DENIED', message: '你取消了手机号授权' };
    }
    throw { code: 'NO_DATA', message: '手机号授权失败，请重试' };
  }

  let t = getToken();
  if (!t) {
    await establishSession();
    t = getToken();
  }
  if (!t) throw { code: 'NO_TOKEN', message: '登录状态异常，请重新进入' };

  const data = await request('/api/auth/verify-phone', 'POST', {
    encryptedData: detail.encryptedData,
    iv: detail.iv
  }, t.token);

  setToken(t.token, t.expiresAt, data.phoneMask);
  return data;
}

/** 校验当前设备是否已完成验证（服务端为准） */
async function checkVerified() {
  const t = getToken();
  if (!t) return { verified: false, phoneMask: null };
  try {
    const s = await request('/api/auth/session', 'GET', null, t.token);
    return { verified: !!s.verified, phoneMask: s.phoneMask || null };
  } catch (e) {
    if (e.statusCode === 401) {
      clearToken();
      return { verified: false, phoneMask: null };
    }
    throw e;
  }
}

async function logout() {
  const t = getToken();
  if (t) {
    try {
      await request('/api/auth/logout', 'POST', {}, t.token);
    } catch (e) {}
  }
  clearToken();
}

module.exports = {
  getToken,
  setToken,
  clearToken,
  isTokenFresh,
  establishSession,
  ensureSession,
  verifyPhone,
  checkVerified,
  logout
};
