# DriftGuard X — Devpost Submission

## Inspiration
Product and engineering teams document binding decisions in Confluence ("Payment data retention = 30 days"), yet Jira implementation tickets quietly drift ("Keep payment records for 90 days") or omit required constraints altogether. The mismatch often surfaces only during QA or production incidents. DriftGuard X catches specification drift and coverage gaps early inside Jira and Confluence without silent AI edits.

## What it does
- **Deterministic Drift & Gap Detection:** Parses explicit `Decision:`, `Requirement:`, `Constraint:`, and `Policy:` statements from Confluence specs and compares them against Jira issues—distinguishing `CONFLICT`, `GAP` (missing coverage, not a proven violation), `NEEDS_REVIEW` (negation, exceptions, month/day ambiguity, multiple values), `UNSUPPORTED_DECISION`, `SOURCE_UNAVAILABLE`, and `MATCH`.
- **Automatic Jira Trigger Checks:** On Jira issue create/update or Confluence page update, DriftGuard X runs deterministic checks (zero LLM calls) and posts one deduplicated `[DriftGuard]` evidence comment with exact quotes, spec version, and link.
- **Coordinated Rovo Specialist Workflows:** A single Rovo orchestrator (`DriftGuard X`) uses narrow Forge actions for retrieval (`search-spec-candidates`, `link-spec`), drift/gap evaluation (`evaluate-issue`), verification (`verify-finding`), impact (`impact-analysis`), and safe remediation (`prepare-fix`, `approve-fix`, `apply-fix`).
- **Safe Fix + Audit Trail:** `prepare-fix` builds a preview and one-time `ApprovalRequest` bound to actor, issue, values, and spec version. `apply-fix` validates and consumes the approval, re-reads both Jira and Confluence, requires a single unique contextual ADF edit, posts an audit comment, and re-runs detection.

## How we built it
- **Platform:** Atlassian Forge (Node.js 22), `@forge/api`, `@forge/kvs`, Rovo Agent & Actions.
- **Modular Architecture:** Separated into `src/domain/` (parser, normalizers, SHA-256 findings, drift & gap engines), `src/services/` (evaluation, retrieval, verification, impact, preview, apply, post-fix check), `src/adapters/` (Jira paginated REST & Confluence REST), `src/storage/` (KVS repositories & concurrency leases), `src/security/` (input/JQL validation, prompt-injection inspection, approval guard), `src/agents/`, and `src/ui/`.
- **Testing:** Automated Jest test suite (`npm test`) covering 54 tests across 7 suites (domain edge cases, security/approval rejection paths, adapter pagination/error handling, and end-to-end resolver flow).

## Challenges we ran into
- Avoiding false positives on decimal numbers (sentence splitting without breaking `99.9`), negations, exception wording, and months-vs-days conversions.
- Preventing duplicate trigger comments under concurrent events (addressed with KVS leases + deterministic SHA-256 dedupe keys).
- Rejecting ambiguous ADF edits instead of falling back to unsafe global replacements.

## Honest Limitations & What's Next
- **UI Panel:** Backend UI resolver functions (`src/ui/resolvers.js`) are implemented and tested; wiring a live Forge Custom UI / UI Kit panel into `manifest.yml` requires installing `@forge/bridge` / `@forge/react` and real-tenant testing.
- **Approval Gate:** When triggered solely via Rovo chat, `approve-fix` is a conversation-level confirmation before backend `apply-fix` enforcement; pairing with a clickable Forge UI confirmation panel strengthens the boundary.
- **Future Work:** Optional read-only `rovo:mcp` tools and Bitbucket PR context (currently disabled in `src/adapters/bitbucket.js`) after real-tenant P0 validation.
