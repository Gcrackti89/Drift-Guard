const { analyzeImpact } = require('../services/impact-analysis');
const { validateIssueKey } = require('../security/validate-input');

async function runImpactWorkflow(payload) {
  const ik = validateIssueKey(payload?.issueKey || payload?.context?.jira?.issueKey);
  if (!ik.valid) return { ok: false, error: ik.error };
  return analyzeImpact({ issueKey: ik.issueKey });
}

module.exports = {
  runImpactWorkflow,
};
