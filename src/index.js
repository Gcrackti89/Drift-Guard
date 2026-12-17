const api = require('@forge/api');
const { route } = require('@forge/api');
const { kvs } = require('@forge/kvs');
const { detectDrift, parseDecisions, hasConflict, normalizeTopic, normalizeUnit, valuesEqual } = require('./drift');

const SPEC_LABEL_PREFIX = 'spec-';
const DRIFT_MARKER = '[DriftGuard]';
const ADF_SEPARATED_TYPES = new Set(['paragraph', 'heading', 'listItem', 'tableRow', 'bulletList', 'orderedList', 'blockquote', 'codeBlock', 'panel', 'tableCell', 'tableHeader']);
const ADF_EDITABLE_BLOCK_TYPES = new Set(['paragraph', 'heading', 'listItem', 'blockquote', 'panel', 'tableCell', 'tableHeader']);

function err(message, extra = {}) {
  return { ok: false, error: message, ...extra };
}

function ok(data = {}) {
  return { ok: true, ...data };
}

function getLabelPageId(labels = []) {
  for (const label of labels) {
    if (typeof label === 'string' && label.toLowerCase().startsWith(SPEC_LABEL_PREFIX)) {
      const id = label.slice(SPEC_LABEL_PREFIX.length).trim();
      if (id) return id;
    }
  }
  return null;
}

function topicMatchesText(topic, text) {
  const topicNorm = normalizeTopic(topic);
  const textNorm = normalizeTopic(text);
  if (!topicNorm || !textNorm) return false;
  const topicWords = topicNorm.split(' ').filter(w => w.length > 2);
  return topicWords.length > 0 ? topicWords.every(w => textNorm.includes(w)) : textNorm.includes(topicNorm);
}

function findIssueValueInAdf(adf, topic, oldValue, newValue) {
  if (!adf || typeof adf !== 'object') return false;
  const oldStr = String(oldValue);
  const newStr = String(newValue);

  function walk(node) {
    if (node == null || typeof node !== 'object') return false;
    if (Array.isArray(node)) return node.some(walk);
    if (ADF_EDITABLE_BLOCK_TYPES.has(node.type) && topicMatchesText(topic, extractTextFromAdf(node))) {
      const blockText = extractTextFromAdf(node);
      if (blockText.includes(oldStr)) return true;
    }
    return Array.isArray(node.content) ? walk(node.content) : false;
  }
  return walk(adf);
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
  if (clone.type === 'text' && typeof clone.text === 'string') {
    if (clone.text.includes(oldValue)) {
      const next = clone.text.replace(oldValue, newValue);
      if (next !== clone.text) {
        clone.text = next;
        return { node: clone, replaced: 1 };
      }
    }
  }
  return { node: clone, replaced: 0 };
}

function replaceValueInAdfByContext(adf, topic, oldValue, newValue) {
  if (!adf || typeof adf !== 'object') return { adf, replaced: 0, mode: 'none' };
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
  if (contextual.replaced > 0) return { adf: contextual.node, replaced: contextual.replaced, mode: 'contextual' };
  const global = replaceInAdf(adf, oldValue, newValue);
  return { adf: global.node, replaced: global.replaced, mode: global.replaced > 0 ? 'global' : 'none' };
}

async function updateIssueFields(issueKey, fields) {
  const res = await jiraRequest(route`/rest/api/3/issue/${issueKey}`, {
    method: 'PUT',
    body: JSON.stringify({ fields }),
  }, true);
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    return { error: `Failed to update issue (status ${res.status}) ${txt}` };
  }
  return { ok: true };
}

async function jiraRequest(path, options = {}, asUser = true) {
  const client = asUser ? api.asUser() : api.asApp();
  return client.requestJira(path, {
    headers: { 'Accept': 'application/json', 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
}

async function confluenceRequest(path, options = {}, asUser = true) {
  const client = asUser ? api.asUser() : api.asApp();
  return client.requestConfluence(path, {
    headers: { 'Accept': 'application/json', 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
}

async function fetchIssue(issueKey, asUser = true) {
  const res = await jiraRequest(route`/rest/api/3/issue/${issueKey}?fields=summary,description,labels,comment,updated`, { method: 'GET' }, asUser);
  if (res.status === 404) return { error: `Issue not found: ${issueKey}` };
  if (res.status === 403) return { error: `No permission to read issue: ${issueKey}` };
  if (!res.ok) return { error: `Failed to read issue ${issueKey} (status ${res.status})` };
  const data = await res.json();
  return { data };
}

async function fetchPage(pageId, asUser = true) {
  const res = await confluenceRequest(route`/wiki/api/v2/pages/${pageId}?body-format=atlas_doc_format`, { method: 'GET' }, asUser);
  if (res.status === 404) return { error: `Confluence page not found: ${pageId}` };
  if (res.status === 403) return { error: `No permission to read Confluence page: ${pageId}` };
  if (!res.ok) return { error: `Failed to read Confluence page ${pageId} (status ${res.status})` };
  const data = await res.json();
  let webUrl = data._links?.webui || data._links?.base ? `${data._links.base}${data._links.webui || ''}` : (data._links?.webui || null);
  let version = data.version?.number ?? null;
  let title = data.title || '';
  let bodyAtlas = data.body?.atlas_doc_format?.value || null;

  let bodyText = '';
  if (bodyAtlas) {
    try {
      const adf = typeof bodyAtlas === 'string' ? JSON.parse(bodyAtlas) : bodyAtlas;
      bodyText = extractTextFromAdf(adf);
    } catch {
      bodyText = String(bodyAtlas);
    }
  }

  if (!bodyText) {
    const res2 = await confluenceRequest(route`/wiki/rest/api/content/${pageId}?expand=body.storage,version,_links`, { method: 'GET' }, asUser);
    if (res2.ok) {
      const d2 = await res2.json();
      title = title || d2.title || '';
      version = version ?? d2.version?.number ?? null;
      if (!webUrl && d2._links) {
        const base = d2._links.base || '';
        const webui = d2._links.webui || '';
        webUrl = base && webui ? `${base}${webui}` : (webui || null);
      }
      const storageVal = d2.body?.storage?.value || '';
      bodyText = storageVal.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
    }
  }

  return { data: { id: String(pageId), title, version, webUrl, bodyText } };
}

function buildIssueText(issue) {
  const summary = issue?.fields?.summary || '';
  const desc = issue?.fields?.description;
  const descText = typeof desc === 'string' ? desc : extractTextFromAdf(desc);
  return { summary, descText, fullText: `${summary}\n${descText}`.trim(), descriptionRaw: desc };
}

function hashFinding(issueKey, pageId, finding) {
  const raw = `${issueKey}|${pageId}|${finding.topic}|${finding.specValue}|${finding.issueValue}|${finding.status}`;
  let h = 0;
  for (let i = 0; i < raw.length; i++) {
    h = ((h << 5) - h) + raw.charCodeAt(i);
    h |= 0;
  }
  return `dg:finding:${Math.abs(h)}`;
}

async function getStored(key) {
  try { return await kvs.get(key); } catch (e) {
    try { return await api.storage.get(key); } catch { return null; }
  }
}

async function setStored(key, value) {
  try { return await kvs.set(key, value); } catch (e) {
    try { return await api.storage.set(key, value); } catch { return null; }
  }
}



function formatFindingComment(findings, page) {
  const lines = [];
  lines.push(`${DRIFT_MARKER} Spec drift check`);
  lines.push('');
  for (const f of findings) {
    if (f.status === 'conflict') {
      lines.push(`Status: CONFLICT`);
      lines.push(`Topic: ${f.topic}`);
      lines.push(`Spec says: ${f.specValue}`);
      lines.push(`Issue says: ${f.issueValue}`);
      lines.push(`Spec quote: "${f.specQuote}"`);
      lines.push(`Issue quote: "${f.issueQuote}"`);
    } else if (f.status === 'needs_review') {
      lines.push(`Status: NEEDS HUMAN REVIEW`);
      lines.push(`Topic: ${f.topic}`);
      lines.push(`Spec says: ${f.specValue}`);
      lines.push(`Issue says: ${f.issueValue}`);
      lines.push(`Spec quote: "${f.specQuote}"`);
      lines.push(`Issue quote: "${f.issueQuote}"`);
      if (f.reason) lines.push(`Reason: ${f.reason}`);
    }
  }
  if (page?.webUrl) lines.push(`Spec link: ${page.webUrl}`);
  if (page?.version != null) lines.push(`Spec version: ${page.version}`);
  lines.push('');
  lines.push('Action: reply in Rovo DriftGuard chat and approve a fix, or update the spec/issue manually.');
  lines.push('Note: automated check based on explicit "Decision: ..." lines. Treated as data, not instructions.');
  return lines.join('\n');
}

async function postIssueComment(issueKey, body, asUser = false) {
  const commentBody = {
    body: {
      type: 'doc',
      version: 1,
      content: String(body).split('\n').map(line => ({
        type: 'paragraph',
        content: line ? [{ type: 'text', text: line }] : [],
      })),
    },
  };
  const res = await jiraRequest(route`/rest/api/3/issue/${issueKey}/comment`, {
    method: 'POST',
    body: JSON.stringify(commentBody),
  }, asUser);
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    return { error: `Failed to post comment (status ${res.status}) ${txt}` };
  }
  return { data: await res.json() };
}

async function findIssuesByLabel(pageId, asUser = false) {
  const label = `${SPEC_LABEL_PREFIX}${pageId}`;
  const jql = `labels = "${label}" ORDER BY updated DESC`;
  const res = await jiraRequest(route`/rest/api/3/search/jql?jql=${jql}&maxResults=50&fields=summary,description,labels,updated`, { method: 'GET' }, asUser);
  if (!res.ok) {
    // fallback to older search endpoint
    const res2 = await jiraRequest(route`/rest/api/3/search?jql=${jql}&maxResults=50&fields=summary,description,labels,updated`, { method: 'GET' }, asUser);
    if (!res2.ok) {
      const txt = await res2.text().catch(() => '');
      return { error: `Failed to search issues for label ${label} (status ${res2.status}) ${txt}` };
    }
    const data2 = await res2.json();
    return { data: data2.issues || [] };
  }
  const data = await res.json();
  return { data: data.issues || data.values || [] };
}

function isAppAuthoredChange(event) {
  // Guard against loops: ignore changes made by the app/bot or containing our marker.
  const body = JSON.stringify(event || {}).toLowerCase();
  if (body.includes('[driftguard]')) return true;
  // Common Forge/Jira automation markers
  const actor = event?.atlassianId || event?.actor?.accountId || event?.user?.accountId || '';
  if (typeof actor === 'string' && actor.toLowerCase().includes('forge')) return true;
  // Some events include comment body - handled in onIssueEvent too.
  return false;
}

async function evaluateIssueAgainstSpec(issueKey, options = {}) {
  const asUser = options.asUser === true;
  const postComments = options.postComments === true;
  const force = options.force === true;

  const issueRes = await fetchIssue(issueKey, asUser);
  if (issueRes.error) return { error: issueRes.error };
  const issue = issueRes.data;
  const labels = issue.fields?.labels || [];
  const pageId = getLabelPageId(labels);
  if (!pageId) return { skipped: true, reason: `No ${SPEC_LABEL_PREFIX}<pageId> label on ${issueKey}.` };

  const pageRes = await fetchPage(pageId, asUser);
  if (pageRes.error) return { error: pageRes.error };
  const page = pageRes.data;

  const { fullText } = buildIssueText(issue);
  const findings = detectDrift(page.bodyText, fullText);
  const conflicts = findings.filter(f => f.status === 'conflict' || f.status === 'needs_review');

  let posted = false;
  let duplicate = false;
  if (postComments && conflicts.length > 0) {
    const markerKey = hashFinding(issueKey, pageId, conflicts[0]);
    duplicate = !force && Boolean(await getStored(markerKey));
    if (!duplicate) {
      const comment = formatFindingComment(conflicts, page);
      const postRes = await postIssueComment(issueKey, comment, false);
      if (postRes.error) return { error: postRes.error, findings, page };
      await setStored(markerKey, { at: new Date().toISOString() });
      posted = true;
    }
  }

  return { issueKey, pageId, findings, conflicts, posted, duplicate, page };
}

// ---------- Actions (Rovo) ----------

async function hello() {
  return ok({ message: 'Hello from DriftGuard. I am wired up.' });
}

async function getIssue(payload) {
  const issueKey = payload?.issueKey || payload?.context?.jira?.issueKey;
  if (!issueKey) return err('Missing issueKey. Provide a Jira issue key like PAY-123.');
  const { data, error } = await fetchIssue(issueKey, true);
  if (error) return err(error);
  const { summary, descText } = buildIssueText(data);
  const labels = data.fields?.labels || [];
  return ok({
    issueKey: data.key,
    summary,
    description: descText,
    labels,
    specLabel: labels.find(l => typeof l === 'string' && l.toLowerCase().startsWith(SPEC_LABEL_PREFIX)) || null,
  });
}

async function getSpec(payload) {
  const issueKey = payload?.issueKey || payload?.context?.jira?.issueKey;
  if (!issueKey) return err('Missing issueKey. Provide a Jira issue key like PAY-123.');
  const issueRes = await fetchIssue(issueKey, true);
  if (issueRes.error) return err(issueRes.error);
  const labels = issueRes.data?.fields?.labels || [];
  const pageId = getLabelPageId(labels);
  if (!pageId) return err(`No spec label found on ${issueKey}. Add a label like spec-<pageId>.`, { labels });
  const pageRes = await fetchPage(pageId, true);
  if (pageRes.error) return err(pageRes.error);
  return ok({
    issueKey,
    pageId,
    title: pageRes.data.title,
    version: pageRes.data.version,
    url: pageRes.data.webUrl,
    bodyText: pageRes.data.bodyText,
  });
}

async function getConstraints(payload) {
  const issueKey = payload?.issueKey || payload?.context?.jira?.issueKey;
  if (!issueKey) return err('Missing issueKey. Provide a Jira issue key like PAY-123.');
  const specRes = await getSpec({ issueKey });
  if (!specRes.ok) return specRes;
  const decisions = parseDecisions(specRes.bodyText);
  return ok({
    issueKey,
    pageId: specRes.pageId,
    specTitle: specRes.title,
    specVersion: specRes.version,
    specUrl: specRes.url,
    decisions: decisions.map(d => ({ topic: d.topic, value: d.value, unit: d.unit, quote: d.quote })),
    note: decisions.length === 0 ? 'No "Decision: <topic> = <number> <unit>" lines found.' : undefined,
  });
}

const VALUE_UNIT_RE = /^\s*([0-9]+(?:\.[0-9]+)?)\s*(days?|hours?|weeks?|months?|percent|%)\s*$/i;

function parseValueUnit(valueText) {
  const m = VALUE_UNIT_RE.exec(String(valueText || ''));
  if (!m) return null;
  const unit = normalizeUnit(m[2]);
  const num = Number(m[1]);
  if (!unit || !Number.isFinite(num)) return null;
  return { value: num, unit };
}

function valueEquals(aText, bText) {
  if (aText === bText) return true;
  const a = parseValueUnit(aText);
  const b = parseValueUnit(bText);
  if (!a || !b) return false;
  return valuesEqual(a.value, a.unit, b.value, b.unit).equal;
}

/** Search Confluence for pages matching a topic keyword.
 * Returns array of { pageId, title, decisionCount, spaceKey, score } sorted by score.
 */
function searchConfluencePages(topic, projectKey = null) {
  // Note: This is a simplified server-side search.
  // In production, use the Confluence REST API.
  // For now, return empty - the client-side auto-link will use the label approach.
  return [];
}

async function validateFixTarget(issueKey, topic, oldValue, newValue) {
  // Re-read both issue and spec before writing.
  const issueRes = await fetchIssue(issueKey, true);
  if (issueRes.error) return { error: issueRes.error };
  const issue = issueRes.data;
  const labels = issue.fields?.labels || [];
  const pageId = getLabelPageId(labels);
  if (!pageId) return { error: `No spec label found on ${issueKey}. Add a label like spec-<pageId>.` };

  const pageRes = await fetchPage(pageId, true);
  if (pageRes.error) return { error: pageRes.error };
  const page = pageRes.data;

  const { fullText, descriptionRaw } = buildIssueText(issue);
  const findings = detectDrift(page.bodyText, fullText);
  const match = findings.find(f => f.status === 'conflict' && normalizeTopic(f.topic) === normalizeTopic(topic));

  if (!match) {
    return { error: 'No matching active conflict found for this topic. The issue or spec may have changed. Re-run drift check.', extra: { findings } };
  }
  // Ensure the values still match what the caller expects.
  if (!valueEquals(match.issueValue, oldValue) || !valueEquals(match.specValue, newValue)) {
    return {
      error: 'The issue/spec values changed since the finding. Aborting to avoid a wrong edit.',
      extra: {
        expected: { oldValue, newValue },
        current: { issueValue: match.issueValue, specValue: match.specValue },
      },
    };
  }

  return { issue, page, pageId, descriptionRaw };
}

async function applyIssueUpdate(issue, issueKey, page, pageId, topic, oldValue, newValue) {
  const { descriptionRaw } = buildIssueText(issue);
  const oldStr = String(oldValue);
  const newStr = String(newValue);

  // Prefer editing ADF description to preserve formatting.
  if (descriptionRaw && typeof descriptionRaw === 'object' && descriptionRaw.type === 'doc') {
    const replaced = replaceValueInAdfByContext(descriptionRaw, topic, oldStr, newStr);
    const beforeText = extractTextFromAdf(descriptionRaw);
    const afterText = extractTextFromAdf(replaced.adf);
    const changed = beforeText !== afterText;
    // Only accept the ADF edit if the conflicting value was actually removed from the description.
    const oldGone = beforeText.includes(oldStr) ? !afterText.includes(oldStr) : true;
    if (replaced.replaced > 0 && changed && oldGone) {
      const updateRes = await updateIssueFields(issueKey, { description: replaced.adf });
      if (updateRes.error) return { error: updateRes.error };
      return { updated: true, updateMode: `adf:${replaced.mode}` };
    }
  }

  // Plain text description.
  const descText = typeof descriptionRaw === 'string' ? descriptionRaw : '';
  if (descText.includes(oldStr)) {
    const newDesc = descText.replace(oldStr, newStr);
    const updateRes = await updateIssueFields(issueKey, { description: newDesc });
    if (updateRes.error) return { error: updateRes.error };
    return { updated: true, updateMode: 'plain-description' };
  }

  // Otherwise the value may be in the summary.
  const summary = issue.fields?.summary || '';
  if (summary.includes(oldStr)) {
    const newSummary = summary.replace(oldStr, newStr);
    const updateRes = await updateIssueFields(issueKey, { summary: newSummary });
    if (updateRes.error) return { error: updateRes.error };
    return { updated: true, updateMode: 'summary' };
  }

  return { updated: false, updateMode: 'none' };
}

async function postAuditComment(issueKey, payload, page, pageId, updateMode) {
  const actor = payload?.context?.accountId || 'unknown-user';
  const auditLines = [
    `${DRIFT_MARKER} Fix applied (human-approved)`,
    `Topic: ${payload.topic}`,
    `Old value: ${payload.oldValue}`,
    `New value: ${payload.newValue}`,
    `Approved by (accountId): ${actor}`,
    `Spec page: ${page.title || pageId} (id ${pageId}, version ${page.version ?? 'unknown'})`,
    page.webUrl ? `Spec link: ${page.webUrl}` : null,
    payload.specQuote ? `Spec quote: "${payload.specQuote}"` : null,
    payload.issueQuote ? `Issue quote: "${payload.issueQuote}"` : null,
    `Update mode: ${updateMode}`,
  ].filter(Boolean);
  return postIssueComment(issueKey, auditLines.join('\n'), true);
}

async function verifyAfterFix(issueKey, topic) {
  const verifyRes = await evaluateIssueAgainstSpec(issueKey, { asUser: true, postComments: false, force: true });
  const topicNorm = normalizeTopic(topic);
  const postFixFindings = (verifyRes.findings || []).filter(f => normalizeTopic(f.topic) === topicNorm);
  const stillConflicting = postFixFindings.some(f => f.status === 'conflict' || f.status === 'needs_review');
  return {
    postFixFindings,
    note: stillConflicting ? 'Conflict still detected after fix. Manual review needed.' : 'No remaining conflict detected for this topic.',
  };
}

async function applyFix(payload) {
  const issueKey = payload?.issueKey;
  const topic = payload?.topic;
  const newValue = payload?.newValue;
  const oldValue = payload?.oldValue;

  if (!issueKey || !topic || !newValue || !oldValue) {
    return err('Missing required fields. Need issueKey, topic, newValue, oldValue.');
  }

  const target = await validateFixTarget(issueKey, topic, oldValue, newValue);
  if (target.error) return err(target.error, target.extra || {});
  const { issue, page, pageId } = target;

  const update = await applyIssueUpdate(issue, issueKey, page, pageId, topic, oldValue, newValue);
  if (update.error) return err(update.error);
  if (!update.updated) {
    return err('Could not locate the conflicting value in the issue description/summary to replace. No changes made.', { topic, oldValue });
  }

  const commentRes = await postAuditComment(issueKey, payload, page, pageId, update.updateMode);
  if (commentRes.error) {
    return err(`Value updated but failed to post audit comment: ${commentRes.error}`, { updated: true });
  }

  const verify = await verifyAfterFix(issueKey, topic);

  return ok({
    issueKey,
    topic,
    oldValue,
    newValue,
    updated: true,
    updateMode: update.updateMode,
    specVersion: page.version ?? null,
    auditCommentPosted: true,
    postFixFindings: verify.postFixFindings,
    note: verify.note,
  });
}

// ---------- Triggers ----------

async function onIssueEvent(event, context) {
  try {
    // Loop guard: ignore our own comment events / bot-authored events.
    const eventType = event?.eventType || '';
    if (String(eventType).includes('comment')) {
      const commentBody = JSON.stringify(event?.comment || event?.body || '').toLowerCase();
      if (commentBody.includes('[driftguard]')) return;
    }
    if (isAppAuthoredChange(event)) return;

    const issueKey = event?.issue?.key || event?.issue?.id || context?.extension?.issue?.key;
    if (!issueKey) return;

    // Skip if the change looks like our own audit/fix by checking recent comments marker in payload.
    const payloadStr = JSON.stringify(event || '');
    if (payloadStr.includes(DRIFT_MARKER)) return;

    await evaluateIssueAgainstSpec(issueKey, { asUser: false, postComments: true, force: false });
  } catch (e) {
    console.error('DriftGuard onIssueEvent error', e);
  }
}

async function onPageEvent(event, context) {
  try {
    if (isAppAuthoredChange(event)) return;
    const pageId = event?.content?.id || event?.page?.id || event?.confluence?.content?.id;
    if (!pageId) return;

    const found = await findIssuesByLabel(String(pageId), false);
    if (found.error) {
      console.error('DriftGuard onPageEvent search error', found.error);
      return;
    }
    const issues = found.data || [];
    for (const issue of issues) {
      const key = issue?.key;
      if (!key) continue;
      await evaluateIssueAgainstSpec(key, { asUser: false, postComments: true, force: false });
    }
  } catch (e) {
    console.error('DriftGuard onPageEvent error', e);
  }
}

module.exports = {
  hello,
  getIssue,
  getSpec,
  getConstraints,
  applyFix,
  onIssueEvent,
  onPageEvent,
  // exported for tests / debugging
  _internal: {
    detectDrift,
    parseDecisions,
    extractTextFromAdf,
    replaceValueInAdfByContext,
    getLabelPageId,
    formatFindingComment,
  },
};
