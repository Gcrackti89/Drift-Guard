const drift = require('./src/drift');

// Test 1: match - same value and unit
const r1 = drift.detectDrift('Decision: Payment data retention = 30 days', 'Please set payment data retention to 30 days.');
console.log('Test 1 (match 30 vs 30):', JSON.stringify(r1));

// Test 2: conflict - different value same unit
const r2 = drift.detectDrift('Decision: Payment data retention = 30 days', 'Set payment data retention to 90 days.');
console.log('Test 2 (conflict 30 vs 90):', JSON.stringify(r2));

// Test 3: unit conversion hours vs days (match)
const r3 = drift.detectDrift('Decision: Incident response time = 24 hours', 'Incident response time should be 1 day.');
console.log('Test 3 (24 hours vs 1 day):', JSON.stringify(r3));

// Test 4: negation
const r4 = drift.detectDrift('Decision: Payment data retention = 30 days', 'Do not keep payment data retention for 90 days.');
console.log('Test 4 (negation):', JSON.stringify(r4));

// Test 5: months vs days
const r5 = drift.detectDrift('Decision: Payment data retention = 1 month', 'Payment data retention should be 30 days.');
console.log('Test 5 (1 month vs 30 days):', JSON.stringify(r5));

// Test 6: percent vs days
const r6 = drift.detectDrift('Decision: Coverage = 99 percent', 'Set retention to 30 days.');
console.log('Test 6 (99% vs 30 days):', JSON.stringify(r6));

// Test 7: no decision line
const r7 = drift.detectDrift('Just some notes', 'Set retention to 90 days.');
console.log('Test 7 (no decision):', JSON.stringify(r7));

// Test 8: 2 days vs 48 hours (conversion equality)
const r8 = drift.detectDrift('Decision: Retention = 2 days', 'Set retention to 48 hours.');
console.log('Test 8 (2 days vs 48 hours):', JSON.stringify(r8));

// Test 9: 1 week vs 7 days (conversion equality)
const r9 = drift.detectDrift('Decision: Retention = 1 week', 'Set retention to 7 days.');
console.log('Test 9 (1 week vs 7 days):', JSON.stringify(r9));

// Test 10: unrelated number
const r10 = drift.detectDrift('Decision: Retention = 30 days', 'We need 5 reviewers on this.');
console.log('Test 10 (unrelated number):', JSON.stringify(r10));

// Test 11: two decisions, only one relevant
const r11 = drift.detectDrift('Decision: Retention = 30 days\nDecision: Approval count = 2 percent', 'Set retention to 90 days. Approval count is 2 percent.');
console.log('Test 11 (two decisions):', JSON.stringify(r11));

// Test 12: finding shape check
if (r2.length > 0) {
  const f = r2[0];
  const requiredKeys = ['id', 'topic', 'specValue', 'issueValue', 'specQuote', 'issueQuote', 'confidence', 'specVersion', 'detectedAt'];
  const hasAllKeys = requiredKeys.every(k => k in f);
  console.log('Test 12 (finding shape):', hasAllKeys ? 'PASS' : 'MISSING: ' + requiredKeys.filter(k => !(k in f)).join(', '));
}