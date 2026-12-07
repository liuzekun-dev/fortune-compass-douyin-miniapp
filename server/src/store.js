/**
 * 极简持久化存储（零依赖）
 * ------------------------------------------------------------
 * 用 JSON 文件 + 原子写（写临时文件再 rename）保证不写坏数据。
 * 适合中小流量的手机号 + 会话存储。
 *
 * 若后续量大了，把本文件替换成 MySQL/PostgreSQL 实现即可，
 * 对外的接口（findUserByOpenid / upsertUser / createToken ...）保持不变。
 */
const fs = require('fs');
const path = require('path');

class Store {
  constructor(file) {
    this.file = file;
    this.tmp = file + '.tmp';
    this.data = { users: {}, tokens: {}, stats: { issued: 0, verified: 0 } };
    /** 仅在内存中保存的敏感凭证（session_key），不落盘 */
    this._mem = {};
    this.dirty = false;
    this._ensureDir();
    this._load();
    this._timer = setInterval(() => this.flush(), 5000);
    if (this._timer.unref) this._timer.unref();
  }

  _ensureDir() {
    const dir = path.dirname(this.file);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  }

  _load() {
    try {
      if (fs.existsSync(this.file)) {
        const raw = fs.readFileSync(this.file, 'utf8');
        const parsed = JSON.parse(raw);
        this.data = Object.assign({ users: {}, tokens: {}, stats: { issued: 0, verified: 0 } }, parsed);
      }
    } catch (e) {
      // 文件损坏时备份并重置，避免服务起不来
      console.error('[store] 读取失败，已备份原文件:', e.message);
      try {
        fs.renameSync(this.file, this.file + '.corrupt.' + Date.now());
      } catch (_) {}
      this.data = { users: {}, tokens: {}, stats: { issued: 0, verified: 0 } };
    }
  }

  /** 原子写入 */
  flush() {
    if (!this.dirty) return;
    this.dirty = false;
    try {
      fs.writeFileSync(this.tmp, JSON.stringify(this.data), 'utf8');
      fs.renameSync(this.tmp, this.file);
    } catch (e) {
      console.error('[store] 写入失败:', e.message);
      this.dirty = true;
    }
  }

  /* ---------------- 用户 ---------------- */

  findUserByOpenid(openid) {
    return this.data.users[openid] || null;
  }

  upsertUser(openid, patch) {
    const now = Date.now();
    const cur = this.data.users[openid] || {
      openid,
      createdAt: now,
      lastLoginAt: null,
      phoneCipher: null,
      phoneMask: null,
      phoneHash: null,
      verifiedAt: null,
      reportCount: 0,
      lastReportAt: null
    };
    Object.assign(cur, patch, { updatedAt: now });
    this.data.users[openid] = cur;
    this.dirty = true;
    return cur;
  }

  /** 按手机号哈希查是否已有用户（用于同号多设备） */
  findUsersByPhoneHash(hash) {
    return Object.values(this.data.users).filter((u) => u.phoneHash === hash);
  }

  /* ---------------- Token ---------------- */

  /**
   * 创建 token 记录。
   * sessionKey 属于敏感凭证，只保存在内存（this._mem），绝不写入磁盘文件。
   */
  createToken(token, record) {
    const rec = Object.assign({}, record);
    const sessionKey = rec.sessionKey;
    delete rec.sessionKey;
    this.data.tokens[token] = rec;
    this.data.stats.issued += 1;
    this.dirty = true;
    if (sessionKey) {
      this._mem[token] = { sessionKey, at: rec.sessionKeyAt || Date.now() };
    }
    return this.data.tokens[token];
  }

  /** 取 token 记录（磁盘部分） */
  getToken(token) {
    return this.data.tokens[token] || null;
  }

  /** 单独取 session_key（内存中，重启即失效，符合安全预期） */
  getSessionKey(token) {
    const m = this._mem[token];
    if (!m) return null;
    return m.sessionKey;
  }

  revokeToken(token) {
    if (this.data.tokens[token]) {
      delete this.data.tokens[token];
      this.dirty = true;
    }
    if (this._mem[token]) delete this._mem[token];
  }

  /** 清理过期 token */
  purgeExpired(now) {
    let removed = 0;
    Object.keys(this.data.tokens).forEach((k) => {
      if (this.data.tokens[k].expiresAt <= now) {
        delete this.data.tokens[k];
        removed++;
      }
    });
    if (removed) this.dirty = true;
    return removed;
  }

  incrStat(key) {
    this.data.stats[key] = (this.data.stats[key] || 0) + 1;
    this.dirty = true;
  }

  close() {
    if (this._timer) clearInterval(this._timer);
    this.dirty = true;
    this.flush();
  }
}

module.exports = { Store };
