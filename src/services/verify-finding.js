const { evaluateIssueAgainstSpec } = require('./evaluate-issue');
const { normalizeTopic } = require('../domain/normalizers');

/**
 * Verification specialist: challenges a candidate finding against live sources
 * for negation, exception language, stale/archived spec status, or ambiguity.
 */
async function verifyFinding({ issueKey, topic = null }) {
  const evalRes = await evaluateIssueAgainstSpec(issueKey, { asUser: true, postComments: false });
  if (evalRes.error || evalRes.skipped) {
    return {
      ok: false,
      verdict: 'source_unavailable',
      error: evalRes.error || evalRes.reason,
    };
  }

  const targetList = topic
    ? (evalRes.allFindings || []).filter((f) => normalizeTopic(f.topic) === normalizeTopic(topic))
    : evalRes.allFindings || [];

  if (targetList.length === 0) {
    return {
      ok: true,
      issueKey: evalRes.issueKey,
      verdict: 'rejected_false_positive',
      reason: 'No active finding exists for the requested topic on current live Jira and Confluence records.',
    };
  }

  const pageStatus = evalRes.page?.status;
  const results = targetList.map((f) => {
    if (pageStatus && pageStatus !== 'current') {
      return {
        findingId: f.findingId,
        topic: f.topic,
        verdict: 'needs_review',
        reason: `Confluence page status is "${pageStatus}", not current.`,
      };
    }
    if (f.canonicalStatus === 'NEEDS_REVIEW' || f.canonicalStatus === 'UNSUPPORTED_DECISION') {
      return {
        findingId: f.findingId,
        topic: f.topic,
        verdict: 'needs_review',
        reason: f.reason || 'Ambiguous, negated, or exception-guarded requirement.',
      };
    }
    if (f.canonicalStatus === 'CONFLICT') {
      return {
        findingId: f.findingId,
        topic: f.topic,
        verdict: 'confirmed',
        reason: 'Deterministic numeric/policy conflict verified with exact source quotes.',
        specQuote: f.specQuote,
        issueQuote: f.issueQuote,
      };
    }
    if (f.canonicalStatus === 'GAP') {
      return {
        findingId: f.findingId,
        topic: f.topic,
        verdict: 'needs_review',
        reason: 'Decision topic is omitted from the issue (gap, not confirmed violation).',
      };
    }
    return {
      findingId: f.findingId,
      topic: f.topic,
      verdict: 'rejected_false_positive',
      reason: 'Issue currently aligns with the approved spec decision.',
    };
  });

  return {
    ok: true,
    issueKey: evalRes.issueKey,
    pageId: evalRes.pageId,
    specVersion: evalRes.page?.version ?? null,
    verifications: results,
  };
}

module.exports = {
  verifyFinding,
};
