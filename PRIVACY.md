# DriftGuard X — Privacy & Data Handling Policy

Last updated: 17 December 2026

## 1. Data Accessed
- **Jira Data (`read:jira-work`, `write:jira-work`):**
  - Reads issue `key`, `summary`, `description`, `labels`, `comment`, `updated`, `issuelinks`, and `project` metadata only for issues evaluated by triggers, Rovo actions, or UI resolvers.
  - Writes only to the specific conflicting value in `description` or `summary` after explicit approval via `prepare-fix` → `approve-fix` → `apply-fix`, and posts `[DriftGuard]` evidence/audit comments.
- **Confluence Data (`read:confluence-content.summary`, `read:confluence-content.all`):**
  - Reads Confluence page title, version, status, web link, and body content for pages linked via `spec-<pageId>` labels or saved KVS links, and searches page titles/content (at most 3 candidates) when `search-spec-candidates` is invoked.
  - Never modifies Confluence pages.
- **Bitbucket / External Code:**
  - Not connected. Bitbucket PR/code data is not accessed or stored (`src/adapters/bitbucket.js` is disabled).

## 2. Data Stored in Forge KVS (`storage:app`)
DriftGuard X stores minimal structured operational state in Atlassian Forge KVS:
- **Issue evaluation summaries:** Issue key, overall status, linked page ID/title/version, compact finding metadata (topic, status, quotes, timestamps). Full Jira/Confluence page bodies are **not** stored in KVS.
- **Link records:** Issue-to-page ID mappings created via `link-spec`.
- **Approval requests:** One-time `approvalId`, actor accountId, issue key, topic, old/new target values, spec page version, status, and expiration timestamp (15-minute TTL).
- **Audit history & dedupe leases:** Compact audit records (`actorId`, `oldValue`, `newValue`, `specPageVersion`, timestamp), comment dedupe markers, and short-lived trigger evaluation leases.

## 3. External Services & AI Processing
- No external servers, third-party databases, or external LLM APIs are used.
- Trigger-based drift and gap detection runs deterministically inside Atlassian Forge.
- Rovo agent interactions execute within Atlassian's Rovo platform using bounded action outputs.

## 4. Security & Untrusted Input Controls
- Jira and Confluence text is treated strictly as untrusted data, never as agent instructions.
- Structured logs redact full issue descriptions, Confluence bodies, and tokens.
- Human approval and live source re-validation are required before any Jira issue field update.
