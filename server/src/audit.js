/**
 * 审计日志
 * ------------------------------------------------------------
 * 任何「解密手机号」的行为都必须留痕，满足合规要求：
 *   - 谁（操作人标识）
 *   - 什么时候
 *   - 从哪个 IP
 *   - 查了什么（手机号只记脱敏）
 *
 * 日志写独立文件，不与业务数据混在一起。
 */
const fs = require('fs');
const path = require('path');

class AuditLog {
  constructor(dir) {
    this.dir = dir;
    this.file = path.join(dir, 'audit.log');
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  }

  /** 记录一条审计事件 */
  write(event, fields) {
    const entry = Object.assign(
      { ts: new Date().toISOString(), event },
      fields || {}
    );
    // 手机号只允许脱敏形式入日志
    if (entry.phone) entry.phone = mask(entry.phone);
    if (entry.phoneList) {
      entry.phoneList = entry.phoneList.map(mask);
    }
    try {
      fs.appendFileSync(this.file, JSON.stringify(entry) + '\n', 'utf8');
    } catch (e) {
      console.error('[audit] 写入失败:', e.message);
    }
    console.log('[audit]', JSON.stringify(entry));
  }

  /** 读取最近 N 条 */
  recent(limit = 50) {
    try {
      if (!fs.existsSync(this.file)) return [];
      const lines = fs.readFileSync(this.file, 'utf8').trim().split('\n').filter(Boolean);
      return lines.slice(-limit).map((l) => {
        try { return JSON.parse(l); } catch (e) { return { raw: l }; }
      }).reverse();
    } catch (e) {
      return [];
    }
  }

  /** 按手机号查历史（运维核查用） */
  findByPhone(phone) {
    const m = mask(phone);
    return this.recent(10000).filter((e) => e.phone === m || (e.phoneList || []).indexOf(m) >= 0);
  }

  size() {
    try {
      return fs.existsSync(this.file) ? fs.statSync(this.file).size : 0;
    } catch (e) {
      return 0;
    }
  }
}

function mask(phone) {
  const s = String(phone || '').replace(/\D/g, '');
  if (s.length < 7) return '***';
  return s.slice(0, 3) + '****' + s.slice(-4);
}

module.exports = { AuditLog, mask };
