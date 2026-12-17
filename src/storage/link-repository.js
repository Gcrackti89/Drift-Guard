const { getStored, setStored } = require('./kvs-repository');
const { validateIssueKey, validatePageId } = require('../security/validate-input');

function linkKey(issueKey) {
  return `dg:spec-link:${String(issueKey).toUpperCase()}`;
}

async function saveSpecLink(issueKey, { pageId, pageTitle = null, linkedBy = null }) {
  const ik = validateIssueKey(issueKey);
  if (!ik.valid) return { error: ik.error };
  const pid = validatePageId(pageId);
  if (!pid.valid) return { error: pid.error };

  const record = {
    issueKey: ik.issueKey,
    pageId: pid.pageId,
    pageTitle: pageTitle || null,
    linkedBy: linkedBy || null,
    linkedAt: new Date().toISOString(),
  };
  await setStored(linkKey(ik.issueKey), record);
  return { data: record };
}

async function getSpecLink(issueKey) {
  const ik = validateIssueKey(issueKey);
  if (!ik.valid) return null;
  const rec = await getStored(linkKey(ik.issueKey));
  if (!rec || typeof rec !== 'object') return null;
  const pid = validatePageId(rec.pageId);
  return pid.valid ? rec : null;
}

module.exports = {
  saveSpecLink,
  getSpecLink,
};
