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
| `/` Command Centre | Morning brief with "do these today", live company health score, KPI tiles, ranked priorities, decisions waiting, revenue and health trends |
| `/daily-brief` | Editorial edition of the brief: print/PDF, copy, email, mark reviewed |
| `/ask-titan` | Chat over your live data: local answers instantly, AI narrative when connected, follow-up suggestions, "make it an action" |
| `/action-centre` | All commitments: plain-English quick add, one-tap filters, tick to complete, click a status to cycle it, decision log |
| `/projects` | Schedule position vs plan, blockers, full editor |
| `/commercial` | Pipeline attention list (advance stage, reforecast), table and board views |
| `/finance` | Receivables to chase or mark paid, exceptions, budget lines, charts |
| `/operations` | Team filter, click-to-update metrics, computed watchlist |
| `/data-sources` | CSV import with column auto-mapping, templates, source freshness, data manager for every collection, JSON backup |
| `/settings` | Profile, AI model connection, backup, restore and reset |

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
- A browser end-to-end pass (41 checks) covered every page, every quick action, CSV import, the palette parser, and AI connection, brief, answers, capture and fallback against a mock OpenAI-compatible server.

## Known limitations

- No backend database or authentication. Data lives in the browser (use JSON backup to move it).
- The local Q&A uses intent matching, not semantic retrieval. Connect a model for open-ended questions.
