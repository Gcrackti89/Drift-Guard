const { normalizeUnit, normalizeCategoricalValue } = require('./normalizers');

const PREFIX_RE = /^\s*(Decision|Requirement|Constraint|Policy)\s*:\s*(.+)$/i;
const UNIT_PATTERN = '(?:seconds?|secs?|minutes?|mins?|hours?|hrs?|days?|weeks?|months?|percent|percentage|%)';
const NUM_UNIT_RE = new RegExp(`^([0-9]+(?:\\.[0-9]+)?)\\s*(${UNIT_PATTERN})\\s*$`, 'i');
const NUM_ONLY_RE = /^([0-9]+(?:\.[0-9]+)?)$/;
const BOOLEAN_TRUE = new Set(['true', 'enabled', 'enable', 'required', 'yes', 'mandatory']);
const BOOLEAN_FALSE = new Set(['false', 'disabled', 'disable', 'optional', 'no']);

function parseRightHandSide(rhsRaw) {
  const rhs = String(rhsRaw || '').trim().replace(/[.;]+$/, '').trim();
  if (!rhs) return null;

  const numUnit = NUM_UNIT_RE.exec(rhs);
  if (numUnit) {
    const unit = normalizeUnit(numUnit[2]);
    const value = Number(numUnit[1]);
    if (!unit || !Number.isFinite(value)) return null;
    return {
      kind: 'numeric',
      value,
      unit,
      rawValue: `${value} ${unit}`,
    };
  }

  const numOnly = NUM_ONLY_RE.exec(rhs);
  if (numOnly) {
    const value = Number(numOnly[1]);
    if (!Number.isFinite(value)) return null;
    return {
      kind: 'numeric',
      value,
      unit: 'count',
      rawValue: String(value),
    };
  }

  const normCat = normalizeCategoricalValue(rhs);
  if (BOOLEAN_TRUE.has(normCat) || BOOLEAN_FALSE.has(normCat)) {
    return {
      kind: 'boolean',
      value: BOOLEAN_TRUE.has(normCat),
      unit: null,
      rawValue: rhs,
    };
  }

  // Allow short, unambiguous categorical tokens (e.g. AES-256, TLS 1.3, SHA-256, OAuth2).
  if (rhs.length <= 40 && !/\b(?:maybe|tbd|later|depends|approx|around)\b/i.test(rhs)) {
    return {
      kind: 'categorical',
      value: rhs,
      unit: null,
      rawValue: rhs,
    };
  }

  return null;
}

function splitTopicAndRhs(body) {
  // Operator forms:
  // 1. "<topic> = <rhs>" or "<topic> >= <rhs>" or "<topic> <= <rhs>"
  let m = /^(.+?)\s*(>=|<=|=)\s*(.+)$/.exec(body);
  if (m) {
    const op = m[2] === '>=' ? 'at_least' : (m[2] === '<=' ? 'at_most' : 'equals');
    return { topic: m[1].trim(), operator: op, rhs: m[3].trim() };
  }

  // 2. "<topic> must be at least <rhs>" / "must be at most <rhs>" / "must be <rhs>" / "must include <rhs>"
  m = /^(.+?)\s+must\s+be\s+at\s+least\s+(.+)$/i.exec(body);
  if (m) return { topic: m[1].trim(), operator: 'at_least', rhs: m[2].trim() };

  m = /^(.+?)\s+must\s+be\s+at\s+most\s+(.+)$/i.exec(body);
  if (m) return { topic: m[1].trim(), operator: 'at_most', rhs: m[2].trim() };

  m = /^(.+?)\s+must\s+include\s+(.+)$/i.exec(body);
  if (m) return { topic: m[1].trim(), operator: 'must_include', rhs: m[2].trim() };

  m = /^(.+?)\s+must\s+be\s+(.+)$/i.exec(body);
  if (m) return { topic: m[1].trim(), operator: 'equals', rhs: m[2].trim() };

  return null;
}

function parseDecisionsDetailed(specText) {
  const decisions = [];
  const unsupported = [];
  const lines = String(specText || '').split('\n');

  lines.forEach((rawLine, idx) => {
    const line = rawLine.trim();
    if (!line) return;
    const prefixMatch = PREFIX_RE.exec(line);
    if (!prefixMatch) return;

    const keyword = prefixMatch[1];
    const body = prefixMatch[2].trim();
    const parts = splitTopicAndRhs(body);
    if (!parts || !parts.topic) {
      unsupported.push({
        lineNumber: idx + 1,
        keyword,
        quote: line,
        reason: 'Structured statement missing clear operator or value.',
      });
      return;
    }

    const parsedRhs = parseRightHandSide(parts.rhs);
    if (!parsedRhs) {
      unsupported.push({
        lineNumber: idx + 1,
        keyword,
        topic: parts.topic,
        quote: line,
        reason: 'Value or unit could not be interpreted safely.',
      });
      return;
    }

    decisions.push({
      keyword: keyword.toLowerCase(),
      kind: parsedRhs.kind,
      topic: parts.topic,
      operator: parts.operator,
      value: parsedRhs.value,
      unit: parsedRhs.unit,
      rawValue: parsedRhs.rawValue,
      quote: line,
      lineNumber: idx + 1,
    });
  });

  return { decisions, unsupported };
}

function parseDecisions(specText) {
  return parseDecisionsDetailed(specText).decisions;
}

module.exports = {
  parseDecisions,
  parseDecisionsDetailed,
  parseRightHandSide,
  UNIT_PATTERN,
};
