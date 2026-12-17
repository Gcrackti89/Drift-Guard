# DriftGuard X — Demo Video Script (2–3 Minutes)

## 0:00–0:20 — Problem
- Show Confluence page `"Payment Spec"`:
  - `Decision: Payment data retention = 30 days`
  - `Requirement: API timeout must be 5 seconds`
- Show Jira issue `PAY-1` with label `spec-123456` and description `"Set payment data retention to 90 days."`
- Narration: "Specs and Jira tickets drift silently. DriftGuard X catches conflicts and missing decision coverage before code ships."

## 0:20–0:50 — Automatic Deterministic Detection (No AI)
- Save/update `PAY-1`.
- Show the `[DriftGuard]` Jira comment posted automatically:
  - `Status: CONFLICT` (`30 days` vs `90 days`, exact quotes from both sources, spec version & link)
  - `Missing decision coverage (GAP): API timeout (5 seconds)`
- Narration: "Triggers run deterministic JavaScript—no LLM needed—with KVS concurrency leases and dedupe so comments never repeat."

## 0:50–1:30 — Rovo Specialist Workflows & Verification
- Open Rovo chat (`DriftGuard X`) and ask: `"Check PAY-1 for drift and gaps"`
- Show the agent calling live actions (`evaluate-issue`, `verify-finding`, `impact-analysis`) and explaining the conflict vs gap with exact quotes.
- Narration: "DriftGuard X separates confirmed conflicts from coverage gaps and challenges false positives before proposing any change."

## 1:30–2:15 — Preview, Human Approval, Narrow Fix, & Audit
- Ask: `"Prepare a fix preview for Payment data retention"`
- Agent calls `prepare-fix` and shows preview + `approvalId`: replacing `90 days` with `30 days` in `description`.
- Explicitly confirm: `"Yes, apply the fix."`
- Agent calls `approve-fix` and `apply-fix`:
  - Re-reads both Jira and Confluence
  - Verifies unique ADF target replacement
  - Updates `90 days` → `30 days` while preserving formatting
  - Posts `[DriftGuard] Fix applied (human-approved)` audit comment and re-runs detection (`0` remaining conflicts).

## 2:15–2:40 — Safety & Verification Close
- Briefly mention safety guards: prompt-injection phrases treated as data, negations/months-vs-days flagged as `NEEDS_REVIEW`, and `npm test` passing 54/54 tests across 7 suites.
- Close: "DriftGuard X — keep Jira aligned with approved Confluence decisions with evidence, verification, and human control."
