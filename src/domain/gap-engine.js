const { parseDecisions } = require('./parser');
const { getSignificantWords, normalizeTopic } = require('./normalizers');
const { buildFinding, stableHash } = require('./finding');

function extractSentences(text) {
  return String(text || '')
    .split(/(?<!\d)\.(?!\d)|[;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function findTopicInSentence(sentence, topic) {
  const topicWords = getSignificantWords(topic);
  const sentNorm = normalizeTopic(sentence);
  if (!topicWords.length || !sentNorm) return false;
  return topicWords.every((w) => sentNorm.includes(w));
}

function detectGaps(specText, issueTexts, sourceMeta = {}) {
  const decisions = parseDecisions(specText);
  if (decisions.length === 0) return [];

  const allIssueText = Array.isArray(issueTexts) ? issueTexts.join('\n') : String(issueTexts || '');
  const sentences = extractSentences(allIssueText);
  const gaps = [];
  const checkedAt = sourceMeta.checkedAt || new Date().toISOString();

  for (const decision of decisions) {
    const mentioned = sentences.some((s) => findTopicInSentence(s, decision.topic));
    if (!mentioned) {
      const gapId = `gap:${stableHash([sourceMeta.issueKey, sourceMeta.pageId, decision.topic, decision.rawValue, sourceMeta.specVersion], 16)}`;
      const finding = buildFinding({
        issueKey: sourceMeta.issueKey || null,
        pageId: sourceMeta.pageId || null,
        pageTitle: sourceMeta.pageTitle || null,
        pageUrl: sourceMeta.pageUrl || null,
        specVersion: sourceMeta.specVersion ?? null,
        topic: decision.topic,
        specValue: decision.rawValue,
        issueValue: null,
        specQuote: decision.quote,
        issueQuote: 'not found',
        status: 'GAP',
        confidence: 'high',
        reasonCode: 'MISSING_DECISION_COVERAGE',
        reason: 'Spec decision topic is not mentioned in this Jira issue (gap does not prove violation).',
        recommendedAction: 'Confirm whether this spec decision applies to the issue and document it explicitly.',
        checkedAt,
      });

      gaps.push({
        ...finding,
        id: gapId,
        status: 'gap',
        detectedAt: checkedAt,
      });
    }
  }

  return gaps;
}

module.exports = {
  detectGaps,
  extractSentences,
  findTopicInSentence,
};
