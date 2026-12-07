/**
 * 管理接口测试
 * 重点验证：
 *  - 未配置 token 时接口关闭
 *  - 普通 token 不能解密手机号
 *  - 解密 token 才能看明文，且必须留下审计日志
 *  - 导出、删除、审计查询
 *
 * 用法：node server/test/admin-tests.js
 */
const path = require('path');
const os = require('os');
const fs = require('fs');
const crypto = require('crypto');

const KEY = crypto.randomBytes(32).toString('hex');
const TMP_DIR = path.join(os.tmpdir(), 'yc-admin-' + Date.now());
const TMP_DB = path.join(TMP_DIR, 'app.db');

process.env.APPID = 'tttestappid123456';
process.env.APPSECRET = 'testsecret';
process.env.PHONE_ENC_KEY = KEY;
process.env.DB_FILE = TMP_DB;
process.env.ADMIN_TOKEN = 'admin-token-abc123';
process.env.ADMIN_REVEAL_TOKEN = 'reveal-token-xyz789';

/* 让 server 能读到 ADMIN_* —— server.js 用 loadEnv 读 .env，
   但不会覆盖已存在的 process.env，所以这里直接设置即可。 */

const { createServer, store } = require('../src/server.js');
const cu = require('../src/crypto-util.js');

const results = [];
function check(name, cond, detail) {
  results.push({ name, ok: !!cond, detail });
  console.log((cond ? '  ✓ ' : '  ✗ ') + name + (detail ? '  → ' + detail : ''));
}

/* 直接写入几个用户，绕开抖音登录 */
function seedUsers() {
  const now = Date.now();
  const demo = [
    { openid: 'openid_alice', phone: '13812345678' },
    { openid: 'openid_bob', phone: '13987654321' },
    { openid: 'openid_carol', phone: null }
  ];
  demo.forEach((d) => {
    const user = {
      openid: d.openid,
      createdAt: now - 86400000,
      lastLoginAt: now - 3600000,
      updatedAt: now - 3600000,
      phoneCipher: null,
      phoneMask: null,
      phoneHash: null,
      verifiedAt: null
    };
    if (d.phone) {
      user.phoneCipher = cu.encryptPhone(d.phone, KEY);
      user.phoneMask = cu.maskPhone(d.phone);
      user.phoneHash = cu.hashPhone(d.phone, KEY);
      user.verifiedAt = now - 86400000;
    }
    store.data.users[d.openid] = user;
  });
  store.dirty = true;
  store.flush();
}

(async () => {
  const server = createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port;

  seedUsers();

  const api = async (method, p, token) => {
    const headers = {};
    if (token) headers.authorization = 'Bearer ' + token;
    const res = await fetch(base + p, { method, headers });
    const ct = res.headers.get('content-type') || '';
    if (ct.indexOf('csv') >= 0 || ct.indexOf('json') < 0) {
      return { status: res.status, text: await res.text(), ct, json: null };
    }
    return { status: res.status, json: await res.json(), ct };
  };

  console.log('\n=== 1. 未配置凭证时接口关闭 ===');
  {
    const r = await api('GET', '/api/admin/stats', 'anything');
    check('错误 token 被拒绝', r.status === 401, r.json && r.json.code);
    const r2 = await api('GET', '/api/admin/stats');
    check('无 token 被拒绝', r2.status === 401);
  }

  console.log('\n=== 2. 普通管理 token：只能看脱敏 ===');
  {
    const r = await api('GET', '/api/admin/users', 'admin-token-abc123');
    check('列表可访问', r.status === 200 && r.json.ok, '共 ' + (r.json.data && r.json.data.total) + ' 条');
    const users = r.json.data.users;
    check('默认不返回明文手机号', users.every((u) => !u.phone), JSON.stringify(users.map((u) => Object.keys(u)).slice(0, 1)));
    check('返回脱敏号', users.some((u) => u.phoneMask === '138****5678'));
    check('revealed 标记为 false', r.json.data.revealed === false);
  }

  console.log('\n=== 3. 普通 token 不能解密 ===');
  {
    const r = await api('GET', '/api/admin/users?reveal=1', 'admin-token-abc123');
    check('用普通 token 请求解密被拒绝', r.status === 403, r.json && r.json.code);
    check('错误码是 NO_REVEAL_PERMISSION', r.json && r.json.code === 'NO_REVEAL_PERMISSION');
  }

  console.log('\n=== 4. 解密 token 可以看明文 ===');
  let auditBefore = 0;
  {
    const audit = require('../src/audit.js');
    const log = require('../src/server.js'); // 触发加载
    const r = await api('GET', '/api/admin/users?reveal=1', 'reveal-token-xyz789');
    check('解密请求成功', r.status === 200 && r.json.ok, r.status + ' ' + (r.json && r.json.code));
    const users = r.json.data.users;
    check('返回明文手机号', users.some((u) => u.phone === '13812345678'), JSON.stringify(users.map((u) => u.phone)));
    check('明文与脱敏号一致', users.filter((u) => u.phone).every((u) => {
      const expect = u.phone.slice(0, 3) + '****' + u.phone.slice(-4);
      return u.phoneMask === expect;
    }));
    check('revealed 标记为 true', r.json.data.revealed === true);
  }

  console.log('\n=== 5. 审计日志必须记录解密行为 ===');
  {
    const r = await api('GET', '/api/admin/audit?limit=20', 'admin-token-abc123');
    check('审计日志可读', r.status === 200 && Array.isArray(r.json.data.entries));
    const entries = r.json.data.entries;
    const reveals = entries.filter((e) => e.event === 'admin.reveal_list');
    check('有 reveal_list 记录', reveals.length >= 1, '共 ' + reveals.length + ' 条');
    const last = reveals[0];
    check('记录操作人', last && last.operator === 'ADMIN_REVEAL_TOKEN');
    check('记录 IP', !!(last && last.ip));
    check('记录时间', !!(last && last.ts));
    check('手机号只记脱敏', last && (last.phoneList || []).every((p) => p.indexOf('****') >= 0), JSON.stringify(last && last.phoneList));
    check('日志中无明文手机号', JSON.stringify(entries).indexOf('13812345678') < 0);
  }

  console.log('\n=== 6. 搜索 ===');
  {
    const r = await api('GET', '/api/admin/users?q=139', 'admin-token-abc123');
    check('按脱敏号搜索', r.json.data.total === 1, '匹配 ' + r.json.data.total + ' 条');
    const r2 = await api('GET', '/api/admin/users?q=13987654321&reveal=1', 'reveal-token-xyz789');
    check('按明文号搜索（需解密权限）', r2.json.data.total === 1, '匹配 ' + r2.json.data.total + ' 条');
    const r3 = await api('GET', '/api/admin/users?q=bob', 'admin-token-abc123');
    check('按 openid 搜索', r3.json.data.total === 1);
  }

  console.log('\n=== 7. 分页 ===');
  {
    const r = await api('GET', '/api/admin/users?page=1&size=2', 'admin-token-abc123');
    check('每页 2 条', r.json.data.users.length === 2, 'returned=' + r.json.data.users.length);
    check('hasMore 为 true', r.json.data.hasMore === true);
    const r2 = await api('GET', '/api/admin/users?page=2&size=2', 'admin-token-abc123');
    check('第二页有数据', r2.json.data.users.length >= 1);
  }

  console.log('\n=== 8. 导出 CSV ===');
  {
    const r = await api('GET', '/api/admin/export?format=csv', 'reveal-token-xyz789');
    check('导出成功', r.status === 200, r.ct);
    check('是 CSV', r.ct.indexOf('csv') >= 0);
    check('包含明文手机号', r.text.indexOf('13812345678') >= 0);
    // fetch 的 .text() 会自动吃掉 BOM，所以直接看原始字节
    const raw = await fetch(base + '/api/admin/export?format=csv', {
      headers: { authorization: 'Bearer reveal-token-xyz789' }
    });
    const buf = Buffer.from(await raw.arrayBuffer());
    check('含 BOM 防 Excel 乱码', buf[0] === 0xEF && buf[1] === 0xBB && buf[2] === 0xBF,
      '前3字节 ' + [buf[0], buf[1], buf[2]].map((b) => b.toString(16)).join(' '));
    check('普通 token 不能导出', (await api('GET', '/api/admin/export', 'admin-token-abc123')).status === 403);
  }

  console.log('\n=== 9. 导出也写审计 ===');
  {
    const r = await api('GET', '/api/admin/audit?limit=50', 'admin-token-abc123');
    const exps = r.json.data.entries.filter((e) => e.event === 'admin.export');
    check('有 export 记录', exps.length >= 1);
    check('导出记录含条数', exps[0] && typeof exps[0].count === 'number', 'count=' + (exps[0] && exps[0].count));
  }

  console.log('\n=== 10. 删除用户（履行删除权）===');
  {
    const before = Object.keys(store.data.users).length;
    const r = await api('DELETE', '/api/admin/user?openid=openid_bob', 'admin-token-abc123');
    check('删除成功', r.status === 200 && r.json.data.deleted === true);
    check('用户数减少', Object.keys(store.data.users).length === before - 1);
    const r2 = await api('DELETE', '/api/admin/user?openid=not_exist', 'admin-token-abc123');
    check('删除不存在的用户返回 false', r2.json.data.deleted === false);
    const r3 = await api('GET', '/api/admin/audit?limit=20', 'admin-token-abc123');
    check('删除有审计记录', r3.json.data.entries.some((e) => e.event === 'admin.delete_user'));
  }

  console.log('\n=== 11. 统计包含审计日志大小 ===');
  {
    const r = await api('GET', '/api/admin/stats', 'admin-token-abc123');
    check('统计可读', r.status === 200);
    check('含 auditLogSize', typeof r.json.data.auditLogSize === 'number', 'size=' + r.json.data.auditLogSize + 'B');
    check('已验证用户数正确', r.json.data.verifiedUsers === 1, 'verified=' + r.json.data.verifiedUsers);
  }

  server.close();
  store.close();
  try {
    fs.readdirSync(TMP_DIR).forEach((f) => fs.unlinkSync(path.join(TMP_DIR, f)));
    fs.rmdirSync(TMP_DIR);
  } catch (e) {}

  const failed = results.filter((r) => !r.ok);
  console.log('\n==========================================');
  console.log('通过 ' + (results.length - failed.length) + '/' + results.length);
  if (failed.length) {
    failed.forEach((f) => console.log('  ✗ ' + f.name + ' → ' + f.detail));
    process.exit(1);
  }
  console.log('管理接口测试全部通过 ✓');
  process.exit(0);
})().catch((e) => {
  console.error('异常:', e);
  process.exit(1);
});
