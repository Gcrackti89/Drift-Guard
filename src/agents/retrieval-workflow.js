const { searchCandidatePages } = require('../adapters/confluence');
const { resolveLinkedSpec, linkSpecToIssue } = require('../services/retrieve-context');
const { validateIssueKey, sanitizeSearchTerm } = require('../security/validate-input');
const { getActorId } = require('../security/permissions');

async function runRetrievalWorkflow(payload) {
  const issueKey = payload?.issueKey || payload?.context?.jira?.issueKey;
  if (!issueKey) {
    const query = sanitizeSearchTerm(payload?.query || '');
    if (!query) return { ok: false, error: 'Provide an issueKey (e.g. PAY-123) or search query.' };
    const res = await searchCandidatePages(query, { asUser: true });
    if (res.error) return { ok: false, error: res.error };
    return { ok: true, candidates: res.data || [] };
  }

  const ik = validateIssueKey(issueKey);
  if (!ik.valid) return { ok: false, error: ik.error };

  const resolved = await resolveLinkedSpec(ik.issueKey, { asUser: true, includeCandidates: true });
  if (resolved.error && !resolved.ambiguous && !resolved.sourceUnavailable) {
    return { ok: false, error: resolved.error };
  }

  if (resolved.noLinkedSpec) {
    return {
      ok: true,
      issueKey: ik.issueKey,
      linked: false,
      candidates: resolved.candidates || [],
      note: 'No spec linked yet. Review candidates or pass a pageId to link-spec.',
    };
  }

  if (resolved.ambiguous) {
    return {
      ok: true,
      issueKey: ik.issueKey,
      linked: false,
      ambiguous: true,
      candidates: resolved.candidates,
      note: resolved.error,
    };
  }

  if (resolved.sourceUnavailable) {
    return {
      ok: false,
      issueKey: ik.issueKey,
      pageId: resolved.pageId,
      sourceUnavailable: true,
      error: resolved.error,
    };
  }

  return {
    ok: true,
    issueKey: ik.issueKey,
    linked: true,
    linkSource: resolved.linkSource,
    pageId: resolved.page.id,
    title: resolved.page.title,
    version: resolved.page.version,
    url: resolved.page.webUrl,
  };
}

async function runLinkSpecWorkflow(payload) {
  const issueKey = payload?.issueKey || payload?.context?.jira?.issueKey;
  const pageId = payload?.pageId;
  return linkSpecToIssue({ issueKey, pageId, actorId: getActorId(payload) });
}

module.exports = {
  runRetrievalWorkflow,
  runLinkSpecWorkflow,
};
