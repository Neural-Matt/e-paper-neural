# Release notes

## Unreleased (branch `feat/enterprise-foundation`)

**New: shared workspaces.** With a database, Titan has accounts, organisations, roles and an audit log. Without one it works as before, in one browser, and nothing changes for existing users.

- **Work together:** commitments, updates, issues with deadlines, confidential reports, messages, announcements, an inbox and a personal workspace.
- **Measure:** trackers with Excel import and live dashboards, a KPI library, scorecards, contracts and client reports, department pages.
- **Decide and follow through:** request forms and approvals, delegation with limits and an end date, meetings and minutes, strategy, a knowledge library, search across everything you can open.
- **Understand:** a Command Centre that sorts what needs you, warnings that link problems across departments, Ask Titan with sources, automatic briefs, forecasts, scenarios and data connections.
- **Run it yourself:** Linode setup, automatic backups, a weekly restore test, a health check, and updates that undo themselves if they fail.

**Changed**
- "Confidence" percentages are gone. They were fixed numbers, not calculations.
- "Projects on track" shows a dash, not 0%, when there are no projects.
- More people in one office can sign in at the same moment, and guessing at one account is blocked sooner.

**Database:** migrations 0001 to 0009, all new tables. None has been run on a live database yet.

## 20 December 2026
- Redesign, and a security update to the framework.
