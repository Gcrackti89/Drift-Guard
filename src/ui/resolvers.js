const { getSpecificationHealthData } = require('./dashboard-data');
const { prepareFix } = require('../services/fix-preview');
const { approveFix, applyFix } = require('../services/apply-fix');
const { linkSpecToIssue } = require('../services/retrieve-context');
const { getActorId } = require('../security/permissions');

/**
 * UI resolver dispatch layer for DriftGuard X Specification Health panel.
 * Supports direct call testing and Forge Custom UI resolver request shapes.
 */
async function handlePanelRequest(req) {
  const fnKey = req?.call?.functionKey || req?.functionKey;
  const payload = req?.call?.payload || req?.payload || {};
  const issueKey = payload.issueKey || req?.context?.extension?.issue?.key || req?.context?.jira?.issueKey;
  const actorId = getActorId(req) || getActorId(payload);
  const enrichedPayload = { ...payload, issueKey, context: { ...(req?.context || {}), accountId: actorId } };

  if (fnKey === 'getSpecificationHealth') {
    return getSpecificationHealthData(issueKey);
  }
  if (fnKey === 'previewFix') {
    return prepareFix(enrichedPayload);
  }
  if (fnKey === 'approveAndApplyFix') {
    const prep = payload.approvalId
      ? { ok: true, approvalId: payload.approvalId, oldValue: payload.oldValue, newValue: payload.newValue, topic: payload.topic }
      : await prepareFix(enrichedPayload);
    if (!prep.ok) return prep;

    const approval = await approveFix({ approvalId: prep.approvalId, approve: true, context: enrichedPayload.context });
    if (!approval.ok) return approval;

    return applyFix({
      issueKey,
      topic: prep.topic || payload.topic,
      oldValue: prep.oldValue || payload.oldValue,
      newValue: prep.newValue || payload.newValue,
      approvalId: prep.approvalId,
      specQuote: prep.specQuote || payload.specQuote,
      issueQuote: prep.issueQuote || payload.issueQuote,
      context: enrichedPayload.context,
    });
  }
  if (fnKey === 'linkSpec') {
    return linkSpecToIssue({ issueKey, pageId: payload.pageId, actorId });
  }

  return { ok: false, error: `Unknown panel resolver function: ${String(fnKey || '')}` };
}

module.exports = {
  handlePanelRequest,
};
