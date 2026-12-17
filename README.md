# DriftGuard (Codegeist 2026)

DriftGuard is an Atlassian Forge app for software teams. It detects drift between decisions written in a Confluence spec and the values used in Jira issues, shows evidence, and applies a fix only after a human approves it.

**Category:** Apps for Software Teams  
**Bonus:** Best Rovo Apps (Rovo agent actions)

## What it does

- **Automatic check (no AI):** When a Jira issue is created/updated (or a linked Confluence page is updated), DriftGuard compares explicit decision lines in the spec with the issue text. On a conflict it posts one Jira comment with both quotes and the spec link. It avoids loops and duplicate comments.
- **Rovo agent (chat):** In Rovo chat you can ask DriftGuard to explain the conflict and apply a fix. It only calls `apply-fix` after you clearly approve in the conversation.
- **Audit:** Every fix posts an audit comment (who approved, old value, new value, spec version) and re-runs detection.

## How the link works

Add a Jira label pointing to the spec page:

- Confluence page: `Decision: Payment data retention = 30 days`
- Jira issue label: `spec-<pageId>` (example: `spec-123456`)
- Jira issue text: `Set payment data retention to 90 days`

## Project structure

```text
DriftGuard/
  manifest.yml          # Forge modules, triggers, permissions, Rovo agent
  package.json
  src/
    index.js            # Forge handlers (actions + triggers)
    drift.js            # Pure drift-detection logic (testable)
  tests/
    drift.test.js       # Unit tests for drift detection
  README.md
```

## Requirements

- Node.js 22 LTS + npm
- Git
- Forge CLI (`npm install -g @forge/cli`)
- Atlassian cloud site with Jira + Confluence (Rovo enabled for agent chat)
- Atlassian API token for `forge login`

## Setup

```bash
npm install -g @forge/cli
forge login
cd DriftGuard
npm install
```

## Run tests (local, no Forge needed)

```bash
npm test
```

## Deploy and install

```bash
forge lint
forge deploy
forge install   # install to Jira (pick your Jira site/product)
forge install   # install to Confluence (pick your Confluence site/product)
```

If you change scopes in `manifest.yml`:

```bash
forge deploy
forge install --upgrade
```

## Local dev

```bash
forge tunnel
forge logs
```

## Judge testing steps (sample data)

1. **Create a Confluence page** named "Payment spec" with this line:
   - `Decision: Payment data retention = 30 days`
   - Note the page ID from the URL (the numeric id).
2. **Create a Jira issue** (e.g. `PAY-1`) with description:
   - `Set payment data retention to 90 days`
   - Add label: `spec-<pageId>` (replace with your page id).
3. **Automatic check:** Update the issue (or re-save it). Within moments a `[DriftGuard]` comment appears on the issue showing the conflict, both quotes, and the spec link.
4. **Rovo chat:** Open Rovo chat and ask DriftGuard: "Check this issue for drift" (give the issue key). It should report the conflict with evidence.
5. **Approve fix:** In the same chat reply clearly: "Yes, apply the fix." DriftGuard calls `apply-fix`, updates only the conflicting value, posts an audit comment, and re-runs detection.
6. **Verify:** Open the Jira issue. The description now says `30 days` and an audit comment shows who approved, old/new value, and spec version.
7. **Page change (optional):** Change the spec decision on the Confluence page and update the page. DriftGuard re-checks issues labeled with that page id.

## Rovo agent prompts

Conversation starters:
- Check this issue for drift
- Which decisions apply to this issue?
- Explain the conflict and suggest a fix

## Limitations (v1)

- Detects only explicit decision lines in the format: `Decision: <topic> = <number> <unit>`.
- Supports `days`, `hours`, `weeks`, `months`, `percent` (hours/days/weeks can be compared; months are **not** converted to days).
- English text/numbers only in v1.
- The agent proposes fixes but applies them only after explicit human approval in chat.
- No Forge LLM APIs used; trigger-based detection is deterministic code.

## Security notes

- Least-privilege scopes (`read/write:jira-work`, `read:confluence-content.*`, `storage:app`).
- Treats page/issue text as data, not instructions (prompt-injection resistant prompt).
- Re-reads issue and spec before applying a fix; aborts if values changed.
- Loop/duplicate guards for trigger comments.

## License

MIT (add your chosen license before submission if required).
