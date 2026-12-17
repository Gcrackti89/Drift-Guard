const crypto = require('crypto');
const { normalizeTopic } = require('./normalizers');

function stableHash(parts, length = 16) {
  const raw = parts.map((p) => String(p == null ? '' : p)).join('|');
  return crypto.createHash('sha256').update(raw, 'utf8').digest('hex').slice(0, length);
}

function hashFinding(f) {
  const topic = normalizeTopic(f?.topic);
  const specV = String(f?.specValue || '').toLowerCase();
  const issueV = String(f?.issueValue || '').toLowerCase();
  const specVer = String(f?.specVersion ?? '');
  const issueKey = String(f?.issueKey || '');
  const pageId = String(f?.pageId || '');
  const status = String(f?.status || '');
  const digest = stableHash([issueKey, pageId, topic, specV, issueV, specVer, status], 16);
  return `finding:${digest}`;
}

function toCanonicalStatus(status) {
  const s = String(status || '').toUpperCase();
  if (s === 'CONFLICT') return 'CONFLICT';
  if (s === 'GAP') return 'GAP';
  if (s === 'NEEDS_REVIEW' || s === 'NEEDS-REVIEW') return 'NEEDS_REVIEW';
  if (s === 'MATCH' || s === 'ALIGNED') return 'MATCH';
  if (s === 'UNSUPPORTED_DECISION') return 'UNSUPPORTED_DECISION';
  if (s === 'SOURCE_UNAVAILABLE') return 'SOURCE_UNAVAILABLE';
  return 'NEEDS_REVIEW';
}

function severityForStatus(canonicalStatus, reasonCode) {
  if (canonicalStatus === 'CONFLICT') return 'high';
  if (canonicalStatus === 'SOURCE_UNAVAILABLE') return 'high';
  if (canonicalStatus === 'NEEDS_REVIEW') {
    return reasonCode === 'CONTRADICTORY_SPECS' ? 'high' : 'medium';
  }
  if (canonicalStatus === 'GAP') return 'medium';
  if (canonicalStatus === 'UNSUPPORTED_DECISION') return 'low';
  return 'info';
}

function buildFinding({
  issueKey = null,
  pageId = null,
  pageTitle = null,
  pageUrl = null,
  specVersion = null,
  topic,
  specValue = null,
  issueValue = null,
  specQuote = null,
  issueQuote = null,
  field = 'description',
  status,
  confidence = 'high',
  reasonCode = null,
  reason = null,
  recommendedAction = null,
  checkedAt = new Date().toISOString(),
}) {
  const canonicalStatus = toCanonicalStatus(status);
  const legacyStatus =
    canonicalStatus === 'CONFLICT'
      ? 'conflict'
      : canonicalStatus === 'NEEDS_REVIEW'
        ? 'needs_review'
        : canonicalStatus.toLowerCase();

  const findingId = hashFinding({
    issueKey,
    pageId,
    topic,
    specValue,
    issueValue,
    specVersion,
    status: canonicalStatus,
  });

  const decisionId = `dec:${stableHash([pageId, normalizeTopic(topic), specValue], 12)}`;

  return {
    // Legacy compatibility fields
    id: findingId,
    topic,
    specValue,
    issueValue,
    specQuote,
    issueQuote,
    status: legacyStatus,
    confidence,
    reason: reason || undefined,
    specVersion,
    detectedAt: checkedAt,

    // DriftGuard X canonical fields
    findingId,
    decisionId,
    issueKey,
    canonicalStatus,
    severity: severityForStatus(canonicalStatus, reasonCode),
    reasonCode: reasonCode || canonicalStatus,
    specEvidence: {
      quote: specQuote,
      pageId: pageId ? String(pageId) : null,
      pageTitle: pageTitle || null,
      pageVersion: specVersion,
      url: pageUrl || null,
    },
    issueEvidence: {
      quote: issueQuote || 'not found',
      field,
    },
    recommendedAction: recommendedAction || 'Review source evidence',
    checkedAt,
  };
}

module.exports = {
  stableHash,
  hashFinding,
  toCanonicalStatus,
  severityForStatus,
  buildFinding,
};
