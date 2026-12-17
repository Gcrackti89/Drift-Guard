# DriftGuard Privacy Policy

Last updated: 17 December 2026

DriftGuard is an Atlassian Forge app that detects drift between decisions
written in Confluence spec pages and the values used in linked Jira issues.

## What DriftGuard accesses

- Jira issues linked to a spec (via a `spec-<pageId>` label): summary,
  description, and labels, to check them against spec decisions.
- The linked Confluence spec page: its content and version, to read the
  explicit `Decision: ...` lines.
- When a conflict is found, DriftGuard posts a comment on the Jira issue
  quoting the relevant spec and issue text. When a user approves a fix in
  Rovo chat, DriftGuard updates the conflicting value in the issue and posts
  an audit comment that includes the approving user's Atlassian account ID.

## What DriftGuard stores

DriftGuard runs entirely on Atlassian Forge and has no external server.
The only data it stores is a duplicate-check marker in Forge app storage
(KVS): a one-way hash derived from the issue key, spec page ID, topic, and
the conflicting values, together with a timestamp. It does not store issue
or page content, names, email addresses, or other personal data.

## Sharing and selling data

DriftGuard does not sell personal data and does not share data with any
third party. Data accessed by the app stays within the Atlassian site where
the app is installed.

## Contact

Questions about this policy: gcrackti89@gmail.com
