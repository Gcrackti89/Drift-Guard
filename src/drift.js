const {
  normalizeTopic,
  normalizeUnit,
  isTimeUnit,
  valuesEqual,
  compareNumericWithOperator,
  normalizeCategoricalValue,
} = require('./domain/normalizers');
const { parseDecisions, parseDecisionsDetailed } = require('./domain/parser');
const { hashFinding, stableHash, buildFinding } = require('./domain/finding');
const { detectGaps, extractSentences, findTopicInSentence } = require('./domain/gap-engine');
const {
  detectDrift,
  evaluateSpecAgainstIssue,
  hasConflict,
  hasNegation,
  hasExceptionLanguage,
  extractValueUnitFromSentence,
} = require('./domain/drift-engine');

module.exports = {
  detectDrift,
  evaluateSpecAgainstIssue,
  parseDecisions,
  parseDecisionsDetailed,
  hasConflict,
  hasNegation,
  hasExceptionLanguage,
  extractValueUnitFromSentence,
  extractSentences,
  findTopicInSentence,
  normalizeTopic,
  normalizeUnit,
  valuesEqual,
  compareNumericWithOperator,
  normalizeCategoricalValue,
  detectGaps,
  hashFinding,
  stableHash,
  buildFinding,
  isTimeUnit,
};
