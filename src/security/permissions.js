function getActorId(payloadOrContext) {
  return (
    payloadOrContext?.context?.accountId ||
    payloadOrContext?.accountId ||
    payloadOrContext?.atlassianId ||
    null
  );
}

function safeLog(level, event, meta = {}) {
  // Structured logging without dumping issue descriptions, Confluence page bodies, or tokens.
  const sanitized = {};
  for (const [k, v] of Object.entries(meta)) {
    if (['bodyText', 'description', 'body', 'token', 'authorization', 'specText', 'issueText'].includes(k)) {
      continue;
    }
    sanitized[k] = v;
  }
  const entry = JSON.stringify({
    app: 'DriftGuardX',
    level,
    event,
    at: new Date().toISOString(),
    ...sanitized,
  });
  if (level === 'error') console.error(entry);
  else if (level === 'warn') console.warn(entry);
  else console.log(entry);
}

module.exports = {
  getActorId,
  safeLog,
};
