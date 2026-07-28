# Titan Brief

Titan Brief is an executive intelligence platform that turns tasks, projects, KPIs, financial metrics, and commercial pipeline activity into a daily decision briefing.

Core promise: Know what changed. Decide what happens next.

## Technology

- Next.js App Router
- TypeScript
- Tailwind CSS
- Lucide React
- Recharts
- Local deterministic intelligence engine

## Installation

- npm install

## Quick Start (Codespaces)

1. Open the repository in GitHub Codespaces.
2. In terminal: `npm install`
3. Start the app: `npm run dev`
4. Open `http://localhost:3000`

No additional services are required for demo mode.

## Run

- npm run dev

App URL: http://localhost:3000

## Environment Configuration

By default, Titan Brief works fully in deterministic local mode.

Optional AI narrative enhancement:

1. Copy `.env.example` to `.env.local`
2. Set `OPENAI_API_KEY`
3. Restart the dev server

If no key is present, Ask Titan still works using local intelligence and graceful fallback.

## Main Routes

- / Executive Home
- /daily-brief Daily Executive Edition (generated from current signal output)
- /ask-titan Local question-answering interface with optional AI narrative layer
- /action-centre Interactive action management with local persistence
- /projects Project portfolio and detail drawer
- /commercial Pipeline table and kanban with opportunity drawer
- /finance Finance metrics and exception stories
- /operations Operations intelligence
- /data-sources Source health, import simulation, and data quality panel
- /settings Settings and demo reset controls

## Product Experience Enhancements

- Presentation Mode toggle in the top bar for boardroom-style demo view.
- Guided Demo walkthrough across health, lead story, decisions, Ask Titan, Action Centre, and data quality.
- First-use onboarding modal explaining data flow and key actions.
- Improved modal/drawer close behavior (including `Esc`) and refined transitions.
- Enhanced chart and table readability for mobile and desktop.
- Subtle demonstration-data labels to set demo expectations.

## Central Demo Data Architecture

The shared typed data layer is in:

- [src/data/types.ts](src/data/types.ts)
- [src/data/demo-data.ts](src/data/demo-data.ts)

Core entities include:

- Users
- Departments
- Tasks
- Actions
- Projects
- Opportunities
- KPIs
- Finance metrics and finance ledger lines
- Receivables
- Operational metrics
- Data sources
- Executive decisions

All major pages consume this central model through the shared store:

- [src/state/demo-store.tsx](src/state/demo-store.tsx)

UI presentation and onboarding preferences are managed in:

- [src/state/ui-preferences.tsx](src/state/ui-preferences.tsx)

## Local Signal Engine

Signal generation and ranking are deterministic and local:

- [src/lib/signal-engine.ts](src/lib/signal-engine.ts)
- [src/lib/story-ranking.ts](src/lib/story-ranking.ts)
- [src/lib/data-quality.ts](src/lib/data-quality.ts)

Signal categories:

- Tasks
- Projects
- KPI
- Commercial
- Finance
- Operations
- Data quality

Each signal includes ID, type, category, severity, title, description, why-it-matters, owner, department, source, evidence, recommended action, confidence, detected date, and related record ID.

## Feature Map by Layer

- Data and schema: `src/data/*`
- Rule engines and quality: `src/lib/signal-engine.ts`, `src/lib/story-ranking.ts`, `src/lib/data-quality.ts`
- Shared runtime store: `src/state/demo-store.tsx`
- UI preferences and guided demo: `src/state/ui-preferences.tsx`
- Experience overlays: `src/components/experience/*`
- Layout shell and navigation: `src/components/layout/*`
- Reusable UI primitives: `src/components/ui/*`
- Page surfaces: `src/app/*`

## Ask Titan Intelligence

Ask Titan uses lightweight local intent matching and response generation:

- [src/lib/local-qa.ts](src/lib/local-qa.ts)

Supported intents include overdue work, blocked work, project health, KPI performance, commercial pipeline, stalled opportunities, financial exceptions, decisions required, department performance, data freshness, top risks, and recent wins.

## Optional AI Integration (Safe Fallback)

Optional server-side narrative endpoint:

- [src/app/api/executive-explainer/route.ts](src/app/api/executive-explainer/route.ts)
- [src/lib/ai-explainer.ts](src/lib/ai-explainer.ts)

Behavior:

- Reads API key from environment variables only
- Never exposes API key to browser
- Falls back automatically to deterministic local output if no key or request failure
- Keeps factual calculations in local engine
- Sends only minimal structured summary for narrative generation

Environment template:

- [.env.example](.env.example)

## Local Storage Behavior

Titan Brief persists demo action changes in browser local storage:

- Action creation and edits
- Status updates
- Owner updates
- Priority updates
- Due dates
- Comments
- Completion marking

Storage is managed in:

- [src/state/demo-store.tsx](src/state/demo-store.tsx)

## Reset Demo Data

Use the Reset demo data button in Settings to restore seed action data and refresh generated signal state.

## How to Add Another Data Source Later

1. Add typed fields in [src/data/types.ts](src/data/types.ts) if needed.
2. Add the source record in [src/data/demo-data.ts](src/data/demo-data.ts).
3. Add freshness and quality rules in [src/lib/data-quality.ts](src/lib/data-quality.ts).
4. Add signal rules in [src/lib/signal-engine.ts](src/lib/signal-engine.ts) if the source drives executive alerts.
5. Expose source visual status in [src/app/data-sources/page.tsx](src/app/data-sources/page.tsx).

## Verification Completed

- npx tsc --noEmit
- npm run lint
- npm run build

## Known Limitations

- Demo data is static seed content plus local browser mutations; there is no backend database.
- Ask Titan local engine is deterministic intent matching, not full semantic retrieval.
- AI narrative output is optional and non-authoritative; calculations remain local.
- Authentication and role-based access control are not implemented in demo mode.

## Roadmap

1. Add role-aware brief views and executive persona presets.
2. Introduce scenario simulation for "what-if" planning on major risks.
3. Add server-backed persistence and multi-user collaboration.
4. Integrate real connectors (ERP/CRM/PM tools) with ingestion observability.
5. Add downloadable board pack generation with governance audit trail.
