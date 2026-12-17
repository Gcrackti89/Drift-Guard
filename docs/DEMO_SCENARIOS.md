# DriftGuard X — Demo Scenarios

## Scenario 1: Conflict + Gap on Jira Save
- **Confluence ("Payment Spec"):**
  - `Decision: Payment data retention = 30 days`
  - `Requirement: API timeout must be 5 seconds`
- **Jira (`PAY-1`, label `spec-123456`):**
  - `Set payment data retention to 90 days.`
- **Expected:** Automatic `[DriftGuard]` comment reports `CONFLICT` (`30 days` vs `90 days`) and `GAP` (`API timeout`).

## Scenario 2: Rovo Specialist Review & Human-Approved Fix
- Ask Rovo: `"Check PAY-1 for drift and gaps"` → shows quotes, spec version, and separates conflict from gap.
- Ask Rovo: `"Prepare a fix preview for Payment data retention"` → calls `prepare-fix`, returns `approvalId` and exact preview.
- Confirm: `"Yes, apply the fix."` → calls `approve-fix` + `apply-fix`, updates only `90 days` → `30 days` in ADF, posts audit comment, and verifies `0` conflicts remain.

## Scenario 3: Safe Handling of Ambiguity & Negation
- **Jira (`PAY-2`, label `spec-123456`):**
  - `Do not keep payment data retention for 90 days.`
- **Expected:** Flagged as `NEEDS_REVIEW` (`NEGATION_DETECTED`). `prepare-fix` refuses automated edits.
