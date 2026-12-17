const { evaluateIssueAgainstSpec } = require('../services/evaluate-issue');
const { verifyFinding } = require('../services/verify-finding');
const { analyzeImpact } = require('../services/impact-analysis');
const { validateIssueKey } = require('../security/validate-input');

async function runOrchestratorEvaluation(payload) {
  const ik = validateIssueKey(payload?.issueKey || payload?.context?.jira?.issueKey);
  if (!ik.valid) return { ok: false, error: ik.error };

  const evalRes = await evaluateIssueAgainstSpec(ik.issueKey, {
    asUser: true,
    postComments: false,
    includeCandidates: true,
  });

  if (evalRes.error && evalRes.overallStatus !== 'SOURCE_UNAVAILABLE') {
    return { ok: false, error: evalRes.error };
  }

  return {
    ok: true,
    issueKey: ik.issueKey,
    overallStatus: evalRes.overallStatus,
    page: evalRes.page
      ? {
          id: evalRes.page.id,
          title: evalRes.page.title,
          version: evalRes.page.version,
          url: evalRes.page.webUrl,
        }
      : null,
    conflicts: evalRes.conflicts || [],
    needsReview: (evalRes.findings || []).filter((f) => f.canonicalStatus === 'NEEDS_REVIEW'),
    gaps: evalRes.gaps || [],
    alignedCount: (evalRes.aligned || []).length,
    unsupported: evalRes.unsupported || [],
    candidates: evalRes.candidates || [],
    safetyNote: evalRes.safetyNote || null,
    checkedAt: evalRes.checkedAt || new Date().toISOString(),
  };
}

module.exports = {
  runOrchestratorEvaluation,
  verifyFinding,
  analyzeImpact,
};
