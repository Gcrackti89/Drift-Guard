const { fetchIssue } = require('../adapters/jira');
const { fetchPage, searchCandidatePages } = require('../adapters/confluence');
const { getSpecLink, saveSpecLink } = require('../storage/link-repository');
const { validateIssueKey, validatePageId, getLabelPageId } = require('../security/validate-input');

async function resolveLinkedSpec(issueKey, options = {}) {
  const ik = validateIssueKey(issueKey);
  if (!ik.valid) return { error: ik.error, code: 'INVALID_INPUT' };

  const asUser = options.asUser !== false;
  let issue = options.issue || null;
  if (!issue) {
    const issueRes = await fetchIssue(ik.issueKey, asUser);
    if (issueRes.error) return { error: issueRes.error, code: issueRes.code };
    issue = issueRes.data;
  }

  const labels = issue?.fields?.labels || [];
  const labelPageId = getLabelPageId(labels);
  const storedLink = await getSpecLink(ik.issueKey);
  const storedPageId = storedLink?.pageId || null;

  if (labelPageId && storedPageId && labelPageId !== storedPageId) {
    return {
      issue,
      ambiguous: true,
      candidates: [
        { pageId: labelPageId, source: 'jira-label', reason: `Issue label spec-${labelPageId}` },
        { pageId: storedPageId, source: 'kvs-link', reason: `Saved link (${storedLink.pageTitle || storedPageId})` },
      ],
      error: `Conflicting spec links found on ${ik.issueKey}: label spec-${labelPageId} vs saved link ${storedPageId}.`,
    };
  }

  const pageId = labelPageId || storedPageId;
  if (!pageId) {
    let candidates = [];
    if (options.includeCandidates) {
      const summary = issue?.fields?.summary || '';
      const candRes = await searchCandidatePages(summary, { asUser });
      if (!candRes.error) candidates = candRes.data || [];
    }
    return {
      issue,
      noLinkedSpec: true,
      candidates,
      reason: `No valid spec-<pageId> label or saved spec link on ${ik.issueKey}.`,
    };
  }

  const pageRes = await fetchPage(pageId, asUser);
  if (pageRes.error) {
    return {
      issue,
      pageId,
      sourceUnavailable: true,
      error: pageRes.error,
      code: pageRes.code,
    };
  }

  return {
    issue,
    pageId,
    linkSource: labelPageId ? 'jira-label' : 'kvs-link',
    page: pageRes.data,
  };
}

async function linkSpecToIssue({ issueKey, pageId, actorId = null }) {
  const ik = validateIssueKey(issueKey);
  if (!ik.valid) return { ok: false, error: ik.error };
  const pid = validatePageId(pageId);
  if (!pid.valid) return { ok: false, error: pid.error };

  const pageRes = await fetchPage(pid.pageId, true);
  if (pageRes.error) {
    return { ok: false, error: pageRes.error, sourceUnavailable: true };
  }

  const saved = await saveSpecLink(ik.issueKey, {
    pageId: pid.pageId,
    pageTitle: pageRes.data.title,
    linkedBy: actorId,
  });
  if (saved.error) return { ok: false, error: saved.error };

  return {
    ok: true,
    issueKey: ik.issueKey,
    pageId: pid.pageId,
    pageTitle: pageRes.data.title,
    pageVersion: pageRes.data.version,
    url: pageRes.data.webUrl,
  };
}

module.exports = {
  resolveLinkedSpec,
  linkSpecToIssue,
};
