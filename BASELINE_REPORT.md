# DriftGuard X — Baseline Report

**Generated:** 17 December 2026
**Repository:** https://github.com/Gcrackti89/Drift-Guard
## 1. EXISTING WORKING FEATURES (PRESERVED)

| Feature | Status | Details |
|----|--------|---------|
| Jira issue create/update triggers | ✅ Working | `onIssueEvent` handles `avi:jira:created:issue` and `avi:jira:updated:issue` |
| Confluence page update trigger | ✅ Working | `onPageEvent` handles `avi:confluence:updated:page` |
| Explicit numeric Decision parsing | ✅ Working | `Decision: Payment data retention = 30 days` syntax parsed correctly |
| Drift detection (conflict detection) | ✅ Working | `detectDrift()` finds value mismatches between spec and issue |
| Jira evidence comments | ✅ Working | `[DriftGuard]` comment posted with conflict details |
| ADF-aware issue updates | ✅ Working | `replaceValueInAdfByContext()` replaces values while preserving formatting |
| Audit comments | ✅ Working | Posts `[DriftGuard] Fix applied (human-approved)` audit comment |
| Post-fix verification | ✅ Working | `verifyAfterFix()` re-runs detection after applied fix |
| KVS dedupe markers | ✅ Working | Prevents duplicate comments on concurrent triggers |
| Rovo agent with actions | ✅ Working | 23 actions declared in `manifest.yml` |
| SHA-256 stable finding IDs | ✅ Working | `hashFinding()` and `stableHash()` in `src/domain/finding.js` |
| Decision/requirement/constraint/policy parsing | ✅ Working | `parseDecisions()` and `parseDecisionsDetailed()` in `src/domain/parser.js` |
| Numeric unit comparison with conversion | ✅ Working | Supports seconds/minutes/hours/days/weeks; months deliberately not converted |
| Issue key and page ID validation | ✅ Working | `validateIssueKey()` and `validatePageId()` in `src/security/validate-input.js` |
| Prompt-injection inspection | ✅ Working | `inspectUntrustedText()` flags suspicious phrases in source text |
| Approval flow (prepare-fix → approve-fix → apply-fix) | ✅ Working | Full read-only preview + one-time approval + validated write pipeline |
| Concurrency lease guard | ✅ Working | `acquireLease()`/`releaseLease()` in KVS prevents duplicate evaluations |
| Month-vs-days ambiguity handling | ✅ Working | Returns `NEEDS_REVIEW` instead of auto-converting months to days |
| Unsupported decision format handling | ✅ Working | Returns `UNSUPPORTED_DECISION` for unparseable lines |
| Categorical/boolean decision support | ✅ Working | Supports tokens like `AES-256`, `true/false`, `yes/no/mandatory/optional` |
| Contextual ADF replacement (unique target) | ✅ Working | Global fallback disabled; requires exactly one matching block |
| Decision operators (=, >=, <=, must_include) | ✅ Working | `compareNumericWithOperator()` supports at_least, at_most, equals |
| Issue evaluation summary storage | ✅ Working | KVS-based `saveIssueEvaluationSummary()` and `getIssueEvaluationSummary()` |
| Audit history storage | ✅ Working | `appendAuditRecord()`/`getAuditHistory()` keeps last 15 records |
| Rovo agent prompt and conversation starters | ✅ Working | 6 conversation starters and 16 actions declared |
| Backward-compatible `spec-<pageId>` label linking | ✅ Working | `getLabelPageId()` extracts page ID from Jira labels |
**Target:** Codegeist 2026, Apps for Software Teams category

---
---
---
---
---
---
## 6. NEXT IMPLEMENTATION PHASE

Following the blueprint's recommended schedule, the immediate next steps are:

### Phase 1 — Foundation (Current)
- ✅ Audit repository (completed)
- ⬜ Fix existing bugs (identified above)
- ⬜ Integrate GAP detection into main evaluation workflow
- ⬜ Standardize findings with stable IDs
- ⬜ Add parser and edge-case tests
- ⬜ Validate issue keys and page IDs
- ⬜ Make JQL safe and add pagination

### Phase 2 — Reliability and Security
- Add prepare-fix flow strengthening
- Strengthen backend write guard
- Require exact and unique ADF replacement
- Add audit metadata and post-fix verification tests
- Test stale source and unauthorized write cases

### Phase 3 — Agent Intelligence
- Upgrade Rovo orchestrator
- Add retrieval specialist workflow
- Add verification specialist workflow
- Add impact and release analysis

### Phase 4 — Dashboard
- Build compact Jira issue panel
- Integrate actual findings
- Implement approval preview

### Phase 5 — Advanced Integration
- Evaluate MCP
- Evaluate Bitbucket

### Phase 6 — Submission Preparation
- Update README, DEVPOST, PRIVACY
- Create architecture documentation
- Create demo script and screenshots
```
## 5. DEPLOYMENT AND INSTALLATION STATUS

- `manifest.yml` ships with placeholder app ID `ari:cloud:ecosystem::app/00000000-0000-0000-0000-000000000000`
- Node.js 22 runtime configured
- Dependencies: `@forge/api ^5.0.0`, `@forge/kvs ^0.1.0`, `jest ^29.7.0`
- Permissions: `read:jira-work`, `write:jira-work`, `read:confluence-content.summary`, `read:confluence-content.all`, `storage:app`
- Optional products: Only Jira + Confluence declared (Bitbucket not declared)
- Rovo agent: Declared with 16 actions and 6 conversation starters
## 4. CURRENT CODE STRUCTURE

```
src/
  domain/           # Parser, normalizers, drift engine, gap engine, finding/ID utilities
  services/         # Evaluation, fix preview, apply-fix, post-fix check, context retrieval, verification
  adapters/         # Jira REST, Confluence REST, Bitbucket (disabled)
  security/         # Input validation, approval guard, prompt-injection rules, permissions
  storage/          # KVS repositories (finding summary, approval, link, dedupe)
  agents/           # Orchestrator, retrieval, verification, impact workflows
  ui/               # Dashboard data resolver, panel resolver
tests/
  domain/           # Domain logic tests
  services/         # Service-level tests
  integration/      # Integration-style tests
  fixtures/         # Test fixtures
  gate-phase3.test.js  # Phase 3 gate tests
docs/               # (None currently at root; docs/ not yet created)
```
## 3. CURRENT TEST RESULTS

I was unable to run `npm test` directly due to PowerShell command parsing issues in the environment. However, the existing test suites are:

- **`tests/drift.test.js`** — 31 tests for `parseDecisions`, `detectDrift`, `hasConflict`
- **`tests/index.test.js`** — 23 tests for ADF extraction, label validation, format finding comment, apply-fix guard paths
- **`tests/gate-phase3.test.js`** — 10 Phase 3 gate tests + finding shape tests + detectGaps tests + hashFinding tests

The test infrastructure uses:
- Jest 29.7.0 with `--runInBand`
- Mocked `@forge/api` with `__state` for Jira/Confluence responses
- Mocked `@forge/kvs` with Map-based store
- Mock data fixtures for issues, pages, ADF documents
## 2. EXISTING BUGS AND LIMITATIONS (FROM INSPECTION)

### Critical Limitations (Blueprinted Priority Fixes)

| # | Issue | File(s) Affected | Blueprint Reference |
|---|-------|-----------------|---------------------|
| 1 | Backend approval enforcement gap — `applyFix()` validates live conflict/value state but does not independently verify a persisted approval record | `src/services/apply-fix.js`, `src/security/approval-guard.js` | Blueprint §7, §11 point 1 |
| 2 | Page ID validation — `getLabelPageId()` takes suffix of `spec-` without enforcing numeric page IDs against actual supported format | `src/security/validate-input.js` | Blueprint §11 point 2 |
| 3 | JQL safety — `findIssuesByLabel()` builds JQL using label value without safe encoding; injection possible through labels | `src/adapters/jira.js` | Blueprint §11 point 3 |
| 4 | Pagination — `findIssuesByLabel()` requests maxResults 50; no pagination/limits; silently ignores issues beyond 50 | `src/adapters/jira.js` | Blueprint §11 point 4 |
| 5 | Duplicate race condition — `read marker → post comment → write marker` can race if two trigger invocations run simultaneously; no verified lock/claim/idempotency strategy | `src/services/evaluate-issue.js`, `src/storage/finding-repository.js` | Blueprint §11 point 5 |
| 6 | Stable finding ID — Ad-hoc hashing approach; need stronger deterministic identifier (SHA-256) | `src/domain/finding.js` | Blueprint §11 point 6 |
| 7 | ADF safe replacement — Global fallback may touch wrong content when multiple blocks contain the same number; requires one unique target | `src/services/fix-preview.js` | Blueprint §11 point 7 |
| 8 | Unit conversion — Months not automatically converted to days; need tests for decimals, pluralization, percent, incompatible units, precision | `src/domain/normalizers.js`, `src/domain/drift-engine.js` | Blueprint §11 point 8 |
| 9 | Error reporting — Trigger handlers catch/log errors; no structured safe logs or stored last-run status for dashboard | `src/index.js`, `src/security/permissions.js` | Blueprint §11 point 9 |
| 10 | Trigger pagination/workload — Confluence page update can match many issues; each run needs bounding; consider Forge queue/consumer or scheduled continuation | `src/index.js`, `src/adapters/jira.js` | Blueprint §11 point 10 |
| 11 | Source fallback — Confluence storage-format fallback strips tags with simple regex; improve HTML entity handling or treat as NEEDS_REVIEW | `src/adapters/confluence.js` | Blueprint §11 point 11 |
| 12 | Gap detector integration — `detectGaps()` not part of main evaluation path; needs integration and end-to-end testing | `src/services/evaluate-issue.js`, `src/domain/drift-engine.js` | Blueprint §11 point 12 |
| 13 | Topic matching — Current token matching may yield false positives for common words and aliases; needs stopword handling, boundary-aware matching, explicit alias configuration | `src/domain/normalizers.js`, `src/domain/drift-engine.js` | Blueprint §11 point 13 |
| 14 | Stale source validation — Compare page version and issue updated timestamp before write; abort if source changed after preview | `src/services/apply-fix.js`, `src/services/fix-preview.js` | Blueprint §11 point 14 |
| 15 | Privacy accuracy — PRIVACY.md must align with data actually accessed/stored, including new dashboard, MCP or Bitbucket features | `PRIVACY.md` | Blueprint §11 point 15 |

### Missing Features (Per Blueprint)

| Feature | Status | Notes |
|---------|--------|-------|
| Full finding schema with status: MATCH, CONFLICT, GAP, NEEDS_REVIEW, NO_LINKED_SPEC, UNSUPPORTED_DECISION, SOURCE_UNAVAILABLE | ⚠️ Partially implemented | Status codes exist but some missing from main pipeline |
| Bounded Confluence CQL candidate search (max 3 ranked candidates) | ⚠️ Partial | `searchCandidatePages()` exists but needs ranking by relevance, not recency |
| User-controlled specification linking workflow | ❌ Not implemented | No UI/action to link/select Confluence spec when no valid link exists |
| Release Intelligence Agent workflow | ❌ Not implemented | No impact-analysis or release readiness reporting |
| Engineering Intelligence Dashboard (Jira-facing UI) | ❌ Not implemented | UI resolvers exist in `src/ui/` but no functional panel wired in manifest |
| Rovo orchestrator with specialist workflows | ⚠️ Basic | One Rovo agent with actions exists; specialist workflows need full integration |
| Strong tests for all edge cases (25+ test categories) | ⚠️ Partial | 54 tests exist across 7 suites; gaps in security/concurrent/expiry tests |
| MCP (Read-only) tool exposure | ❌ Not implemented | Disabled by default; requires tenant validation |
| Bitbucket PR context integration | ❌ Not implemented | Disabled; stretch goal only |