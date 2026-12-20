# Titan Brief redesign: work log

This file records what was changed in Titan Brief, why, how it was tested, and what is still open.

- **Branch:** `redesign/ai-command-centre`, pushed to GitHub. It is **not merged into `main`** yet.
- **Commits:**
  - `f2b9876` Redesign Titan Brief as an AI-powered command centre
  - `fce749f` Add calendar sync, due/overdue reminders and a more intuitive home
- **Size:** 80 files changed, about 7,400 lines added and 2,300 removed, compared with `main`.
- **Deployment:** the repo is linked to Vercel. Pushing to the branch makes a Preview deployment. Merging into `main` deploys to Production.

---

## 1. What was asked

**Request 1:** redesign the executive brief so it looks much better, check it in Chrome, and make it a useful AI-powered dashboard with inputs for everything. Check that every tool and function works, and "rework the effort score" so users do less work and get more value.

Two questions were settled with you before building:

| Question | Your answer |
|---|---|
| Which AI provider? | Keep it open, so a free model such as DeepSeek can be used |
| What is the "effort score"? | Reduce clicks and typing (it is a UX goal, not a number shown on screen) |

**Request 2:** make the design more intuitive, connect to people's calendars and create tasks there, and send notifications for tasks that are due soon and for tasks that are overdue and still open.

---

## 2. Starting point (before any changes)

The whole app and every page were reviewed and screenshotted in Chrome. The main problems found:

- A **hydration error** on Daily Brief: a timestamp was rendered on the server and again in the browser, so the two did not match.
- The **company health score was hard-coded at 72**.
- Most data was **read-only**. There was no way to add or edit records in the app.
- AI worked **only with OpenAI**, through one env var. Without it, the app fell back to keyword matching.
- A **blocking onboarding modal** appeared on first visit.
- **Dates were off by one day** in some time zones because of UTC handling. The sample data also had fixed dates, so it looked stale.
- There was **no "effort score"** anywhere in the code. This is why the question above was asked.

---

## 3. Round 1: redesign and AI command centre (`f2b9876`)

### 3.1 Visual design
- New design system: Inter for the interface, Newsreader for headings, a dark sidebar, cards, and status chips. It lives in `src/app/globals.css`.
- All 10 pages were rebuilt: Command Centre, Daily Brief, Ask Titan, Actions & Decisions, Projects, Commercial, Finance, Operations, Data & Imports, and Settings.
- The navigation is now grouped, and the sidebar shows whether AI is connected.
- The slim top bar is built around a single command bar.
- Shared pieces were restyled: modal, drawer, toasts (now with **Undo**), chart cards, and page headers.
- Charts were redone following data-visualisation rules: a consistent colour palette, and colours that read correctly in both directions ("lower is better" metrics show as good when they fall).
- Ten unused old components were deleted, including StoryCard, MetricCard, HealthBadge and OnboardingModal.

### 3.2 AI layer (works with any provider)
- A new `/api/ai` route (`src/app/api/ai/route.ts`) works with **any OpenAI-compatible endpoint**: DeepSeek, OpenRouter's free models, Groq, Ollama and LM Studio. Ollama and LM Studio run locally and need no key.
- In **Settings**, you pick a provider, paste a key, and press **Test connection**. You can also set one shared model for everyone with env vars (`AI_BASE_URL`, `AI_MODEL`, `AI_API_KEY`, `AI_LOCK_CONFIG`).
- The AI:
  - writes the morning brief,
  - answers questions in Ask Titan,
  - turns rough notes into structured actions.
- `src/lib/ai-context.ts` builds a short snapshot of your live data, so answers reflect your own edits.
- If the AI can't be reached, everything **falls back to the built-in engine** (`local-brief.ts`, `local-qa.ts`).
- The old OpenAI-only explainer (`api/executive-explainer`, `ai-explainer.ts`) was removed.

### 3.3 Less effort for the user
- **Ctrl/Cmd+K command bar** (`CommandPalette.tsx`, `quick-capture.ts`): type plain English, for example:
  - "Peter to send MTN pricing by Friday, urgent" creates an action with the owner, due date and priority already filled in.
  - "SLA is now 93%" updates that metric.
  - A question gets an answer.
- **One-click actions:** Assign on risks, and Approve / Defer / Delegate on decisions. Every change can be undone.
- **Inline editing:** change a metric value or a project's progress right where it is shown, and click a status to cycle through its values.
- The blocking onboarding modal was replaced by a guided tour you can skip.

### 3.4 Inputs for everything
- **One schema per data type** (`src/lib/schemas.ts`) powers:
  - a generic add/edit drawer (`RecordEditor.tsx`),
  - editable tables (`RecordTable.tsx`),
  - CSV import with automatic column detection and mapping (`csv.ts`),
  - CSV and JSON export, plus a JSON backup.
- Every record type in the app can now be added, edited and deleted.

### 3.5 Data and correctness fixes
- The **company health score is now calculated from your data** (`src/lib/metrics.ts`). It shows the four drivers behind it.
- KPI signals take direction into account (rising costs are bad, rising revenue is good). Signal text is written to be read by people.
- Dates use your local time zone, which fixes the off-by-one-day bug (`src/lib/date.ts`).
- The sample data is shifted so its dates are always relative to today (`src/lib/seed.ts`).
- The **Daily Brief hydration error is fixed**.
- Added `.env.example` and rewrote the README.

---

## 4. Round 2: calendar, reminders and a more intuitive home (`fce749f`)

### 4.1 More intuitive layout
- The **Command Centre is reordered** around what you need first:
  1. a **Today** strip (what is due or overdue today),
  2. a **setup checklist** (AI, calendar, people, notifications),
  3. the brief next to a **Commitments** card,
  4. priorities next to decisions,
  5. business pulse and charts last.
- **Top bar:** a **+ New** button, and a **bell** that lists task reminders as well as risks.
- **Action Centre:** items are grouped by due date (Overdue, Due today, This week, Later), with Remind and Calendar buttons on each row.
- Status chips now follow the due date. For example, an item due today no longer shows "Overdue" because of an old stored status.
- The sidebar badge on Actions counts only what needs closing (overdue plus due soon), not every open action.

### 4.2 Calendar sync
- **No setup needed:** every action and task has a calendar button (`CalendarButton.tsx`, `src/lib/calendar.ts`) that:
  - opens a pre-filled Google Calendar or Outlook event, with the owner added as a guest, or
  - downloads an `.ics` file that works in any calendar app.
- The Action Centre's **Calendar** menu exports every open item at once.
- **Connected mode:** Settings → Calendar → Connect Google Calendar or Outlook (`src/state/calendar.tsx`). Once connected, Titan creates and updates events directly. Outlook uses `@azure/msal-browser`, with `public/auth-redirect.html` as the sign-in return page.
- This needs `NEXT_PUBLIC_GOOGLE_CLIENT_ID` and/or `NEXT_PUBLIC_MS_CLIENT_ID`. Without them, users can paste their own client ID in Settings.

### 4.3 Reminders and notifications
- The **reminders engine** (`src/lib/reminders.ts`) finds items that are overdue or due soon, across both actions and project tasks.
- The **reminders provider** (`src/state/reminders.tsx`) sends:
  - **desktop notifications** in the browser,
  - a **daily digest**,
  - **nudges** to the item's owner.
- **Email nudges:** the `/api/notify` route sends email through Resend (`RESEND_API_KEY`, `NOTIFY_FROM`, `NOTIFY_ALLOWED_DOMAINS`). Without a key, **Remind** opens a pre-written email in the user's own mail app.
- **Settings** gained three sections: **People and emails**, **Calendar**, and **Notifications** (`IntegrationSettings.tsx`).
- People now have email addresses, and actions and tasks store their calendar links. The editor keeps these links when a record is edited.

---

## 5. How it was tested

- `npx tsc --noEmit`, `npm run lint` and `npm run build` all pass. They were last re-run after round 2, just before the commit.
- **41 browser checks** (the original suite) passed. They covered every page, every quick action and editor, CSV import, and the command-bar parser.
- **23 browser checks** for round 2 passed. They covered:
  - calendar sync, tested against a stubbed Google sign-in and API,
  - `.ics` export,
  - desktop alerts,
  - email reminders, tested against a mock Resend endpoint (added through an optional `RESEND_API_URL` override).
- **AI** was tested against a stand-in server that behaves like DeepSeek. It was **not tested against DeepSeek itself**, because no key was available.
- One browser error appeared once on `/operations` (`ERR_INSUFFICIENT_RESOURCES`). Counting the page's network requests showed about 65, the same as on other pages, so it was a one-off and not a request loop.
- Each page was screenshotted in Chrome after each round, and visual problems were fixed (for example, the Commitments card layout).

---

## 6. Still to do

1. **Decide whether to merge into `main`.** Merging deploys to Production on Vercel. Until then, the changes are only on the branch and its Preview site.
2. **Add optional keys in Vercel**, so these features work for everyone with no setup:
   - AI: `AI_BASE_URL`, `AI_MODEL`, `AI_API_KEY` (for example, a DeepSeek key)
   - Calendar: `NEXT_PUBLIC_GOOGLE_CLIENT_ID`, `NEXT_PUBLIC_MS_CLIENT_ID`
   - Email: `RESEND_API_KEY`, `NOTIFY_FROM`, and optionally `NOTIFY_ALLOWED_DOMAINS`
3. **Test with real accounts:** a real AI key, a real Google or Microsoft calendar connection, and a real Resend email.
4. **Known limitations** (not addressed in this work):
   - There is no backend database or login. Data lives in each user's browser; use the JSON backup to move it.
   - Without an AI model, Ask Titan matches questions to known topics rather than understanding open-ended questions.
