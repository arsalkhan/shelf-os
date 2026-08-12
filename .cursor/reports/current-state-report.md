# SHELF OS — Current State Report

**Generated:** August 12, 2026  
**Production:** https://shelfos.netlify.app  
**Scope reference:** [`docs/SHELF_Agent_Scope/`](../../docs/SHELF_Agent_Scope/)

This document describes what the application **actually does today**, based on the codebase — not the target scope docs.

Also published at: [`docs/CURRENT_STATE_REPORT.md`](../../docs/CURRENT_STATE_REPORT.md)

---

## Executive summary

SHELF OS is a **single-user, mobile-first personal Life Operating System** built as a React SPA on Netlify with Firebase persistence. The product centers on **one guided daily coaching session** that uses Gemini (server-side), evidence from Todoist/Toggl/Google Calendar, and a personalized daily workbook.

**What works well:** The core daily loop (session → strategy → Todoist sync → workbook → execution), integrations, nightly evidence orchestrator, and Progress/Calendar views.

**What's incomplete:** Mind dump and dream memory agents, weekly goal focus selection, explicit workbook review in session, reliable midnight locking on the client, coach memory auto-write, and several orphaned pages that exist in code but aren't routed.

---

## Architecture

| Layer | Technology |
|-------|------------|
| Frontend | React 19, Vite 8, React Router 7, Tailwind 4, Tabler icons |
| Backend | Netlify Functions (16 functions) |
| Database | Firebase Firestore + Auth |
| AI | Gemini Free API via `/.netlify/functions/coach` (models: `gemini-3.5-flash`, `gemini-2.5-flash`) |
| Auth | Single-user gate — Firebase JWT + `ALLOWED_USER_UID` / `VITE_ALLOWED_USER_EMAIL` |
| Schedule | Midnight cron (`0 19 * * *` UTC = midnight Asia/Karachi) triggers daily orchestration |

```mermaid
flowchart TB
  subgraph client [React SPA]
    Session --> sessionCoach
    Session --> todoistCommitments
    Calendar --> todoist
    Calendar --> toggl
    Calendar --> calendar
    Progress --> data
    Persona --> data
    TimerBar --> toggl
  end

  subgraph netlify [Netlify Functions]
    coach --> Gemini
    agentControl --> orchestrateBG
    midnight --> orchestrateBG
    orchestrateBG --> orchestrator
    orchestrator --> FirebaseAdmin
    orchestrator --> serverConnectors
    todoist --> TodoistAPI
    toggl --> TogglAPI
    calendarAPI --> GoogleCal
  end

  subgraph firestore [Firebase Firestore]
    dailyBriefs
    journal
    workbooks
    progressViews
    agentRuns
    persona
  end

  Session --> agentControl
  sessionCoach --> coach
  data --> firestore
  orchestrator --> firestore
```

---

## Navigation and pages

### Active routes

| Route | Page | In bottom nav | Purpose |
|-------|------|---------------|---------|
| `/` | `Session.jsx` | Yes (Session) | Guided daily coaching session |
| `/calendar` | `Calendar.jsx` | Yes (Calendar) | Planned vs actual day timeline |
| `/progress` | `Progress.jsx` | Yes (Progress) | Goal trajectory, evidence, workbook archive |
| `/persona` | `Persona.jsx` | No (account menu) | Editable life board (Mission, Goals, etc.) |
| `/tasks` | `Tasks.jsx` | No | Todoist CRUD + local side tasks |

### Redirects

| Route | Redirects to |
|-------|--------------|
| `/visualize`, `/visualize/:goalId` | `/progress` |
| `/journal`, `/coach` | `/` |
| `*` (unknown) | `/` |

### Orphaned pages (implemented, not routed)

These pages exist in `src/pages/` but are not linked from the router or navigation:

- **`Home.jsx`** — Day agenda + SHELF minutes overview
- **`Journal.jsx`** — Standalone Q&A journal with autosave
- **`Coach.jsx`** — Freeform chat coach with persona/Todoist/Toggl context
- **`Visualize.jsx`** — AI goal projections, timeframe views (~1000 lines); superseded by Progress redirects

### App shell (mobile-first)

- **`TimerBar.jsx`** — Sticky header with running Toggl timer and SHELF relabel controls
- **`UtilityChrome`** (in `Sidebar.jsx`) — Bell notifications + account menu in header row
- **`BottomNav`** — Glass-style 3-tab bar: Calendar · Session · Progress
- **`ActionDock.jsx`** — Fixed bottom action dock for session CTAs (above tab bar)

Design tokens: Figtree sans-serif, dark ink/gold palette, safe-area insets for mobile.

---

## Daily session flow

**Primary file:** `src/pages/Session.jsx`  
**Coach logic:** `src/lib/sessionCoach.js`  
**AI proxy:** `src/lib/coach.js` → `netlify/functions/coach.js`

### Stages

| # | UI label | Runtime key | What happens |
|---|----------|---------------|--------------|
| 1 | Welcome | `welcome` | Shows daily brief from orchestrator; evidence coverage badges; triggers preparation if missing |
| 2 | Mind | `mind` | Mind dump via voice-capable textarea; raw text saved to journal |
| 3 | Review | `review` | Answers to brief's `openingQuestions[]` with coach observations |
| 4 | Coaching | `coaching` | Adaptive deep questions via Gemini (6–12 turns); dedupes repeated questions |
| 5 | Reflection | `reflection` | Session themes summary from Gemini |
| 6 | Strategy | `strategy` | Daily strategy anchored on primary goal from Persona |
| 7 | Tasks | `tasks` | 2–5 Todoist commitments (reschedule backlog before create); user edits before sync |
| 8 | Workbook | `execution` | Todoist sync → workbook generation → editable execution mode |

### Persistence

Session state saved to `users/{uid}/journal/{date}`:

- `sessionVersion: 4`
- `stage`, `mindDump`, `coachingTurns`, `coachReflection`, `strategy`, `generatedTasks`
- Resumes incomplete sessions on reload
- If workbook already exists, jumps straight to execution mode

### Preparation

Before session: reads `users/{uid}/dailyBriefs/{today}` prepared by nightly orchestrator.

If missing: calls `triggerDailyPreparation()` → `agent-control` → background orchestration; polls Firestore up to ~40s.

### What's NOT in the session (vs scope docs)

- No dedicated **workbook review** stage (yesterday's commitments vs actual)
- No **goal alignment** mini-stage
- No **backlog cleanup** classification UI before tasks
- Mind dump is saved but **not analyzed** during or after session
- No **dream log** capture
- `recordCoachMemory()` exists but is **never called** at session end

---

## Integrations

### Firebase

- **Client:** `src/lib/firebase.js` — Auth + Firestore with persistent local cache
- **Admin:** `netlify/functions/_firebaseAdmin.js`
- **Data layer:** `src/lib/data.js`

**Firestore collections in use:**

| Collection | Purpose |
|------------|---------|
| `meta/persona` | Life board (Mission, Goals, Habits, etc.) |
| `meta/agentConfig` | Agent settings (e.g. autonomy toggle) |
| `meta/localTasks` | Local-only tasks |
| `journal/{date}` | Daily session state |
| `workbooks/{date}` | Daily coaching workbook |
| `dailyBriefs/{date}` | Orchestrator-prepared session brief |
| `dailyEvidence/{date}` | Immutable nightly evidence snapshot |
| `healthDays/{date}` | Health metrics |
| `history/{date}` | Daily SHELF minutes + task summary |
| `progressViews/current` | Realtime progress dashboard data |
| `agentRuns/{runId}` | Orchestrator run state + outputs |
| `goals/{id}` | Goal records with metrics |
| `goalSnapshots/{id}_{date}` | Daily goal progress snapshots |
| `habits/{id}`, `habitSnapshots/{id}_{date}` | Habit definitions + daily completion |
| `insights/{id}` | Detected patterns + coach observations |
| `memories/{id}` | Daily themes from orchestrator (**no UI reads this**) |
| `reviews/{id}` | Weekly/monthly review stubs |
| `actions/{id}` | Todoist mutation audit trail |
| `visualizations/{timeframe}` | Cached viz (only used by orphaned Visualize page) |
| `serverCredentials/{uid}/providers/google` | Encrypted Google OAuth tokens |

### Todoist

- **Client:** `src/lib/todoist.js`
- **Server:** `netlify/functions/todoist.js` — getTasks, getProjects, create/update/complete/delete; audited mutations with idempotency + undo
- **Session sync:** `src/lib/todoistCommitments.js` — reschedule-before-create; SHELF project mapping; blocks shared/collaborative projects
- **SHELF labeling:** `src/lib/shelf.js` — keyword inference for Spirit/Health/Enjoyment/Love/Finance areas
- **Evidence:** `netlify/functions/_serverConnectors.js` — day tasks + backlog fetch

### Toggl

- **Client:** `src/lib/toggl.js` — current entry, start/stop, range, relabel (stop + restart)
- **Server:** `netlify/functions/toggl.js`
- **UI:** `TimerBar.jsx` (global), `Calendar.jsx` (actual lane), Progress (SHELF balance)
- **Settings:** Workspace + per-SHELF project IDs in localStorage; server uses `TOGGL_WORKSPACE_ID` env

### Google Calendar

- **OAuth:** `google-oauth-start.js`, `google-oauth-callback.js` — refresh token stored encrypted in Firestore
- **Events API:** `netlify/functions/calendar-api.js`
- **Client:** `src/lib/calendar.js`
- **Settings:** Connect via `SettingsModal.jsx`

### Health

- **Workbook fields:** sleep, quality, energy, mood, exercise in `DailyWorkbook.jsx`
- **CSV import:** `SettingsModal.jsx` → `src/lib/health.js`
- **Apple Shortcut webhook:** `netlify/functions/health-ingest.js` → `healthDays/{date}`

### Gemini (AI)

- **Live coaching:** `src/lib/coach.js` → `netlify/functions/coach.js`
- **Nightly brief prep:** `prepareWithGemini()` in `netlify/functions/_orchestrator.js`
- **Env:** `SHELF_GEMINI_API_KEY` or `GEMINI_API_KEY` (server-side only)
- **Fallbacks:** Deterministic questions and JSON fallbacks in `sessionCoach.js` when Gemini fails or rate-limits

---

## Nightly orchestrator

**Trigger:** `midnight.js` cron → `orchestrate-background.js` → `runDailyOrchestration()` in `_orchestrator.js`  
**Manual trigger:** Session welcome screen or `agent-control` POST

### Pipeline

1. Close prior day: set `closedAt` on journal + workbook
2. Ingest evidence: Todoist, backlog, Toggl, Calendar, health, journal, persona
3. Write immutable `dailyEvidence/{observedDate}`
4. Run specialist agents → write to `agentRuns/{runId}/outputs/{agent}`
5. Materialize `progressViews/current`, goal/habit snapshots, patterns → `insights`
6. Gemini prepares `dailyBriefs/{sessionDate}` for today's session
7. Seed `journal/{sessionDate}` stub

### Registered agents

| Agent | Cadence | What it actually does |
|-------|---------|----------------------|
| `goal` | daily | Progress, velocity, forecast from persona goals + snapshots |
| `habit` | daily | Persona Habits column vs workbook checkbox completion |
| `pattern` | evidence-gated | One rule: ≥3 days <60% task completion spanning ≥7 days |
| `memory` | daily | Stores Gemini `themes[]` → `memories` collection (no UI) |
| `prediction` | daily | Goal velocity forecasts when ≥14 active days + 2 observations |
| `future-projection` | forecast-gated | Text scenarios from eligible forecasts |
| `weekly-review` | weekly (Monday) | Stub: `"Weekly review closed on {date}"` |
| `monthly-review` | monthly (1st) | Stub: `"Monthly review closed on {date}"` |
| `visualization` | daily | Deterministic metrics bundle (goals + Toggl SHELF balance) |
| `coach` | daily | Brief package: welcome, observations, opening questions, strategy seed |

**Autonomy:** `agentConfig.autonomyEnabled` is read but orchestrator applies **0 autonomous actions**. Todoist writes happen only when the user confirms sync in Session.

**Undo:** Progress page can undo last 8 Todoist actions via `_undoAction.js`.

---

## Daily workbook

**Component:** `src/components/DailyWorkbook.jsx`  
**Generation:** `createWorkbook()` in `sessionCoach.js` (Gemini JSON + fallbacks)  
**Storage:** `users/{uid}/workbooks/{date}`

### Sections

1. **Health signal** — sleep, quality, energy, mood, exercise
2. **Why today matters**
3. **Definition of success** — checkboxes from task plan
4. **Action planning** — per-task why/plan/when/where/interruption/response
5. **Habit checklist** — AI/default habits (not wired to Persona Habits column)
6. **Coach experiment** — instruction, observe list, notes
7. **Reflection checkpoints** — morning/afternoon/evening prompts
8. **Evening reflection** — 3 CBT-style questions
9. **Tomorrow note** — read-only coach note

### Lifecycle

- Created at end of Session after Todoist sync
- Editable until midnight orchestrator sets `closedAt` + `editable: false`
- Client blocks writes to closed workbooks (`data.js`)
- Archived read-only on Progress page

### Missing vs scope docs

- No explicit **"Today's Commitments"** section
- No separate **custom journal prompt** (evening questions only)
- Habits not synced from Persona Habits column

---

## Progress and visualization

**Active page:** `src/pages/Progress.jsx`

- Goal timeline with time windows (month → 10 years)
- Primary goal highlight from `goalPriority.js`
- Predicted finish vs target date
- Realtime `progressViews/current` subscription
- Latest agent run routing, reviews, action ledger
- Habit adherence, detected patterns, SHELF balance from Toggl
- Undo for last Todoist actions
- Workbook archive drawer (closed/past workbooks)

**Not active:** `Visualize.jsx` (~1000 lines) — orphaned; `/visualize` redirects to `/progress`.

---

## Persona and memory

**UI:** `src/pages/Persona.jsx`

- Kanban-style board with fixed sections: Mission, Vision, Values, Goals, Habits, Health, Projects, People, Beliefs, Preferences, Coach Notes, Patterns
- User-editable except **Coach Notes** and **Patterns** (coach-managed, locked in UI)

**Goal seeding:** `src/lib/personaGoals.js` — 8 predefined goals with SHELF categories; `ensurePersonaGoals()` runs on login.

**Primary goal selection:** `src/lib/goalPriority.js` — regex heuristic favoring 7-figure/revenue goals; drives strategy + task planning. **No dynamic weekly focus rotation.**

**Coach memory writer:** `src/lib/coachMemory.js` → `recordCoachMemory()` — **defined but never called**. Coach Notes/Patterns won't auto-update after sessions.

**Orchestrator memory:** writes `memories/{id}` with daily themes — **no UI reads this collection**.

---

## Netlify functions

| Function | Role |
|----------|------|
| `coach.js` | Gemini proxy for live coaching |
| `agent-control.js` | Dispatch orchestration or undo actions |
| `orchestrate-background.js` | Background daily orchestration |
| `midnight.js` | Cron dispatcher |
| `_orchestrator.js` | Core daily pipeline (imported) |
| `todoist.js` | Todoist API proxy + action ledger |
| `toggl.js` | Toggl API proxy |
| `calendar-api.js` | Google Calendar events |
| `google-oauth-start.js` | OAuth URL generation |
| `google-oauth-callback.js` | Token exchange + storage |
| `health-ingest.js` | Apple Shortcut health webhook |
| `_serverConnectors.js` | Evidence fetch + credential crypto |
| `_undoAction.js` | Todoist action undo |
| `_auth.js` | Firebase JWT → owner UID |
| `_firebaseAdmin.js` | Firestore admin |
| `_agentUtils.js` | Shared utilities |

---

## What works (with env configured)

- Firebase auth + single-user gate
- Full guided Session flow: Gemini coaching → strategy → Todoist sync → workbook
- Daily brief preparation (manual + midnight cron)
- Todoist / Toggl / Calendar server-side proxies with owner auth
- Calendar planned-vs-actual comparison
- Toggl TimerBar relabel workflow
- Persona CRUD + goal migration on login
- Progress timeline + realtime progress view + workbook archive
- Health CSV import + Shortcut ingest
- Todoist action audit + undo from Progress
- Voice dictation in session textareas (browser-dependent)
- Mobile-first shell: bottom nav, action dock, safe-area layout
- Reschedule-before-create Todoist discipline + duplicate prevention

---

## Partially implemented or disconnected

| Area | Status |
|------|--------|
| Coach memory after sessions | `recordCoachMemory` never called |
| Agent autonomy toggle | Saved in settings; orchestrator applies 0 actions |
| `memories` Firestore collection | Written nightly; no UI reader |
| Persona Habits → workbook | Orchestrator reads for metrics; workbook uses AI/default habits |
| Goal numeric tracking UI | Orchestrator supports baseline/current/target; Persona UI is title/content only |
| Weekly/monthly reviews | Minimal stub text only |
| Pattern agent | Single hardcoded low-completion rule |
| Memory agent | Only brief `themes[]`, not session-derived memories |
| Notifications | Static copy in Sidebar — not connected to agent output |
| Orphaned pages | Home, Journal, Coach, Visualize — not routed |
| `/tasks` route | Works but omitted from bottom nav |
| Midnight locking (client) | Workbook guarded; journal has no `closedAt` write guard |
| Mind dump agent | Raw save only; no extraction |
| Dream agent | Zero implementation |
| Weekly goal focus agent | Heuristic primary goal only; no weekly rotation |
| Workbook review in session | Not a dedicated stage |
| Acceptance tests | 6 unit tests only; 18 scope scenarios not automated |

---

## Tests

| File | Coverage |
|------|----------|
| `test/agent-utils.test.js` | Karachi date, stable IDs, goal forecast eligibility, agent registry routing |
| `test/health.test.js` | Health CSV parsing |

---

## Dev environment notes

- **Local with functions:** `npx netlify-cli dev` at `http://localhost:8888` (loads `.env.local`)
- **Vite only:** `npm run dev` at `http://localhost:5173` — **Netlify functions not available** (Todoist returns 404)
- **Deploy:** `npx netlify-cli deploy --prod --build`

Required env vars: Firebase client keys, `ALLOWED_USER_UID`, `SHELF_GEMINI_API_KEY`, `TODOIST_TOKEN`, Toggl workspace, optional Google OAuth + Calendar credentials. See `SETUP.md`.

---

## Scope gap summary

Compared to [`docs/SHELF_Agent_Scope/`](../../docs/SHELF_Agent_Scope/), approximate completion:

| Category | Estimate |
|----------|----------|
| Core session + integrations | ~70% |
| Evidence + orchestrator | ~55% |
| Workbook | ~75% |
| Goals + weekly focus | ~35% |
| Mind dump + dream agents | ~5% |
| Locking + immutability | ~50% |
| Acceptance test coverage | ~15% |
| **Overall vs Definition of Done** | **~45–50%** |

For scope gap detail see [`scope-gap-report.md`](scope-gap-report.md).  
For the implementation plan see [`.cursor/plans/shelf_scope_implementation_fd4e690c.plan.md`](../plans/shelf_scope_implementation_fd4e690c.plan.md).

---

*This report reflects the codebase as of August 12, 2026. Re-run or update when major features ship.*
