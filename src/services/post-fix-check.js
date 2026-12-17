const { normalizeTopic } = require('../domain/normalizers');
const { evaluateIssueAgainstSpec } = require('./evaluate-issue');

async function verifyAfterFix(issueKey, topic) {
  const verifyRes = await evaluateIssueAgainstSpec(issueKey, {
    asUser: true,
    postComments: false,
    force: true,
  });

  if (verifyRes.error) {
    return {
      verified: false,
      postFixFindings: [],
      note: `Post-fix check failed: ${verifyRes.error}`,
    };
  }

  const topicNorm = normalizeTopic(topic);
  const postFixFindings = (verifyRes.findings || []).filter(
    (f) => normalizeTopic(f.topic) === topicNorm,
  );
  const stillConflicting = postFixFindings.some(
    (f) => f.status === 'conflict' || f.status === 'needs_review' || f.canonicalStatus === 'CONFLICT' || f.canonicalStatus === 'NEEDS_REVIEW',
  );

  return {
    verified: !stillConflicting,
    postFixFindings,
    note: stillConflicting
      ? 'Conflict still detected after fix. Manual review needed.'
      : 'No remaining conflict detected for this topic.',
  };
}

module.exports = {
  verifyAfterFix,
};
