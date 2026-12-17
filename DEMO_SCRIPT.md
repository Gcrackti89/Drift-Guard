# DriftGuard - Demo Video Script (under 3 minutes)

**Target length:** 2:30

## 0:00-0:15 - Problem
- Show a Confluence spec page: "Decision: Payment data retention = 30 days".
- Show a Jira issue: "Set payment data retention to 90 days" with label `spec-<pageId>`.
- Say: "Specs and tickets drift. DriftGuard catches it and fixes it safely."

## 0:15-0:45 - Automatic detection (no AI)
- Edit/save the Jira issue (or create it).
- Show the Jira comment posted by DriftGuard:
  - Status CONFLICT, topic, spec says 30 days, issue says 90 days.
  - Exact quotes from both sources + spec link.
- Say: "The trigger runs deterministic code, no LLM."

## 0:45-1:30 - Rovo agent explains
- Open Rovo chat and ask: "Check this issue for drift" (mention the issue key).
- Show the agent response with evidence (both quotes, link).
- Ask: "Explain the conflict and suggest a fix."
- Agent proposes changing 90 days to 30 days and asks for approval.

## 1:30-2:05 - Human-approved fix
- Reply: "Yes, apply the fix."
- Show the issue refreshed: description now says 30 days.
- Show the audit comment: who approved, old value, new value, spec version/link.
- Say: "It re-read both sources before writing and only changed the conflicting value."

## 2:05-2:30 - Close + limitations
- Show detection re-ran (no remaining conflict).
- Say limitations honestly: "v1 detects explicit `Decision: topic = number unit` lines in English; months aren't converted to days; fix happens only after approval."
- End with: "DriftGuard - keep Jira aligned with the spec."