/**
 * Phase 3 gate — the 10 cases named verbatim in the hackathon plan, plus the
 * Finding/Gap/hash API the plan specifies. Pure logic, no Forge imports.
 */
const drift = require('../src/drift');

const statusOf = (specText, issueText) =>
  drift.detectDrift(specText, issueText).map((f) => f.status);

const findingsOf = (specText, issueText) => drift.detectDrift(specText, issueText);

describe('Phase 3 gate: the 10 cases', () => {
  test('1  30 days vs 30 days -> []', () => {
    expect(
      findingsOf('Decision: Retention = 30 days', 'Set retention to 30 days.'),
    ).toEqual([]);
  });

  test('2  30 days vs 90 days -> 1 finding, high', () => {
    const f = findingsOf('Decision: Retention = 30 days', 'Set retention to 90 days.');
    expect(f).toHaveLength(1);
    expect(f[0].status).toBe('conflict');
    expect(f[0].confidence).toBe('high');
  });

  test('3  1 week vs 7 days -> []', () => {
    expect(
      statusOf('Decision: Retention = 1 week', 'Set retention to 7 days.'),
    ).toEqual([]);
  });

  test('4  2 days vs 48 hours -> []', () => {
    expect(
      statusOf('Decision: Retention = 2 days', 'Set retention to 48 hours.'),
    ).toEqual([]);
  });

  test('5  "90 days" vs "5 reviewers" -> []', () => {
    expect(
      statusOf('Decision: Retention = 30 days', 'We need 5 reviewers on this.'),
    ).toEqual([]);
  });

  test('6  page has 2 decisions -> only the relevant finding', () => {
    const spec = 'Decision: Retention = 30 days\nDecision: Approval count = 2 percent';
    const f = findingsOf(spec, 'Set retention to 90 days. Approval count is 2 percent.');
    expect(f).toHaveLength(1);
    expect(f[0].topic).toBe('Retention');
  });

  test('7  "do not keep for 90 days" -> needs-review, never an auto-fix', () => {
    const f = findingsOf('Decision: Retention = 30 days', 'Do not keep for 90 days.');
    expect(f).toHaveLength(1);
    expect(f[0].status).toBe('needs_review');
  });

  test('8  1 month vs 30 days -> needs-review', () => {
    const f = findingsOf('Decision: Retention = 1 month', 'Set retention to 30 days.');
    expect(f).toHaveLength(1);
    expect(f[0].status).toBe('needs_review');
  });

  test('9  99% vs 30 days -> no cross-unit compare', () => {
    expect(
      statusOf('Decision: Coverage = 99 percent', 'Set retention to 30 days.'),
    ).toEqual([]);
    const f = findingsOf('Decision: Retention = 30 days', 'Target coverage is 99%.');
    expect(f).toEqual([]);
  });

  test('10 spec has no Decision line -> []', () => {
    expect(statusOf('We will decide retention later.', 'Set retention to 90 days.')).toEqual([]);
  });
});

describe('Phase 3 gate: Finding shape', () => {
  test('finding carries id, confidence, specVersion, detectedAt', () => {
    const f = findingsOf('Decision: Retention = 30 days', 'Set retention to 90 days.')[0];
    for (const key of ['id', 'topic', 'specValue', 'issueValue', 'specQuote', 'issueQuote', 'confidence', 'specVersion', 'detectedAt']) {
      expect(f).toHaveProperty(key);
    }
  });
});

describe('Phase 3 gate: detectGaps', () => {
  test('reports decisions no issue mentions', () => {
    expect(typeof drift.detectGaps).toBe('function');
    const spec = 'Decision: Retention = 30 days\nDecision: Timeout = 5 hours';
    const gaps = drift.detectGaps(spec, ['Set retention to 30 days.']);
    expect(gaps.map((g) => g.topic)).toEqual(['Timeout']);
    expect(gaps[0]).toMatchObject({ specValue: '5 hours' });
  });
});

describe('Phase 3 gate: hashFinding', () => {
  test('is deterministic over topic+specValue+issueValue+specVersion', () => {
    expect(typeof drift.hashFinding).toBe('function');
    const a = { topic: 'Retention', specValue: '30 days', issueValue: '90 days', specVersion: 4 };
    const b = { topic: 'Retention', specValue: '30 days', issueValue: '90 days', specVersion: 4 };
    expect(drift.hashFinding(a)).toBe(drift.hashFinding(b));
    expect(drift.hashFinding({ ...b, specVersion: 5 })).not.toBe(drift.hashFinding(a));
    expect(drift.hashFinding(a)).toMatch(/^[a-zA-Z0-9:._\s-#]+$/); // no "@"
  });
});
