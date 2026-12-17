const { fetchIssue } = require('../adapters/jira');
const { getBitbucketStatus } = require('../adapters/bitbucket');
const { evaluateIssueAgainstSpec } = require('./evaluate-issue');
const { validateIssueKey } = require('../security/validate-input');

/**
 * Rule-based Impact specialist: summarizes observed Jira dependencies and severity rationale
 * without fabricating unverified architecture dependencies or code analysis.
 */
async function analyzeImpact({ issueKey }) {
  const ik = validateIssueKey(issueKey);
  if (!ik.valid) return { ok: false, error: ik.error };

  const [issueRes, evalRes] = await Promise.all([
    fetchIssue(ik.issueKey, true),
    evaluateIssueAgainstSpec(ik.issueKey, { asUser: true, postComments: false }),
  ]);

  if (issueRes.error) return { ok: false, error: issueRes.error };

  const issue = issueRes.data;
  const issueLinks = Array.isArray(issue?.fields?.issuelinks) ? issue.fields.issuelinks : [];
  const linkedIssueKeys = issueLinks
    .map((l) => l.outwardIssue?.key || l.inwardIssue?.key)
    .filter(Boolean);

  const conflicts = evalRes.conflicts || [];
  const gaps = evalRes.gaps || [];
  const bbStatus = getBitbucketStatus();

  let releaseRecommendation = 'Aligned with checked Confluence spec decisions.';
  if (evalRes.overallStatus === 'CONFLICT') {
    releaseRecommendation = 'Hold release or remediate confirmed specification conflict before shipping.';
  } else if (evalRes.overallStatus === 'NEEDS_REVIEW') {
    releaseRecommendation = 'Human review required to resolve ambiguous or negated spec requirement.';
  } else if (evalRes.overallStatus === 'GAP') {
    releaseRecommendation = 'Verify whether unmentioned spec decisions apply to this ticket.';
  } else if (evalRes.overallStatus === 'NO_LINKED_SPEC' || evalRes.overallStatus === 'SOURCE_UNAVAILABLE') {
    releaseRecommendation = 'Link or restore access to the authoritative Confluence spec page.';
  }

  return {
    ok: true,
    issueKey: ik.issueKey,
    projectKey: issue?.fields?.project?.key || null,
    overallStatus: evalRes.overallStatus || 'UNKNOWN',
    conflictCount: conflicts.length,
    gapCount: gaps.length,
    observedLinkedIssues: linkedIssueKeys,
    labels: issue?.fields?.labels || [],
    bitbucketCodeContext: bbStatus,
    releaseRecommendation,
    note: 'Impact assessment is derived strictly from observed Jira links and spec findings; code/PR context is not connected.',
  };
}

module.exports = {
  analyzeImpact,
};
