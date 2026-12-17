const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'must', 'should',
  'will', 'are', 'into', 'have', 'has', 'all', 'our', 'your',
]);

const TIME_UNITS = new Set(['seconds', 'minutes', 'hours', 'days', 'weeks', 'months']);

const TIME_TO_SECONDS = {
  seconds: 1,
  minutes: 60,
  hours: 3600,
  days: 86400,
  weeks: 604800,
};

function normalizeTopic(text) {
  if (!text) return '';
  return String(text)
    .toLowerCase()
    .replace(/[^\w\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function getSignificantWords(text) {
  return normalizeTopic(text)
    .split(' ')
    .filter((w) => w.length > 2 && !STOPWORDS.has(w));
}

function normalizeUnit(unit) {
  if (!unit) return null;
  const u = String(unit).toLowerCase().trim();
  if (['second', 'seconds', 'sec', 'secs'].includes(u)) return 'seconds';
  if (['minute', 'minutes', 'min', 'mins'].includes(u)) return 'minutes';
  if (['hour', 'hours', 'hr', 'hrs'].includes(u)) return 'hours';
  if (['day', 'days'].includes(u)) return 'days';
  if (['week', 'weeks'].includes(u)) return 'weeks';
  if (['month', 'months'].includes(u)) return 'months';
  if (['percent', 'percentage', '%'].includes(u)) return 'percent';
  if (['count', 'times', 'retries'].includes(u)) return 'count';
  return null;
}

function isTimeUnit(unit) {
  return TIME_UNITS.has(unit);
}

function valuesEqual(aVal, aUnit, bVal, bUnit) {
  const normA = aUnit || 'count';
  const normB = bUnit || 'count';

  if (normA === normB) {
    return { equal: Math.abs(aVal - bVal) < 1e-9 };
  }

  // Months never convert to fixed-length time units.
  if (
    (normA === 'months' && TIME_UNITS.has(normB) && normB !== 'months') ||
    (normB === 'months' && TIME_UNITS.has(normA) && normA !== 'months')
  ) {
    return { equal: false, reason: 'months-days-no-convert' };
  }

  if (TIME_TO_SECONDS[normA] && TIME_TO_SECONDS[normB]) {
    const left = aVal * TIME_TO_SECONDS[normA];
    const right = bVal * TIME_TO_SECONDS[normB];
    return { equal: Math.abs(left - right) < 1e-6 };
  }

  return { equal: false, reason: 'incompatible units' };
}

function compareNumericWithOperator(specVal, specUnit, issueVal, issueUnit, operator = 'equals') {
  const normSpec = specUnit || 'count';
  const normIssue = issueUnit || 'count';

  if (normSpec !== normIssue) {
    if (
      (normSpec === 'months' && TIME_UNITS.has(normIssue) && normIssue !== 'months') ||
      (normIssue === 'months' && TIME_UNITS.has(normSpec) && normSpec !== 'months')
    ) {
      return { aligned: false, needsReview: true, reason: 'months-days-no-convert' };
    }
    if (!TIME_TO_SECONDS[normSpec] || !TIME_TO_SECONDS[normIssue]) {
      return { aligned: false, needsReview: false, incompatible: true, reason: 'incompatible units' };
    }
  }

  const factorA = TIME_TO_SECONDS[normSpec] || 1;
  const factorB = TIME_TO_SECONDS[normIssue] || 1;
  const specScaled = specVal * factorA;
  const issueScaled = issueVal * factorB;

  if (operator === 'at_least') {
    return { aligned: issueScaled >= specScaled - 1e-6 };
  }
  if (operator === 'at_most') {
    return { aligned: issueScaled <= specScaled + 1e-6 };
  }
  return { aligned: Math.abs(issueScaled - specScaled) < 1e-6 };
}

function normalizeCategoricalValue(val) {
  if (val == null) return '';
  return String(val).toLowerCase().replace(/\s+/g, ' ').trim();
}

module.exports = {
  STOPWORDS,
  TIME_UNITS,
  normalizeTopic,
  getSignificantWords,
  normalizeUnit,
  isTimeUnit,
  valuesEqual,
  compareNumericWithOperator,
  normalizeCategoricalValue,
};
