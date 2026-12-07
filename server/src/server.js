/**
 * 运程解析 · 后端服务
 * ------------------------------------------------------------
 * 只做三件事：
 *   1. /api/auth/login        小程序 code → openid，换取临时会话
 *   2. /api/auth/verify-phone 用 getPhoneNumber 数据解密手机号并入库，发正式 token
 *   3. /api/auth/session      校验 token 是否有效（结果页进入前调用）
 *
 * 不保存任何出生信息：命盘计算全部在小程序本地完成，
 * 服务端只持有「手机号 + 是否已验证」，职责最小化。
 */
const http = require('http');
const path = require('path');
const fs = require('fs');
const { URL } = require('url');

const { Store } = require('./store.js');
const cu = require('./crypto-util.js');
const douyin = require('./douyin.js');
const { AuditLog } = require('./audit.js');

/* ---------------- 配置 ---------------- */

function loadEnv(file) {
  if (!fs.existsSync(file)) return;
  const raw = fs.readFileSync(file, 'utf8');
  raw.split(/\r?\n/).forEach((line) => {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m) return;
    let val = m[2].trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!(m[1] in process.env)) process.env[m[1]] = val;
  });
}

loadEnv(path.join(__dirname, '..', '.env'));

const CONFIG = {
  appid: process.env.APPID || '',
  secret: process.env.APPSECRET || '',
  port: Number(process.env.PORT) || 3000,
  publicBaseUrl: (process.env.PUBLIC_BASE_URL || '').replace(/\/$/, ''),
  phoneEncKey: process.env.PHONE_ENC_KEY || '',
  tokenTtlDays: Number(process.env.TOKEN_TTL_DAYS) || 90,
  dbFile: process.env.DB_FILE || './data/app.db',
  // 允许的来源（小程序请求没有浏览器 Origin，这里是给后台/调试用）
  corsOrigins: (process.env.CORS_ORIGINS || '').split(',').filter(Boolean)
};

const DB_PATH = path.isAbsolute(CONFIG.dbFile)
  ? CONFIG.dbFile
  : path.join(__dirname, '..', CONFIG.dbFile.replace(/^\.\//, ''));

const store = new Store(DB_PATH);
const audit = new AuditLog(path.dirname(DB_PATH));

/* ---------------- 工具 ---------------- */

const LOG = {
  maskPhone: (p) => (p ? p.slice(0, 3) + '****' : '***'),
  maskOpenid: (o) => (o && o.length > 8 ? o.slice(0, 4) + '...' + o.slice(-4) : '***')
};

/** 日志脱敏：绝不打印手机号明文与 token 全文 */
function log(event, fields) {
  const safe = {};
  Object.keys(fields || {}).forEach((k) => {
    const v = fields[k];
    if (k === 'phone') safe[k] = LOG.maskPhone(v);
    else if (k === 'openid') safe[k] = LOG.maskOpenid(v);
    else if (k === 'token') safe[k] = v ? String(v).slice(0, 6) + '***' : '***';
    else if (k === 'encryptedData' || k === 'sessionKey' || k === 'code') safe[k] = '[redacted]';
    else safe[k] = v;
  });
  console.log(new Date().toISOString(), '[' + event + ']', JSON.stringify(safe));
}

/* ---------------- 简易限流（按 IP + 路由） ---------------- */
const rateBuckets = new Map();

function rateLimit(key, limit, windowMs) {
  const now = Date.now();
  let b = rateBuckets.get(key);
  if (!b || b.resetAt <= now) {
    b = { count: 0, resetAt: now + windowMs };
    rateBuckets.set(key, b);
  }
  b.count += 1;
  if (rateBuckets.size > 10000) {
    // 防止内存无限增长
    for (const [k, v] of rateBuckets) if (v.resetAt <= now) rateBuckets.delete(k);
  }
  return { allowed: b.count <= limit, remaining: Math.max(0, limit - b.count), retryAfter: Math.ceil((b.resetAt - now) / 1000) };
}

/* ---------------- HTTP 帮助 ---------------- */
function send(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff'
  });
  res.end(body);
}

const ok = (res, data) => send(res, 200, { ok: true, data: data || {} });
const fail = (res, status, code, message, extra) => send(res, status, Object.assign({ ok: false, code, message }, extra || {}));

function readBody(req, limitBytes = 32 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limitBytes) {
        reject(Object.assign(new Error('请求体过大'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch (e) {
        reject(Object.assign(new Error('请求体不是合法 JSON'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function clientIp(req) {
  const xff = req.headers['x-forwarded-for'];
  if (xff) return String(xff).split(',')[0].trim();
  return (req.socket && req.socket.remoteAddress) || 'unknown';
}

function bearer(req) {
  const h = req.headers['authorization'] || '';
  const m = h.match(/^Bearer\s+(.+)$/i);
  return m ? m[1] : '';
}

/* ---------------- 管理员鉴权 ---------------- */

/**
 * 管理员凭证分两级：
 *   ADMIN_TOKEN       普通管理：能看统计、看脱敏列表、看审计日志
 *   ADMIN_REVEAL_TOKEN 高权限：能解密查看手机号、导出（建议单独保管、定期轮换）
 *
 * 两者是「或」关系：用哪个凭证都能进出管理接口，
 * 但能否解密只取决于是否持有 ADMIN_REVEAL_TOKEN。
 * 未配置对应 token 时，相关能力一律关闭（默认安全）。
 */
function checkAdmin(req) {
  const admin = process.env.ADMIN_TOKEN || '';
  const reveal = process.env.ADMIN_REVEAL_TOKEN || '';
  if (!admin && !reveal) {
    return { ok: false, code: 'ADMIN_DISABLED', message: '未配置 ADMIN_TOKEN / ADMIN_REVEAL_TOKEN，管理接口已关闭' };
  }
  const token = bearer(req);
  if (!token) return { ok: false, code: 'UNAUTHORIZED', message: '缺少管理员凭证' };

  if (reveal && cu.safeEqual(token, reveal)) return { ok: true, level: 'reveal', canReveal: true };
  if (admin && cu.safeEqual(token, admin)) return { ok: true, level: 'admin', canReveal: false };
  return { ok: false, code: 'UNAUTHORIZED', message: '管理员凭证无效' };
}

/** 仅校验是否具备解密权限 */
function checkReveal(req) {
  const reveal = process.env.ADMIN_REVEAL_TOKEN || '';
  if (!reveal) {
    return {
      ok: false,
      code: 'REVEAL_DISABLED',
      message: '未配置 ADMIN_REVEAL_TOKEN，手机号解密接口已关闭。如需开启请在 .env 添加'
    };
  }
  if (!cu.safeEqual(bearer(req), reveal)) return { ok: false, code: 'NO_REVEAL_PERMISSION', message: '当前凭证无解密权限' };
  return { ok: true, level: 'reveal' };
}

/** 把用户记录转成对外视图 */
function userView(u, reveal) {
  const out = {
    openid: u.openid,
    openidShort: LOG.maskOpenid(u.openid),
    phoneMask: u.phoneMask || null,
    verified: !!u.verifiedAt,
    verifiedAt: u.verifiedAt || null,
    lastVerifyAt: u.lastVerifyAt || null,
    createdAt: u.createdAt || null,
    lastLoginAt: u.lastLoginAt || null
  };
  if (reveal && u.phoneCipher) {
    try {
      out.phone = cu.decryptPhone(u.phoneCipher, CONFIG.phoneEncKey);
    } catch (e) {
      out.phone = null;
      out.phoneError = '解密失败';
    }
  }
  return out;
}

/* ---------------- 业务逻辑 ---------------- */

/** 生成并存储 token */
function issueToken(openid, extra) {
  const token = cu.randomToken(32);
  const now = Date.now();
  const expiresAt = now + CONFIG.tokenTtlDays * 86400000;
  store.createToken(token, Object.assign({
    openid,
    createdAt: now,
    expiresAt,
    verified: false
  }, extra || {}));
  store.incrStat('issued');
  return { token, expiresAt };
}

/** 校验 token → 用户记录，无效返回 null */
function resolveSession(token) {
  if (!token) return null;
  const rec = store.getToken(token);
  if (!rec) return null;
  if (rec.expiresAt <= Date.now()) {
    store.revokeToken(token);
    return null;
  }
  const user = store.findUserByOpenid(rec.openid);
  if (!user) return null;
  return { record: rec, user };
}

/** 对外暴露的用户视图（绝不含密文与哈希） */
function publicUser(user) {
  return {
    verified: !!(user.verifiedAt && user.phoneMask),
    phoneMask: user.phoneMask || null,
    verifiedAt: user.verifiedAt || null
  };
}

/* ---------------- 路由 ---------------- */

const routes = {
  /** GET /api/health */
  'GET /api/health': async (req, res) => {
    ok(res, {
      status: 'up',
      ts: Date.now(),
      config: {
        appidConfigured: !!CONFIG.appid && CONFIG.appid !== 'ttxxxxxxxxxxxxxxxx',
        secretConfigured: !!CONFIG.secret && CONFIG.secret !== 'your_app_secret_here',
        encKeyConfigured: /^[0-9a-fA-F]{64}$/.test(CONFIG.phoneEncKey)
      }
    });
  },

  /** POST /api/auth/login  { code } → { token, expiresAt, verified } */
  'POST /api/auth/login': async (req, res) => {
    const rl = rateLimit('login:' + clientIp(req), 30, 60000);
    if (!rl.allowed) return fail(res, 429, 'RATE_LIMITED', '请求过于频繁，请稍后再试', { retryAfter: rl.retryAfter });

    const body = await readBody(req);
    const code = body.code;
    if (!code || typeof code !== 'string') return fail(res, 400, 'BAD_REQUEST', '缺少 code');

    if (!CONFIG.appid || !CONFIG.secret) {
      return fail(res, 503, 'NOT_CONFIGURED', '服务端未配置 APPID/APPSECRET');
    }

    let session;
    try {
      session = await douyin.code2session({
        appid: CONFIG.appid,
        secret: CONFIG.secret,
        code,
        anonymousCode: body.anonymousCode
      });
    } catch (e) {
      log('login.failed', { err: e.code || e.message, ip: clientIp(req) });
      return fail(res, 502, e.code || 'CODE2SESSION_FAILED', e.message);
    }

    const user = store.upsertUser(session.openid, {
      lastLoginAt: Date.now(),
      unionid: session.unionid || undefined,
      anonymousOpenid: session.anonymousOpenid || undefined
    });

    // session_key 只存在内存/短会话里，不落盘
    const issued = issueToken(session.openid, { sessionKey: session.sessionKey, sessionKeyAt: Date.now() });

    log('login.ok', { openid: session.openid, ip: clientIp(req) });
    ok(res, {
      token: issued.token,
      expiresAt: issued.expiresAt,
      verified: !!(user.verifiedAt && user.phoneMask),
      phoneMask: user.phoneMask || null
    });
  },

  /**
   * POST /api/auth/verify-phone
   * { encryptedData, iv }  → 解密手机号并记录
   * 也支持 { phone } 直接传入（仅当服务端配置 ALLOW_DIRECT_PHONE=true，用于抖音一键获取手机号的新接口）
   */
  'POST /api/auth/verify-phone': async (req, res) => {
    const rl = rateLimit('verify:' + clientIp(req), 20, 60000);
    if (!rl.allowed) return fail(res, 429, 'RATE_LIMITED', '请求过于频繁，请稍后再试', { retryAfter: rl.retryAfter });

    const token = bearer(req);
    const sess = resolveSession(token);
    if (!sess) return fail(res, 401, 'UNAUTHORIZED', '登录已失效，请重新进入');

    const body = await readBody(req);
    let phone = null;

    if (body.encryptedData && body.iv) {
      const sessionKey = store.getSessionKey(token);
      if (!sessionKey) return fail(res, 401, 'SESSION_EXPIRED', '会话已过期，请重新进入');
      // session_key 有效期有限，超过 10 分钟要求重新登录
      if (Date.now() - (sess.record.sessionKeyAt || 0) > 10 * 60 * 1000) {
        return fail(res, 401, 'SESSION_EXPIRED', '会话已过期，请重新进入');
      }
      let decoded;
      try {
        decoded = douyin.decryptPhoneData({
          encryptedData: body.encryptedData,
          iv: body.iv,
          sessionKey
        });
      } catch (e) {
        log('verify.decrypt_failed', { err: e.message });
        return fail(res, 400, 'DECRYPT_FAILED', '手机号解析失败，请重试');
      }
      // 水印 appid 校验
      if (decoded.watermarkAppid && decoded.watermarkAppid !== CONFIG.appid) {
        return fail(res, 400, 'WATERMARK_MISMATCH', '数据来源校验失败');
      }
      phone = decoded.phone;
    } else if (body.phone && process.env.ALLOW_DIRECT_PHONE === 'true') {
      // 仅在内网/测试环境开启
      phone = String(body.phone).replace(/\D/g, '');
    } else {
      return fail(res, 400, 'BAD_REQUEST', '缺少手机号授权数据');
    }

    if (!/^1\d{10}$/.test(String(phone))) {
      return fail(res, 400, 'BAD_PHONE', '手机号格式不正确');
    }

    // 加密 + 哈希 + 脱敏，明文不落库
    const cipher = cu.encryptPhone(phone, CONFIG.phoneEncKey);
    const hash = cu.hashPhone(phone, CONFIG.phoneEncKey);
    const mask = cu.maskPhone(phone);

    const now = Date.now();
    const user = store.upsertUser(sess.user.openid, {
      phoneCipher: cipher,
      phoneMask: mask,
      phoneHash: hash,
      verifiedAt: user_firstVerify(sess.user, now),
      lastVerifyAt: now
    });

    // 升级该 token 为已验证
    sess.record.verified = true;
    sess.record.verifiedAt = now;
    store.createToken(token, sess.record);
    store.incrStat('verified');

    log('verify.ok', { openid: sess.user.openid, phone });

    ok(res, {
      verified: true,
      phoneMask: mask,
      verifiedAt: user.verifiedAt
    });
  },

  /** GET /api/auth/session → 校验 token 是否仍有效且已通过手机号验证 */
  'GET /api/auth/session': async (req, res) => {
    const token = bearer(req);
    const sess = resolveSession(token);
    if (!sess) return send(res, 401, { ok: false, code: 'UNAUTHORIZED', message: '登录已失效', data: { verified: false } });

    const verified = !!(sess.user.verifiedAt && sess.user.phoneMask);
    ok(res, {
      verified,
      phoneMask: sess.user.phoneMask || null,
      expiresAt: sess.record.expiresAt
    });
  },

  /** POST /api/auth/logout */
  'POST /api/auth/logout': async (req, res) => {
    const token = bearer(req);
    if (token) store.revokeToken(token);
    ok(res, {});
  },

  /** GET /api/admin/stats  简易统计（需 ADMIN_TOKEN） */
  'GET /api/admin/stats': async (req, res) => {
    const auth = checkAdmin(req);
    if (!auth.ok) return fail(res, 401, auth.code, auth.message);
    const users = Object.values(store.data.users);
    const now = Date.now();
    ok(res, {
      users: users.length,
      verifiedUsers: users.filter((u) => u.verifiedAt).length,
      tokens: Object.keys(store.data.tokens).length,
      activeTokens: Object.values(store.data.tokens).filter((t) => t.expiresAt > now).length,
      issued: store.data.stats.issued,
      verified: store.data.stats.verified,
      auditLogSize: audit.size()
    });
  },

  /**
   * GET /api/admin/users?page=1&size=50&reveal=1&q=1380
   * 用户列表。默认返回脱敏手机号；
   * reveal=1 时必须改用 ADMIN_REVEAL_TOKEN，并写入审计日志。
   */
  'GET /api/admin/users': async (req, res) => {
    const u = new URL(req.url, 'http://localhost');
    const wantReveal = u.searchParams.get('reveal') === '1';
    const q = (u.searchParams.get('q') || '').trim();

    // 基础权限：任一管理员凭证
    const base = checkAdmin(req);
    if (!base.ok) return fail(res, 401, base.code, base.message);

    // 解密权限：必须持有 ADMIN_REVEAL_TOKEN
    let reveal = false;
    if (wantReveal) {
      const r = checkReveal(req);
      if (!r.ok) return fail(res, 403, r.code, r.message);
      reveal = true;
    }

    const page = Math.max(1, Number(u.searchParams.get('page')) || 1);
    const size = Math.min(200, Math.max(1, Number(u.searchParams.get('size')) || 50));

    let list = Object.values(store.data.users)
      .sort((a, b) => (b.verifiedAt || b.createdAt || 0) - (a.verifiedAt || a.createdAt || 0));

    // 搜索：按脱敏号前缀或 openid 片段
    if (q) {
      const lower = q.toLowerCase();
      list = list.filter((x) => {
        const mask = x.phoneMask || '';
        const plainMatch = reveal && x.phoneCipher
          ? (() => { try { return cu.decryptPhone(x.phoneCipher, CONFIG.phoneEncKey).indexOf(q) >= 0; } catch (e) { return false; } })()
          : false;
        return plainMatch
          || mask.indexOf(q) >= 0
          || String(x.openid).toLowerCase().indexOf(lower) >= 0;
      });
    }

    const total = list.length;
    const start = (page - 1) * size;
    const pageList = list.slice(start, start + size);

    const rows = pageList.map((x) => userView(x, reveal));

    // 解密一定要留痕
    if (reveal) {
      audit.write('admin.reveal_list', {
        operator: 'ADMIN_REVEAL_TOKEN',
        ip: clientIp(req),
        count: rows.length,
        phoneList: rows.filter((x) => x.phone).map((x) => x.phone),
        query: q || null,
        page
      });
    }

    ok(res, {
      total,
      page,
      size,
      hasMore: start + pageList.length < total,
      revealed: reveal,
      users: rows
    });
  },

  /** GET /api/admin/export?format=csv  导出（必须用 ADMIN_REVEAL_TOKEN，含完整手机号） */
  'GET /api/admin/export': async (req, res) => {
    const r = checkReveal(req);
    if (!r.ok) return fail(res, 403, r.code, r.message);

    const u = new URL(req.url, 'http://localhost');
    const format = (u.searchParams.get('format') || 'csv').toLowerCase();

    const users = Object.values(store.data.users)
      .sort((a, b) => (b.verifiedAt || 0) - (a.verifiedAt || 0));

    const rows = users.map((x) => {
      const v = userView(x, true);
      return {
        phone: v.phone || '',
        phoneMask: v.phoneMask || '',
        verified: v.verified ? '是' : '否',
        verifiedAt: v.verifiedAt ? new Date(v.verifiedAt).toISOString() : '',
        lastLoginAt: v.lastLoginAt ? new Date(v.lastLoginAt).toISOString() : '',
        openid: v.openid
      };
    });

    audit.write('admin.export', {
      operator: 'ADMIN_REVEAL_TOKEN',
      ip: clientIp(req),
      format,
      count: rows.length,
      phoneList: rows.filter((x) => x.phone).map((x) => x.phone)
    });

    if (format === 'json') {
      return send(res, 200, { ok: true, data: { total: rows.length, users: rows } });
    }

    // CSV
    const header = ['手机号', '脱敏号', '已验证', '验证时间', '最后登录', 'openid'].join(',');
    const body = rows.map((x) => [
      x.phone, x.phoneMask, x.verified, x.verifiedAt, x.lastLoginAt, x.openid
    ].map((c) => '"' + String(c).replace(/"/g, '""') + '"').join(',')).join('\r\n');

    const csv = '\uFEFF' + header + '\r\n' + body;
    res.writeHead(200, {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': 'attachment; filename="users-' + Date.now() + '.csv"',
      'cache-control': 'no-store'
    });
    res.end(csv);
  },

  /** GET /api/admin/audit?limit=50  查看审计日志 */
  'GET /api/admin/audit': async (req, res) => {
    const auth = checkAdmin(req);
    if (!auth.ok) return fail(res, 401, auth.code, auth.message);
    const u = new URL(req.url, 'http://localhost');
    const limit = Math.min(500, Number(u.searchParams.get('limit')) || 50);
    ok(res, { entries: audit.recent(limit), logSize: audit.size() });
  },

  /** DELETE /api/admin/user?openid=xxx  删除某用户（履行删除权） */
  'DELETE /api/admin/user': async (req, res) => {
    const auth = checkAdmin(req);
    if (!auth.ok) return fail(res, 401, auth.code, auth.message);
    const u = new URL(req.url, 'http://localhost');
    const openid = u.searchParams.get('openid');
    if (!openid) return fail(res, 400, 'BAD_REQUEST', '缺少 openid');

    const existed = !!store.data.users[openid];
    if (existed) {
      const mask = store.data.users[openid].phoneMask;
      delete store.data.users[openid];
      Object.keys(store.data.tokens).forEach((t) => {
        if (store.data.tokens[t].openid === openid) delete store.data.tokens[t];
      });
      store.dirty = true;
      audit.write('admin.delete_user', {
        operator: 'ADMIN_TOKEN',
        ip: clientIp(req),
        openid,
        phone: null,
        phoneMask: mask || null
      });
    }
    ok(res, { deleted: existed });
  }
};

/** 首次验证时间：已存在则保留原值 */
function user_firstVerify(user, now) {
  return user.verifiedAt || now;
}

/* ---------------- 服务 ---------------- */

function createServer() {
  return http.createServer(async (req, res) => {
    // CORS（小程序不需要，方便本地调试与后台）
    const origin = req.headers.origin;
    if (origin && (CONFIG.corsOrigins.indexOf('*') >= 0 || CONFIG.corsOrigins.indexOf(origin) >= 0)) {
      res.setHeader('access-control-allow-origin', origin);
      res.setHeader('access-control-allow-headers', 'content-type,authorization');
      res.setHeader('access-control-allow-methods', 'GET,POST,DELETE,OPTIONS');
      res.setHeader('vary', 'Origin');
    }
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      return res.end();
    }

    const u = new URL(req.url, 'http://localhost');
    const key = req.method + ' ' + u.pathname;
    const handler = routes[key];

    if (!handler) {
      return fail(res, 404, 'NOT_FOUND', '接口不存在');
    }

    try {
      await handler(req, res);
    } catch (e) {
      const status = e.status || 500;
      if (status >= 500) log('server.error', { err: e.message, stack: (e.stack || '').split('\n')[1] });
      fail(res, status, 'SERVER_ERROR', status >= 500 ? '服务异常，请稍后再试' : e.message);
    }
  });
}

function start() {
  const missing = [];
  if (!CONFIG.appid || CONFIG.appid === 'ttxxxxxxxxxxxxxxxx') missing.push('APPID');
  if (!CONFIG.secret || CONFIG.secret === 'your_app_secret_here') missing.push('APPSECRET');
  if (!/^[0-9a-fA-F]{64}$/.test(CONFIG.phoneEncKey)) missing.push('PHONE_ENC_KEY');

  const server = createServer();
  server.listen(CONFIG.port, () => {
    console.log('运程解析后端已启动 → http://127.0.0.1:' + CONFIG.port);
    console.log('数据库:', DB_PATH);
    if (missing.length) {
      console.log('⚠️  以下配置缺失，登录/验证接口会失败：' + missing.join(', '));
      console.log('   复制 .env.example 为 .env 后填写，PHONE_ENC_KEY 用 npm run genkey 生成');
    } else {
      console.log('配置检查通过');
    }
  });

  // 定期清理过期 token
  const timer = setInterval(() => {
    const n = store.purgeExpired(Date.now());
    if (n) log('store.purge', { removed: n });
  }, 30 * 60 * 1000);
  if (timer.unref) timer.unref();

  const shutdown = (sig) => {
    console.log('\n收到 ' + sig + '，正在关闭…');
    server.close(() => {
      store.close();
      process.exit(0);
    });
    setTimeout(() => {
      store.close();
      process.exit(0);
    }, 3000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  return server;
}

if (require.main === module) {
  start();
}

module.exports = { createServer, start, store, CONFIG, issueToken, resolveSession };
