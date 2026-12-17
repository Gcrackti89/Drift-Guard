# DriftGuard - Devpost Description (Draft)

## Inspiration
Specs say one thing, Jira tickets quietly say another. Teams ship the wrong number (like a 90-day retention when policy says 30) because no one notices the drift. DriftGuard catches that mismatch early and makes the fix safe.

## What it does
DriftGuard links a Confluence spec decision to a Jira issue and watches for conflicts.
- **Automatic check (deterministic, no AI):** On Jira issue create/update or Confluence page update, it parses explicit `Decision: <topic> = <number> <unit>` lines and compares them to the issue text. If they conflict, it posts one Jira comment with both exact quotes and the spec link.
- **Rovo agent:** In chat, DriftGuard explains which decisions apply, shows evidence, and proposes a fix. It only applies the fix after the human clearly approves.
- **Safe fix + audit:** Before writing, it re-reads the issue and spec and aborts if anything changed. It updates only the conflicting value, posts an audit comment (who approved, old/new value, spec version), and re-runs detection.

## How we built it
- Atlassian Forge app (Node.js 22, JavaScript).
- Forge modules: Rovo agent + actions (`get-issue`, `get-spec`, `get-constraints`, `apply-fix`, `hello`), Jira/Confluence triggers, Forge storage (KVS) for duplicate/loop guards.
- Pure drift-detection logic (`src/drift.js`) with Jest unit tests.
- No Forge LLM APIs and no external servers.

## How it uses Forge and Rovo
- **Forge triggers:** `avi:jira:created:issue`, `avi:jira:updated:issue`, `avi:confluence:updated:page` run deterministic checks.
- **Forge APIs:** Jira/Confluence REST via `@forge/api` (`asUser` for reads/actions, app context for trigger checks), `@forge/kvs` for dedupe.
- **Rovo:** A Rovo agent uses actions to fetch evidence and can call `apply-fix` only after explicit user approval in the conversation.

## Challenges we ran into
- Avoiding false positives (negations, unrelated numbers) while keeping v1 simple.
- Preventing comment loops/duplicates from trigger events.
- Updating only the conflicting value while preserving Jira description formatting (ADF).

## Accomplishments that we're proud of
- A fully working end-to-end flow: detect -> evidence comment -> human-approved fix -> audit -> re-check.
- Deterministic detection with tests (including unit conversion and negation cases).
- Safety guards: least-privilege scopes, re-read-before-write, no silent changes.

## What we learned
Small, explicit spec formats make automation reliable. Human approval and audit trails are essential for trust.

## What's next
- Support more decision formats and languages.
- Optional read-only MCP exposure for constraints.
- Richer UI and multi-issue dashboards.

## Limitations (honest)
- v1 only detects explicit lines: `Decision: <topic> = <number> <unit>`.
- Supports days/hours/weeks/months/percent; months are not converted to days.
- English text/numbers only in v1.
