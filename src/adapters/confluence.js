const api = require('@forge/api');
const { route } = require('@forge/api');
const { extractTextFromAdf, classifyHttpError } = require('./jira');
const { validatePageId, sanitizeSearchTerm } = require('../security/validate-input');
const { getSignificantWords, normalizeTopic } = require('../domain/normalizers');

function sleep(ms) {
  if (!ms || ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function confluenceRequest(path, options = {}, asUser = true, retryOpts = {}) {
  const client = asUser ? api.asUser() : api.asApp();
  const method = String(options.method || 'GET').toUpperCase();
  const maxRetries = method === 'GET' ? (retryOpts.maxRetries ?? 2) : 0;
  const baseDelay = retryOpts.retryDelayMs ?? 150;

  let lastRes = null;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    lastRes = await client.requestConfluence(path, {
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      },
      ...options,
    });
    if (lastRes && (lastRes.status === 429 || lastRes.status >= 500) && attempt < maxRetries) {
      await sleep(baseDelay * (attempt + 1));
      continue;
    }
    return lastRes;
  }
  return lastRes;
}

function decodeStorageHtmlToText(storageVal) {
  return String(storageVal || '')
    .replace(/<\/(?:p|div|li|tr|h[1-6]|blockquote)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s+/g, '\n')
    .trim();
}

async function fetchPage(pageId, asUser = true) {
  const check = validatePageId(pageId);
  if (!check.valid) return { error: check.error, code: 'INVALID_INPUT', sourceUnavailable: true };

  const pid = check.pageId;
  const res = await confluenceRequest(
    route`/wiki/api/v2/pages/${pid}?body-format=atlas_doc_format`,
    { method: 'GET' },
    asUser,
  );
  if (!res || !res.ok) {
    const classified = classifyHttpError(res?.status || 500, `Confluence page ${pid}`);
    return { ...classified, sourceUnavailable: true };
  }

  let data;
  try {
    data = await res.json();
  } catch {
    return { error: `Malformed JSON reading Confluence page ${pid}.`, code: 'MALFORMED_PAYLOAD', sourceUnavailable: true };
  }

  let webUrl = data._links?.base && data._links?.webui
    ? `${data._links.base}${data._links.webui}`
    : (data._links?.webui || null);
  let version = data.version?.number ?? null;
  let title = data.title || '';
  let bodyAtlas = data.body?.atlas_doc_format?.value || null;
  let extractionMode = 'adf';
  let bodyText = '';

  if (bodyAtlas) {
    try {
      const adf = typeof bodyAtlas === 'string' ? JSON.parse(bodyAtlas) : bodyAtlas;
      bodyText = extractTextFromAdf(adf);
    } catch {
      bodyText = String(bodyAtlas);
      extractionMode = 'raw';
    }
  }

  if (!bodyText) {
    const res2 = await confluenceRequest(
      route`/wiki/rest/api/content/${pid}?expand=body.storage,version,_links`,
      { method: 'GET' },
      asUser,
    );
    if (res2 && res2.ok) {
      const d2 = await res2.json().catch(() => null);
      if (d2) {
        title = title || d2.title || '';
        version = version ?? d2.version?.number ?? null;
        if (!webUrl && d2._links) {
          const base = d2._links.base || '';
          const webui = d2._links.webui || '';
          webUrl = base && webui ? `${base}${webui}` : (webui || null);
        }
        bodyText = decodeStorageHtmlToText(d2.body?.storage?.value || '');
        extractionMode = 'storage';
      }
    }
  }

  return {
    data: {
      id: pid,
      title,
      version,
      webUrl,
      bodyText,
      extractionMode,
      status: data.status || 'current',
    },
  };
}

/**
 * Bounded Confluence candidate search: returns at most 3 ranked candidate pages.
 * Never ranks purely by recency; ranks by title/topic overlap and key matches.
 */
async function searchCandidatePages(queryText, options = {}) {
  const cleaned = sanitizeSearchTerm(queryText);
  if (!cleaned) return { data: [] };

  const terms = getSignificantWords(cleaned).slice(0, 5);
  if (terms.length === 0) return { data: [] };

  const asUser = options.asUser !== false;
  const cqlTerms = terms.map((t) => `text ~ "${t}"`).join(' OR ');
  const cql = `type = "page" AND (${cqlTerms})`;
  const res = await confluenceRequest(
    route`/wiki/rest/api/content/search?cql=${cql}&limit=10&expand=version,space,_links`,
    { method: 'GET' },
    asUser,
  );
  if (!res || !res.ok) {
    return classifyHttpError(res?.status || 500, 'Confluence candidate search');
  }

  const data = await res.json().catch(() => null);
  const results = Array.isArray(data?.results) ? data.results : [];
  const scored = results
    .map((item) => {
      const pid = String(item.id || '');
      if (!validatePageId(pid).valid) return null;
      const title = item.title || '';
      const titleNorm = normalizeTopic(title);
      const matchReasons = [];
      let score = 0;

      for (const term of terms) {
        if (titleNorm.includes(term)) {
          score += 3;
          matchReasons.push(`Title matches "${term}"`);
        }
      }
      if (/spec|decision|policy|adr|architecture|requirement/i.test(title)) {
        score += 2;
        matchReasons.push('Title indicates specification/decision page');
      }
      if (matchReasons.length === 0) {
        score += 1;
        matchReasons.push('Page body matched search terms');
      }

      const base = item._links?.base || '';
      const webui = item._links?.webui || '';
      return {
        pageId: pid,
        title,
        spaceKey: item.space?.key || null,
        version: item.version?.number ?? null,
        url: base && webui ? `${base}${webui}` : (webui || null),
        score,
        matchReasons,
      };
    })
    .filter(Boolean)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  return { data: scored };
}

module.exports = {
  confluenceRequest,
  decodeStorageHtmlToText,
  fetchPage,
  searchCandidatePages,
};
