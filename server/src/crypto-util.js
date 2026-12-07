/**
 * 安全工具：手机号加密 / 脱敏 / 哈希 / Token 生成
 * ------------------------------------------------------------
 * 设计原则：
 *  1. 数据库里不存明文手机号，只存 AES-256-GCM 密文
 *  2. 另存 HMAC-SHA256 哈希，用于「同一手机号」的比对，不可逆
 *  3. 对外接口只返回脱敏手机号（138****8888）
 *  4. 会话 token 用 CSPRNG 生成，随机性足够
 */
const crypto = require('crypto');

const ALGO = 'aes-256-gcm';

function parseKey(keyHex) {
  if (!keyHex || !/^[0-9a-fA-F]{64}$/.test(keyHex)) {
    throw new Error('PHONE_ENC_KEY 必须是 64 位十六进制（32 字节），运行 npm run genkey 生成');
  }
  return Buffer.from(keyHex, 'hex');
}

/** 加密手机号 → "v1:iv:tag:cipher" */
function encryptPhone(plain, keyHex) {
  const key = parseKey(keyHex);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGO, key, iv);
  const enc = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ['v1', iv.toString('base64'), tag.toString('base64'), enc.toString('base64')].join(':');
}

/** 解密（只在需要展示完整号时用，正常接口不用） */
function decryptPhone(payload, keyHex) {
  const key = parseKey(keyHex);
  const parts = String(payload).split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') throw new Error('密文格式不正确');
  const iv = Buffer.from(parts[1], 'base64');
  const tag = Buffer.from(parts[2], 'base64');
  const data = Buffer.from(parts[3], 'base64');
  const decipher = crypto.createDecipheriv(ALGO, key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
}

/** 138****8888 */
function maskPhone(phone) {
  const s = String(phone).replace(/\D/g, '');
  if (s.length < 7) return '***';
  return s.slice(0, 3) + '****' + s.slice(-4);
}

/** 用于比对的不可逆哈希（带固定 salt，避免彩虹表） */
function hashPhone(phone, keyHex) {
  const key = parseKey(keyHex);
  return crypto.createHmac('sha256', key).update('phone:' + String(phone)).digest('hex');
}

function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url');
}

function sha256(s) {
  return crypto.createHash('sha256').update(String(s)).digest('hex');
}

/** 恒定时间比较，防止时序攻击 */
function safeEqual(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

module.exports = {
  encryptPhone, decryptPhone, maskPhone, hashPhone,
  randomToken, sha256, safeEqual, parseKey
};
