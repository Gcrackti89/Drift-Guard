function normalizeTopic(text) {
  if (!text) return '';
  return String(text).toLowerCase().trim();
}

function normalizeUnit(unit) {
  if (!unit) return null;
  const u = String(unit).toLowerCase().trim();
  if (['day', 'days'].includes(u)) return 'days';
  if (['hour', 'hours'].includes(u)) return 'hours';
  if (['week', 'weeks'].includes(u)) return 'weeks';
  if (['month', 'months'].includes(u)) return 'months';
  if (['percent', '%'].includes(u)) return 'percent';
  return null;
}

function isTimeUnit(unit) {
  return ['days', 'hours', 'weeks', 'months'].includes(unit);
}

function valuesEqual(aVal, aUnit, bVal, bUnit) {
  if (aUnit === bUnit) return { equal: aVal === bVal };
  if (aUnit === 'days' && bUnit === 'hours') return { equal: aVal * 24 === bVal };
  if (aUnit === 'hours' && bUnit === 'days') return { equal: aVal === bVal * 24 };
  if (aUnit === 'weeks' && bUnit === 'days') return { equal: aVal * 7 === bVal };
  if (aUnit === 'days' && bUnit === 'weeks') return { equal: aVal === bVal * 7 };
  if (aUnit === 'weeks' && bUnit === 'hours') return { equal: aVal * 168 === bVal };
  if (aUnit === 'hours' && bUnit === 'weeks') return { equal: aVal === bVal * 168 };
  // Months never convert to days - return needs_review signal
  if ((aUnit === 'months' && bUnit === 'days') || (aUnit === 'days' && bUnit === 'months')) {
    return { equal: false, reason: 'months-days-no-convert' };
  }
  return { equal: false, reason: 'incompatible units' };
}

function parseDecisions(specText) {
  const decisions = [];
  const lines = String(specText || '').split('\n');
  const regex = /^\s*Decision:\s*(.+?)\s*=\s*(\d+(?:\.\d+)?)\s*(days?|hours?|weeks?|months?|percent|%)\b/i;
  for (const line of lines) {
    const m = regex.exec(line);
    if (m) {
      const topic = m[1].trim();
      const value = Number(m[2]);
      const unit = normalizeUnit(m[3]);
      if (unit) {
        decisions.push({ topic, value, unit, quote: line.trim() });
      }
    }
  }
  return decisions;
}

function hasConflict(findings) {
  return findings.some(f => f.status === 'conflict' || f.status === 'needs_review');
}

function extractSentences(text) {
  return String(text || '').split(/[.;\n]+/).map(s => s.trim()).filter(Boolean);
}

function getSignificantWords(text) {
  return normalizeTopic(text).split(' ').filter(w => w.length > 2);
}

function findTopicInSentence(sentence, topic) {
  const topicWords = getSignificantWords(topic);
  const sentNorm = normalizeTopic(sentence);
  if (!topicWords.length || !sentNorm) return false;
  return topicWords.every(w => sentNorm.includes(w));
}

// Looser match for negation: if sentence has negation + time value, and decision topic is time-related
function findTopicInSentenceForNegation(sentence, topic, decisionUnit) {
  if (!isTimeUnit(decisionUnit)) return false;
  if (!hasNegation(sentence)) return false;
  const valUnit = extractValueUnitFromSentence(sentence);
  if (!valUnit || !isTimeUnit(valUnit.unit)) return false;
  const topicWords = getSignificantWords(topic);
  // If topic is a single word like "Retention", allow negation sentences with time values
  return topicWords.length === 1;
}

function extractValueUnitFromSentence(sentence) {
  const regex = /(\d+(?:\.\d+)?)\s*(days?|hours?|weeks?|months?|percent|%)\b/i;
  const m = regex.exec(sentence);
  if (!m) return null;
  return {
    value: Number(m[1]),
    unit: normalizeUnit(m[2]),
    raw: m[0].trim()
  };
}

function hasNegation(sentence) {
  const negationWords = ['not', 'never', 'no ', 'none', 'without', 'don\'t', 'do not', 'does not', 'did not'];
  const lower = sentence.toLowerCase();
  return negationWords.some(w => lower.includes(w));
}

function detectDrift(specText, issueText) {
  const decisions = parseDecisions(specText);
  if (decisions.length === 0) return [];

  const sentences = extractSentences(issueText);
  // Deduplicate sentences by content to avoid double-counting when summary and description share text
  const uniqueSentences = [...new Set(sentences)];

  const findings = [];

  for (const decision of decisions) {
    let bestMatch = null;
    let matchCount = 0;

    // First pass: strict topic matching on unique sentences only
    for (const sentence of uniqueSentences) {
      if (findTopicInSentence(sentence, decision.topic)) {
        matchCount++;
        const valUnit = extractValueUnitFromSentence(sentence);
        if (valUnit) {
          if (!bestMatch) {
            bestMatch = { sentence, valUnit };
          }
        }
      }
    }

    if (matchCount > 1) {
      findings.push({
        id: `finding-${normalizeTopic(decision.topic)}-${decision.value}-${decision.unit}-${Date.now()}`,
        topic: decision.topic,
        specValue: `${decision.value} ${decision.unit}`,
        issueValue: 'multiple',
        specQuote: decision.quote,
        issueQuote: 'Multiple sentences mention this topic',
        status: 'needs_review',
        confidence: 'needs-review',
        reason: 'Multiple sentences mention this topic; ambiguous which value applies.',
        specVersion: null,
        detectedAt: new Date().toISOString()
      });
      continue;
    }

    // Handle negation match (looser topic match) BEFORE early continue
    // Check if the original (non-deduplicated) sentences have a negation + time value case
    // that should be handled specially - e.g., "Do not keep for 90 days" with topic "Retention"
    let negationMatch = null;
    if (matchCount === 0) {
      // No strict match found - check for negation + time value as fallback
      for (const sentence of sentences) {
        if (findTopicInSentenceForNegation(sentence, decision.topic, decision.unit)) {
          const valUnit = extractValueUnitFromSentence(sentence);
          if (valUnit) {
            negationMatch = { sentence, valUnit };
            break;
          }
        }
      }
    }

    if (negationMatch && !bestMatch) {
      const { sentence, valUnit } = negationMatch;
      findings.push({
        id: `finding-${normalizeTopic(decision.topic)}-${decision.value}-${decision.unit}-${Date.now()}`,
        topic: decision.topic,
        specValue: `${decision.value} ${decision.unit}`,
        issueValue: valUnit.raw,
        specQuote: decision.quote,
        issueQuote: sentence.trim(),
        status: 'needs_review',
        confidence: 'needs-review',
        reason: 'Negation detected in issue sentence with related time value.',
        specVersion: null,
        detectedAt: new Date().toISOString()
      });
      continue;
    }

    if (!bestMatch) {
      // Topic not mentioned in issue - no finding (gap would be detected separately)
      continue;
    }

    // Normal match path - get bestMatch's sentence and valUnit
    const { sentence, valUnit } = bestMatch;
    const negation = hasNegation(sentence);
    const eq = valuesEqual(decision.value, decision.unit, valUnit.value, valUnit.unit);

    if (negation) {
      findings.push({
        id: `finding-${normalizeTopic(decision.topic)}-${decision.value}-${decision.unit}-${Date.now()}`,
        topic: decision.topic,
        specValue: `${decision.value} ${decision.unit}`,
        issueValue: valUnit.raw,
        specQuote: decision.quote,
        issueQuote: sentence.trim(),
        status: 'needs_review',
        confidence: 'needs-review',
        reason: 'Negation detected in issue sentence.',
        specVersion: null,
        detectedAt: new Date().toISOString()
      });
      continue;
    }

    if (!eq.equal) {
      // Check if it's months vs days - that's needs_review
      const isMonthsDays = eq.reason === 'months-days-no-convert';
      findings.push({
        id: `finding-${normalizeTopic(decision.topic)}-${decision.value}-${decision.unit}-${Date.now()}`,
        topic: decision.topic,
        specValue: `${decision.value} ${decision.unit}`,
        issueValue: valUnit.raw,
        specQuote: decision.quote,
        issueQuote: sentence.trim(),
        status: isMonthsDays ? 'needs_review' : 'conflict',
        confidence: isMonthsDays ? 'needs-review' : 'high',
        reason: eq.reason,
        specVersion: null,
        detectedAt: new Date().toISOString()
      });
    }
    // Equal after normalisation -> no finding (per spec)
  }

  return findings;
}

function detectGaps(specText, issueTexts) {
  const decisions = parseDecisions(specText);
  if (decisions.length === 0) return [];

  const allIssueText = (issueTexts || []).join(' ');
  const gaps = [];

  for (const decision of decisions) {
    const mentioned = extractSentences(allIssueText).some(s => findTopicInSentence(s, decision.topic));
    if (!mentioned) {
      gaps.push({
        id: `gap-${normalizeTopic(decision.topic)}-${decision.value}-${decision.unit}-${Date.now()}`,
        topic: decision.topic,
        specValue: `${decision.value} ${decision.unit}`,
        specQuote: decision.quote,
        specVersion: null,
        detectedAt: new Date().toISOString()
      });
    }
  }

  return gaps;
}

function hashFinding(f) {
  const topic = normalizeTopic(f.topic);
  const specV = String(f.specValue || '').toLowerCase();
  const issueV = String(f.issueValue || '').toLowerCase();
  const specVer = String(f.specVersion || '');
  const raw = `${topic}|${specV}|${issueV}|${specVer}`;
  let h = 0;
  for (let i = 0; i < raw.length; i++) {
    h = ((h << 5) - h) + raw.charCodeAt(i);
    h |= 0;
  }
  return `finding:${Math.abs(h)}`;
}

module.exports = {
  detectDrift,
  parseDecisions,
  hasConflict,
  normalizeTopic,
  normalizeUnit,
  valuesEqual,
  detectGaps,
  hashFinding,
  isTimeUnit,
};