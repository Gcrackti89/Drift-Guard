const { normalizeTopic, normalizeUnit, valuesEqual } = require('../domain/normalizers');
const {
  createApprovalRecord,
  getApprovalRecord,
  updateApprovalRecord,
} = require('../storage/approval-repository');

const APPROVAL_TTL_MS = 15 * 60 * 1000;
const VALUE_UNIT_RE = /^\s*([0-9]+(?:\.[0-9]+)?)\s*(seconds?|secs?|minutes?|mins?|hours?|hrs?|days?|weeks?|months?|percent|percentage|%)\s*$/i;

function parseValueUnit(valueText) {
  const m = VALUE_UNIT_RE.exec(String(valueText || ''));
  if (!m) return null;
  const unit = normalizeUnit(m[2]);
  const num = Number(m[1]);
  if (!unit || !Number.isFinite(num)) return null;
  return { value: num, unit };
}

function valuesEquivalent(aText, bText) {
  if (String(aText).trim().toLowerCase() === String(bText).trim().toLowerCase()) return true;
  const a = parseValueUnit(aText);
  const b = parseValueUnit(bText);
  if (!a || !b) return false;
  return valuesEqual(a.value, a.unit, b.value, b.unit).equal;
}

async function createPendingApproval({
  findingId,
  issueKey,
  requestedBy,
  topic,
  targetOldValue,
  targetNewValue,
  specPageId,
  specPageVersion,
  targetField = 'description',
}) {
  const now = Date.now();
  return createApprovalRecord({
    findingId,
    issueKey: String(issueKey).toUpperCase(),
    requestedBy: requestedBy || null,
    approvedBy: null,
    topic,
    targetOldValue: String(targetOldValue),
    targetNewValue: String(targetNewValue),
    specPageId: String(specPageId),
    specPageVersion: specPageVersion ?? null,
    targetField,
    status: 'pending',
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + APPROVAL_TTL_MS).toISOString(),
    approvedAt: null,
    consumedAt: null,
  });
}

async function recordApprovalDecision({ approvalId, actorId, approve = true }) {
  if (!approvalId) return { ok: false, error: 'Missing approvalId.' };
  const record = await getApprovalRecord(approvalId);
  if (!record) return { ok: false, error: 'Approval request not found.' };

  if (record.status === 'consumed') {
    return { ok: false, error: 'Approval request has already been consumed.' };
  }
  if (record.status === 'rejected') {
    return { ok: false, error: 'Approval request was rejected.' };
  }
  if (Date.now() > Date.parse(record.expiresAt)) {
    await updateApprovalRecord(approvalId, { status: 'expired' });
    return { ok: false, error: 'Approval request has expired. Re-run prepare-fix.' };
  }
  if (record.requestedBy && actorId && record.requestedBy !== actorId) {
    return { ok: false, error: 'Approval must be confirmed by the requesting user or authorized session.' };
  }

  const nextStatus = approve ? 'approved' : 'rejected';
  const updated = await updateApprovalRecord(approvalId, {
    status: nextStatus,
    approvedBy: actorId || record.requestedBy || null,
    approvedAt: new Date().toISOString(),
  });
  return { ok: true, approval: updated };
}

async function validateAndConsumeApproval({
  approvalId,
  actorId,
  issueKey,
  topic,
  oldValue,
  newValue,
  specPageId,
  specPageVersion,
}) {
  if (!approvalId) {
    return {
      ok: false,
      error: 'Approval required: missing approvalId. Run prepare-fix and obtain explicit approval first.',
    };
  }

  const record = await getApprovalRecord(approvalId);
  if (!record) {
    return { ok: false, error: 'Approval record not found or invalid approvalId.' };
  }
  if (record.status === 'consumed') {
    return { ok: false, error: 'Approval token has already been used (one-time use).' };
  }
  if (record.status === 'rejected') {
    return { ok: false, error: 'Approval request was rejected.' };
  }
  if (record.status !== 'approved') {
    return { ok: false, error: `Approval is not granted (current status: ${record.status}). Confirm approval before applying fix.` };
  }
  if (Date.now() > Date.parse(record.expiresAt)) {
    await updateApprovalRecord(approvalId, { status: 'expired' });
    return { ok: false, error: 'Approval expired. Run prepare-fix again.' };
  }
  if (record.approvedBy && actorId && record.approvedBy !== actorId) {
    return { ok: false, error: 'Approval actor mismatch: apply-fix must be executed by the approving user.' };
  }
  if (String(record.issueKey).toUpperCase() !== String(issueKey).toUpperCase()) {
    return { ok: false, error: 'Approval issueKey mismatch.' };
  }
  if (normalizeTopic(record.topic) !== normalizeTopic(topic)) {
    return { ok: false, error: 'Approval topic mismatch.' };
  }
  if (!valuesEquivalent(record.targetOldValue, oldValue) || !valuesEquivalent(record.targetNewValue, newValue)) {
    return { ok: false, error: 'Approval target values do not match the requested edit.' };
  }
  if (String(record.specPageId) !== String(specPageId)) {
    return { ok: false, error: 'Approval spec page ID mismatch.' };
  }
  if (record.specPageVersion != null && specPageVersion != null && record.specPageVersion !== specPageVersion) {
    return { ok: false, error: 'Spec page version changed since approval (stale version). Re-run prepare-fix.' };
  }

  const consumed = await updateApprovalRecord(approvalId, {
    status: 'consumed',
    consumedAt: new Date().toISOString(),
  });
  return { ok: true, approval: consumed };
}

module.exports = {
  APPROVAL_TTL_MS,
  parseValueUnit,
  valuesEquivalent,
  createPendingApproval,
  recordApprovalDecision,
  validateAndConsumeApproval,
};
