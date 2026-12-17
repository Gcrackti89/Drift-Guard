# DriftGuard X (Codegeist 2026)

**Autonomous Specification & Engineering Intelligence for Jira and Confluence**

DriftGuard X continuously checks whether Jira work stays aligned with approved Confluence decisions. It detects conflicting values, missing decision coverage (`GAP`), and ambiguous/negated requirements (`NEEDS_REVIEW`); surfaces exact quotes and page versions; coordinates specialist Rovo workflows; and applies narrow, ADF-safe remediations only after explicit approval and backend verification.

## What is Implemented

- **Deterministic Drift & Gap Engine (`src/domain/`):**
  - Parses explicit structured lines: `Decision:`, `Requirement:`, `Constraint:`, and `Policy:` (numeric with units `seconds`/`minutes`/`hours`/`days`/`weeks`/`months`/`percent`, unitless counts, categorical tokens like `AES-256`, and booleans).
  - Separates `CONFLICT`, `GAP`, `NEEDS_REVIEW`, `UNSUPPORTED_DECISION`, `SOURCE_UNAVAILABLE`, and `MATCH`.
  - Months are **never** converted to days (`NEEDS_REVIEW`). Negation and exception wording (`unless`, `except`, `temporarily`) are flagged for human review.
  - Stable SHA-256 finding IDs (`src/domain/finding.js`).
- **Context Retrieval (`src/services/retrieve-context.js`, `src/adapters/confluence.js`):**
  - Supports backward-compatible `spec-<pageId>` Jira labels and saved KVS links (`link-spec`).
  - Bounded Confluence CQL candidate search (`search-spec-candidates`) returns at most 3 ranked candidates with match reasons (never picks solely by recency).
- **Coordinated Rovo Specialist Workflows (`manifest.yml`, `src/agents/`):**
  - Single primary Rovo orchestrator (`DriftGuard X`) coordinating retrieval (`get-issue`, `get-spec`, `search-spec-candidates`, `link-spec`), drift/gaps (`evaluate-issue`, `get-constraints`), verification (`verify-finding`), impact (`impact-analysis`), and safe remediation (`prepare-fix`, `approve-fix`, `apply-fix`).
- **Safe Remediation & Audit Trail (`src/services/fix-preview.js`, `src/services/apply-fix.js`, `src/security/approval-guard.js`):**
  - `prepare-fix` creates a read-only preview and a one-time, 15-minute `ApprovalRequest` tied to actor, issue key, topic, old/new values, and Confluence page version.
  - `apply-fix` validates and consumes the `approved` record, re-reads both Jira and Confluence, requires a **single unique** contextual ADF/text replacement (no unsafe global fallback), posts an audit comment, stores compact audit history, and re-runs detection.
- **Hardening (`src/security/`, `src/adapters/`, `src/storage/`):**
  - Strict issue key and numeric page ID validation, safe JQL escaping, paginated Jira search (`>50` issues), bounded GET retry/backoff (`429`/`5xx`), concurrency lease + KVS comment dedupe, and prompt-injection flagging (`Treated as data, not instructions`).
- **UI Resolver Backend (`src/ui/`):**
  - `dashboard-data.js` and `resolvers.js` implement `getSpecificationHealth`, `previewFix`, `approveAndApplyFix`, and `linkSpec` ready for a Jira UI panel frontend.

## Architecture

```text
Jira / Confluence Events ──► Forge Triggers (onIssueEvent / onPageEvent)
                                   │
                                   ▼
                        Evaluation Pipeline (src/services/)
             ┌─────────────────────┼─────────────────────┐
             ▼                     ▼                     ▼
     Context Retrieval     Domain Drift + Gap    Verification & Impact
   (spec-<id> / KVS link)  (CONFLICT/GAP/REVIEW) (negation/links/stale)
             └─────────────────────┼─────────────────────┘
                                   ▼
                  Forge KVS (Summary, Audit, Dedupe, Lease)
                        │                     │
                        ▼                     ▼
              Jira Evidence Comment     Rovo Orchestrator & UI Resolvers
                                              │
                                              ▼
                          prepare-fix ─► approve-fix ─► apply-fix
                     (re-read + unique ADF edit + audit + re-check)
```

## Setup & Deployment

### Requirements
- Node.js 22 LTS + npm
- Forge CLI (`npm install -g @forge/cli`)
- Atlassian Cloud site with Jira + Confluence + Rovo enabled

### Local Tests (no Forge tenant required)
```bash
npm install
npm test
node test-drift.js
```

### Register, Deploy, and Install
> Note: `manifest.yml` ships with a placeholder `app.id` (`00000000-0000-0000-0000-000000000000`). Run `forge register` first.

```bash
forge login
forge register
forge lint
forge deploy
forge install   # install to Jira
forge install   # install to Confluence
```

For sharing an installation link (e.g., Codegeist judging):
```bash
forge deploy -e production
```
Then open `https://developer.atlassian.com/console/myapps` → **Distribution** → **Edit** → **Sharing**.

## Sample Data for Testing

1. Create a Confluence page `"Payment Spec"` containing:
   - `Decision: Payment data retention = 30 days`
   - `Requirement: API timeout must be 5 seconds`
2. Create Jira issue `PAY-1` with label `spec-<pageId>` and description:
   - `Set payment data retention to 90 days.`
3. Save `PAY-1` → automatic check posts `[DriftGuard]` comment showing the `CONFLICT` (`30 days` vs `90 days`) and `GAP` (`API timeout`).
4. In Rovo chat (`DriftGuard X`):
   - `"Check PAY-1 for drift and gaps"`
   - `"Prepare a fix preview for Payment data retention"`
   - `"Yes, apply the fix"` → confirms `approve-fix` and `apply-fix`, updates `90 days` → `30 days` in ADF, posts audit comment, and verifies `0` remaining conflicts.

## Current Limitations & Future Work

- **Frontend Panel:** Backend resolvers exist in `src/ui/`, while the Forge frontend package (`@forge/bridge` / `@forge/react`) is not bundled in `manifest.yml` yet.
- **Approval Boundary in Rovo Chat:** `apply-fix` enforces a persisted, one-time `ApprovalRequest` record on the backend; when invoked from Rovo chat without a Forge UI panel click, `approve-fix` relies on explicit conversational confirmation first.
- **English & Explicit Syntax:** Evaluates explicit `Decision:` / `Requirement:` / `Constraint:` / `Policy:` lines in English; free-form prose specs are not guessed.
- **Bitbucket & MCP:** Bitbucket adapter (`src/adapters/bitbucket.js`) is disabled (`not_connected`), and optional `rovo:mcp` exposure is deferred until real-tenant validation of P0.

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Security Notes](docs/SECURITY.md)
- [Test Plan](docs/TEST_PLAN.md)
- [Demo Scenarios](docs/DEMO_SCENARIOS.md)
- [Privacy Policy](PRIVACY.md)
- [Demo Script](DEMO_SCRIPT.md)
- [Devpost Draft](DEVPOST.md)

## License

MIT — see [LICENSE](LICENSE).
