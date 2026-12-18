# SHELF OS

A single-user, mobile-first **Personal Life & Coaching Operating System** centered on one guided daily coaching session, an editable Daily Coaching Workbook, a planned-vs-actual Calendar, goal trajectory forecasts, and a midnight multi-agent evidence pipeline.

Built with **React 19 + Vite 8 + Tailwind CSS v4**, **Firebase** (Firestore + single-user JWT auth), and **20 Netlify Functions** proxying Gemini, Todoist, Toggl Track, Google Calendar, Apple Health webhooks, and protected state writes.

**Start here → [SETUP.md](./SETUP.md)** for full account setup, environment variables, and Netlify deployment instructions.

---

## The S.H.E.L.F. Framework

Tasks and Toggl time entries are categorized across five life pillars (`src/lib/shelf.js`, `src/lib/settings.js`):

| Code  | Area              | Focus                                                  |
| ----- | ----------------- | ------------------------------------------------------ |
| **S** | **Spiritual**     | Faith, prayer, Quran study, meditation, reflection     |
| **H** | **Health**        | Exercise, sleep, mood, energy, nutrition               |
| **E** | **Entertainment** | Books, hobbies, films, intentional recharge            |
| **L** | **Love**          | Family, children, friendships, relationships           |
| **F** | **Finance**       | Career, clients, business, income _(default fallback)_ |

---

## Daily Lifecycle

1. **Midnight Preparation (`0 19 * * *` UTC = midnight `Asia/Karachi`)**
   - `netlify/functions/midnight.js` dispatches `orchestrate-background.js` → `_orchestrator.js`.
   - Yesterday's journal and Daily Coaching Workbook are closed (`closedAt`).
   - Evidence from Todoist (day tasks + backlog), Toggl Track, Google Calendar, Health logs, journal, and Persona is frozen into an immutable `dailyEvidence/{date}` snapshot (capped at 40 items / 700 KB).
   - **10 specialist agents** run, classify the Todoist backlog (`recurring`, `postponed_pattern`, `overdue`, `stale_undated`, `active`), score the Weekly Focus goal, update `progressViews/current`, and prepare `dailyBriefs/{today}`.
2. **10-Stage Guided Coaching Session (`/`)**
   - Opens with the prepared daily brief rather than a blank chat:
     `Welcome` → `Mind` _(voice mind dump, dream log, health check-in)_ → `Review` _(evidence-cited opening questions)_ → `Coaching` _(6–8 adaptive Gemini CBT turns)_ → `Reflection` → `Goal` _(weekly focus alignment)_ → `Strategy` → `Backlog` _(postponed/overdue triage)_ → `Tasks` _(2–5 confirmed Todoist commitments with reschedule-before-create discipline)_ → `Workbook`.
3. **All-Day Execution & Forecasting**
   - The session generates an editable **Daily Coaching Workbook** (`DailyWorkbook.jsx`) with health signals, commitments, per-task implementation intentions (obstacles + if-then responses), habits, a coach experiment, and evening CBT prompts.
   - A sticky **Toggl TimerBar** tracks live S.H.E.L.F. minutes across every page, **Calendar** compares planned vs actual blocks, and **Progress** tracks goal velocity, forecasts, S.H.E.L.F. balance, Todoist action undo, and archived read-only workbooks.

---

## Architecture & Guardrails

### Active Routes

| Route       | Page                     | Purpose                                                                                      |
| ----------- | ------------------------ | -------------------------------------------------------------------------------------------- |
| `/`         | `src/pages/Session.jsx`  | 10-stage guided coaching session & Daily Workbook                                            |
| `/calendar` | `src/pages/Calendar.jsx` | Planned (Google Calendar + Todoist) vs actual (Toggl) timeline                               |
| `/progress` | `src/pages/Progress.jsx` | Goal trajectories, finish forecasts, agent runs, Todoist undo, workbook archive              |
| `/persona`  | `src/pages/Persona.jsx`  | Editable life board (Mission, Vision, Values, Goals, Habits, etc.) + memory candidate review |
| `/tasks`    | `src/pages/Tasks.jsx`    | Todoist CRUD + local side tasks                                                              |

_(Legacy routes `/visualize`, `/journal`, and `/coach` redirect into `/progress` or `/`.)_

### Specialist Agents (`netlify/functions/_orchestrator.js`)

| Agent               | Cadence         | Role                                                                  |
| ------------------- | --------------- | --------------------------------------------------------------------- |
| `goal`              | Daily           | Goal position, velocity, confidence, and finish-date eligibility      |
| `habit`             | Daily           | Persona Habits vs Daily Workbook completion and streaks               |
| `pattern`           | Evidence-gated  | Recurring patterns requiring ≥3 observations across ≥7 days           |
| `memory`            | Daily           | Deduplicated durable lessons, preferences, and themes with provenance |
| `prediction`        | Daily           | Pace forecasts gated on ≥14 active days and ≥2 observations           |
| `future-projection` | Forecast-gated  | Translates eligible forecasts into scenarios and course corrections   |
| `weekly-review`     | Weekly (Monday) | Closes and compares the completed week                                |
| `monthly-review`    | Monthly (1st)   | Closes the month and records trajectory changes                       |
| `visualization`     | Daily           | Materializes deterministic Progress metrics and S.H.E.L.F. balance    |
| `coach`             | Daily           | Routes specialists and prepares today's evidence-cited brief          |

### Weekly Focus Scoring (`src/lib/weeklyFocus.js`)

Deterministically ranks active goals on a 0–100 scale each Karachi Monday (overridable via `POST /.netlify/functions/weekly-focus`):

- **Deadline urgency:** up to `30` pts
- **Stalled velocity (no recent progress):** `25` pts
- **Strategic importance:** up to `20` pts
- **Blocking dependencies:** up to `15` pts (`5` per blocked goal)
- **No recently linked task:** `7` pts
- **Zero tracked minutes in its S.H.E.L.F. area:** `3` pts

### Security, Integrity & AI Budget

- **Single-user gate:** Firebase JWT verified in `netlify/functions/_auth.js` against `ALLOWED_USER_UID` (plus `VITE_ALLOWED_USER_EMAIL` on the client).
- **Server-enforced day locking:** `firestore.rules` makes `journal`, `workbooks`, `dreams`, `history`, `dailyEvidence`, `dailyBriefs`, `weeklyFocus`, `memoryCandidates`, and `memories` read-only from the client. Writes go through `daily-state.js`, rejecting closed or non-today `Asia/Karachi` dates with HTTP `409 DAY_LOCKED`.
- **Gemini budget & caching:** `_geminiBudget.js` enforces a hard **15 requests/day** Firestore transaction cap and caches responses by SHA-256 operation ID, with `gemini-3.5-flash` → `gemini-2.5-flash` fallback in `coach.js`.
- **Evidence-cited questions:** `src/lib/contracts.js` validates that coaching questions reference real IDs from the day's evidence registry.
- **Human-in-the-loop memory:** Session memory proposals land in `memoryCandidates` as `pending` and only promote to `memories` via `memory-review.js`.
- **Audited Todoist mutations:** `todoist.js` and `_undoAction.js` block shared/collaborative projects, log mutations, and allow one-click undo from Progress.

---

## Netlify Functions Overview

| Group                         | Functions                                                                                                                                    |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| **AI & Orchestration**        | `coach.js`, `_geminiBudget.js`, `midnight.js`, `orchestrate-background.js`, `_orchestrator.js`, `_evidenceAnalysis.js`                       |
| **Protected State & Control** | `daily-state.js`, `memory-review.js`, `weekly-focus.js`, `agent-control.js`, `_undoAction.js`                                                |
| **Integrations**              | `todoist.js`, `toggl.js`, `calendar-api.js`, `google-oauth-start.js`, `google-oauth-callback.js`, `health-ingest.js`, `_serverConnectors.js` |
| **Auth & Shared Utils**       | `_auth.js`, `_firebaseAdmin.js`, `_agentUtils.js`                                                                                            |

---

## Local Development

Requires **Node.js ≥ 20**.

```bash
npm install
cp .env.example .env.local   # fill in Firebase, ALLOWED_USER_UID, Todoist, Toggl, Gemini keys
```

### Frontend only (Vite)

```bash
npm run dev
```

Serves the React SPA at `http://localhost:5173`. Note that `/.netlify/functions/*` endpoints are **not** available under plain Vite.

### Full stack with Netlify Functions

```bash
npx netlify-cli dev
```

Open `http://localhost:8888` so API proxies (`coach`, `todoist`, `toggl`, `daily-state`, etc.) run locally using `.env.local`.

---

## Scripts & Testing

| Command              | Description                                                                                                                                        |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run dev`        | Start Vite dev server (`:5173`)                                                                                                                    |
| `npm run build`      | Production build into `dist/`                                                                                                                      |
| `npm run preview`    | Preview the built `dist/` bundle                                                                                                                   |
| `npm run lint`       | Run `oxlint` across the codebase                                                                                                                   |
| `npm test`           | Run unit tests (`node --test`: Karachi day math, contracts, evidence analysis, backlog classification, weekly focus, health CSV, dream recurrence) |
| `npm run test:rules` | Run Firestore security rule tests against the local Firebase Firestore emulator                                                                    |

---

## Further Documentation

- [SETUP.md](./SETUP.md) — Account setup, environment variables, and deploy steps
- [docs/SHELF_Agent_Scope/](./docs/SHELF_Agent_Scope/) — Full target architecture and agent specifications
- [docs/CURRENT_STATE_REPORT.md](./docs/CURRENT_STATE_REPORT.md) — Historical August 12 baseline snapshot
