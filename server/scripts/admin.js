#!/usr/bin/env node
/**
 * 管理员命令行工具（线上查看用户手机号用）
 * ------------------------------------------------------------
 * 直接调后端管理接口，不需要 SSH 进服务器、不需要接触数据库文件。
 * 凭证从 server/.env 读取，或通过环境变量传入。
 *
 * 用法：
 *   node scripts/admin.js stats                    统计
 *   node scripts/admin.js list [--page 1]          用户列表（脱敏）
 *   node scripts/admin.js list --reveal            用户列表（含完整手机号）
 *   node scripts/admin.js search 1381234 --reveal  按手机号搜索
 *   node scripts/admin.js export users.csv         导出 CSV（含手机号）
 *   node scripts/admin.js audit [--limit 30]       查看谁查过手机号
 *   node scripts/admin.js delete <openid>          删除某用户
 *
 * 环境变量：
 *   API_BASE        后端地址，默认 http://127.0.0.1:3000
 *   ADMIN_TOKEN     普通管理凭证
 *   ADMIN_REVEAL_TOKEN  解密凭证
 */
const path = require('path');
const fs = require('fs');

const SERVER_DIR = path.join(__dirname, '..');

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

loadEnv(path.join(SERVER_DIR, '.env'));

const API = (process.env.API_BASE || 'http://127.0.0.1:3000').replace(/\/$/, '');
const ADMIN = process.env.ADMIN_TOKEN || '';
const REVEAL = process.env.ADMIN_REVEAL_TOKEN || '';

const argv = process.argv.slice(2);
const cmd = argv[0];
function flag(name) {
  const i = argv.indexOf('--' + name);
  return i >= 0 ? argv[i + 1] : null;
}
function has(name) {
  return argv.indexOf('--' + name) >= 0;
}

function die(msg) {
  console.error('✗ ' + msg);
  process.exit(1);
}

async function call(method, p, useReveal, raw) {
  const token = useReveal ? REVEAL : ADMIN;
  if (!token) {
    die(useReveal
      ? '未配置 ADMIN_REVEAL_TOKEN（server/.env），无法查看明文手机号'
      : '未配置 ADMIN_TOKEN（server/.env），无法访问管理接口');
  }
  let res;
  try {
    res = await fetch(API + p, {
      method,
      headers: { authorization: 'Bearer ' + token }
    });
  } catch (e) {
    die('连不上后端 ' + API + ' —— 请先启动：cd server && npm start\n  ' + e.message);
  }
  if (raw) {
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      die('请求失败 ' + res.status + ' ' + (body.message || ''));
    }
    return Buffer.from(await res.arrayBuffer());
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.ok) {
    die('请求失败 ' + res.status + ' ' + (body.code || '') + ' ' + (body.message || ''));
  }
  return body.data;
}

function fmt(ts) {
  if (!ts) return '-';
  const d = new Date(ts);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function pad(s, n) {
  const str = String(s == null ? '' : s);
  let w = 0;
  for (const ch of str) w += ch.charCodeAt(0) > 255 ? 2 : 1;
  return str + ' '.repeat(Math.max(0, n - w));
}

function printTable(users, revealed) {
  const head = pad('手机号', revealed ? 15 : 15) + pad('OpenID', 18) + pad('验证时间', 18) + pad('最后登录', 18);
  console.log(head);
  console.log('-'.repeat(72));
  users.forEach((u) => {
    console.log(
      pad(revealed ? (u.phone || '(未验证)') : (u.phoneMask || '(未验证)'), 15) +
      pad(String(u.openidShort || ''), 18) +
      pad(fmt(u.verifiedAt), 18) +
      pad(fmt(u.lastLoginAt), 18)
    );
  });
}

(async () => {
  if (!cmd || cmd === 'help' || has('help')) {
    console.log(fs.readFileSync(__filename, 'utf8').split('*/')[0].replace(/^\/\*\*?/, '').replace(/^ \* ?/gm, ''));
    return;
  }

  if (cmd === 'stats') {
    const s = await call('GET', '/api/admin/stats');
    console.log('用户总数      ' + s.users);
    console.log('已验证手机号   ' + s.verifiedUsers);
    console.log('未验证        ' + (s.users - s.verifiedUsers));
    console.log('有效会话       ' + s.activeTokens + ' / ' + s.tokens);
    console.log('登录次数       ' + s.issued);
    console.log('验证成功次数   ' + s.verified);
    console.log('��计日志       ' + (s.auditLogSize / 1024).toFixed(1) + ' KB');

  } else if (cmd === 'list') {
    const reveal = has('reveal');
    const page = flag('page') || '1';
    const size = flag('size') || '50';
    const d = await call('GET', `/api/admin/users?page=${page}&size=${size}${reveal ? '&reveal=1' : ''}`, reveal);
    console.log(`共 ${d.total} 个用户，第 ${d.page} 页${reveal ? '（含完整手机号，已记审计日志）' : '（脱敏）'}\n`);
    printTable(d.users, reveal);
    if (!reveal) console.log('\n提示：加 --reveal 可看完整手机号（需要 ADMIN_REVEAL_TOKEN）');

  } else if (cmd === 'search') {
    const q = argv[1];
    if (!q || q.startsWith('--')) die('用法：admin.js search <手机号或openid片段> [--reveal]');
    const reveal = has('reveal');
    const d = await call('GET', `/api/admin/users?q=${encodeURIComponent(q)}&size=50${reveal ? '&reveal=1' : ''}`, reveal);
    console.log(`匹配 ${d.total} 条\n`);
    printTable(d.users, reveal);

  } else if (cmd === 'export') {
    const file = argv[1] && !argv[1].startsWith('--') ? argv[1] : 'users.csv';
    const buf = await call('GET', '/api/admin/export?format=csv', true, true);
    fs.writeFileSync(file, buf);
    console.log('已导出：' + path.resolve(file) + '  (' + (buf.length / 1024).toFixed(1) + ' KB)');
    console.log('⚠️  该文件含明文手机号，用完请及时删除');

  } else if (cmd === 'audit') {
    const limit = flag('limit') || '30';
    const d = await call('GET', `/api/admin/audit?limit=${limit}`);
    if (!d.entries.length) {
      console.log('暂无审计记录');
      return;
    }
    console.log(pad('时间', 22) + pad('事件', 22) + pad('IP', 18) + '详情');
    console.log('-'.repeat(90));
    d.entries.forEach((e) => {
      const detail = e.event === 'admin.export'
        ? '导出 ' + e.count + ' 条'
        : (e.event === 'admin.reveal_list'
          ? '查看 ' + e.count + ' 条' + (e.query ? '（搜索 ' + e.query + '）' : '')
          : (e.phoneMask || e.openid || ''));
      console.log(pad(e.ts.replace('T', ' ').slice(0, 19), 22) + pad(e.event, 22) + pad(e.ip || '-', 18) + detail);
    });

  } else if (cmd === 'delete') {
    const openid = argv[1];
    if (!openid) die('用法：admin.js delete <openid>');
    const d = await call('DELETE', '/api/admin/user?openid=' + encodeURIComponent(openid));
    console.log(d.deleted ? '已删除该用户及其会话' : '未找到该用户');

  } else {
    die('未知命令：' + cmd + '\n运行 node scripts/admin.js help 查看用法');
  }
})().catch((e) => {
  die(e.message);
});
