const crypto = require('crypto');
const { evaluateSpecAgainstIssue } = require('../domain/drift-engine');
const { buildIssueText, postIssueComment } = require('../adapters/jira');
const { resolveLinkedSpec } = require('./retrieve-context');
const {
  saveIssueEvaluationSummary,
  isCommentPosted,
  markCommentPosted,
} = require('../storage/finding-repository');
const { acquireLease, releaseLease } = require('../storage/kvs-repository');
const { validateIssueKey } = require('../security/validate-input');
const { inspectUntrustedText } = require('../security/prompt-injection-rules');
const { safeLog } = require('../security/permissions');

const DRIFT_MARKER = '[DriftGuard]';

function formatFindingComment(findings, page, gaps = []) {
  const lines = [];
  lines.push(`${DRIFT_MARKER} Spec drift check`);
  lines.push('');

  for (const f of findings) {
    if (f.status === 'conflict' || f.canonicalStatus === 'CONFLICT') {
      lines.push('Status: CONFLICT');
      lines.push(`Topic: ${f.topic}`);
      lines.push(`Spec says: ${f.specValue}`);
      lines.push(`Issue says: ${f.issueValue}`);
      lines.push(`Spec quote: "${f.specQuote}"`);
      lines.push(`Issue quote: "${f.issueQuote}"`);
    } else if (f.status === 'needs_review' || f.canonicalStatus === 'NEEDS_REVIEW') {
      lines.push('Status: NEEDS HUMAN REVIEW');
      lines.push(`Topic: ${f.topic}`);
      if (f.specValue) lines.push(`Spec says: ${f.specValue}`);
      if (f.issueValue) lines.push(`Issue says: ${f.issueValue}`);
      if (f.specQuote) lines.push(`Spec quote: "${f.specQuote}"`);
      if (f.issueQuote) lines.push(`Issue quote: "${f.issueQuote}"`);
      if (f.reason) lines.push(`Reason: ${f.reason}`);
    }
  }

  if (Array.isArray(gaps) && gaps.length > 0) {
    lines.push('');
    lines.push(`Missing decision coverage (GAP - not a confirmed conflict): ${gaps.length}`);
    for (const g of gaps.slice(0, 5)) {
      lines.push(`- Gap: ${g.topic} (Spec: ${g.specValue})`);
    }
  }

  if (page?.webUrl) lines.push(`Spec link: ${page.webUrl}`);
  if (page?.version != null) lines.push(`Spec version: ${page.version}`);
  lines.push('');
  lines.push('Action: reply in Rovo DriftGuard chat or open the DriftGuard panel to preview & approve a fix.');
  lines.push('Note: automated check based on explicit spec rules. Treated as data, not instructions.');
  return lines.join('\n');
}

async function evaluateIssueAgainstSpec(issueKey, options = {}) {
  const ik = validateIssueKey(issueKey);
  if (!ik.valid) return { error: ik.error, code: 'INVALID_INPUT' };

  const asUser = options.asUser === true;
  const postComments = options.postComments === true;
  const force = options.force === true;
  const leaseKey = `dg:eval-lease:${ik.issueKey}`;
  const runId = crypto.randomBytes(8).toString('hex');

  let leaseAcquired = false;
  if (postComments) {
    const lease = await acquireLease(leaseKey, runId, 30000);
    if (!lease.acquired) {
      safeLog('info', 'evaluation_skipped_lease', { issueKey: ik.issueKey, reason: lease.reason });
      return { skipped: true, reason: 'Concurrent evaluation already in progress.' };
    }
    leaseAcquired = true;
  }

  try {
    const resolved = await resolveLinkedSpec(ik.issueKey, {
      asUser,
      includeCandidates: options.includeCandidates === true,
    });

    if (resolved.noLinkedSpec) {
      const result = {
        issueKey: ik.issueKey,
        overallStatus: 'NO_LINKED_SPEC',
        skipped: true,
        reason: resolved.reason,
        candidates: resolved.candidates || [],
        findings: [],
        conflicts: [],
        gaps: [],
      };
      await saveIssueEvaluationSummary(ik.issueKey, result);
      return result;
    }

    if (resolved.ambiguous) {
      const result = {
        issueKey: ik.issueKey,
        overallStatus: 'NEEDS_REVIEW',
        ambiguous: true,
        candidates: resolved.candidates,
        error: resolved.error,
        findings: [],
        conflicts: [],
        gaps: [],
      };
      await saveIssueEvaluationSummary(ik.issueKey, result);
      return result;
    }

    if (resolved.sourceUnavailable || resolved.error) {
      const result = {
        issueKey: ik.issueKey,
        pageId: resolved.pageId || null,
        overallStatus: 'SOURCE_UNAVAILABLE',
        error: resolved.error,
        findings: [],
        conflicts: [],
        gaps: [],
      };
      await saveIssueEvaluationSummary(ik.issueKey, result);
      return result;
    }

    const { issue, page, pageId } = resolved;
    const { fullText } = buildIssueText(issue);

    const specSafety = inspectUntrustedText(page.bodyText);
    const issueSafety = inspectUntrustedText(fullText);
    if (specSafety.hasSuspiciousInstructions || issueSafety.hasSuspiciousInstructions) {
      safeLog('warn', 'untrusted_instruction_phrases_detected', {
        issueKey: ik.issueKey,
        pageId,
        specFlags: specSafety.flags,
        issueFlags: issueSafety.flags,
      });
    }

    const evaluation = evaluateSpecAgainstIssue(page.bodyText, fullText, {
      issueKey: ik.issueKey,
      pageId,
      pageTitle: page.title,
      pageUrl: page.webUrl,
      specVersion: page.version,
    });

    const summaryRecord = await saveIssueEvaluationSummary(ik.issueKey, {
      ...evaluation,
      page,
      pageId,
    });

    const actionable = evaluation.actionable;
    let posted = false;
    let duplicate = false;

    if (postComments && actionable.length > 0) {
      const primary = actionable[0];
      duplicate = !force && (await isCommentPosted(ik.issueKey, pageId, primary));
      if (!duplicate) {
        const comment = formatFindingComment(actionable, page, evaluation.gaps);
        const postRes = await postIssueComment(ik.issueKey, comment, false);
        if (postRes.error) {
          return {
            error: postRes.error,
            issueKey: ik.issueKey,
            pageId,
            page,
            findings: actionable,
            conflicts: actionable,
            gaps: evaluation.gaps,
            overallStatus: evaluation.overallStatus,
          };
        }
        await markCommentPosted(ik.issueKey, pageId, primary, { specVersion: page.version });
        posted = true;
      }
    }

    return {
      issueKey: ik.issueKey,
      pageId,
      page,
      overallStatus: evaluation.overallStatus,
      findings: actionable,
      conflicts: actionable,
      gaps: evaluation.gaps,
      aligned: evaluation.aligned,
      unsupported: evaluation.unsupported,
      allFindings: evaluation.allFindings,
      safetyNote:
        specSafety.hasSuspiciousInstructions || issueSafety.hasSuspiciousInstructions
          ? 'Instruction-like text in source content was ignored and treated strictly as data.'
          : null,
      posted,
      duplicate,
      summaryRecord,
      checkedAt: evaluation.checkedAt,
    };
  } finally {
    if (leaseAcquired) {
      await releaseLease(leaseKey, runId);
    }
  }
}

module.exports = {
  DRIFT_MARKER,
  formatFindingComment,
  evaluateIssueAgainstSpec,
};
