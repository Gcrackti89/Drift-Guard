const { normalizeTopic } = require('../domain/normalizers');
const { evaluateSpecAgainstIssue } = require('../domain/drift-engine');
const { buildIssueText, updateIssueFields, postIssueComment } = require('../adapters/jira');
const { resolveLinkedSpec } = require('./retrieve-context');
const { inspectEditableTarget } = require('./fix-preview');
const { verifyAfterFix } = require('./post-fix-check');
const {
  recordApprovalDecision,
  validateAndConsumeApproval,
  valuesEquivalent,
} = require('../security/approval-guard');
const { appendAuditRecord } = require('../storage/finding-repository');
const { validateIssueKey } = require('../security/validate-input');
const { getActorId, safeLog } = require('../security/permissions');
const { DRIFT_MARKER } = require('./evaluate-issue');
const { stableHash } = require('../domain/finding');

async function approveFix(payload) {
  const approvalId = payload?.approvalId;
  const approve = payload?.approve !== false;
  const actorId = getActorId(payload);
  return recordApprovalDecision({ approvalId, actorId, approve });
}

async function postAuditComment(issueKey, payload, page, pageId, updateMode, approval) {
  const actor = getActorId(payload) || approval?.approvedBy || 'unknown-user';
  const auditLines = [
    `${DRIFT_MARKER} Fix applied (human-approved)`,
    `Topic: ${payload.topic}`,
    `Old value: ${payload.oldValue}`,
    `New value: ${payload.newValue}`,
    `Approved by (accountId): ${actor}`,
    `Approval ID: ${approval.approvalId}`,
    `Spec page: ${page.title || pageId} (id ${pageId}, version ${page.version ?? 'unknown'})`,
    page.webUrl ? `Spec link: ${page.webUrl}` : null,
    payload.specQuote ? `Spec quote: "${payload.specQuote}"` : null,
    payload.issueQuote ? `Issue quote: "${payload.issueQuote}"` : null,
    `Update mode: ${updateMode}`,
  ].filter(Boolean);
  return postIssueComment(issueKey, auditLines.join('\n'), true);
}

async function applyFix(payload) {
  const ik = validateIssueKey(payload?.issueKey);
  const topic = payload?.topic;
  const newValue = payload?.newValue;
  const oldValue = payload?.oldValue;
  const approvalId = payload?.approvalId;

  if (!ik.valid || !topic || !newValue || !oldValue || !approvalId) {
    return {
      ok: false,
      error: 'Missing required fields. Need valid issueKey, topic, newValue, oldValue, and approvalId.',
    };
  }

  // 1. Re-read live Jira issue and Confluence spec before mutating anything.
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
      error: 'No matching active conflict found for this topic. The issue or spec may have changed. Re-run drift check.',
      findings: evaluation.allFindings,
    };
  }

  if (!valuesEquivalent(match.issueValue, oldValue) || !valuesEquivalent(match.specValue, newValue)) {
    return {
      ok: false,
      error: 'The issue/spec values changed since the finding. Aborting to avoid a wrong edit.',
      expected: { oldValue, newValue },
      current: { issueValue: match.issueValue, specValue: match.specValue },
    };
  }

  // 2. Verify unique safe edit target BEFORE consuming approval.
  const targetEdit = inspectEditableTarget(issue, topic, oldValue, newValue);
  if (!targetEdit.canEdit) {
    return { ok: false, error: targetEdit.error };
  }

  // 3. Enforce persisted backend approval boundary (one-time, unexpired, actor & version matched).
  const actorId = getActorId(payload);
  const approvalCheck = await validateAndConsumeApproval({
    approvalId,
    actorId,
    issueKey: ik.issueKey,
    topic,
    oldValue,
    newValue,
    specPageId: pageId,
    specPageVersion: page.version,
  });
  if (!approvalCheck.ok) {
    return { ok: false, error: approvalCheck.error };
  }

  // 4. Perform narrow Jira update.
  const fieldsToUpdate =
    targetEdit.targetField === 'summary'
      ? { summary: targetEdit.updatedSummary }
      : { description: targetEdit.updatedAdf ?? targetEdit.updatedDescription };

  const updateRes = await updateIssueFields(ik.issueKey, fieldsToUpdate);
  if (updateRes.error) {
    return { ok: false, error: updateRes.error };
  }

  // 5. Post audit comment and store compact audit record.
  const commentRes = await postAuditComment(ik.issueKey, payload, page, pageId, targetEdit.updateMode, approvalCheck.approval);
  const verify = await verifyAfterFix(ik.issueKey, topic);

  const auditRecord = {
    auditId: `audit:${stableHash([ik.issueKey, approvalId, Date.now()], 16)}`,
    issueKey: ik.issueKey,
    findingId: match.findingId,
    actorId: actorId || approvalCheck.approval.approvedBy || 'unknown-user',
    action: 'FIX_APPLIED',
    topic,
    oldValue: String(oldValue),
    newValue: String(newValue),
    specPageVersion: page.version ?? null,
    updatedAt: new Date().toISOString(),
    verificationStatus: verify.verified ? 'resolved' : 'needs_review',
  };
  await appendAuditRecord(ik.issueKey, auditRecord);

  safeLog('info', 'fix_applied', {
    issueKey: ik.issueKey,
    findingId: match.findingId,
    updateMode: targetEdit.updateMode,
    verified: verify.verified,
  });

  if (commentRes.error) {
    return {
      ok: false,
      error: `Value updated but failed to post audit comment: ${commentRes.error}`,
      updated: true,
      auditRecord,
    };
  }

  return {
    ok: true,
    issueKey: ik.issueKey,
    topic,
    oldValue,
    newValue,
    updated: true,
    updateMode: targetEdit.updateMode,
    specVersion: page.version ?? null,
    auditCommentPosted: true,
    auditRecord,
    postFixFindings: verify.postFixFindings,
    note: verify.note,
  };
}

module.exports = {
  approveFix,
  applyFix,
};
