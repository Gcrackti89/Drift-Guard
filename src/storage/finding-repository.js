const { getStored, setStored } = require('./kvs-repository');

function summaryKey(issueKey) {
  return `dg:issue-summary:${String(issueKey).toUpperCase()}`;
}

function auditHistoryKey(issueKey) {
  return `dg:audit-history:${String(issueKey).toUpperCase()}`;
}

function dedupeKey(issueKey, pageId, finding) {
  const id = finding?.findingId || finding?.id || `${finding?.topic}|${finding?.specValue}|${finding?.issueValue}`;
  return `dg:dedupe:${String(issueKey).toUpperCase()}:${String(pageId)}:${id}`;
}

function toCompactFinding(f) {
  return {
    findingId: f.findingId || f.id,
    topic: f.topic,
    status: f.canonicalStatus || f.status,
    severity: f.severity || 'medium',
    confidence: f.confidence || 'high',
    reasonCode: f.reasonCode || 'CONFLICT',
    specValue: f.specValue || null,
    issueValue: f.issueValue || null,
    specQuote: f.specQuote || null,
    issueQuote: f.issueQuote || null,
    specVersion: f.specVersion ?? null,
    recommendedAction: f.recommendedAction || null,
    checkedAt: f.checkedAt || f.detectedAt || null,
  };
}

function toCompactGap(g) {
  return {
    findingId: g.id || g.findingId,
    topic: g.topic,
    status: 'gap',
    severity: 'medium',
    confidence: 'high',
    reasonCode: 'MISSING_DECISION_COVERAGE',
    specValue: g.specValue || null,
    issueValue: null,
    specQuote: g.specQuote || 'not found',
    issueQuote: 'not found',
    specVersion: g.specVersion ?? null,
    recommendedAction: g.recommendedAction || 'Confirm whether this spec decision applies to the issue and document it explicitly.',
    checkedAt: g.detectedAt || null,
  };
}

async function saveIssueEvaluationSummary(issueKey, evaluation) {
  const record = {
    issueKey: String(issueKey).toUpperCase(),
    overallStatus: evaluation.overallStatus,
    pageId: evaluation.page?.id || evaluation.pageId || null,
    pageTitle: evaluation.page?.title || null,
    pageVersion: evaluation.page?.version ?? null,
    pageUrl: evaluation.page?.webUrl || null,
    findings: (evaluation.allFindings || []).slice(0, 25).map(toCompactFinding),
    gaps: (evaluation.gaps || []).map(toCompactGap),
    lastCheckedAt: evaluation.checkedAt || new Date().toISOString(),
    lastRunStatus: evaluation.error ? 'failed' : 'ok',
    lastError: evaluation.error || null,
  };
  await setStored(summaryKey(issueKey), record);
  return record;
}

async function getIssueEvaluationSummary(issueKey) {
  return getStored(summaryKey(issueKey));
}

async function appendAuditRecord(issueKey, auditRecord) {
  const existing = (await getStored(auditHistoryKey(issueKey))) || [];
  const list = Array.isArray(existing) ? existing : [];
  const next = [auditRecord, ...list].slice(0, 15);
  await setStored(auditHistoryKey(issueKey), next);
  return next;
}

async function getAuditHistory(issueKey) {
  const existing = await getStored(auditHistoryKey(issueKey));
  return Array.isArray(existing) ? existing : [];
}

async function isCommentPosted(issueKey, pageId, finding) {
  return Boolean(await getStored(dedupeKey(issueKey, pageId, finding)));
}

async function markCommentPosted(issueKey, pageId, finding, meta = {}) {
  return setStored(dedupeKey(issueKey, pageId, finding), {
    at: new Date().toISOString(),
    ...meta,
  });
}

module.exports = {
  saveIssueEvaluationSummary,
  getIssueEvaluationSummary,
  appendAuditRecord,
  getAuditHistory,
  isCommentPosted,
  markCommentPosted,
};
