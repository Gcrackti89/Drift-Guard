const { parseDecisionsDetailed } = require('./parser');
const {
  normalizeTopic,
  getSignificantWords,
  normalizeUnit,
  isTimeUnit,
  compareNumericWithOperator,
  normalizeCategoricalValue,
} = require('./normalizers');
const { buildFinding } = require('./finding');
const { detectGaps, extractSentences, findTopicInSentence } = require('./gap-engine');

const NEGATION_WORDS = ['not', 'never', 'no ', 'none', 'without', "don't", 'do not', 'does not', 'did not'];
const EXCEPTION_WORDS = ['unless', 'except', 'temporarily', 'temporary', 'waiver', 'override', 'legacy only'];
const VALUE_UNIT_RE = /(\d+(?:\.\d+)?)\s*(seconds?|secs?|minutes?|mins?|hours?|hrs?|days?|weeks?|months?|percent|percentage|%)\b/i;

function hasNegation(sentence) {
  const lower = String(sentence || '').toLowerCase();
  return NEGATION_WORDS.some((w) => lower.includes(w));
}

function hasExceptionLanguage(sentence) {
  const lower = String(sentence || '').toLowerCase();
  return EXCEPTION_WORDS.some((w) => lower.includes(w));
}

function extractValueUnitFromSentence(sentence, preferUnitless = false) {
  const m = VALUE_UNIT_RE.exec(String(sentence || ''));
  if (m) {
    return {
      value: Number(m[1]),
      unit: normalizeUnit(m[2]),
      raw: `${Number(m[1])} ${normalizeUnit(m[2])}`,
      displayRaw: m[0].trim(),
    };
  }
  if (preferUnitless) {
    const numMatch = /\b(\d+(?:\.\d+)?)\b/.exec(String(sentence || ''));
    if (numMatch) {
      return {
        value: Number(numMatch[1]),
        unit: 'count',
        raw: numMatch[1],
        displayRaw: numMatch[1],
      };
    }
  }
  return null;
}

function findTopicInSentenceForNegation(sentence, topic, decisionUnit) {
  if (!isTimeUnit(decisionUnit)) return false;
  if (!hasNegation(sentence)) return false;
  const valUnit = extractValueUnitFromSentence(sentence);
  if (!valUnit || !isTimeUnit(valUnit.unit)) return false;
  const topicWords = getSignificantWords(topic);
  return topicWords.length === 1;
}

function evaluateDecisionAgainstSentences(decision, sentences, uniqueSentences, sourceMeta) {
  const checkedAt = sourceMeta.checkedAt || new Date().toISOString();
  const baseMeta = {
    issueKey: sourceMeta.issueKey || null,
    pageId: sourceMeta.pageId || null,
    pageTitle: sourceMeta.pageTitle || null,
    pageUrl: sourceMeta.pageUrl || null,
    specVersion: sourceMeta.specVersion ?? null,
    topic: decision.topic,
    specValue: decision.rawValue,
    specQuote: decision.quote,
    checkedAt,
  };

  let bestMatch = null;
  let matchCount = 0;

  for (const sentence of uniqueSentences) {
    if (findTopicInSentence(sentence, decision.topic)) {
      matchCount++;
      if (!bestMatch) {
        if (decision.kind === 'numeric') {
          const valUnit = extractValueUnitFromSentence(sentence, decision.unit === 'count');
          if (valUnit) bestMatch = { sentence, valUnit };
        } else {
          bestMatch = { sentence, valUnit: null };
        }
      }
    }
  }

  if (matchCount > 1) {
    return {
      kind: 'finding',
      finding: buildFinding({
        ...baseMeta,
        issueValue: 'multiple',
        issueQuote: 'Multiple sentences mention this topic',
        status: 'NEEDS_REVIEW',
        confidence: 'needs-review',
        reasonCode: 'MULTIPLE_CANDIDATE_VALUES',
        reason: 'Multiple sentences mention this topic; ambiguous which value applies.',
        recommendedAction: 'Review the Jira issue and clarify which requirement applies.',
      }),
    };
  }

  if (matchCount === 0 && decision.kind === 'numeric') {
    for (const sentence of sentences) {
      if (findTopicInSentenceForNegation(sentence, decision.topic, decision.unit)) {
        const valUnit = extractValueUnitFromSentence(sentence);
        if (valUnit) {
          return {
            kind: 'finding',
            finding: buildFinding({
              ...baseMeta,
              issueValue: valUnit.displayRaw,
              issueQuote: sentence.trim(),
              status: 'NEEDS_REVIEW',
              confidence: 'needs-review',
              reasonCode: 'NEGATION_DETECTED',
              reason: 'Negation detected in issue sentence with related time value.',
              recommendedAction: 'Review manually; DriftGuard never auto-fixes negated requirements.',
            }),
          };
        }
      }
    }
    return { kind: 'absent' };
  }

  if (!bestMatch) {
    return matchCount === 0 ? { kind: 'absent' } : { kind: 'mentioned_without_value' };
  }

  const { sentence, valUnit } = bestMatch;

  if (hasNegation(sentence)) {
    return {
      kind: 'finding',
      finding: buildFinding({
        ...baseMeta,
        issueValue: valUnit ? valUnit.displayRaw : sentence.trim(),
        issueQuote: sentence.trim(),
        status: 'NEEDS_REVIEW',
        confidence: 'needs-review',
        reasonCode: 'NEGATION_DETECTED',
        reason: 'Negation detected in issue sentence.',
        recommendedAction: 'Review manually; negated sentences are flagged for human review.',
      }),
    };
  }

  if (hasExceptionLanguage(sentence)) {
    return {
      kind: 'finding',
      finding: buildFinding({
        ...baseMeta,
        issueValue: valUnit ? valUnit.displayRaw : sentence.trim(),
        issueQuote: sentence.trim(),
        status: 'NEEDS_REVIEW',
        confidence: 'needs-review',
        reasonCode: 'EXCEPTION_LANGUAGE',
        reason: 'Exception or temporary override wording detected in issue sentence.',
        recommendedAction: 'Verify whether an approved exception applies.',
      }),
    };
  }

  if (decision.kind === 'numeric') {
    const cmp = compareNumericWithOperator(
      decision.value,
      decision.unit,
      valUnit.value,
      valUnit.unit,
      decision.operator,
    );

    if (cmp.needsReview) {
      return {
        kind: 'finding',
        finding: buildFinding({
          ...baseMeta,
          issueValue: valUnit.displayRaw,
          issueQuote: sentence.trim(),
          status: 'NEEDS_REVIEW',
          confidence: 'needs-review',
          reasonCode: 'MONTHS_DAYS_AMBIGUITY',
          reason: cmp.reason,
          recommendedAction: 'Review months vs days explicitly; DriftGuard does not assume month length.',
        }),
      };
    }

    if (cmp.incompatible) {
      return { kind: 'incompatible' };
    }

    if (!cmp.aligned) {
      return {
        kind: 'finding',
        finding: buildFinding({
          ...baseMeta,
          issueValue: valUnit.displayRaw,
          issueQuote: sentence.trim(),
          status: 'CONFLICT',
          confidence: 'high',
          reasonCode: 'VALUE_MISMATCH',
          reason: `Issue value (${valUnit.displayRaw}) conflicts with spec (${decision.rawValue}).`,
          recommendedAction: 'Preview a safe fix or confirm with the spec owner.',
        }),
      };
    }

    return {
      kind: 'aligned',
      finding: buildFinding({
        ...baseMeta,
        issueValue: valUnit.displayRaw,
        issueQuote: sentence.trim(),
        status: 'MATCH',
        confidence: 'high',
        reasonCode: 'ALIGNED',
        reason: 'Issue value aligns with approved spec decision.',
        recommendedAction: 'No action needed.',
      }),
    };
  }

  // Categorical / Boolean matching
  const normSent = normalizeCategoricalValue(sentence);
  const expectedToken = normalizeCategoricalValue(decision.rawValue);
  if (normSent.includes(expectedToken)) {
    return {
      kind: 'aligned',
      finding: buildFinding({
        ...baseMeta,
        issueValue: decision.rawValue,
        issueQuote: sentence.trim(),
        status: 'MATCH',
        confidence: 'high',
        reasonCode: 'ALIGNED',
        reason: 'Issue matches policy requirement.',
        recommendedAction: 'No action needed.',
      }),
    };
  }

  return {
    kind: 'finding',
    finding: buildFinding({
      ...baseMeta,
      issueValue: sentence.trim(),
      issueQuote: sentence.trim(),
      status: 'NEEDS_REVIEW',
      confidence: 'medium',
      reasonCode: 'CATEGORICAL_REVIEW',
      reason: `Topic mentioned without exact expected value "${decision.rawValue}".`,
      recommendedAction: 'Review categorical/policy alignment manually.',
    }),
  };
}

/**
 * Backward-compatible v1 drift detector: returns only conflict / needs_review findings.
 */
function detectDrift(specText, issueText, sourceMeta = {}) {
  const { decisions } = parseDecisionsDetailed(specText);
  if (decisions.length === 0) return [];

  const sentences = extractSentences(issueText);
  const uniqueSentences = [...new Set(sentences)];
  const findings = [];

  for (const decision of decisions) {
    const res = evaluateDecisionAgainstSentences(decision, sentences, uniqueSentences, sourceMeta);
    if (res.kind === 'finding') {
      findings.push(res.finding);
    }
  }

  return findings;
}

/**
 * Full DriftGuard X evaluation pipeline: integrates conflicts, needs_review, gaps, aligned, and unsupported lines.
 */
function evaluateSpecAgainstIssue(specText, issueText, sourceMeta = {}) {
  const checkedAt = sourceMeta.checkedAt || new Date().toISOString();
  const meta = { ...sourceMeta, checkedAt };
  const { decisions, unsupported } = parseDecisionsDetailed(specText);

  const sentences = extractSentences(issueText);
  const uniqueSentences = [...new Set(sentences)];

  const conflicts = [];
  const needsReview = [];
  const aligned = [];

  for (const decision of decisions) {
    const res = evaluateDecisionAgainstSentences(decision, sentences, uniqueSentences, meta);
    if (res.kind === 'finding') {
      if (res.finding.canonicalStatus === 'CONFLICT') conflicts.push(res.finding);
      else needsReview.push(res.finding);
    } else if (res.kind === 'aligned') {
      aligned.push(res.finding);
    }
  }

  const gaps = detectGaps(specText, issueText, meta);

  const unsupportedFindings = unsupported.map((u) =>
    buildFinding({
      issueKey: meta.issueKey || null,
      pageId: meta.pageId || null,
      pageTitle: meta.pageTitle || null,
      pageUrl: meta.pageUrl || null,
      specVersion: meta.specVersion ?? null,
      topic: u.topic || `Line ${u.lineNumber}`,
      specQuote: u.quote,
      issueQuote: 'n/a',
      status: 'UNSUPPORTED_DECISION',
      confidence: 'low',
      reasonCode: 'UNSUPPORTED_DECISION',
      reason: u.reason,
      recommendedAction: 'Rewrite the spec line using explicit "Decision: <topic> = <number> <unit>" syntax.',
      checkedAt,
    }),
  );

  let overallStatus = 'MATCH';
  if (conflicts.length > 0) overallStatus = 'CONFLICT';
  else if (needsReview.length > 0) overallStatus = 'NEEDS_REVIEW';
  else if (gaps.length > 0) overallStatus = 'GAP';
  else if (decisions.length === 0) {
    overallStatus = unsupportedFindings.length > 0 ? 'UNSUPPORTED_DECISION' : 'NO_STRUCTURED_DECISIONS';
  }

  return {
    overallStatus,
    decisions,
    conflicts,
    needsReview,
    gaps,
    aligned,
    unsupported: unsupportedFindings,
    actionable: [...conflicts, ...needsReview],
    allFindings: [...conflicts, ...needsReview, ...gaps, ...unsupportedFindings, ...aligned],
    checkedAt,
  };
}

function hasConflict(findings) {
  return (findings || []).some(
    (f) => f.status === 'conflict' || f.status === 'needs_review' || f.canonicalStatus === 'CONFLICT' || f.canonicalStatus === 'NEEDS_REVIEW',
  );
}

module.exports = {
  detectDrift,
  evaluateSpecAgainstIssue,
  hasConflict,
  hasNegation,
  hasExceptionLanguage,
  extractValueUnitFromSentence,
};
