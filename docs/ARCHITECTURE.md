# DriftGuard X — Architecture

## Overview

DriftGuard X is an Atlassian Forge Node.js 22 application designed around deterministic-first specification checking, bounded context retrieval, coordinated Rovo specialist workflows, and backend-enforced remediation safety.

```text
Jira / Confluence Events
        │
        ▼
Forge Trigger Handlers (src/index.js)
        │
        ▼
Evaluation Service (src/services/evaluate-issue.js)
        ├──► Context Retrieval (src/services/retrieve-context.js)
        ├──► Domain Parser & Normalizers (src/domain/parser.js, normalizers.js)
        ├──► Drift & Gap Engines (src/domain/drift-engine.js, gap-engine.js)
        └──► Prompt-Injection Inspection (src/security/prompt-injection-rules.js)
        │
        ▼
Forge KVS Repositories (src/storage/)
        ├──► Jira Evidence Comment
        ├──► Rovo Orchestrator & Specialist Workflows (src/agents/)
        └──► UI Resolver Layer (src/ui/resolvers.js, dashboard-data.js)
        │
        ▼
Human Approval Flow (prepare-fix ─► approve-fix ─► apply-fix)
        ├──► Backend Approval Guard (src/security/approval-guard.js)
        ├──► Live Re-read & Unique ADF Edit (src/adapters/jira.js)
        └──► Audit Record + Post-Fix Verification (src/services/post-fix-check.js)
```

## Module Responsibilities

- `src/domain/`: Pure, side-effect-free parsing, normalization, SHA-256 finding IDs, drift detection, and gap detection.
- `src/adapters/`: Jira and Confluence REST wrappers with input validation, pagination, bounded GET retries (`429`/`5xx`), and safe contextual ADF replacement. Bitbucket adapter is disabled (`not_connected`).
- `src/storage/`: Forge KVS persistence for compact summaries, issue-to-spec links, one-time approval requests, audit history, comment dedupe markers, and trigger concurrency leases.
- `src/security/`: Issue key / page ID / JQL validation, prompt-injection indicator detection, structured safe logging, and approval token enforcement.
- `src/services/`: Orchestration pipelines (`evaluate-issue`, `retrieve-context`, `verify-finding`, `impact-analysis`, `fix-preview`, `apply-fix`, `post-fix-check`).
- `src/agents/`: Single Rovo orchestrator prompt and modular specialist workflow wrappers.
- `src/ui/`: `dashboard-data.js` and `resolvers.js` providing real backend data for Jira panel integration.
