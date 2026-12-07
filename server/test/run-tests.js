/**
 * 后端接口测试（零依赖）
 * 用 mock 替换抖音接口，覆盖：
 *  - 登录发 token
 *  - 手机号解密验证
 *  - 会话校验
 *  - 未授权/过期/篡改 的异常路径
 *  - 手机号确实不落明文
 *
 * 用法：node server/test/run-tests.js
 */
const path = require('path');
const os = require('os');
const fs = require('fs');
const crypto = require('crypto');

/* ---- 1. 准备配置（在 require server 之前） ---- */
const KEY = crypto.randomBytes(32).toString('hex');
const TMP_DB = path.join(os.tmpdir(), 'yc-test-' + Date.now() + '.db');
process.env.APPID = 'tttestappid123456';
process.env.APPSECRET = 'testsecret';
process.env.PHONE_ENC_KEY = KEY;
process.env.DB_FILE = TMP_DB;
process.env.TOKEN_TTL_DAYS = '90';
process.env.ALLOW_DIRECT_PHONE = 'true';
process.env.PORT = '0';

/* ---- 2. Mock 抖音开放平台 ---- */
const realFetch = global.fetch;
const SESSION_KEY = crypto.randomBytes(16).toString('base64');
let mockCalls = [];

global.fetch = async (url, opts) => {
  // 只拦截抖音开放平台，本机请求走真实 fetch
  if (String(url).indexOf('developer.toutiao.com') < 0) {
    return realFetch(url, opts);
  }
  mockCalls.push(String(url));
  const body = opts && opts.body ? JSON.parse(opts.body) : {};

  if (String(url).indexOf('jscode2session') >= 0) {
    if (body.code === 'BADCODE') {
      return { status: 200, text: async () => JSON.stringify({ err_no: 40018, err_tips: 'code 无效' }) };
    }
    return {
      status: 200,
      text: async () => JSON.stringify({
        err_no: 0,
        err_tips: 'success',
        data: { openid: 'openid_' + body.code, session_key: SESSION_KEY, anonymous_openid: 'anon_x' }
      })
    };
  }
  return { status: 404, text: async () => JSON.stringify({ err_no: -1 }) };
};

function makeEncrypted(phone, appid) {
  const key = Buffer.from(SESSION_KEY, 'base64');
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv('aes-128-cbc', key, iv);
  const payload = JSON.stringify({
    phoneNumber: phone,
    purePhoneNumber: phone,
    countryCode: '86',
    watermark: { appid: appid || 'tttestappid123456', timestamp: Math.floor(Date.now() / 1000) }
  });
  const enc = Buffer.concat([cipher.update(payload, 'utf8'), cipher.final()]);
  return { encryptedData: enc.toString('base64'), iv: iv.toString('base64') };
}

/* ---- 3. 启动服务 ---- */
const { createServer, store } = require('../src/server.js');

const results = [];
function check(name, cond, detail) {
  results.push({ name, ok: !!cond, detail });
  console.log((cond ? '  ✓ ' : '  ✗ ') + name + (detail ? '  → ' + detail : ''));
}

(async () => {
  const server = createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port;

  const api = async (method, p, body, token) => {
    const headers = { 'content-type': 'application/json' };
    if (token) headers.authorization = 'Bearer ' + token;
    const res = await fetch(base + p, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined
    });
    return { status: res.status, json: await res.json() };
  };

  console.log('\n=== 1. 健康检查 ===');
  {
    const h = await api('GET', '/api/health');
    check('health 200', h.status === 200 && h.json.ok);
    check('配置已识别', h.json.data.config.appidConfigured === true, JSON.stringify(h.json.data.config));
  }

  console.log('\n=== 2. 登录（code2session） ===');
  let token1;
  {
    const r = await api('POST', '/api/auth/login', { code: 'userA' });
    check('登录成功', r.status === 200 && r.json.ok && !!r.json.data.token, 'verified=' + r.json.data.verified);
    check('首次登录未验证', r.json.data.verified === false);
    check('返回脱敏手机号为空', r.json.data.phoneMask === null);
    token1 = r.json.data.token;
    check('token 长度足够', token1 && token1.length >= 40, (token1 || '').slice(0, 8) + '...(len=' + (token1 || '').length + ')');
    check('调用了抖音 code2session', mockCalls.some((u) => u.indexOf('jscode2session') >= 0));
  }

  console.log('\n=== 3. 登录失败路径 ===');
  {
    const r = await api('POST', '/api/auth/login', {});
    check('缺少 code 返回 400', r.status === 400 && r.json.code === 'BAD_REQUEST');
    const r2 = await api('POST', '/api/auth/login', { code: 'BADCODE' });
    check('无效 code 返回 502', r2.status === 502, r2.json.code + ' / ' + r2.json.message);
  }

  console.log('\n=== 4. 会话校验（未验证） ===');
  {
    const r = await api('GET', '/api/auth/session', null, token1);
    check('token 有效', r.status === 200 && r.json.ok);
    check('verified = false', r.json.data.verified === false);
  }

  console.log('\n=== 5. 手机号验证（加密解密） ===');
  {
    const enc = makeEncrypted('13812345678');
    const r = await api('POST', '/api/auth/verify-phone', enc, token1);
    check('验证成功', r.status === 200 && r.json.ok, JSON.stringify(r.json));
    check('返回脱敏手机号', r.json.data.phoneMask === '138****5678', r.json.data.phoneMask);
    check('verified = true', r.json.data.verified === true);

    const s = await api('GET', '/api/auth/session', null, token1);
    check('会话变为已验证', s.json.data.verified === true);
    check('会话返回脱敏号', s.json.data.phoneMask === '138****5678');
  }

  console.log('\n=== 6. 数据库里不能有明文手机号 ===');
  {
    store.flush();
    const raw = fs.readFileSync(TMP_DB, 'utf8');
    check('库文件不含明文手机号', raw.indexOf('13812345678') < 0);
    check('库文件含脱敏号', raw.indexOf('138****5678') >= 0);
    check('库文件含加密字段', raw.indexOf('"phoneCipher":"v1:') >= 0);
    check('库文件不含 session_key', raw.indexOf(SESSION_KEY) < 0);

    const cu = require('../src/crypto-util.js');
    const user = Object.values(store.data.users)[0];
    const plain = cu.decryptPhone(user.phoneCipher, KEY);
    check('密文可正确解密回原号', plain === '13812345678', plain);
  }

  console.log('\n=== 7. 异常路径 ===');
  {
    const r1 = await api('POST', '/api/auth/verify-phone', makeEncrypted('13812345678'), 'invalid-token');
    check('无效 token 拒绝', r1.status === 401, r1.json.code);

    const r2 = await api('POST', '/api/auth/verify-phone', { encryptedData: 'zzz', iv: 'zzz' }, token1);
    check('错误加密数据被拒绝', r2.status === 400, r2.json.code);

    const r3 = await api('POST', '/api/auth/verify-phone', { encryptedData: null }, token1);
    check('缺少数据被拒绝', r3.status === 400, r3.json.code);

    const bad = makeEncrypted('13812345678', 'ttOTHERAPP');
    const r4 = await api('POST', '/api/auth/verify-phone', bad, token1);
    check('水印 appid 不符被拒绝', r4.status === 400 && r4.json.code === 'WATERMARK_MISMATCH', r4.json.code);

    const r5 = await api('POST', '/api/auth/verify-phone', { phone: '123' }, token1);
    check('手机号格式错误被拒绝', r5.status === 400, r5.json.code);
  }

  console.log('\n=== 8. 再次登录：已记住验证状态 ===');
  {
    const r = await api('POST', '/api/auth/login', { code: 'userA' });
    check('同 openid 再登录已算验证', r.json.data.verified === true, 'phoneMask=' + r.json.data.phoneMask);
    check('返回脱敏号', r.json.data.phoneMask === '138****5678');
  }

  console.log('\n=== 9. 不同用户互不影响 ===');
  {
    const rb = await api('POST', '/api/auth/login', { code: 'userB' });
    check('用户B 未验证', rb.json.data.verified === false, 'tokenB verified=' + rb.json.data.verified);
    const sb = await api('GET', '/api/auth/session', null, rb.json.data.token);
    check('用户B 会话未验证', sb.json.data.verified === false);
  }

  console.log('\n=== 10. token 过期与登出 ===');
  {
    const rl = await api('POST', '/api/auth/login', { code: 'userC' });
    const tk = rl.json.data.token;
    // 手动把过期时间改到过去
    store.data.tokens[tk].expiresAt = Date.now() - 1000;
    const s = await api('GET', '/api/auth/session', null, tk);
    check('过期 token 被拒绝', s.status === 401, s.json.code);
    check('过期 token 被清理', !store.data.tokens[tk]);

    const rl2 = await api('POST', '/api/auth/login', { code: 'userC' });
    const tk2 = rl2.json.data.token;
    await api('POST', '/api/auth/logout', {}, tk2);
    const s2 = await api('GET', '/api/auth/session', null, tk2);
    check('登出后 token 失效', s2.status === 401);
  }

  console.log('\n=== 11. 限流 ===');
  {
    let limited = false;
    for (let i = 0; i < 40; i++) {
      const r = await api('POST', '/api/auth/login', { code: 'flood' });
      if (r.status === 429) { limited = true; break; }
    }
    check('频繁登录会触发 429', limited);
  }

  console.log('\n=== 12. 管理统计 ===');
  {
    process.env.ADMIN_TOKEN = 'admin-secret';
    const r = await api('GET', '/api/admin/stats', null, 'admin-secret');
    check('统计接口需要正确 token', r.status === 200 && r.json.ok, JSON.stringify(r.json.data));
    const r2 = await api('GET', '/api/admin/stats', null, 'wrong');
    check('错误 admin token 被拒绝', r2.status === 401);
  }

  server.close();
  store.close();
  global.fetch = realFetch;
  try { fs.unlinkSync(TMP_DB); } catch (e) {}
  try { fs.unlinkSync(TMP_DB + '.tmp'); } catch (e) {}

  const failed = results.filter((r) => !r.ok);
  console.log('\n==========================================');
  console.log('通过 ' + (results.length - failed.length) + '/' + results.length);
  if (failed.length) {
    console.log('失败项：');
    failed.forEach((f) => console.log('  ✗ ' + f.name + (f.detail ? ' → ' + f.detail : '')));
    process.exitCode = 1;
  } else {
    console.log('全部通过 ✓');
  }
  process.exit(process.exitCode || 0);
})();
