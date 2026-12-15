'use strict';

/** كاش في الذاكرة بسيط مع TTL وإبطال جماعي حسب البادئة. */
class MemoryCache {
  constructor() {
    this.map = new Map();
    this.versions = new Map();
  }

  get(key) {
    const hit = this.map.get(key);
    if (!hit) return undefined;
    if (hit.expiresAt <= Date.now()) {
      this.map.delete(key);
      return undefined;
    }
    return hit.value;
  }

  set(key, value, ttlMs) {
    this.map.set(key, { value, expiresAt: Date.now() + ttlMs });
  }

  /** يرجّع القيمة المخزّنة أو يبنيها ويخزّنها. */
  wrap(key, ttlMs, producer) {
    const cached = this.get(key);
    if (cached !== undefined) return cached;
    const value = producer();
    this.set(key, value, ttlMs);
    return value;
  }

  invalidate(prefix) {
    const target = prefix || '';
    for (const key of this.map.keys()) {
      if (key.startsWith(target)) this.map.delete(key);
    }
    this.versions.set(target, (this.versions.get(target) || 0) + 1);
  }

  clear() {
    this.map.clear();
    this.versions.clear();
  }
}

const cache = new MemoryCache();

/** إبطال كل الكاشات المعتمدة على بيانات تغيّرت. */
function invalidateData() {
  cache.invalidate('dash:');
  cache.invalidate('lookups:');
  cache.invalidate('counts:');
  cache.invalidate('report:');
  cache.invalidate('dept-variants:');
}

module.exports = { cache, invalidateData };
