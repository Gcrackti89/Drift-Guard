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
const { panelResolver } = require('../../src/index');

const adfDoc = (text) => ({
  type: 'doc',
  version: 1,
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
});

const okResp = (body, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
  text: async () => JSON.stringify(body),
});

describe('End-to-end panel resolver flow', () => {
  beforeEach(() => {
    forgeApi.__setJiraResponses([]);
    forgeApi.__setConfluenceResponses([]);
    forgeKvs.__store.clear();
  });

  test('health check -> preview -> approveAndApplyFix -> audit history', async () => {
    const conflicted = {
      key: 'PAY-1',
      fields: {
        labels: ['spec-123'],
        summary: 'Retention job',
        description: adfDoc('Set payment data retention to 90 days.'),
      },
    };
    const aligned = {
      key: 'PAY-1',
      fields: {
        labels: ['spec-123'],
        summary: 'Retention job',
        description: adfDoc('Set payment data retention to 30 days.'),
      },
    };
    const specPage = {
      id: '123',
      title: 'Payment Spec',
      version: { number: 4 },
      _links: { base: 'https://site.atlassian.net', webui: '/wiki/spaces/PAY/pages/123' },
      body: { atlas_doc_format: { value: JSON.stringify(adfDoc('Decision: Payment data retention = 30 days')) } },
    };

    forgeApi.__setJiraResponses([
      okResp(conflicted), // getSpecificationHealth
      okResp(conflicted), // approveAndApplyFix -> prepareFix
      okResp(conflicted), // approveAndApplyFix -> applyFix re-read
      okResp({}, 204),    // PUT issue
      okResp({ id: 'c1' }),
      okResp(aligned),    // post-fix verification
      okResp(aligned),    // second getSpecificationHealth
    ]);
    forgeApi.__setConfluenceResponses([
      okResp(specPage),
      okResp(specPage),
      okResp(specPage),
      okResp(specPage),
      okResp(specPage),
    ]);

    const health1 = await panelResolver({
      call: { functionKey: 'getSpecificationHealth', payload: { issueKey: 'PAY-1' } },
      context: { accountId: 'dev-1' },
    });
    expect(health1.ok).toBe(true);
    expect(health1.statusLabel).toBe('Drift detected');

    const fixed = await panelResolver({
      call: {
        functionKey: 'approveAndApplyFix',
        payload: { issueKey: 'PAY-1', topic: 'Payment data retention' },
      },
      context: { accountId: 'dev-1' },
    });
    expect(fixed.ok).toBe(true);
    expect(fixed.updated).toBe(true);

    const health2 = await panelResolver({
      call: { functionKey: 'getSpecificationHealth', payload: { issueKey: 'PAY-1' } },
      context: { accountId: 'dev-1' },
    });
    expect(health2.statusLabel).toBe('Aligned');
    expect(health2.auditHistory).toHaveLength(1);
    expect(health2.auditHistory[0].actorId).toBe('dev-1');
  });
});
