const {
  detectDrift,
  evaluateSpecAgainstIssue,
  parseDecisions,
} = require('./drift');
const {
  fetchIssue,
  findIssuesByLabel,
  extractTextFromAdf,
  replaceValueInAdfByContext,
  buildIssueText,
} = require('./adapters/jira');
const { resolveLinkedSpec } = require('./services/retrieve-context');
const {
  DRIFT_MARKER,
  formatFindingComment,
  evaluateIssueAgainstSpec,
} = require('./services/evaluate-issue');
const { prepareFix } = require('./services/fix-preview');
const { approveFix, applyFix } = require('./services/apply-fix');
const {
  runRetrievalWorkflow,
  runLinkSpecWorkflow,
} = require('./agents/retrieval-workflow');
const { runVerificationWorkflow } = require('./agents/verification-workflow');
const { runImpactWorkflow } = require('./agents/impact-workflow');
const { runOrchestratorEvaluation } = require('./agents/orchestrator-workflow');
const { handlePanelRequest } = require('./ui/resolvers');
const {
  SPEC_LABEL_PREFIX,
  validateIssueKey,
  validatePageId,
  getLabelPageId,
} = require('./security/validate-input');
const { safeLog } = require('./security/permissions');

function err(message, extra = {}) {
  return { ok: false, error: message, ...extra };
}

function ok(data = {}) {
  return { ok: true, ...data };
}

function isAppAuthoredChange(event) {
  const body = JSON.stringify(event || {}).toLowerCase();
  if (body.includes('[driftguard]')) return true;
  const actor = event?.atlassianId || event?.actor?.accountId || event?.user?.accountId || '';
  if (typeof actor === 'string' && actor.toLowerCase().includes('forge')) return true;
  return false;
}

// ---------- Actions (Rovo) ----------

async function hello() {
  return ok({ message: 'Hello from DriftGuard X. Specification alignment orchestrator ready.' });
}

async function getIssue(payload) {
  const rawKey = payload?.issueKey || payload?.context?.jira?.issueKey;
  const ik = validateIssueKey(rawKey);
  if (!ik.valid) return err(ik.error);

  const { data, error } = await fetchIssue(ik.issueKey, true);
  if (error) return err(error);

  const { summary, descText } = buildIssueText(data);
  const labels = data.fields?.labels || [];
  return ok({
    issueKey: data.key || ik.issueKey,
    summary,
    description: descText,
    labels,
    specLabel: labels.find((l) => typeof l === 'string' && l.toLowerCase().startsWith(SPEC_LABEL_PREFIX)) || null,
  });
}

async function getSpec(payload) {
  const rawKey = payload?.issueKey || payload?.context?.jira?.issueKey;
  const ik = validateIssueKey(rawKey);
  if (!ik.valid) return err(ik.error);

  const resolved = await resolveLinkedSpec(ik.issueKey, { asUser: true });
  if (resolved.noLinkedSpec) return err(resolved.reason, { labels: resolved.issue?.fields?.labels || [] });
  if (resolved.ambiguous) return err(resolved.error, { candidates: resolved.candidates });
  if (resolved.error) return err(resolved.error, { sourceUnavailable: Boolean(resolved.sourceUnavailable) });

  return ok({
    issueKey: ik.issueKey,
    pageId: resolved.page.id,
    title: resolved.page.title,
    version: resolved.page.version,
    url: resolved.page.webUrl,
    bodyText: resolved.page.bodyText,
  });
}

async function getConstraints(payload) {
  const specRes = await getSpec(payload);
  if (!specRes.ok) return specRes;

  const decisions = parseDecisions(specRes.bodyText);
  return ok({
    issueKey: specRes.issueKey,
    pageId: specRes.pageId,
    specTitle: specRes.title,
    specVersion: specRes.version,
    specUrl: specRes.url,
    decisions: decisions.map((d) => ({
      topic: d.topic,
      operator: d.operator,
      value: d.value,
      unit: d.unit,
      rawValue: d.rawValue,
      quote: d.quote,
    })),
    note: decisions.length === 0 ? 'No structured Decision/Requirement/Constraint/Policy lines found.' : undefined,
  });
}

async function searchSpecCandidates(payload) {
  return runRetrievalWorkflow(payload);
}

async function linkSpec(payload) {
  return runLinkSpecWorkflow(payload);
}

async function evaluateIssue(payload) {
  return runOrchestratorEvaluation(payload);
}

async function verifyFinding(payload) {
  return runVerificationWorkflow(payload);
}

async function impactAnalysis(payload) {
  return runImpactWorkflow(payload);
}

async function panelResolver(req) {
  return handlePanelRequest(req);
}

// ---------- Triggers ----------

async function onIssueEvent(event, context) {
  try {
    const eventType = event?.eventType || '';
    if (String(eventType).includes('comment')) {
      const commentBody = JSON.stringify(event?.comment || event?.body || '').toLowerCase();
      if (commentBody.includes('[driftguard]')) return;
    }
    if (isAppAuthoredChange(event)) return;

    const rawIssueKey = event?.issue?.key || event?.issue?.id || context?.extension?.issue?.key;
    const ik = validateIssueKey(rawIssueKey);
    if (!ik.valid) return;

    const payloadStr = JSON.stringify(event || '');
    if (payloadStr.includes(DRIFT_MARKER)) return;

    await evaluateIssueAgainstSpec(ik.issueKey, { asUser: false, postComments: true, force: false });
  } catch (e) {
    safeLog('error', 'onIssueEvent_error', { message: e?.message || 'Unknown error' });
  }
}

async function onPageEvent(event) {
  try {
    if (isAppAuthoredChange(event)) return;
    const rawPageId = event?.content?.id || event?.page?.id || event?.confluence?.content?.id;
    const pid = validatePageId(rawPageId);
    if (!pid.valid) return;

    const found = await findIssuesByLabel(pid.pageId, false, { maxIssues: 100 });
    if (found.error) {
      safeLog('error', 'onPageEvent_search_error', { pageId: pid.pageId, error: found.error });
      return;
    }

    const issues = found.data || [];
    if (found.hasMore) {
      safeLog('warn', 'onPageEvent_bounded_batch', { pageId: pid.pageId, processed: issues.length });
    }

    for (const issue of issues) {
      const ik = validateIssueKey(issue?.key);
      if (!ik.valid) continue;
      await evaluateIssueAgainstSpec(ik.issueKey, { asUser: false, postComments: true, force: false });
    }
  } catch (e) {
    safeLog('error', 'onPageEvent_error', { message: e?.message || 'Unknown error' });
  }
}

module.exports = {
  hello,
  getIssue,
  getSpec,
  getConstraints,
  searchSpecCandidates,
  linkSpec,
  evaluateIssue,
  verifyFinding,
  impactAnalysis,
  prepareFix,
  approveFix,
  applyFix,
  panelResolver,
  onIssueEvent,
  onPageEvent,
  // exported for tests / debugging
  _internal: {
    detectDrift,
    evaluateSpecAgainstIssue,
    parseDecisions,
    extractTextFromAdf,
    replaceValueInAdfByContext,
    getLabelPageId,
    formatFindingComment,
    validateIssueKey,
    validatePageId,
  },
};
