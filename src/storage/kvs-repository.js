const api = require('@forge/api');
const { kvs } = require('@forge/kvs');

async function getStored(key) {
  try {
    return await kvs.get(key);
  } catch {
    try {
      return await api.storage.get(key);
    } catch {
      return null;
    }
  }
}

async function setStored(key, value) {
  try {
    return await kvs.set(key, value);
  } catch {
    try {
      return await api.storage.set(key, value);
    } catch {
      return null;
    }
  }
}

async function deleteStored(key) {
  try {
    if (typeof kvs.delete === 'function') return await kvs.delete(key);
    return await kvs.set(key, null);
  } catch {
    try {
      if (api.storage && typeof api.storage.delete === 'function') {
        return await api.storage.delete(key);
      }
      return await api.storage.set(key, null);
    } catch {
      return null;
    }
  }
}

/**
 * Concurrency-mitigating lease using Forge KVS read/write/verify.
 * Handles expired leases safely.
 */
async function acquireLease(key, ownerId, ttlMs = 30000) {
  const now = Date.now();
  const existing = await getStored(key);
  if (existing && typeof existing === 'object' && existing.expiresAt > now && existing.ownerId !== ownerId) {
    return { acquired: false, reason: 'lease_active', holder: existing.ownerId };
  }

  const record = { ownerId, acquiredAt: now, expiresAt: now + ttlMs };
  await setStored(key, record);

  const verify = await getStored(key);
  if (verify && typeof verify === 'object' && verify.ownerId && verify.ownerId !== ownerId) {
    return { acquired: false, reason: 'lease_contended', holder: verify.ownerId };
  }

  return { acquired: true, ownerId };
}

async function releaseLease(key, ownerId) {
  const existing = await getStored(key);
  if (!existing || existing.ownerId === ownerId) {
    await deleteStored(key);
  }
}

module.exports = {
  getStored,
  setStored,
  deleteStored,
  acquireLease,
  releaseLease,
};
