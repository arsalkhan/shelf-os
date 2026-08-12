---
name: SHELF Scope Implementation
overview: Implement the full SHELF Agent Scope on the existing app using Gemini Free API only (server-side via Netlify Functions). Use a deterministic-first agent architecture with a strict daily Gemini call budget, extending the orchestrator and session flows rather than rebuilding.
todos:
  - id: phase-1-evidence
    content: "Phase 1: Extend dailyEvidence + Todoist analysis + enrich prepareWithGemini; fix goal forecast unit test"
    status: pending
  - id: phase-2-session
    content: "Phase 2: Workbook review stage, goal alignment, relevance gate, backlog cleanup UI, wire recordCoachMemory"
    status: pending
  - id: phase-4-weekly-focus
    content: "Phase 4: Deterministic weekly focus scorer + meta/weeklyFocus storage + Session/Progress UI"
    status: pending
  - id: phase-3-workbook
    content: "Phase 3: Add Today's Commitments + custom journal prompt to workbook generation and UI"
    status: pending
  - id: phase-6-locking
    content: "Phase 6: Client + server midnight immutability guards for journal, workbook, snapshots"
    status: pending
  - id: phase-5-memory-agents
    content: "Phase 5: Mind dump + dream capture, nightly Gemini extraction, memoryCandidates flow"
    status: pending
  - id: phase-7-viz
    content: "Phase 7: Merge Visualize into Progress; wire orchestrator visualization metrics"
    status: pending
  - id: phase-8-tests
    content: "Phase 8: Automate 18 acceptance scenarios; enable JSON mode in coach.js; final DoD verification"
    status: pending
isProject: false
---

# SHELF Scope Implementation Plan (Gemini Free API Only)

## Guiding principles

Treat [`docs/SHELF_Agent_Scope/20_OPENAI.md`](docs/SHELF_Agent_Scope/20_OPENAI.md) as **“secure backend LLM integration”** — the requirements (server-only keys, structured outputs, server-side validation) apply to Gemini. **Do not add OpenAI code paths.**

Follow [`docs/SHELF_Agent_Scope/00_READ_FIRST.md`](docs/SHELF_Agent_Scope/00_READ_FIRST.md) and [`21_IMPLEMENTATION_PROTOCOL.md`](docs/SHELF_Agent_Scope/21_IMPLEMENTATION_PROTOCOL.md): extend what exists, smallest safe change, fix broken behavior instead of duplicating.

### Best architecture for this codebase

```mermaid
flowchart TB
  subgraph syncAgents [Deterministic agents - no LLM]
    TodoistSync[Todoist/Toggl/Calendar sync]
    BacklogClass[Backlog classifier]
    WeeklyScore[Weekly focus scorer]
    PatternDetect[Pattern detector]
    LockGuard[Lock + immutability]
  end

  subgraph llmBatch [Nightly batch - 2 to 3 Gemini calls]
    Midnight[midnight.js cron]
    Orch[runDailyOrchestration]
    Evidence[dailyEvidence snapshot]
    Prepare[prepareWithGemini]
    Extract[Mind + Dream extraction]
    Midnight --> Orch
    Orch --> Evidence
    syncAgents --> Evidence
    Evidence --> Prepare
    Evidence --> Extract
    Prepare --> Brief[dailyBriefs]
  end

  subgraph liveCoach [Live session - budgeted Gemini calls]
    Session[Session.jsx]
    CoachLib[sessionCoach.js]
    CoachFn[coach.js proxy]
    TaskAgent[todoistCommitments.js]
    Memory[recordCoachMemory]
    Session --> CoachLib --> CoachFn
    CoachLib --> TaskAgent
    Session --> Memory --> CoachFn
  end

  Brief --> Session
  Evidence --> Brief
```

**Why this is the best approach:**

1. **One Coach voice** — Only [`sessionCoach.js`](src/lib/sessionCoach.js) and [`prepareWithGemini`](netlify/functions/_orchestrator.js) generate user-facing language. “Agents” are data prep + Firestore writes ([`19_AGENT_BOUNDARIES.md`](docs/SHELF_Agent_Scope/19_AGENT_BOUNDARIES.md)).
2. **Deterministic-first** — Todoist classification, weekly focus scoring, pattern detection, locking, and snapshot immutability should be **code**, not LLM calls. Gemini is for observations, questions, workbook prose, and memory extraction.
3. **Evidence before questions** — Every coaching prompt reads a **compact** [`dailyBriefs`](netlify/functions/_orchestrator.js) + structured [`dailyEvidence`](netlify/functions/_orchestrator.js), never raw Firestore dumps ([`02_EVIDENCE_SNAPSHOT.md`](docs/SHELF_Agent_Scope/02_EVIDENCE_SNAPSHOT.md)).
4. **Gemini free-tier discipline** — Consolidate calls, use existing fallbacks in [`sessionCoach.js`](src/lib/sessionCoach.js), and prefer `responseMimeType: 'application/json'` (already used in orchestrator).

### Daily Gemini call budget (target)

| When | Calls | Purpose |
|------|-------|---------|
| Nightly orchestrator | 1 | `prepareWithGemini` — welcome, observations, opening questions |
| Nightly orchestrator | 0–1 | Mind-dump extraction (if yesterday had a dump) |
| Nightly orchestrator | 0–1 | Dream extraction (if dream logged) |
| Live session | 6–10 | Coaching turns (1 call each, capped at 12), reflection, strategy, tasks, workbook |
| Session end | 1 | `recordCoachMemory` |

**Hard cap:** ~15 calls/day. If rate-limited (429), existing deterministic fallbacks already prevent session failure.

**Optimization later (Phase 6):** batch reflection + strategy into one JSON call; batch coaching turns only when user answers quickly (optional).

---

## Phase 1 — Evidence pipeline (foundation)

**Goal:** Build the structured snapshot the Coach needs before any new session logic.

**Primary files:**
- [`netlify/functions/_orchestrator.js`](netlify/functions/_orchestrator.js)
- [`netlify/functions/_serverConnectors.js`](netlify/functions/_serverConnectors.js)
- New: `netlify/functions/_evidenceAnalysis.js` (pure functions, unit-testable)

**Changes:**

1. **Extend `dailyEvidence` schema** with derived fields (not raw API dumps):
   - `workbookSummary`: commitments, experiment, habit completion, key answers, stated obstacles
   - `todoistAnalysis`: recurring tasks, repeatedly postponed tasks (due-date history from backlog + last 14 days of evidence)
   - `weeklyFocus`: goal id + title + objective (from Phase 4 scorer; stub null initially)
   - `personaSummary`: compact values/mission/recent memories/patterns (from persona + `memories` collection)
   - `mindDumpSummary`: null until Phase 5
   - `dreamSummary`: null until Phase 5

2. **Todoist backlog intelligence** (deterministic):
   - Classify backlog items: `overdue`, `postponed_pattern` (due changed ≥2 times in 14 days), `recurring`, `blocked_stale` (no due + old)
   - Store in `todoistAnalysis` on evidence doc

3. **Enrich `prepareWithGemini` prompt** to include new summary fields + weekly focus. Keep one call; expand fallback observations in code when Gemini fails.

4. **Fix existing test:** [`test/agent-utils.test.js`](test/agent-utils.test.js) — `goal forecast waits for fourteen days` (currently failing).

**Acceptance tests unlocked:** #2, #4, #14 (partial), #17 (partial)

---

## Phase 2 — Session relevance

**Goal:** Match [`03_SESSION.md`](docs/SHELF_Agent_Scope/03_SESSION.md) flow — especially workbook review, goal alignment, and evidence-bound questions.

**Primary files:**
- [`src/pages/Session.jsx`](src/pages/Session.jsx)
- [`src/lib/sessionCoach.js`](src/lib/sessionCoach.js)
- [`src/lib/coachPrompt.js`](src/lib/coachPrompt.js)

**Changes:**

1. **Insert Workbook Review stage** between Mind and Review (or as first Review sub-phase):
   - New stage: `workbook` — 1–3 evidence-bound prompts from `brief.workbookObservations` (prepared nightly from yesterday’s workbook)
   - Example source: yesterday’s experiment, commitments, “if obstacle then…” plans vs actual Todoist/Toggl

2. **Add Goal Alignment mini-stage** before Strategy:
   - One structured turn referencing `weeklyFocus` + goal velocity from brief
   - Can reuse coaching UI with `phase: 'goal'`

3. **Question relevance gate** ([`04_QUESTION_ENGINE.md`](docs/SHELF_Agent_Scope/04_QUESTION_ENGINE.md)):
   - **Deterministic pre-check:** reject question if no `evidenceRef` in Gemini JSON output
   - Extend `nextCoachingTurn` JSON schema:

```json
{
  "acknowledgement": "...",
  "theme": "...",
  "nextQuestion": "...",
  "evidenceRef": "workbook.commitment|todoist.overdue|pattern.low_completion|...",
  "goalLink": "goal id or empty",
  "readyForReflection": false
}
```

   - Store on each turn in `coachingTurns` ([`14_SESSION_STATE.md`](docs/SHELF_Agent_Scope/14_SESSION_STATE.md))

4. **Wire `recordCoachMemory`** at session completion (after workbook generation):
   - Call existing [`src/lib/coachMemory.js`](src/lib/coachMemory.js) from Session.jsx when entering `execution` stage
   - Pass commitments, turns, strategy summary, and yesterday evidence

5. **Backlog cleanup stage** before Tasks ([`06_TODOIST_AGENT.md`](docs/SHELF_Agent_Scope/06_TODOIST_AGENT.md)):
   - Show classified backlog from brief (`postponed`, `recurring`, `overdue`)
   - Coach presents reschedule recommendations; user confirms before `createTaskPlan`

**Acceptance tests unlocked:** #1, #3, #10, #16, #18

---

## Phase 3 — Workbook completion

**Goal:** Full [`11_WORKBOOK.md`](docs/SHELF_Agent_Scope/11_WORKBOOK.md) sections.

**Primary files:**
- [`src/lib/sessionCoach.js`](src/lib/sessionCoach.js) — `createWorkbook()`
- [`src/components/DailyWorkbook.jsx`](src/components/DailyWorkbook.jsx)

**Changes:**

1. Add **Today's Commitments** section — mirror `generatedTasks` + strategy priorities as checklist items
2. Add **Custom Journal Prompt** — separate from evening reflection questions; generated in same `createWorkbook` Gemini call:

```json
{
  "journalPrompt": "one tailored question tied to session + weekly focus",
  "eveningQuestions": ["..."]
}
```

3. Ensure action planning fields include: why, when, where, obstacle, if-obstacle-then (verify [`DailyWorkbook.jsx`](src/components/DailyWorkbook.jsx) mapping)

**Acceptance tests unlocked:** #11, #12

---

## Phase 4 — Weekly Goal Agent

**Goal:** [`07_WEEKLY_GOAL_AGENT.md`](docs/SHELF_Agent_Scope/07_WEEKLY_GOAL_AGENT.md) — one primary weekly focus, all goals still tracked.

**Primary files:**
- Replace heuristic-only [`src/lib/goalPriority.js`](src/lib/goalPriority.js) with shared scorer used client + server
- New: `src/lib/weeklyFocus.js` + call from orchestrator on Monday (or rolling 7-day window)

**Scoring (deterministic, no LLM):**

| Signal | Weight |
|--------|--------|
| Nearest deadline | high |
| Stalled (no progress 7d) | high |
| Low recent attention (no tasks linked) | medium |
| Strategic importance (persona priority field) | medium |
| Dependency blocking other goals | medium |
| SHELF balance (under-served area) | low |

**Storage:** `users/{uid}/meta/weeklyFocus` — `{ goalId, title, objective, weekStart, weekEnd, selectedAt, rationale[] }`

**UI:** Show “Weekly Focus” on Session welcome + Progress page. Allow manual override in Persona/settings (stored as `manualOverride: true`).

**Acceptance tests unlocked:** #7

---

## Phase 5 — Mind Dump + Dream agents

**Goal:** [`09_MIND_DUMP_AGENT.md`](docs/SHELF_Agent_Scope/09_MIND_DUMP_AGENT.md) + [`10_DREAM_AGENT.md`](docs/SHELF_Agent_Scope/10_DREAM_AGENT.md)

### Mind Dump Agent

- **Session rule preserved:** save raw text only; no immediate coach response ([`03_SESSION.md`](docs/SHELF_Agent_Scope/03_SESSION.md))
- **Extraction timing:** nightly orchestrator reads yesterday’s `journal.mindDump`
- **New Gemini call** in orchestrator (or shared `_geminiExtract.js` helper):

```json
{
  "candidates": [
    { "type": "value|preference|concern|aspiration|...", "content": "...", "confidence": 0.0-1.0 }
  ]
}
```

- **Storage:** `users/{uid}/memoryCandidates/{id}` with `status: pending|approved|rejected`, `sourceDate`, `source: mind_dump`
- High-confidence candidates → `memories` collection; ambiguous → pending for Coach review in Persona UI (simple approve/dismiss list)

### Dream Agent

- **Capture UI:** optional “Dream log” textarea on Mind stage (collapsible) — saves to `users/{uid}/dreams/{date}`
- **Separate from Persona** per spec
- **Nightly extraction:** themes, emotions, recurring symbols vs last 30 days of dreams
- **Storage:** `users/{uid}/dreams/{date}` + `users/{uid}/dreamInsights/{id}`
- Coach references themes only as hypotheses (prompt guardrails already in [`coachPrompt.js`](src/lib/coachPrompt.js))

**Acceptance tests unlocked:** #8, #9

---

## Phase 6 — Locking + immutability

**Goal:** [`16_LOCKING.md`](docs/SHELF_Agent_Scope/16_LOCKING.md) — true midnight accountability.

**Primary files:**
- [`netlify/functions/midnight.js`](netlify/functions/midnight.js) — already fires at `0 19 * * *` UTC (= midnight PKT)
- [`src/lib/data.js`](src/lib/data.js)
- [`src/pages/Session.jsx`](src/pages/Session.jsx), [`DailyWorkbook.jsx`](src/components/DailyWorkbook.jsx)

**Changes:**

1. **Server lock (orchestrator):** already sets `closedAt` on journal/workbook — extend to:
   - `journal.complete = true`
   - snapshot `commitments`, `coachingTurns`, `generatedTasks` into `dailyEvidence` or `history/{date}`

2. **Client lock:** helper `isDayLocked(dateKey)` — if `dateKey < todayKey()` OR doc has `closedAt`, block writes
   - Add guard in `saveTodayJournalEntry` (mirror workbook guard at line 133)
   - Session.jsx: read-only mode for past days; disable inputs when `closedAt` on today doc after midnight

3. **Timezone:** use existing `karachiDate()` consistently for “today” boundaries

**Acceptance tests unlocked:** #13, #14, #15

---

## Phase 7 — Visualization

**Goal:** [`17_VISUALIZATION.md`](docs/SHELF_Agent_Scope/17_VISUALIZATION.md)

**Approach:** Merge, don’t duplicate — [`Visualize.jsx`](src/pages/Visualize.jsx) features (Future You, journey timelines) become tabs/sections inside [`Progress.jsx`](src/pages/Progress.jsx). Remove redirect stubs in [`App.jsx`](src/App.jsx) lines 53–54 or point `/visualize` to Progress with hash/tab.

Orchestrator `visualization` agent output already feeds `progressViews/current` — wire any missing metrics from enriched evidence.

---

## Phase 8 — Acceptance tests + polish

**Goal:** [`22_ACCEPTANCE_TESTS.md`](docs/SHELF_Agent_Scope/22_ACCEPTANCE_TESTS.md) + [`23_DEFINITION_OF_DONE.md`](docs/SHELF_Agent_Scope/23_DEFINITION_OF_DONE.md)

1. Add `test/acceptance/` with 18 scenario tests (mostly deterministic on mock evidence + Firestore fixtures; 2–3 integration tests against orchestrator pure functions)
2. Document manual test checklist in existing [`SETUP.md`](SETUP.md) (not a new markdown doc unless you ask)
3. **Gemini polish:** enable `responseMimeType: 'application/json'` in [`coach.js`](netlify/functions/coach.js) for structured session calls (matching orchestrator)
4. **Remove dead settings:** optional cleanup of unused `geminiApiKey` client field in [`settings.js`](src/lib/settings.js) if it implies client-side keys

---

## Implementation order (recommended)

This follows doc priority but groups work for fastest user-visible impact:

| Order | Phase | Why first |
|-------|-------|-----------|
| 1 | Phase 1 — Evidence | Everything else depends on richer snapshot |
| 2 | Phase 2 — Session relevance | Biggest coaching quality jump |
| 3 | Phase 4 — Weekly focus | Cheap (deterministic), high strategic value |
| 4 | Phase 3 — Workbook | Small UI + prompt changes |
| 5 | Phase 6 — Locking | Accountability trust |
| 6 | Phase 5 — Mind/Dream | New collections + UI; needs evidence patterns stable |
| 7 | Phase 7 — Visualization | UX polish |
| 8 | Phase 8 — Tests | Lock in Definition of Done |

---

## What we explicitly will NOT build

- OpenAI provider, API key UI, or dual-model routing
- Separate chat interfaces per agent (violates Master Coach rule)
- Client-side Gemini calls (keep [`coach.js`](netlify/functions/coach.js) as sole proxy)
- Rebuilding Session, orchestrator, or Todoist integration from scratch

---

## Success criteria (Definition of Done)

From [`23_DEFINITION_OF_DONE.md`](docs/SHELF_Agent_Scope/23_DEFINITION_OF_DONE.md):

- Coach opens from yesterday’s evidence including workbook, tasks, time, goals, mind dump themes, dream themes
- Questions are adaptive, evidence-cited, and consequential
- Todoist backlog cleaned (classify + reschedule-before-create) before new tasks
- One weekly primary goal with all goals tracked
- Mind dump and dreams produce durable memory candidates
- Workbook is personalized with commitments + journal prompt
- Session, workbook, snapshots immutable after midnight PKT
- User experiences one Coach, not multiple agents

Estimated effort: **6–8 focused implementation cycles** (one phase per cycle), with Phases 1–2 delivering ~70% of perceived coaching quality improvement.
