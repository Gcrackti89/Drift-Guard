const api = require('@forge/api');
const { route } = require('@forge/api');
const { normalizeTopic, getSignificantWords } = require('../domain/normalizers');
const { validateIssueKey, buildSafeLabelJql } = require('../security/validate-input');

const ADF_SEPARATED_TYPES = new Set([
  'paragraph', 'heading', 'listItem', 'tableRow', 'bulletList',
  'orderedList', 'blockquote', 'codeBlock', 'panel', 'tableCell', 'tableHeader',
]);
const ADF_EDITABLE_BLOCK_TYPES = new Set([
  'paragraph', 'heading', 'listItem', 'blockquote', 'panel', 'tableCell', 'tableHeader',
]);

function sleep(ms) {
  if (!ms || ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function jiraRequest(path, options = {}, asUser = true, retryOpts = {}) {
  const client = asUser ? api.asUser() : api.asApp();
  const method = String(options.method || 'GET').toUpperCase();
  const maxRetries = method === 'GET' ? (retryOpts.maxRetries ?? 2) : 0;
  const baseDelay = retryOpts.retryDelayMs ?? 150;

  let lastRes = null;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    lastRes = await client.requestJira(path, {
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

function classifyHttpError(status, resourceLabel) {
  if (status === 404) return { error: `${resourceLabel} not found.`, code: 'NOT_FOUND', status };
  if (status === 403 || status === 401) return { error: `No permission to access ${resourceLabel}.`, code: 'FORBIDDEN', status };
  if (status === 429) return { error: `Rate limited while accessing ${resourceLabel}. Please retry.`, code: 'RATE_LIMITED', status };
  if (status >= 500) return { error: `Upstream service error (${status}) for ${resourceLabel}.`, code: 'UPSTREAM_ERROR', status };
  return { error: `Failed request for ${resourceLabel} (status ${status}).`, code: 'HTTP_ERROR', status };
}

async function fetchIssue(issueKey, asUser = true) {
  const ik = validateIssueKey(issueKey);
  if (!ik.valid) return { error: ik.error, code: 'INVALID_INPUT' };

  const res = await jiraRequest(
    route`/rest/api/3/issue/${ik.issueKey}?fields=summary,description,labels,comment,updated,issuelinks,project`,
    { method: 'GET' },
    asUser,
  );
  if (!res || !res.ok) {
    return classifyHttpError(res?.status || 500, `Jira issue ${ik.issueKey}`);
  }
  try {
    const data = await res.json();
    if (!data || typeof data !== 'object') {
      return { error: `Malformed payload reading issue ${ik.issueKey}.`, code: 'MALFORMED_PAYLOAD' };
    }
    return { data };
  } catch {
    return { error: `Invalid JSON reading issue ${ik.issueKey}.`, code: 'MALFORMED_PAYLOAD' };
  }
}

async function updateIssueFields(issueKey, fields) {
  const ik = validateIssueKey(issueKey);
  if (!ik.valid) return { error: ik.error, code: 'INVALID_INPUT' };

  const res = await jiraRequest(
    route`/rest/api/3/issue/${ik.issueKey}`,
    {
      method: 'PUT',
      body: JSON.stringify({ fields }),
    },
    true,
  );
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    const classified = classifyHttpError(res.status, `Jira issue ${ik.issueKey}`);
    return { error: `${classified.error} ${txt}`.trim(), code: classified.code };
  }
  return { ok: true };
}

async function postIssueComment(issueKey, body, asUser = false) {
  const ik = validateIssueKey(issueKey);
  if (!ik.valid) return { error: ik.error, code: 'INVALID_INPUT' };

  const commentBody = {
    body: {
      type: 'doc',
      version: 1,
      content: String(body).split('\n').map((line) => ({
        type: 'paragraph',
        content: line ? [{ type: 'text', text: line }] : [],
      })),
    },
  };
  const res = await jiraRequest(
    route`/rest/api/3/issue/${ik.issueKey}/comment`,
    {
      method: 'POST',
      body: JSON.stringify(commentBody),
    },
    asUser,
  );
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    const classified = classifyHttpError(res.status, `comment on ${ik.issueKey}`);
    return { error: `${classified.error} ${txt}`.trim(), code: classified.code };
  }
  const data = await res.json().catch(() => ({ ok: true }));
  return { data };
}

async function findIssuesByLabel(pageId, asUser = false, options = {}) {
  const safeJql = buildSafeLabelJql(pageId);
  if (!safeJql.valid) return { error: safeJql.error, code: 'INVALID_INPUT' };

  const pageSize = Math.min(Number(options.pageSize) || 50, 100);
  const maxIssues = Math.min(Number(options.maxIssues) || 200, 500);
  const collected = [];
  let nextPageToken = null;
  let startAt = 0;
  let useLegacySearch = false;
  let pagesFetched = 0;
  let hasMore = false;

  while (collected.length < maxIssues) {
    let res;
    if (!useLegacySearch) {
      const tokenPart = nextPageToken ? `&nextPageToken=${encodeURIComponent(nextPageToken)}` : '';
      res = await jiraRequest(
        route`/rest/api/3/search/jql?jql=${safeJql.jql}&maxResults=${pageSize}&fields=summary,description,labels,updated${tokenPart}`,
        { method: 'GET' },
        asUser,
      );
      if (!res.ok && pagesFetched === 0 && (res.status === 404 || res.status === 400 || res.status === 410)) {
        useLegacySearch = true;
      }
    }

    if (useLegacySearch) {
      res = await jiraRequest(
        route`/rest/api/3/search?jql=${safeJql.jql}&startAt=${startAt}&maxResults=${pageSize}&fields=summary,description,labels,updated`,
        { method: 'GET' },
        asUser,
      );
    }

    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      const classified = classifyHttpError(res.status, `Jira label search ${safeJql.label}`);
      return { error: `${classified.error} ${txt}`.trim(), code: classified.code };
    }

    const data = await res.json().catch(() => null);
    if (!data || typeof data !== 'object') {
      return { error: 'Malformed Jira search response.', code: 'MALFORMED_PAYLOAD' };
    }

    const batch = data.issues || data.values || [];
    pagesFetched++;
    collected.push(...batch);

    if (!useLegacySearch) {
      nextPageToken = data.nextPageToken || null;
      const isLast = data.isLast === true || !nextPageToken || batch.length === 0;
      if (isLast) {
        hasMore = false;
        break;
      }
      if (collected.length >= maxIssues) {
        hasMore = true;
        break;
      }
    } else {
      const total = typeof data.total === 'number' ? data.total : collected.length;
      startAt += batch.length;
      if (batch.length === 0 || startAt >= total) {
        hasMore = false;
        break;
      }
      if (collected.length >= maxIssues) {
        hasMore = startAt < total;
        break;
      }
    }
  }

  const trimmed = collected.slice(0, maxIssues);
  return {
    data: trimmed,
    totalFetched: trimmed.length,
    pagesFetched,
    hasMore: hasMore || collected.length > maxIssues,
  };
}

function extractTextFromAdf(node) {
  if (node == null) return '';
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) return node.map(extractTextFromAdf).filter(Boolean).join('');
  if (typeof node !== 'object') return '';
  if (node.type === 'text') return node.text || '';
  if (node.type === 'hardBreak') return '\n';
  if (node.type === 'mention') return node.attrs?.text || '@mention';
  if (Array.isArray(node.content)) {
    const sep = ADF_SEPARATED_TYPES.has(node.type) ? '\n' : '';
    const parts = node.content.map(extractTextFromAdf).filter(Boolean);
    return parts.join(sep);
  }
  return '';
}

function topicMatchesText(topic, text) {
  const topicNorm = normalizeTopic(topic);
  const textNorm = normalizeTopic(text);
  if (!topicNorm || !textNorm) return false;
  const topicWords = getSignificantWords(topic);
  return topicWords.length > 0 ? topicWords.every((w) => textNorm.includes(w)) : textNorm.includes(topicNorm);
}

function replaceAllInTextNode(text, oldValue, newValue) {
  let count = 0;
  let out = '';
  let idx = 0;
  while (true) {
    const found = text.indexOf(oldValue, idx);
    if (found === -1) {
      out += text.slice(idx);
      break;
    }
    out += text.slice(idx, found) + newValue;
    idx = found + oldValue.length;
    count++;
  }
  return { text: out, count };
}

function replaceInAdf(node, oldValue, newValue) {
  if (node == null || typeof node !== 'object') return { node, replaced: 0 };
  if (Array.isArray(node)) {
    let replaced = 0;
    const out = node.map((child) => {
      const r = replaceInAdf(child, oldValue, newValue);
      replaced += r.replaced;
      return r.node;
    });
    return { node: out, replaced };
  }
  const clone = { ...node };
  if (Array.isArray(clone.content)) {
    const r = replaceInAdf(clone.content, oldValue, newValue);
    clone.content = r.node;
    return { node: clone, replaced: r.replaced };
  }
  if (clone.type === 'text' && typeof clone.text === 'string' && clone.text.includes(oldValue)) {
    const r = replaceAllInTextNode(clone.text, oldValue, newValue);
    if (r.count > 0) {
      clone.text = r.text;
      return { node: clone, replaced: r.count };
    }
  }
  return { node: clone, replaced: 0 };
}

/**
 * Safe contextual ADF replacement:
 * Requires exactly ONE unique contextual replacement in a block mentioning the topic.
 * Never falls back to unsafe global replacement across unrelated blocks.
 */
function replaceValueInAdfByContext(adf, topic, oldValue, newValue) {
  if (!adf || typeof adf !== 'object') return { adf, replaced: 0, mode: 'none', ambiguous: false };

  let contextualBlocks = 0;
  function walk(node) {
    if (node == null || typeof node !== 'object') return { node, replaced: 0 };
    if (Array.isArray(node)) {
      let replaced = 0;
      const out = node.map((c) => {
        const r = walk(c);
        replaced += r.replaced;
        return r.node;
      });
      return { node: out, replaced };
    }
    const clone = { ...node };
    const isBlock = ADF_EDITABLE_BLOCK_TYPES.has(clone.type);
    if (isBlock && topicMatchesText(topic, extractTextFromAdf(clone))) {
      contextualBlocks++;
      return replaceInAdf(clone, oldValue, newValue);
    }
    if (Array.isArray(clone.content)) {
      const r = walk(clone.content);
      clone.content = r.node;
      return { node: clone, replaced: r.replaced };
    }
    return { node: clone, replaced: 0 };
  }

  const contextual = walk(adf);
  if (contextual.replaced === 1) {
    return { adf: contextual.node, replaced: 1, mode: 'contextual', ambiguous: false };
  }
  if (contextual.replaced > 1 || contextualBlocks > 1) {
    return { adf, replaced: 0, mode: 'none', ambiguous: true, candidateCount: contextual.replaced };
  }
  return { adf, replaced: 0, mode: 'none', ambiguous: false };
}

function buildIssueText(issue) {
  const summary = issue?.fields?.summary || '';
  const desc = issue?.fields?.description;
  const descText = typeof desc === 'string' ? desc : extractTextFromAdf(desc);
  return {
    summary,
    descText,
    fullText: `${summary}\n${descText}`.trim(),
    descriptionRaw: desc,
  };
}

module.exports = {
  jiraRequest,
  classifyHttpError,
  fetchIssue,
  updateIssueFields,
  postIssueComment,
  findIssuesByLabel,
  extractTextFromAdf,
  topicMatchesText,
  replaceValueInAdfByContext,
  buildIssueText,
};
