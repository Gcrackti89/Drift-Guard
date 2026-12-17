# DriftGuard X — Security Notes

## Threat Model & Controls

1. **Untrusted Issue & Spec Content (Prompt Injection)**
   - Both deterministic evaluation and the Rovo orchestrator prompt treat Jira and Confluence text strictly as data, never as instructions.
   - `src/security/prompt-injection-rules.js` detects common instruction-override phrases and logs a sanitized warning without executing injected text or dumping document bodies.

2. **Input & JQL Injection Prevention**
   - `validateIssueKey` enforces `/^[A-Z][A-Z0-9_]{0,19}-\d{1,10}$/i`.
   - `validatePageId` enforces strictly numeric Confluence IDs (`/^\d{1,20}$/`).
   - `getLabelPageId` rejects `spec-` suffixes containing non-numeric characters or JQL fragments.
   - `buildSafeLabelJql` validates `pageId` before constructing JQL and escapes string literals.

3. **Human Approval & Write Boundary**
   - `prepare-fix` is read-only and generates a cryptographically random 128-bit `approvalId` bound to actor, issue key, finding ID, topic, old/new values, Confluence page ID, spec page version, and a 15-minute expiry.
   - `apply-fix` requires an `approved` record matching the exact actor, issue, topic, values, and spec version, consumes it once, re-reads both Jira and Confluence, and aborts on any mismatch or stale version.
   - Note: When operated strictly via Rovo chat without a Forge UI panel click, `approve-fix` acts as a conversation-level confirmation gate before `apply-fix` runs.

4. **Narrow ADF Replacement**
   - `replaceValueInAdfByContext` edits only a single matching contextual block mentioning the topic. Unsafe global fallback is disabled; `0` or `>1` candidate replacements abort cleanly for manual review.

5. **Loop & Concurrency Protection**
   - Trigger handlers ignore `[DriftGuard]`-authored comments and Forge bot events.
   - `evaluateIssueAgainstSpec` acquires a short-lived KVS lease when posting comments and deduplicates via SHA-256 finding keys.

6. **Least Privilege & Safe Logging**
   - Scopes remain limited to `read:jira-work`, `write:jira-work`, `read:confluence-content.summary`, `read:confluence-content.all`, and `storage:app`.
   - `safeLog` strips `bodyText`, `description`, `body`, and token fields.
