# SHELF Agent Scope — Implementation Gap Report

**Generated:** August 12, 2026  
**Scope reference:** [`docs/SHELF_Agent_Scope/`](../../docs/SHELF_Agent_Scope/)  
**Companion:** [`current-state-report.md`](current-state-report.md) — what the app does today

---

## Executive summary

The core daily loop exists: Session → evidence prep → adaptive coaching → strategy → Todoist commitments → Workbook → execution. Integrations (Todoist, Toggl, Calendar, Persona, Firebase) and a 10-agent orchestrator are in place.

What's not built yet are several specialist agents the docs describe as first-class: **Mind Dump**, **Dream**, and **Weekly Goal**. Midnight locking, deep session state, and acceptance-test coverage are only partial.

| Metric | Estimate |
|--------|----------|
| Overall vs Definition of Done | ~45–50% |
| Strict acceptance tests (18 in doc) | ~3 pass, ~11 partial, ~4 fail |

**Note:** Docs reference OpenAI (`20_OPENAI.md`); the app uses **Gemini** via Netlify Functions.

---

## What's done

### Core architecture

- Daily coaching session is the home route (`Session.jsx`)
- Master Coach concept via orchestrator + guided session (not separate competing coaches in UX)
- Evidence pipeline: Todoist, Toggl, Calendar, workbook, journal, goals, health (`_orchestrator.js`, `_serverConnectors.js`)
- Daily brief prepared before session (`dailyBriefs` in Firestore)
- 10 specialist agents registered with boundary routing (`AGENT_REGISTRY`, `routingFor()`)

### Session flow (partial match to `03_SESSION.md`)

- Mind dump first, raw text saved
- Stages: Welcome → Mind → Review → Coaching → Reflection → Strategy → Tasks → Workbook/execution
- Adaptive questions with turn context (`sessionCoach.js` → `nextCoachingTurn()`)
- Strategy + task plan + workbook generation

### Todoist agent (`06_TODOIST_AGENT.md`)

- Server-side proxy with auth + audit trail
- Backlog fetch + day tasks
- Reschedule-before-create logic (`todoistCommitments.js`)
- Duplicate prevention
- SHELF project mapping (Spirit/Health/Enjoyment/Love/Finance)

### Workbook (`11_WORKBOOK.md`)

- Personalized daily workbook: focus, why it matters, success criteria, action plans, habits, experiment, checkpoints, evening questions, tomorrow note (`DailyWorkbook.jsx`, `createWorkbook()`)
- Saved to Firestore; editable until closed

### Goals & progress (`08_GOAL_SYSTEM.md`)

- Goals in Persona board
- Nightly goal snapshots, velocity, predicted finish (`goalMetrics` in orchestrator)
- Progress page with timelines, projections, patterns, workbook archive

### SHELF & time (`12_SHELF.md`, `18_CALENDAR_TIME.md`)

- SHELF area classification on tasks (`shelf.js`)
- Running Toggl timer + relabel (`TimerBar.jsx`)
- Calendar page: planned vs actual (Todoist + Calendar + Toggl)

### Persona & memory (basics)

- Editable Persona board (`Persona.jsx`)
- Orchestrator writes theme-based memories nightly
- Coach-managed vs user-managed sections

### Security & backend AI (`20_OPENAI.md` — adapted for Gemini)

- Tokens server-side only (Netlify env vars)
- Authenticated function calls (`requireOwner`)
- Structured JSON outputs for strategy/tasks/workbook

---

## Partial (started, not spec-complete)

| Doc | What works | What's missing |
|-----|------------|----------------|
| **01 Master Coach** | Brief + session use evidence | Dreams, mind-dump insights, full persona/memory in live coaching; `recordCoachMemory()` exists but is never called |
| **02 Evidence Snapshot** | Immutable `dailyEvidence` with summaries | Recurring/postponed tasks, mind-dump themes, dream themes, persona as structured snapshot fields |
| **03 Session** | Mind dump + review + coaching | No dedicated workbook review, goal alignment, or backlog cleanup stages |
| **04 Question Engine** | Adaptive turns, repetition detection | No explicit relevance scoring (evidence/importance/novelty/actionability) |
| **05 CBT Coaching** | Evidence/avoidance language in prompts | No structured CBT chain (evidence → belief → behavior → experiment) |
| **06 Todoist Agent** | Pull, reschedule, dedupe | No recurring-task analysis, postpone-pattern detection, obsolete/blocked classification |
| **08 Goal System** | Snapshots + projections | No confidence/trajectory UI, dependencies, weekly focus history; limited numeric goal fields in Persona |
| **11 Workbook** | Most sections present | No explicit "Today's Commitments"; journal prompt is evening questions, not one tailored daytime prompt |
| **13 Persona Memory** | User edit + coach themes | No mind-dump/dream extraction; no source/date/confidence on user memories |
| **14 Session State** | Turns stored (Q/A, phase) | Missing interpretation, pattern, goal link, decision metadata per turn |
| **15 Accountability** | Pattern agent + prompt language | No strong "you postponed X four times" coaching tied to Todoist postpone history |
| **16 Locking** | Workbook `closedAt`; journal/workbook closed on orchestration; `dailyEvidence` immutable | Lock is orchestrator-triggered, not true client midnight; journal save has no `closedAt` guard |
| **17 Visualization** | `Progress.jsx` covers much of it | Full `Visualize.jsx` (Future You, journeys) unrouted — `/visualize` redirects to `/progress` |
| **19 Agent Boundaries** | Registry + routing | Mind/dream/weekly agents effectively absent |
| **20 OpenAI** | Secure backend AI | Gemini not OpenAI; not all mutations validated server-side |

---

## Not done

| Doc | Status |
|-----|--------|
| **07 Weekly Goal Agent** | No weekly focus selection/rotation; primary goal is heuristic (`goalPriority.js` hard-biases 7-figure income) |
| **09 Mind Dump Agent** | Raw dump saved only — no extraction, candidate memories, or persona updates |
| **10 Dream Agent** | Zero implementation — no dream storage, themes, or coach references |
| **22 Acceptance Tests** | 18 scenarios not automated; only 6 unit tests in `test/` (5 pass, 1 fail on goal forecast) |
| **23 Definition of Done** | Blocked by gaps above |

---

## Acceptance tests (`22_ACCEPTANCE_TESTS.md`)

| # | Test | Status |
|---|------|--------|
| 1 | Coach does not ask fixed generic questions every day | Partial |
| 2 | Questions reference actual previous-day evidence | Partial |
| 3 | Previous Workbook explicitly reviewed when relevant | **Fail** |
| 4 | Missed Todoist tasks reviewed | Partial |
| 5 | Existing backlog tasks rescheduled before new tasks created | **Pass** |
| 6 | Duplicate tasks not created | **Pass** |
| 7 | One weekly Goal primary while all Goals remain tracked | Partial |
| 8 | Mind dump creates meaningful memory candidates | **Fail** |
| 9 | Dream themes can become future context | **Fail** |
| 10 | Second Coach question references the first answer | Partial |
| 11 | Workbook unique to the session | **Pass** |
| 12 | Workbook contains planning spaces, checklists, experiment and journal prompt | Partial |
| 13 | Session and Workbook lock at midnight | Partial |
| 14 | Time and task execution snapshots lock at midnight | Partial |
| 15 | Historical records remain immutable | Partial |
| 16 | Important questions have evidence and potential impact | Partial |
| 17 | Coach identifies repeated avoidance as a pattern | Partial |
| 18 | User experiences one coherent Coach rather than multiple agents | Partial |

---

## Definition of Done (`23_DEFINITION_OF_DONE.md`)

| Requirement | Status |
|-------------|--------|
| Coach starts from what actually happened yesterday | Partial — brief exists, workbook review stage missing |
| Reviews time, tasks, backlog, workbook, goals, persona, mind dump, dreams, patterns | Partial — no dreams; mind dump not analyzed; workbook not explicitly reviewed |
| Adaptive, consequential questions | Partial |
| Todoist backlog cleaned before new work | Partial — reschedule-before-create yes; full cleanup/classification no |
| One Goal primary each week | **Not done** |
| Mind dumps & dreams improve long-term memory | **Not done** |
| Personalized, useful Workbook during execution | **Mostly done** |
| Everything historical at midnight | Partial — depends on orchestrator schedule |
| Next session uses locked record | Partial |
| Feels like one highly informed Coach | Partial |

---

## Recommended build order

From [`21_IMPLEMENTATION_PROTOCOL.md`](../../docs/SHELF_Agent_Scope/21_IMPLEMENTATION_PROTOCOL.md):

1. Evidence pipeline — deepen snapshot (postponed/recurring tasks, workbook review inputs)
2. Session relevance — workbook review stage, evidence-bound questions
3. Workbook — commitments section, tailored journal prompt
4. Todoist backlog cleanup — classification + postpone patterns
5. Weekly Goal focus — selection agent + rotation
6. Mind dump memory — extraction → candidate memories
7. Dream memory — new agent end-to-end
8. Locking — true midnight immutability on client + server
9. Visualization — wire or merge `Visualize.jsx` into Progress
10. AI polish + acceptance tests — automate the 18 scenarios

Full phased plan: [`.cursor/plans/shelf_scope_implementation_fd4e690c.plan.md`](../plans/shelf_scope_implementation_fd4e690c.plan.md)

---

## Bottom line

**Solid foundation:** daily session, orchestrator, integrations, workbook, Todoist discipline, progress tracking.

**Biggest missing pieces:** Mind Dump Agent, Dream Agent, Weekly Goal Agent, explicit workbook review in session, reliable midnight locking, and automated acceptance coverage.
