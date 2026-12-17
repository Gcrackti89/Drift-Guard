const {
  parseDecisionsDetailed,
  evaluateSpecAgainstIssue,
  hashFinding,
} = require('../../src/drift');

describe('Domain upgrade: structured decision parser', () => {
  test('parses Decision, Requirement, Constraint, and Policy syntax', () => {
    const spec = [
      'Decision: Payment data retention = 30 days',
      'Requirement: API timeout must be 5 seconds',
      'Constraint: Maximum retry count = 3',
      'Policy: Data encryption = AES-256',
      'Decision: Availability target = 99.9 percent',
    ].join('\n');

    const { decisions, unsupported } = parseDecisionsDetailed(spec);
    expect(unsupported).toHaveLength(0);
    expect(decisions).toHaveLength(5);
    expect(decisions[1]).toMatchObject({ topic: 'API timeout', value: 5, unit: 'seconds' });
    expect(decisions[2]).toMatchObject({ topic: 'Maximum retry count', value: 3, unit: 'count' });
    expect(decisions[3]).toMatchObject({ kind: 'categorical', topic: 'Data encryption', rawValue: 'AES-256' });
    expect(decisions[4]).toMatchObject({ topic: 'Availability target', value: 99.9, unit: 'percent' });
  });

  test('flags unparseable structured decision lines as unsupported instead of silent pass', () => {
    const spec = 'Decision: Something unclear about retention later';
    const res = evaluateSpecAgainstIssue(spec, 'Set retention to 90 days.');
    expect(res.overallStatus).toBe('UNSUPPORTED_DECISION');
    expect(res.unsupported).toHaveLength(1);
    expect(res.unsupported[0].canonicalStatus).toBe('UNSUPPORTED_DECISION');
  });
});

describe('Domain upgrade: evaluation pipeline, gaps, exceptions, and SHA-256 IDs', () => {
  test('integrates gaps without treating omitted topic as conflict', () => {
    const spec = [
      'Decision: Payment data retention = 30 days',
      'Requirement: API timeout must be 5 seconds',
    ].join('\n');
    const issue = 'Payment data retention is set to 30 days.';
    const res = evaluateSpecAgainstIssue(spec, issue, { issueKey: 'PAY-1', pageId: '101', specVersion: 2 });

    expect(res.overallStatus).toBe('GAP');
    expect(res.conflicts).toHaveLength(0);
    expect(res.aligned).toHaveLength(1);
    expect(res.gaps).toHaveLength(1);
    expect(res.gaps[0].canonicalStatus).toBe('GAP');
    expect(res.gaps[0].topic).toBe('API timeout');
  });

  test('detects exception wording as NEEDS_REVIEW', () => {
    const spec = 'Decision: Payment data retention = 30 days';
    const issue = 'Payment data retention is temporarily 90 days unless compliance approves.';
    const res = evaluateSpecAgainstIssue(spec, issue);
    expect(res.overallStatus).toBe('NEEDS_REVIEW');
    expect(res.needsReview[0].reasonCode).toBe('EXCEPTION_LANGUAGE');
  });

  test('detects decimal values and categorical mismatches', () => {
    const spec = [
      'Decision: Availability target = 99.9 percent',
      'Policy: Data encryption = AES-256',
    ].join('\n');
    const issue = 'Availability target is 99.5 percent. Data encryption uses AES-128.';
    const res = evaluateSpecAgainstIssue(spec, issue);
    expect(res.overallStatus).toBe('CONFLICT');
    expect(res.conflicts).toHaveLength(1);
    expect(res.needsReview).toHaveLength(1);
  });

  test('uses stable SHA-256 finding IDs', () => {
    const a = { issueKey: 'PAY-1', pageId: '12', topic: 'Retention', specValue: '30 days', issueValue: '90 days', specVersion: 4, status: 'CONFLICT' };
    const id1 = hashFinding(a);
    const id2 = hashFinding({ ...a });
    expect(id1).toBe(id2);
    expect(id1).toMatch(/^finding:[a-f0-9]{16}$/);
  });
});
