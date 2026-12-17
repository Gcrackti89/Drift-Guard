const crypto = require('crypto');
const { getStored, setStored } = require('./kvs-repository');

function approvalKey(approvalId) {
  return `dg:approval:${String(approvalId)}`;
}

async function createApprovalRecord(record) {
  const approvalId = crypto.randomBytes(16).toString('hex');
  const full = {
    ...record,
    approvalId,
  };
  await setStored(approvalKey(approvalId), full);
  return full;
}

async function getApprovalRecord(approvalId) {
  if (!approvalId || typeof approvalId !== 'string') return null;
  const rec = await getStored(approvalKey(approvalId));
  return rec && typeof rec === 'object' ? rec : null;
}

async function updateApprovalRecord(approvalId, patch) {
  const existing = await getApprovalRecord(approvalId);
  if (!existing) return null;
  const updated = { ...existing, ...patch };
  await setStored(approvalKey(approvalId), updated);
  return updated;
}

module.exports = {
  createApprovalRecord,
  getApprovalRecord,
  updateApprovalRecord,
};
