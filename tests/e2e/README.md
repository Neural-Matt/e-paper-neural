# Browser tests

These drive real Chrome against a running copy of Titan with a throwaway database. They create their own organisations. Never point them at a real site.

1. Install the driver without adding it to the project: `npm install --no-save playwright-core`. Chrome must be installed.
2. Start a throwaway copy in one terminal (PowerShell: set each variable with `$env:NAME = "value"` first):
   ```bash
   TITAN_LOCAL_DB=true TITAN_LOCAL_DB_DIR=.data/e2e TITAN_SETUP_CODE=local-setup-code CRON_SECRET=local-cron-secret-123 BETTER_AUTH_SECRET=local-only-test-secret-0123456789abcdef APP_URL=http://localhost:3100 npx next dev -p 3100
   ```
3. In another: `node tests/e2e/phase2.mjs`, then `phase3`, `phase4` and `phase5`.

`phase4.mjs flow` runs only approvals and delegation, and `phase4.mjs rest` the others. The first run is slow while pages compile, and may time out; run it again.

| File | Acceptance scenarios |
|---|---|
| kpi-import.mjs | Departments, KPIs and past figures from Excel (needs `kpis.xlsx` beside it) |
| access.mjs | Department names, IT Administrator, printing, two-step setup |
| phase2.mjs | B message to commitment, D departmental reports, issues, announcements |
| phase3.mjs | E Excel file to live dashboard, KPIs, contracts, client reports |
| phase4.mjs | H delegation, workflows, meetings, strategy, documents, search |
| phase5.mjs | F linked warnings, Ask Titan, briefs, forecasts, scenarios, connections |

Scenarios A, C, G, I and J are covered in `tests/server`. Scenario K is covered by `deploy/rehearse.sh`.
