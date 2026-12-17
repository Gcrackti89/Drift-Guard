# DriftGuard X — Test Plan

## Automated Test Suites (`npm test`)

1. **Domain Tests (`tests/drift.test.js`, `tests/gate-phase3.test.js`, `tests/domain/domain-upgrade.test.js`)**
   - Equal values, equivalent time units (`seconds`/`minutes`/`hours`/`days`/`weeks`), decimal comparisons (`99.9 percent`), categorical policies (`AES-256`), and unitless counts.
   - Months-vs-days ambiguity (`NEEDS_REVIEW`), negation (`NEEDS_REVIEW`), exception language (`NEEDS_REVIEW`), multiple candidate values (`NEEDS_REVIEW`), unrelated numbers ignored, missing topics (`GAP`), and unparseable structured lines (`UNSUPPORTED_DECISION`).
   - Deterministic SHA-256 `findingId` stability.

2. **Security & Write Guard Tests (`tests/index.test.js`, `tests/security/security-guards.test.js`)**
   - Rejection of invalid Jira issue keys, non-numeric page IDs, and malicious JQL suffixes.
   - Prompt-injection phrase detection.
   - Approval lifecycle: rejects missing, unapproved (`pending`), wrong-user, wrong-issue, stale-spec-version, expired, and reused (`consumed`) approval IDs.
   - Rejects ambiguous multi-match ADF targets and non-contextual global replacements.

3. **Service, Adapter, & Integration Tests (`tests/services/services-and-workflows.test.js`, `tests/integration/e2e-flow.test.js`)**
   - Paginated Jira search (`>50` issues via `nextPageToken`).
   - `403`/`404` Confluence access errors mapped to `SOURCE_UNAVAILABLE`.
   - Duplicate trigger comment suppression and `[DriftGuard]` loop guard.
   - Candidate spec search (max 3 candidates) and `link-spec`.
   - Specialist verification (`verifyFinding`) and impact (`impactAnalysis`, verifying Bitbucket reports `not_connected`).
   - End-to-end `panelResolver` flow: `getSpecificationHealth` → `approveAndApplyFix` → `Aligned` + audit history.

## Real-Tenant Verification Checklist (Post-Deploy)
Run after `forge register && forge deploy && forge install` on a Jira + Confluence Cloud tenant:
1. Verify `avi:jira:created:issue` / `avi:jira:updated:issue` and `avi:confluence:updated:page` triggers deliver comments without loops.
2. Verify Rovo agent `DriftGuard X` invokes `evaluate-issue`, `verify-finding`, `prepare-fix`, `approve-fix`, and `apply-fix` cleanly.
3. Verify restricted Confluence page access surfaces `SOURCE_UNAVAILABLE` rather than a false aligned state.
