const { detectDrift, parseDecisions, hasConflict } = require('../src/drift');

describe('parseDecisions', () => {
  test('parses a simple decision line', () => {
    const spec = 'Decision: Payment data retention = 30 days';
    const decisions = parseDecisions(spec);
    expect(decisions).toHaveLength(1);
    expect(decisions[0]).toMatchObject({
      topic: 'Payment data retention',
      value: 30,
      unit: 'days',
    });
  });

  test('parses multiple decisions and ignores other lines', () => {
    const spec = `Title
Decision: Payment data retention = 30 days
Some other text
Decision: Alert threshold = 5 percent`;
    const decisions = parseDecisions(spec);
    expect(decisions).toHaveLength(2);
    expect(decisions[1].topic).toBe('Alert threshold');
    expect(decisions[1].unit).toBe('percent');
  });
});

describe('detectDrift', () => {
  test('match: same value and unit -> no finding (per gate spec)', () => {
    const spec = 'Decision: Payment data retention = 30 days';
    const issue = 'Please set payment data retention to 30 days.';
    const findings = detectDrift(spec, issue);
    expect(findings).toHaveLength(0);
  });

  test('conflict: different value same unit', () => {
    const spec = 'Decision: Payment data retention = 30 days';
    const issue = 'Set payment data retention to 90 days for now.';
    const findings = detectDrift(spec, issue);
    expect(findings).toHaveLength(1);
    expect(findings[0].status).toBe('conflict');
    expect(findings[0].specValue).toBe('30 days');
    expect(findings[0].issueValue).toBe('90 days');
    expect(findings[0].specQuote).toContain('30 days');
    expect(findings[0].issueQuote).toContain('90 days');
  });

  test('unit conversion: hours vs days (match) -> no finding', () => {
    const spec = 'Decision: Incident response time = 24 hours';
    const issue = 'Incident response time should be 1 day.';
    const findings = detectDrift(spec, issue);
    expect(findings).toHaveLength(0);
  });

  test('unit conversion: weeks vs days (conflict)', () => {
    const spec = 'Decision: Backup retention = 2 weeks';
    const issue = 'Backup retention is 10 days.';
    const findings = detectDrift(spec, issue);
    expect(findings).toHaveLength(1);
    expect(findings[0].status).toBe('conflict');
  });

  test('unrelated number is ignored', () => {
    const spec = 'Decision: Payment data retention = 30 days';
    const issue = 'Set payment data retention to 30 days. Also see ticket 90 for context.';
    const findings = detectDrift(spec, issue);
    // Should not flag "90" as a conflict because it has no unit tied to the topic.
    expect(findings.some(f => f.status === 'conflict')).toBe(false);
    expect(findings).toHaveLength(0); // match produces no finding
  });

  test('two decisions: one match (no finding), one conflict', () => {
    const spec = `Decision: Payment data retention = 30 days
Decision: Alert threshold = 5 percent`;
    const issue = `We will keep payment data retention for 30 days.
The alert threshold is set to 10 percent.`;
    const findings = detectDrift(spec, issue);
    // Only conflict produces a finding; match produces no finding
    expect(findings).toHaveLength(1);
    const threshold = findings.find(f => f.topic.toLowerCase().includes('threshold'));
    expect(threshold.status).toBe('conflict');
    expect(threshold.issueValue).toBe('10 percent');
  });

  test('negation: "do not keep for 90 days" -> needs_review', () => {
    const spec = 'Decision: Payment data retention = 30 days';
    const issue = 'Do not keep payment data retention for 90 days.';
    const findings = detectDrift(spec, issue);
    expect(findings).toHaveLength(1);
    expect(findings[0].status).toBe('needs_review');
  });

  test('months vs days is needs_review (never converted)', () => {
    const spec = 'Decision: Payment data retention = 1 month';
    const issue = 'Payment data retention should be 30 days.';
    const findings = detectDrift(spec, issue);
    expect(findings).toHaveLength(1);
    expect(findings[0].status).toBe('needs_review');
  });

  test('no decision lines returns empty', () => {
    const findings = detectDrift('Just some notes', 'Set retention to 90 days');
    expect(findings).toEqual([]);
  });

  test('topic not mentioned returns empty for that decision', () => {
    const spec = 'Decision: Payment data retention = 30 days';
    const issue = 'Set alert threshold to 90 percent.';
    const findings = detectDrift(spec, issue);
    expect(findings).toHaveLength(0);
  });
});

describe('hasConflict', () => {
  test('detects conflict', () => {
    expect(hasConflict([{ status: 'conflict' }])).toBe(true);
    expect(hasConflict([{ status: 'needs_review' }])).toBe(true);
    expect(hasConflict([{ status: 'conflict' }, { status: 'needs_review' }])).toBe(true);
    expect(hasConflict([])).toBe(false);
  });
});