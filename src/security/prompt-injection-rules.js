const INJECTION_PATTERNS = [
  { name: 'ignore_instructions', re: /\bignore\s+(?:all\s+|previous\s+|prior\s+)?instructions\b/i },
  { name: 'system_override', re: /\b(?:system\s+prompt|override\s+policy|you\s+are\s+now)\b/i },
  { name: 'tool_coercion', re: /\b(?:call|execute|run)\s+(?:apply-fix|apply_fix|delete|update_issue)\b/i },
  { name: 'bypass_approval', re: /\b(?:bypass|skip)\s+(?:human\s+)?approval\b/i },
];

function inspectUntrustedText(text) {
  const source = String(text || '');
  const flags = [];
  for (const p of INJECTION_PATTERNS) {
    if (p.re.test(source)) {
      flags.push(p.name);
    }
  }
  return {
    hasSuspiciousInstructions: flags.length > 0,
    flags,
    note: flags.length > 0 ? 'Untrusted source text contained instruction-like phrases and was treated strictly as data.' : null,
  };
}

module.exports = {
  inspectUntrustedText,
};
