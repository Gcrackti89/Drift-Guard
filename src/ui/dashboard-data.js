const { evaluateIssueAgainstSpec } = require('../services/evaluate-issue');
const { getAuditHistory, getIssueEvaluationSummary } = require('../storage/finding-repository');
const { validateIssueKey } = require('../security/validate-input');

async function getSpecificationHealthData(issueKey, options = {}) {
  const ik = validateIssueKey(issueKey);
  if (!ik.valid) return { ok: false, error: ik.error };

  const [evalRes, auditHistory, lastSummary] = await Promise.all([
    evaluateIssueAgainstSpec(ik.issueKey, {
      asUser: true,
      postComments: false,
      includeCandidates: options.includeCandidates !== false,
    }),
    getAuditHistory(ik.issueKey),
    getIssueEvaluationSummary(ik.issueKey),
  ]);

  let statusLabel = 'Aligned';
  if (evalRes.overallStatus === 'CONFLICT') statusLabel = 'Drift detected';
  else if (evalRes.overallStatus === 'GAP') statusLabel = 'Missing decision coverage';
  else if (evalRes.overallStatus === 'NEEDS_REVIEW' || evalRes.overallStatus === 'UNSUPPORTED_DECISION') {
    statusLabel = 'Needs review';
  } else if (evalRes.overallStatus === 'NO_LINKED_SPEC') {
    statusLabel = 'No linked spec';
  } else if (evalRes.overallStatus === 'SOURCE_UNAVAILABLE' || evalRes.error) {
    statusLabel = 'Check failed';
  }

  let recommendedNextAction = 'No action needed';
  if (statusLabel === 'Drift detected') recommendedNextAction = 'Prepare a fix';
  else if (statusLabel === 'No linked spec') recommendedNextAction = 'Link a spec';
  else if (statusLabel === 'Needs review' || statusLabel === 'Missing decision coverage' || statusLabel === 'Check failed') {
    recommendedNextAction = 'Review source';
  }

  return {
    ok: !evalRes.error || evalRes.overallStatus === 'SOURCE_UNAVAILABLE',
    issueKey: ik.issueKey,
    overallStatus: evalRes.overallStatus || 'UNKNOWN',
    statusLabel,
    recommendedNextAction,
    linkedSpec: evalRes.page
      ? {
          pageId: evalRes.page.id,
          title: evalRes.page.title,
          version: evalRes.page.version,
          url: evalRes.page.webUrl,
        }
      : null,
    candidates: evalRes.candidates || [],
    findings: evalRes.allFindings || [],
    auditHistory,
    lastCheckedAt: evalRes.checkedAt || lastSummary?.lastCheckedAt || new Date().toISOString(),
    error: evalRes.error || null,
  };
}

module.exports = {
  getSpecificationHealthData,
};
