#!/usr/bin/env node
/** 生成一个随机的 64 位十六进制密钥（用于 PHONE_ENC_KEY） */
const crypto = require('crypto');
const key = crypto.randomBytes(32).toString('hex');
console.log('PHONE_ENC_KEY=' + key);
console.log('');
console.log('把这行粘贴到 server/.env 里。');
console.log('⚠️ 这个 key 一旦丢失，已加密的手机号将无法解密；请妥善保存。');
