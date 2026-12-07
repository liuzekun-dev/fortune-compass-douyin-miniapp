#!/usr/bin/env node
/**
 * 用户数据查看工具
 * ------------------------------------------------------------
 * 用法：
 *   node scripts/show-db.js              列出所有用户（脱敏）
 *   node scripts/show-db.js --reveal     解密显示完整手机号
 *   node scripts/show-db.js --stats      只看统计
 *   node scripts/show-db.js --json       原始 JSON 结构
 *
 * ⚠️ 需要 server/.env 里的 PHONE_ENC_KEY 才能解密
 */
const path = require('path');
const fs = require('fs');

// 复用 server.js 的 env 加载逻辑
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

const DB_FILE = process.env.DB_FILE || './data/app.db';
const DB_PATH = path.isAbsolute(DB_FILE)
  ? DB_FILE
  : path.join(__dirname, '..', DB_FILE.replace(/^\.\//, ''));

const args = process.argv.slice(2);
const REVEAL = args.includes('--reveal');
const STATS_ONLY = args.includes('--stats');
const RAW = args.includes('--json');

if (!fs.existsSync(DB_PATH)) {
  console.log('数据库文件不存在：' + DB_PATH);
  console.log('');
  console.log('说明：数据库是后端首次启动时自动创建的。');
  console.log('      启动后端：cd server && npm start');
  process.exit(0);
}

const data = JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
const users = Object.values(data.users || {});
const tokens = data.tokens || {};
const now = Date.now();

function fmtTime(ts) {
  if (!ts) return '-';
  const d = new Date(ts);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function daysLeft(ts) {
  if (!ts) return '-';
  const d = Math.ceil((ts - now) / 86400000);
  return d > 0 ? d + '天' : '已过期';
}

/* ---------------- 输出 ---------------- */
console.log('数据库文件：' + DB_PATH);
console.log('文件大小：' + (fs.statSync(DB_PATH).size / 1024).toFixed(1) + ' KB');
console.log('');

if (RAW) {
  console.log(JSON.stringify(data, null, 2));
  process.exit(0);
}

// 统计
const verifiedUsers = users.filter((u) => u.verifiedAt);
const activeTokens = Object.values(tokens).filter((t) => t.expiresAt > now);

console.log('=========== 统计 ===========');
console.log('  用户总数      ' + users.length);
console.log('  已验证手机号   ' + verifiedUsers.length);
console.log('  未验证        ' + (users.length - verifiedUsers.length));
console.log('  有效会话数     ' + activeTokens.length + ' / ' + Object.keys(tokens).length);
console.log('  登录次数       ' + ((data.stats && data.stats.issued) || 0));
console.log('  验证成功次数   ' + ((data.stats && data.stats.verified) || 0));
console.log('');

if (STATS_ONLY) process.exit(0);

if (!users.length) {
  console.log('数据库里还没有用户。等有人在小程序里完成手机号验证后就会出现。');
  process.exit(0);
}

console.log('=========== 用户列表 ===========');
console.log(
  pad('序号', 5) + pad('手机号', 15) + pad('OpenID', 22) + pad('首次验证', 18) + pad('最后登录', 18) + pad('会话', 8)
);
console.log('-'.repeat(86));

let decrypt = null;
if (REVEAL) {
  if (!process.env.PHONE_ENC_KEY) {
    console.log('⚠️  未配置 PHONE_ENC_KEY，无法解密');
  } else {
    try {
      decrypt = require('../src/crypto-util.js').decryptPhone;
    } catch (e) {
      console.log('⚠️  解密模块加载失败：' + e.message);
    }
  }
}

users
  .sort((a, b) => (b.verifiedAt || b.createdAt || 0) - (a.verifiedAt || a.createdAt || 0))
  .forEach((u, i) => {
    let phone = u.phoneMask || '(未验证)';
    if (REVEAL && decrypt && u.phoneCipher) {
      try {
        phone = decrypt(u.phoneCipher, process.env.PHONE_ENC_KEY);
      } catch (e) {
        phone = '(解密失败)';
      }
    }
    const sessions = Object.values(tokens).filter((t) => t.openid === u.openid && t.expiresAt > now).length;
    console.log(
      pad(String(i + 1), 5) +
      pad(phone, 15) +
      pad(String(u.openid || '').slice(0, 20), 22) +
      pad(fmtTime(u.verifiedAt), 18) +
      pad(fmtTime(u.lastLoginAt), 18) +
      pad(String(sessions), 8)
    );
  });

console.log('');
console.log('提示：加 --reveal 参数可解密显示完整手机号（需要 .env 里的 PHONE_ENC_KEY）');
console.log('      node scripts/show-db.js --reveal');

function pad(s, n) {
  const str = String(s);
  let w = 0;
  for (const ch of str) w += ch.charCodeAt(0) > 255 ? 2 : 1;
  return str + ' '.repeat(Math.max(0, n - w));
}
