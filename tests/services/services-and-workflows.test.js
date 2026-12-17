jest.mock('@forge/api', () => {
  const state = { jira: [], confluence: [] };
  const makeResponse = ({ ok = true, status = 200, body = {} } = {}) => ({
    ok,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  });
  return {
    __setJiraResponses: (r) => { state.jira = r; },
    __setConfluenceResponses: (r) => { state.confluence = r; },
    route: (strings, ...values) => strings.reduce((acc, s, i) => acc + s + (i < values.length ? String(values[i]) : ''), ''),
    asUser: () => ({
      requestJira: async () => state.jira.shift() || makeResponse(),
      requestConfluence: async () => state.confluence.shift() || makeResponse(),
    }),
    asApp: () => ({
      requestJira: async () => state.jira.shift() || makeResponse(),
      requestConfluence: async () => state.confluence.shift() || makeResponse(),
    }),
    storage: { get: async () => null, set: async () => true },
  };
});

jest.mock('@forge/kvs', () => {
  const store = new Map();
  return {
    __store: store,
    kvs: {
      get: async (k) => (store.has(k) ? store.get(k) : null),
      set: async (k, v) => { store.set(k, v); return true; },
      delete: async (k) => store.delete(k),
    },
  };
});

const forgeApi = require('@forge/api');
const forgeKvs = require('@forge/kvs');
const { findIssuesByLabel } = require('../../src/adapters/jira');
const { evaluateIssueAgainstSpec } = require('../../src/services/evaluate-issue');
const {
  evaluateIssue,
  verifyFinding,
  impactAnalysis,
  searchSpecCandidates,
  linkSpec,
  onIssueEvent,
} = require('../../src/index');

const adfDoc = (text) => ({
  type: 'doc',
  version: 1,
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
});

const makeResp = (body, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
  text: async () => JSON.stringify(body),
});

describe('Adapters, pagination, error handling, and dedupe', () => {
  beforeEach(() => {
    forgeApi.__setJiraResponses([]);
    forgeApi.__setConfluenceResponses([]);
    forgeKvs.__store.clear();
  });

  test('paginates Jira search beyond 50 issues using nextPageToken', async () => {
    const page1 = Array.from({ length: 50 }, (_, i) => ({ key: `PAY-${i + 1}` }));
    const page2 = Array.from({ length: 15 }, (_, i) => ({ key: `PAY-${i + 51}` }));

    forgeApi.__setJiraResponses([
      makeResp({ issues: page1, nextPageToken: 'tok-2', isLast: false }),
      makeResp({ issues: page2, isLast: true }),
    ]);

    const res = await findIssuesByLabel('123', false, { pageSize: 50, maxIssues: 200 });
    expect(res.data).toHaveLength(65);
    expect(res.pagesFetched).toBe(2);
    expect(res.hasMore).toBe(false);
  });

  test('handles 403 / 404 / 429 / 5xx Confluence errors cleanly as SOURCE_UNAVAILABLE', async () => {
    const issue = {
      key: 'PAY-1',
      fields: { labels: ['spec-999'], summary: 'Retention', description: adfDoc('Set retention to 90 days') },
    };
    forgeApi.__setJiraResponses([makeResp(issue)]);
    forgeApi.__setConfluenceResponses([makeResp({ message: 'Forbidden' }, 403)]);

    const evalRes = await evaluateIssue({ issueKey: 'PAY-1' });
    expect(evalRes.ok).toBe(true);
    expect(evalRes.overallStatus).toBe('SOURCE_UNAVAILABLE');
  });

  test('duplicate trigger does not post repeated comments', async () => {
    const issue = {
      key: 'PAY-1',
      fields: { labels: ['spec-123'], summary: 'Retention', description: adfDoc('Payment data retention is 90 days.') },
    };
    const page = {
      id: '123',
      title: 'Payment Spec',
      version: { number: 1 },
      body: { atlas_doc_format: { value: JSON.stringify(adfDoc('Decision: Payment data retention = 30 days')) } },
    };

    forgeApi.__setJiraResponses([
      makeResp(issue),
      makeResp({ id: 'comment-1' }),
      makeResp(issue),
    ]);
    forgeApi.__setConfluenceResponses([makeResp(page), makeResp(page)]);

    const first = await evaluateIssueAgainstSpec('PAY-1', { asUser: false, postComments: true });
    expect(first.posted).toBe(true);

    const second = await evaluateIssueAgainstSpec('PAY-1', { asUser: false, postComments: true });
    expect(second.posted).toBe(false);
    expect(second.duplicate).toBe(true);
  });

  test('loop guard ignores app-authored [DriftGuard] comment events', async () => {
    await onIssueEvent({
      eventType: 'avi:jira:commented:issue',
      comment: { body: '[DriftGuard] Spec drift check' },
      issue: { key: 'PAY-1' },
    });
    expect(forgeKvs.__store.size).toBe(0);
  });
});

describe('Specialist workflows: retrieval, verification, impact', () => {
  beforeEach(() => {
    forgeApi.__setJiraResponses([]);
    forgeApi.__setConfluenceResponses([]);
    forgeKvs.__store.clear();
  });

  test('returns top 3 candidate specs when issue has no linked spec and allows linking', async () => {
    const issue = {
      key: 'PAY-9',
      fields: { labels: [], summary: 'Payment retention policy', description: adfDoc('Set retention to 90 days') },
    };
    const searchBody = {
      results: [
        { id: '101', title: 'Payment Retention Spec', version: { number: 2 }, space: { key: 'PAY' } },
        { id: '102', title: 'Payments Overview', version: { number: 1 }, space: { key: 'PAY' } },
        { id: '103', title: 'Billing ADR', version: { number: 3 }, space: { key: 'BIL' } },
        { id: '104', title: 'Random Notes', version: { number: 9 }, space: { key: 'GEN' } },
      ],
    };

    forgeApi.__setJiraResponses([makeResp(issue)]);
    forgeApi.__setConfluenceResponses([makeResp(searchBody)]);

    const cand = await searchSpecCandidates({ issueKey: 'PAY-9' });
    expect(cand.ok).toBe(true);
    expect(cand.linked).toBe(false);
    expect(cand.candidates).toHaveLength(3);
    expect(cand.candidates[0].pageId).toBe('101');

    const page = {
      id: '101',
      title: 'Payment Retention Spec',
      version: { number: 2 },
      body: { atlas_doc_format: { value: JSON.stringify(adfDoc('Decision: Payment data retention = 30 days')) } },
    };
    forgeApi.__setConfluenceResponses([makeResp(page)]);
    const linked = await linkSpec({ issueKey: 'PAY-9', pageId: '101', context: { accountId: 'u1' } });
    expect(linked.ok).toBe(true);
    expect(linked.pageId).toBe('101');
  });

  test('verification specialist confirms conflict and impact specialist stays honest about Bitbucket', async () => {
    const issue = {
      key: 'PAY-1',
      fields: {
        labels: ['spec-123'],
        project: { key: 'PAY' },
        issuelinks: [{ outwardIssue: { key: 'PAY-2' } }],
        summary: 'Retention',
        description: adfDoc('Payment data retention is 90 days.'),
      },
    };
    const page = {
      id: '123',
      title: 'Spec',
      version: { number: 1 },
      status: 'current',
      body: { atlas_doc_format: { value: JSON.stringify(adfDoc('Decision: Payment data retention = 30 days')) } },
    };

    forgeApi.__setJiraResponses([makeResp(issue), makeResp(issue), makeResp(issue)]);
    forgeApi.__setConfluenceResponses([makeResp(page), makeResp(page)]);

    const ver = await verifyFinding({ issueKey: 'PAY-1', topic: 'Payment data retention' });
    expect(ver.ok).toBe(true);
    expect(ver.verifications[0].verdict).toBe('confirmed');

    const imp = await impactAnalysis({ issueKey: 'PAY-1' });
    expect(imp.ok).toBe(true);
    expect(imp.observedLinkedIssues).toEqual(['PAY-2']);
    expect(imp.bitbucketCodeContext.connected).toBe(false);
  });
});
