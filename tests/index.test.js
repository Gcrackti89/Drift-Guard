jest.mock('@forge/api', () => {
  const state = { jira: [], confluence: [] };
  const makeResponse = ({ ok = true, status = 200, body = {} } = {}) => ({
    ok,
    status,
    json: async () => body,
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
  });
  return {
    __state: state,
    __setJiraResponses: (responses) => { state.jira = responses; },
    __setConfluenceResponses: (responses) => { state.confluence = responses; },
    route: (strings, ...values) => strings.reduce((acc, s, i) => acc + s + (i < values.length ? String(values[i]) : ''), ''),
    asUser: () => ({
      requestJira: async () => state.jira.shift() || makeResponse({ body: {} }),
      requestConfluence: async () => state.confluence.shift() || makeResponse({ body: {} }),
    }),
    asApp: () => ({
      requestJira: async () => state.jira.shift() || makeResponse({ body: {} }),
      requestConfluence: async () => state.confluence.shift() || makeResponse({ body: {} }),
    }),
    storage: {
      get: async () => null,
      set: async () => true,
    },
  };
});

jest.mock('@forge/kvs', () => ({
  kvs: {
    get: async () => null,
    set: async () => true,
  },
}));

const forgeApi = require('@forge/api');
const { applyFix, _internal } = require('../src/index');

const adfDoc = (text) => ({
  type: 'doc',
  version: 1,
  content: [
    { type: 'paragraph', content: [{ type: 'text', text }] },
  ],
});

const makeJsonResponse = (body, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
  text: async () => JSON.stringify(body),
});

describe('extractTextFromAdf', () => {
  test('extracts nested text and adds paragraph separators', () => {
    const doc = {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'Decision: Retention = 30 days' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'Second line' }] },
      ],
    };
    expect(_internal.extractTextFromAdf(doc)).toContain('Decision: Retention = 30 days');
    expect(_internal.extractTextFromAdf(doc)).toContain('Second line');
  });

  test('handles plain strings and null', () => {
    expect(_internal.extractTextFromAdf(null)).toBe('');
    expect(_internal.extractTextFromAdf('plain')).toBe('plain');
  });
});

describe('getLabelPageId', () => {
  test('returns page id from spec label', () => {
    expect(_internal.getLabelPageId(['foo', 'spec-12345'])).toBe('12345');
  });

  test('is case-insensitive and returns null when missing', () => {
    expect(_internal.getLabelPageId(['SPEC-999'])).toBe('999');
    expect(_internal.getLabelPageId(['spec-'])).toBeNull();
    expect(_internal.getLabelPageId([])).toBeNull();
  });
});

describe('formatFindingComment', () => {
  test('includes conflict and needs_review details', () => {
    const comment = _internal.formatFindingComment([
      {
        status: 'conflict',
        topic: 'Payment data retention',
        specValue: '30 days',
        issueValue: '90 days',
        specQuote: 'Decision: Payment data retention = 30 days',
        issueQuote: 'Set payment data retention to 90 days.',
      },
    ], { webUrl: 'https://example.atlassian.net/wiki', version: 3 });
    expect(comment).toContain('[DriftGuard]');
    expect(comment).toContain('Status: CONFLICT');
    expect(comment).toContain('Spec says: 30 days');
    expect(comment).toContain('Issue says: 90 days');
    expect(comment).toContain('Spec link:');
    expect(comment).toContain('Spec version: 3');
  });
});

describe('replaceValueInAdfByContext', () => {
  test('replaces in the block that mentions the topic', () => {
    const doc = {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'Payment data retention should be 90 days.' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'Other 90 days note.' }] },
      ],
    };
    const result = _internal.replaceValueInAdfByContext(doc, 'Payment data retention', '90 days', '30 days');
    expect(result.replaced).toBe(1);
    expect(result.mode).toBe('contextual');
    expect(result.adf.content[0].content[0].text).toContain('30 days');
    expect(result.adf.content[1].content[0].text).toContain('90 days');
    expect(result.adf.content[0].content[0].text).not.toContain('90 days');
  });
});

describe('applyFix guard paths', () => {
  const issue = {
    key: 'PAY-1',
    fields: {
      labels: ['spec-123'],
      summary: 'Update data policy',
      description: adfDoc('Payment data retention should be 90 days.'),
    },
  };
  const page = {
    id: '123',
    title: 'Spec',
    version: { number: 1 },
    _links: { base: 'https://example.atlassian.net', webui: '/wiki/spaces/S/pages/123' },
    body: {
      atlas_doc_format: {
        value: JSON.stringify(adfDoc('Decision: Payment data retention = 30 days')),
      },
    },
  };

  beforeEach(() => {
    forgeApi.__setJiraResponses([]);
    forgeApi.__setConfluenceResponses([]);
  });

  test('rejects missing required fields', async () => {
    const result = await applyFix({});
    expect(result.ok).toBe(false);
    expect(result.error).toContain('Missing required fields');
  });

  test('rejects when no active conflict exists', async () => {
    const matchingIssue = {
      ...issue,
      fields: {
        ...issue.fields,
        description: adfDoc('Payment data retention should be 30 days.'),
      },
    };
    forgeApi.__setJiraResponses([makeJsonResponse(matchingIssue)]);
    forgeApi.__setConfluenceResponses([makeJsonResponse(page)]);
    const result = await applyFix({
      issueKey: 'PAY-1',
      topic: 'Payment data retention',
      oldValue: '90 days',
      newValue: '30 days',
    });
    expect(result.ok).toBe(false);
    expect(result.error).toContain('No matching active conflict');
  });

  test('applies a valid fix and posts audit comment', async () => {
    const conflictedIssue = {
      ...issue,
      fields: {
        ...issue.fields,
        description: adfDoc('Payment data retention should be 90 days.'),
      },
    };
    forgeApi.__setJiraResponses([
      makeJsonResponse(conflictedIssue),
      makeJsonResponse({}, 204),
      makeJsonResponse({ id: 'comment-1' }),
      makeJsonResponse(conflictedIssue),
      makeJsonResponse({}, 204),
      makeJsonResponse({ id: 'comment-2' }),
    ]);
    forgeApi.__setConfluenceResponses([makeJsonResponse(page), makeJsonResponse(page)]);

    const result = await applyFix({
      issueKey: 'PAY-1',
      topic: 'Payment data retention',
      oldValue: '90 days',
      newValue: '30 days',
    });
    expect(result.ok).toBe(true);
    expect(result.updated).toBe(true);
    expect(result.auditCommentPosted).toBe(true);
  });
});
