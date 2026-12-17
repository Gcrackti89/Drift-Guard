const { verifyFinding } = require('../services/verify-finding');
const { validateIssueKey } = require('../security/validate-input');

async function runVerificationWorkflow(payload) {
  const ik = validateIssueKey(payload?.issueKey || payload?.context?.jira?.issueKey);
  if (!ik.valid) return { ok: false, error: ik.error };
  return verifyFinding({ issueKey: ik.issueKey, topic: payload?.topic || null });
}

module.exports = {
  runVerificationWorkflow,
};
