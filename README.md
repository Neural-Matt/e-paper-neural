# Titan Brief

Titan Brief is an AI-assisted executive command centre. It turns tasks, projects, KPIs, finance and pipeline data into a ranked daily brief, then lets you act on it in one click.

Core promise: know what changed, decide what happens next, with as little typing as possible.

## Quick start

```bash
npm install
npm run dev
# open http://localhost:3000
```

No other services are needed. Everything works offline with the built-in local intelligence engine. Connecting an AI model is optional (see below).

## What's in it

| Route | Purpose |
| --- | --- |
| `/` Command Centre | Today strip (overdue, due soon, decisions, new risks), setup checklist, morning brief, commitments to close, risks to act on, decisions, business pulse |
| `/daily-brief` | Editorial edition of the brief: print/PDF, copy, email, mark reviewed |
| `/ask-titan` | Chat over your live data: local answers instantly, AI narrative when connected, follow-up suggestions, "make it an action" |
| `/action-centre` | All commitments grouped by due date (overdue, today, next 7 days, later): plain-English quick add, tick to complete, remind, add to calendar, decision log |
| `/projects` | Schedule position vs plan, blockers, full editor |
| `/commercial` | Pipeline attention list (advance stage, reforecast), table and board views |
| `/finance` | Receivables to chase or mark paid, exceptions, budget lines, charts |
| `/operations` | Team filter, click-to-update metrics, computed watchlist |
| `/data-sources` | CSV import with column auto-mapping, templates, source freshness, data manager for every collection, JSON backup |
| `/settings` | Profile, people and emails, calendar connection, reminders, AI model, backup, restore and reset |

## Low-effort workflow

- **Ctrl/⌘ + K, from anywhere.** Type what you want in plain English:
  - `Peter to send MTN pricing appendix by Friday, urgent`: creates an action with owner, due date and priority
  - `Decide on Airtel temporary connectivity by tomorrow`: logs a decision
  - `SLA attainment is now 93%`: updates the metric, its trend and its tone
  - `What is overdue?`: answers the question
  - Anything else searches records and pages
- **One-click Assign** on any risk creates an owned action with the recommended next step. Every change has an Undo toast.
- **Approve / Defer / Delegate** decisions without opening a form.
- **Inline edits**: click a metric to change it, drag a project's progress, click a status chip to cycle it.
- **Every collection is editable** from schema-driven forms and tables, with CSV import and export.

All data persists in the browser's local storage. Settings → Reset demo data restores the seed.

## Calendar sync

Every action and task has a **calendar button**:
- **No setup:** "Google Calendar" or "Outlook" opens a pre-filled event, including the owner as a guest, or **Download .ics** for any calendar app. The Action Centre's **Calendar** menu exports every open item at once.
- **Connected (one click after setup):** Settings → Calendar → Connect Google Calendar or Outlook. Titan then:
  - creates an all-day event on each due date with a reminder at 09:00 the day before
  - invites the owner by email, so it lands in *their* calendar (add emails under Settings → People)
  - auto-syncs new actions and changes (date, owner, completion); completed items are marked ✓ and their reminders removed

Setup needs a free OAuth client ID. Settings has step-by-step instructions, or set `NEXT_PUBLIC_GOOGLE_CLIENT_ID` / `NEXT_PUBLIC_MS_CLIENT_ID` in Vercel so nobody has to paste one.
- **Google:** enable the Calendar API, create an OAuth client of type *Web application*, and add your site URL (for example `https://your-app.vercel.app`) as an authorised JavaScript origin. While the consent screen is in "Testing", add your users as test users.
- **Microsoft:** create an app registration with a *Single-page application* redirect URI of `https://your-app.vercel.app/auth-redirect.html`, plus the delegated permissions `Calendars.ReadWrite` and `User.Read`.

Sign-in happens in the browser. Tokens never touch the server. A Google browser session lasts an hour, after which Titan asks you to reconnect.

## Reminders and notifications

Titan tracks every action and task that is **overdue and still open**, or **due within your window** (1–7 days, default 2):
- **Bell and Command Centre:** the "Due" tab in the bell, the Today strip, and the *Commitments to close* card. Each has one-click close, remind and calendar buttons.
- **Desktop alerts:** Settings → Reminders. Alerts show while Titan is open in a tab, once per item per day, checked every 15 minutes.
- **Email:** with `RESEND_API_KEY` set (free at resend.com), **Send reminders now** and the optional **daily digest** email each owner their own overdue and due-soon list. Without it, the ✉ Remind button opens a pre-written email in your mail app.
- **When Titan is closed,** synced calendar events carry their own reminders on every device.

The email endpoint (`/api/notify`) only renders its fixed reminder template, caps recipients, and can be limited to your domains with `NOTIFY_ALLOWED_DOMAINS`, so a public deployment can't be used to send arbitrary mail.

## Connecting an AI model (optional, free options work)

Titan Brief talks to any **OpenAI-compatible** endpoint. That covers free and open-source options:

| Provider | Base URL | Example model | Key |
| --- | --- | --- | --- |
| DeepSeek | `https://api.deepseek.com/v1` | `deepseek-chat` | yes (low cost) |
| OpenRouter | `https://openrouter.ai/api/v1` | `deepseek/deepseek-chat:free` | yes (free tier) |
| Groq | `https://api.groq.com/openai/v1` | `llama-3.3-70b-versatile` | yes (free tier) |
| Ollama (local) | `http://localhost:11434/v1` | `llama3.1`, `qwen2.5`, `deepseek-r1` | no |
| LM Studio (local) | `http://localhost:1234/v1` | your loaded model | no |

**Option A, in the app:** Settings → AI model → pick a preset, paste a key, and press *Test connection*. This config is stored in that browser only.

**Option B, server-wide:** copy `.env.example` to `.env.local`, then set `AI_BASE_URL`, `AI_MODEL` and `AI_API_KEY`. Set `AI_LOCK_CONFIG=true` to ignore browser settings.

When connected, the AI:
- writes the morning brief (once a day, cached)
- answers Ask Titan questions with a narrative, a next action and follow-ups
- turns messy captured text into a structured action

Facts and scores are always computed locally. The model only narrates a compact snapshot of them. If the model is unreachable, every feature falls back to the local engine automatically. Reasoning models' `<think>` output is stripped.

Requests go through `/api/ai` (`src/app/api/ai/route.ts`), so keys set in the environment are never sent to the browser.

## Shared workspace

With `DATABASE_URL` set, people sign in and work together. These pages need it: Automatic briefs, My Workspace, Inbox, Messages, Commitments, Requests and approvals, Meetings, Updates, Issues, Trackers, Strategy, Departments, KPIs and scorecards, Forecasts and scenarios, Contracts, Client reports, Knowledge, Connections and Administration. Setup is in [docs/deployment.md](docs/deployment.md).

Documents:

- [Product requirements](docs/product-requirements.md)
- [User guide](docs/user-guide.md) and [administrator guide](docs/admin-guide.md)
- [Roles matrix](docs/roles-matrix.md) and [permissions](docs/permissions.md)
- [Workflows](docs/workflows.md), [notifications](docs/notification-matrix.md) and [escalation](docs/escalation.md)
- [AI](docs/ai.md)
- [Architecture](docs/architecture.md), [database](docs/database.md) and [API](docs/api.md)
- [Deployment](docs/deployment.md) and [backlog](docs/backlog.md)

## Architecture

- `src/data/`: types and seed data. The seed is rebased so its dates are relative to today.
- `src/state/demo-store.tsx`: workspace store (persisted), CRUD, decisions, reviewed signals, settings
- `src/lib/signal-engine.ts`, `story-ranking.ts`: deterministic risk/win detection and ranking (direction-aware for "lower is better" metrics)
- `src/lib/metrics.ts`: company health score and its four drivers
- `src/lib/quick-capture.ts`: plain-English parser for people, dates, priority, decisions and metric updates
- `src/lib/schemas.ts`, `csv.ts`: form/table schemas, record normalisation, CSV import and export
- `src/lib/local-qa.ts`, `local-brief.ts`: offline answers and brief
- `src/lib/ai-provider.ts`, `ai-context.ts`, `src/state/use-ai.ts`: AI layer
- `src/components/experience/`: command palette, AI brief card, signal drawer, decisions panel, guided tour

## Verification

- `npx tsc --noEmit`
- `npm run lint`
- `npm run build`
- Browser end-to-end passes (41 + 23 checks) covered every page, every quick action, CSV import, the palette parser, AI (against a mock OpenAI-compatible server), calendar sync (stubbed Google OAuth and API), .ics export, desktop alerts, and email reminders (against a mock Resend endpoint).

## Known limitations

- Without a database there is no sign-in, and data lives in the browser (use JSON backup to move it).
- The full list is in [docs/backlog.md](docs/backlog.md).
- The local Q&A uses intent matching, not semantic retrieval. Connect a model for open-ended questions.
