const { normalizeTopic } = require('../domain/normalizers');
const { evaluateSpecAgainstIssue } = require('../domain/drift-engine');
const { buildIssueText, replaceValueInAdfByContext } = require('../adapters/jira');
const { resolveLinkedSpec } = require('./retrieve-context');
const { createPendingApproval } = require('../security/approval-guard');
const { validateIssueKey } = require('../security/validate-input');
const { getActorId } = require('../security/permissions');

function locateUniquePlainReplacement(text, oldStr) {
  if (!text || !oldStr) return { count: 0 };
  let count = 0;
  let idx = 0;
  while (true) {
    const pos = text.indexOf(oldStr, idx);
    if (pos === -1) break;
    count++;
    idx = pos + oldStr.length;
  }
  return { count };
}

function inspectEditableTarget(issue, topic, oldValue, newValue) {
  const { summary, descriptionRaw } = buildIssueText(issue);
  const oldStr = String(oldValue);
  const newStr = String(newValue);

  if (descriptionRaw && typeof descriptionRaw === 'object' && descriptionRaw.type === 'doc') {
    const replaced = replaceValueInAdfByContext(descriptionRaw, topic, oldStr, newStr);
    if (replaced.replaced === 1) {
      return {
        canEdit: true,
        targetField: 'description',
        updateMode: `adf:${replaced.mode}`,
        updatedAdf: replaced.adf,
      };
    }
    if (replaced.ambiguous) {
      return {
        canEdit: false,
        error: 'Ambiguous ADF target: multiple matching values found in description. Manual review required.',
      };
    }
  }

  if (typeof descriptionRaw === 'string') {
    const { count } = locateUniquePlainReplacement(descriptionRaw, oldStr);
    if (count === 1) {
      return {
        canEdit: true,
        targetField: 'description',
        updateMode: 'plain-description',
        updatedDescription: descriptionRaw.replace(oldStr, newStr),
      };
    }
    if (count > 1) {
      return { canEdit: false, error: 'Ambiguous target: value appears multiple times in description.' };
    }
  }

  const { count: sumCount } = locateUniquePlainReplacement(summary, oldStr);
  if (sumCount === 1) {
    return {
      canEdit: true,
      targetField: 'summary',
      updateMode: 'summary',
      updatedSummary: summary.replace(oldStr, newStr),
    };
  }
  if (sumCount > 1) {
    return { canEdit: false, error: 'Ambiguous target: value appears multiple times in summary.' };
  }

  return {
    canEdit: false,
    error: 'Could not locate a unique occurrence of the conflicting value in the issue description or summary.',
  };
}

/**
 * Read-only fix preparation: validates live conflict, checks unique target edit,
 * and creates a pending ApprovalRequest record for human confirmation.
 */
async function prepareFix(payload) {
  const ik = validateIssueKey(payload?.issueKey || payload?.context?.jira?.issueKey);
  if (!ik.valid) return { ok: false, error: ik.error };

  const topic = String(payload?.topic || '').trim();
  if (!topic) return { ok: false, error: 'Missing topic for prepare-fix.' };

  const resolved = await resolveLinkedSpec(ik.issueKey, { asUser: true });
  if (resolved.error || resolved.noLinkedSpec || resolved.sourceUnavailable) {
    return { ok: false, error: resolved.error || resolved.reason || 'Linked spec unavailable.' };
  }

  const { issue, page, pageId } = resolved;
  const { fullText } = buildIssueText(issue);
  const evaluation = evaluateSpecAgainstIssue(page.bodyText, fullText, {
    issueKey: ik.issueKey,
    pageId,
    pageTitle: page.title,
    pageUrl: page.webUrl,
    specVersion: page.version,
  });

  const match = evaluation.conflicts.find((f) => normalizeTopic(f.topic) === normalizeTopic(topic));
  if (!match) {
    return {
      ok: false,
      error: `No active high-confidence conflict found for topic "${topic}". Ambiguous or negated findings require manual review.`,
    };
  }
  if (match.confidence !== 'high') {
    return {
      ok: false,
      error: 'Only high-confidence deterministic conflicts are eligible for automated fix preparation.',
    };
  }

  const targetCheck = inspectEditableTarget(issue, match.topic, match.issueValue, match.specValue);
  if (!targetCheck.canEdit) {
    return { ok: false, error: targetCheck.error };
  }

  const actorId = getActorId(payload);
  const approval = await createPendingApproval({
    findingId: match.findingId,
    issueKey: ik.issueKey,
    requestedBy: actorId,
    topic: match.topic,
    targetOldValue: match.issueValue,
    targetNewValue: match.specValue,
    specPageId: pageId,
    specPageVersion: page.version,
    targetField: targetCheck.targetField,
  });

  return {
    ok: true,
    approvalId: approval.approvalId,
    approvalStatus: approval.status,
    expiresAt: approval.expiresAt,
    issueKey: ik.issueKey,
    findingId: match.findingId,
    topic: match.topic,
    oldValue: match.issueValue,
    newValue: match.specValue,
    targetField: targetCheck.targetField,
    updateMode: targetCheck.updateMode,
    specPageId: pageId,
    specTitle: page.title,
    specVersion: page.version,
    specUrl: page.webUrl,
    specQuote: match.specQuote,
    issueQuote: match.issueQuote,
    preview: `Update ${ik.issueKey} (${targetCheck.targetField}) for "${match.topic}": replace "${match.issueValue}" with "${match.specValue}" (based on "${page.title}" v${page.version ?? 'unknown'}).`,
  };
}

module.exports = {
  inspectEditableTarget,
  prepareFix,
};
