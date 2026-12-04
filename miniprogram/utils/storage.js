/**
 * 本地存储封装
 * 只保存：最近一次的输入信息（用于「继续上次」）
 * 不保存姓名以外的任何身份信息，不上传。
 */
const KEY_LAST = 'yc_last_profile';
const KEY_VISIT = 'yc_visit_ts';

function safeGet(key) {
  try {
    const v = tt.getStorageSync(key);
    return v === '' || v === null || typeof v === 'undefined' ? null : v;
  } catch (e) {
    return null;
  }
}

function safeSet(key, val) {
  try {
    tt.setStorageSync(key, val);
    return true;
  } catch (e) {
    return false;
  }
}

function saveLast(profile, readingMeta) {
  return safeSet(KEY_LAST, {
    profile,
    birthText: `${profile.year}.${pad(profile.month)}.${pad(profile.day)} ${pad(profile.hour)}:${pad(profile.minute)}`,
    name: profile.name,
    savedAt: Date.now(),
    score: readingMeta && readingMeta.score,
    level: readingMeta && readingMeta.level
  });
}

function getLast() {
  const v = safeGet(KEY_LAST);
  if (!v || !v.profile) return null;
  return v;
}

function clearLast() {
  try {
    tt.removeStorageSync(KEY_LAST);
  } catch (e) {}
}

function touchVisit() {
  safeSet(KEY_VISIT, Date.now());
}

function pad(n) {
  return n < 10 ? '0' + n : '' + n;
}

module.exports = { saveLast, getLast, clearLast, touchVisit };
