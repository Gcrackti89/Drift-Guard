const SPEC_LABEL_PREFIX = 'spec-';
const ISSUE_KEY_RE = /^[A-Z][A-Z0-9_]{0,19}-\d{1,10}$/i;
const PAGE_ID_RE = /^\d{1,20}$/;

function validateIssueKey(issueKey) {
  const raw = String(issueKey || '').trim();
  if (!raw || !ISSUE_KEY_RE.test(raw)) {
    return { valid: false, error: 'Invalid Jira issue key format. Expected format like PAY-123.' };
  }
  return { valid: true, issueKey: raw.toUpperCase() };
}

function validatePageId(pageId) {
  const raw = String(pageId || '').trim();
  if (!raw || !PAGE_ID_RE.test(raw)) {
    return { valid: false, error: 'Invalid Confluence page ID. Page IDs must be numeric.' };
  }
  return { valid: true, pageId: raw };
}

function getLabelPageId(labels = []) {
  if (!Array.isArray(labels)) return null;
  for (const label of labels) {
    if (typeof label === 'string' && label.toLowerCase().startsWith(SPEC_LABEL_PREFIX)) {
      const candidate = label.slice(SPEC_LABEL_PREFIX.length).trim();
      const check = validatePageId(candidate);
      if (check.valid) return check.pageId;
    }
  }
  return null;
}

function escapeJqlString(value) {
  return String(value || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function buildSafeLabelJql(pageId) {
  const check = validatePageId(pageId);
  if (!check.valid) {
    return { valid: false, error: check.error };
  }
  const safeLabel = `${SPEC_LABEL_PREFIX}${check.pageId}`;
  return {
    valid: true,
    label: safeLabel,
    jql: `labels = "${escapeJqlString(safeLabel)}" ORDER BY updated DESC`,
  };
}

function sanitizeSearchTerm(term) {
  const cleaned = String(term || '')
    .replace(/["'\\;~*?[\]{}()<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return cleaned;
}

module.exports = {
  SPEC_LABEL_PREFIX,
  validateIssueKey,
  validatePageId,
  getLabelPageId,
  escapeJqlString,
  buildSafeLabelJql,
  sanitizeSearchTerm,
};
