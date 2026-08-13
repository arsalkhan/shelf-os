---
name: SHELF Scope Implementation v2
overview: Complete the SHELF Agent Scope by evolving the existing React, Firestore, Netlify Functions, and Gemini implementation. The plan makes evidence compact and traceable, keeps critical mutations server-controlled, enforces a real Gemini request budget, and makes historical records immutable even when the midnight cron is delayed.
todos:
  - id: phase-0-contracts
    content: "Phase 0: Freeze schemas, inject time dependencies, add validation and test foundations"
    status: completed
  - id: phase-1-evidence
    content: "Phase 1: Build compact immutable dailyEvidence v2 and deterministic Todoist history analysis"
    status: completed
  - id: phase-2-session
    content: "Phase 2: Add evidence registry, workbook review, adaptive state, and goal alignment"
    status: completed
  - id: phase-3-workbook
    content: "Phase 3: Complete workbook commitments, action plans, and tailored journal prompt"
    status: completed
  - id: phase-4-backlog
    content: "Phase 4: Add explicit backlog cleanup and confirmed reschedule-before-create flow"
    status: completed
  - id: phase-5-weekly-focus
    content: "Phase 5: Add deterministic weekly focus selection, override, history, and UI"
    status: completed
  - id: phase-6-memory
    content: "Phase 6: Add server-controlled session and mind-dump memory candidates"
    status: completed
  - id: phase-7-dreams
    content: "Phase 7: Add dream capture, recurring-theme analysis, and hypothesis-only context"
    status: completed
  - id: phase-8-locking
    content: "Phase 8: Enforce server-authoritative midnight locking and immutable snapshots"
    status: completed
  - id: phase-9-visualization
    content: "Phase 9: Consolidate Visualize into Progress using materialized deterministic metrics"
    status: completed
  - id: phase-10-verification
    content: "Phase 10: Complete all acceptance tests, security tests, migration checks, and DoD audit"
    status: completed
isProject: false
---

# SHELF Scope Implementation Plan v2

## Outcome

Complete the requirements in `docs/SHELF_Agent_Scope/` without rebuilding the application or adding another AI provider.

The finished system must:

- start each session from a finalized previous-day evidence snapshot;
- ask questions that cite real, validated evidence;
- preserve one coherent Coach voice;
- clean existing Todoist work before creating more work;
- maintain one weekly focus while tracking every goal;
- turn mind dumps, dreams, and sessions into reviewable long-term memory;
- produce a personalized, executable workbook;
- prevent historical data from changing after midnight in Asia/Karachi;
- stay usable when Gemini is unavailable or its daily budget is exhausted.

## Baseline

Preserve and extend these working systems:

- React session flow in `src/pages/Session.jsx`;
- structured Coach helpers in `src/lib/sessionCoach.js`;
- authenticated Gemini proxy in `netlify/functions/coach.js`;
- nightly orchestration in `netlify/functions/_orchestrator.js`;
- Todoist mutation validation, idempotency, and audit actions;
- daily workbook UI and persistence;
- goal, habit, pattern, projection, and progress materialization;
- Netlify midnight schedule at `0 19 * * *` UTC.

Known baseline checks:

- `npm run build` passes;
- `npm run lint` passes with one existing Fast Refresh warning;
- `npm test` has five passing tests and one failing forecast-date test.

## Non-negotiable architecture decisions

### 1. One Coach, deterministic specialists

Only the session Coach and nightly preparation produce user-facing coaching language. Evidence, backlog, focus, pattern, locking, and deduplication logic remains deterministic.

Mind, Dream, Goal, Todoist, and Pattern agents produce typed data for the Coach. They do not create separate chat experiences.

### 2. Server-authoritative critical mutations

The browser may edit current-day session and workbook state through authenticated Netlify endpoints, but it must not directly approve memories, rewrite Persona, lock documents, or mutate historical records.

Critical writes must be validated server-side:

- Todoist actions;
- memory approval and rejection;
- Persona updates derived from AI;
- weekly-focus selection and override;
- journal/workbook closure;
- immutable daily snapshots.

Do not wire the existing client-side `recordCoachMemory()` directly into Session completion. Replace it with a server-owned completion/memory workflow that uses transactions and dedicated memory documents.

### 3. Evidence references are IDs, not free-form claims

Every important generated question must reference one or more IDs from an evidence registry prepared by the server. A nonempty arbitrary string is not sufficient.

If references are absent or invalid, use a deterministic question tied to an available registry entry. If there is no consequential evidence, ask a clearly labeled current-state question rather than pretending it came from yesterday.

### 4. Historical snapshots are create-once

`dailyEvidence/{date}` is finalized once. A forced rerun must not overwrite it.

Late external changes are stored in `evidenceCorrections` or a new version linked to the original snapshot. Reports default to the finalized snapshot and may separately disclose corrections.

### 5. Gemini budget counts actual provider requests

All Gemini calls, including model fallback attempts, pass through a server-side budget guard. Logical operations use idempotency keys and may reuse a cached result.

Daily target:

| Operation | Maximum logical calls |
|---|---:|
| Nightly evidence preparation and optional extraction | 1 consolidated call |
| Adaptive coaching turns | 8 |
| Reflection + strategy | 1 combined call |
| Task recommendations | 1 |
| Workbook + session memory candidates | 1 combined call |
| Retry reserve across models | 3 actual requests |
| Hard maximum | 15 actual provider requests |

When the budget is exhausted, deterministic fallbacks complete the workflow. The UI should say that a local fallback was used without presenting it as a failure.

### 6. Tests ship with each phase

Phase 10 completes the cross-feature acceptance suite; it is not the first time new behavior is tested. Every earlier phase adds unit, integration, rules, and UI tests for its own contract.

## Core data contracts

All generated records include `schemaVersion`, stable IDs, provenance, and timestamps. Use a validation library or small explicit validators shared by server functions; do not trust parsed Gemini JSON directly.

### `dailyEvidence/{date}` v2

```json
{
  "schemaVersion": 2,
  "id": "daily-YYYY-MM-DD",
  "date": "YYYY-MM-DD",
  "timezone": "Asia/Karachi",
  "status": "finalized",
  "coverage": {},
  "registry": [
    {
      "id": "todoist.task.<taskId>.missed",
      "kind": "todoist_missed",
      "summary": "Compact factual statement",
      "sourceIds": ["todoist:<taskId>"],
      "importance": 0.0
    }
  ],
  "workbookSummary": {},
  "todoistSummary": {},
  "todoistAnalysis": {},
  "timeSummary": {},
  "calendarSummary": {},
  "healthSummary": {},
  "goalSummary": {},
  "weeklyFocus": null,
  "personaSummary": {},
  "mindDumpSummary": null,
  "dreamSummary": null,
  "finalizedAt": "ISO timestamp"
}
```

Do not copy full Firestore documents or unbounded API payloads into this document. Store only the compact fields required for coaching and reporting. Enforce per-section item limits and a total serialized-size guard before writing.

### Daily brief v2

```json
{
  "schemaVersion": 2,
  "date": "YYYY-MM-DD",
  "preparedFrom": "YYYY-MM-DD",
  "evidenceId": "daily-YYYY-MM-DD",
  "welcome": "...",
  "observations": [
    { "text": "...", "evidenceRefs": ["..."] }
  ],
  "openingQuestions": [
    {
      "question": "...",
      "evidenceRefs": ["..."],
      "potentialImpact": "...",
      "goalId": null
    }
  ],
  "workbookReview": [],
  "backlogReview": [],
  "weeklyFocus": null,
  "preparedAt": "ISO timestamp"
}
```

### Coaching turn v5

```json
{
  "id": "stable turn id",
  "phase": "review|deep|goal",
  "observation": "...",
  "evidenceRefs": ["..."],
  "question": "...",
  "answer": "...",
  "interpretation": "...",
  "emergingPattern": null,
  "goalId": null,
  "potentialImpact": "...",
  "possibleFollowUp": "...",
  "decision": null,
  "createdAt": "ISO timestamp"
}
```

Associate generated metadata with the question it produced. Do not discard acknowledgement, theme, evidence, or goal-link output while saving only the question and answer.

### Memory candidate

```json
{
  "schemaVersion": 1,
  "id": "stable source/type/content hash",
  "type": "value|preference|concern|aspiration|belief|relationship|habit|goal|event|pattern",
  "content": "...",
  "confidence": 0.0,
  "sourceType": "mind_dump|session|workbook|dream",
  "sourceId": "...",
  "sourceDate": "YYYY-MM-DD",
  "evidenceRefs": ["..."],
  "status": "pending|approved|rejected",
  "createdAt": "ISO timestamp",
  "reviewedAt": null
}
```

Dream narratives remain in `dreams`; only safe, explicitly labeled recurring themes may become Coach context. Dream symbols never become Persona facts automatically.

## Phase 0 — Contracts, deterministic time, and test foundation

### Changes

1. Add shared pure validators and schema constants for evidence, briefs, turns, workbook output, weekly focus, and memory candidates.
2. Change time-sensitive utilities such as `goalMetrics()` to accept an explicit `asOfDate` instead of using `Date.now()` internally.
3. Fix the existing fourteen-day forecast test by correcting production time semantics, not by continuously moving fixture dates.
4. Add fixtures for sparse coverage, missing integrations, old schemas, malformed Gemini JSON, and Karachi midnight boundaries.
5. Add test helpers for Netlify handlers and Firebase Rules Emulator tests.
6. Record all schema-version upgrades in code; readers must tolerate v1 documents during migration.

### Gate

- Existing tests pass.
- Build and lint pass without new warnings.
- Invalid generated JSON reliably falls back and is never persisted as trusted structured data.

## Phase 1 — Compact evidence pipeline and Todoist history

### Primary files

- `netlify/functions/_orchestrator.js`
- `netlify/functions/_serverConnectors.js`
- new `netlify/functions/_evidenceAnalysis.js`
- new shared validation/schema modules

### Changes

1. Build `dailyEvidence` v2 from compact normalized source data.
2. Summarize workbook commitments, completion, experiments, obstacles, habits, and meaningful answers.
3. Build the server-owned evidence registry before any LLM call.
4. Implement Todoist state comparison by stable task ID across the last 14 finalized snapshots.
5. Define postponement precisely:
   - count a change only when the same active non-recurring task ID moves to a later due date;
   - ignore identical snapshots and evidence gaps;
   - distinguish SHELF reschedules using action audit IDs;
   - do not treat the next recurrence as postponing the previous occurrence;
   - label confidence when source coverage is incomplete.
6. Define `blocked_stale` using a configured age threshold and creation timestamp; do not infer that every undated task is blocked.
7. Write finalized evidence with a create-only transaction. On rerun, reuse it unless an explicit correction workflow is requested.
8. Prepare the daily brief from v2 summaries and registry entries, never from the full journal or raw integration payloads.

### Tests

- recurring task versus postponed task;
- two due-date changes across 14 days;
- missing-day coverage;
- forced rerun cannot replace finalized evidence;
- compact document size stays below the configured ceiling;
- fallback observations reference valid evidence IDs.

### Acceptance coverage

#2, #4, #14, #17.

## Phase 2 — Evidence-bound session and explicit state

### Primary files

- `src/pages/Session.jsx`
- `src/lib/sessionCoach.js`
- `src/lib/coachPrompt.js`
- `src/lib/data.js`

### Changes

1. Upgrade session persistence to `sessionVersion: 5` with backward hydration for v4 sessions.
2. Insert Workbook Review after Mind and before general Review.
3. Present one to three workbook questions only when corresponding evidence exists.
4. Add Goal Alignment before Strategy using weekly focus and goal trajectory evidence.
5. Make opening questions and adaptive turns use structured question objects.
6. Validate every returned `evidenceRef` against the brief registry.
7. Score candidate questions deterministically for evidence strength, importance, novelty, and actionability.
8. Reject invented references, repeated questions, empty potential impact, and unsupported causal claims.
9. Persist the complete coaching-turn contract, including interpretation and decision.
10. Preserve the latest answer in context for the next question.
11. Provide v1 brief/string-question adapters so a partially migrated production database remains usable.

### Tests

- invalid evidence reference selects an evidence-backed fallback;
- second question receives the first answer;
- repeated questions are replaced;
- workbook review is omitted when no workbook exists;
- workbook review cites the prior workbook when relevant;
- v4 session resumes correctly as v5.

### Acceptance coverage

#1, #2, #3, #10, #16, #18.

## Phase 3 — Workbook completion

### Changes

1. Add Today's Commitments as checklist items keyed to confirmed task/action IDs.
2. Add a single tailored journal prompt separate from evening reflection.
3. Normalize action-plan fields:
   - why;
   - brief plan;
   - when;
   - where;
   - likely obstacle;
   - if-obstacle-then response.
4. Generate workbook and end-of-session memory candidates in one structured call after task confirmation.
5. Validate task references and preserve deterministic fallback workbook generation.
6. Do not mark the session complete until workbook persistence succeeds.

### Tests

- workbook is specific to session evidence;
- commitments match confirmed task actions;
- all required fields render and persist;
- generation failure produces a complete editable fallback;
- repeated submission is idempotent.

### Acceptance coverage

#11 and #12.

## Phase 4 — Todoist backlog cleanup

### Changes

1. Add a dedicated cleanup stage before task recommendations.
2. Group backlog items as overdue, postponed pattern, recurring, stale-undated, or active.
3. Let the user choose keep, reschedule, complete, or leave unchanged; never infer completion.
4. Persist confirmed decisions in session state before applying Todoist mutations.
5. Apply confirmed reschedules first, refresh Todoist state, then generate/create new tasks.
6. Preserve existing mutation idempotency, shared-project protection, audit records, and duplicate checks.
7. Include evidence IDs and user confirmation IDs in mutation audit entries.

### Tests

- existing matching task is rescheduled rather than duplicated;
- repeated submit creates no duplicate;
- shared/collaborative projects remain protected;
- stale client state is rejected and refreshed;
- partial Todoist failure can be retried safely.

### Acceptance coverage

#4, #5, and #6.

## Phase 5 — Weekly focus

### Primary files

- replace the hard-coded revenue bias in `src/lib/goalPriority.js`
- new shared pure weekly-focus scorer
- orchestrator, Session, Progress, and Persona/settings UI

### Changes

1. Define numeric normalized weights and deterministic tie-breaking:
   - deadline/urgency: 0–30;
   - stalled trajectory: 0–25;
   - strategic importance: 0–20;
   - dependency impact: 0–15;
   - recent attention: 0–7;
   - SHELF balance: 0–3.
2. Missing signals contribute zero and reduce rationale confidence; they do not invent priority.
3. Select by Karachi calendar week using stable `weekStart` and `weekEnd`.
4. If Monday orchestration is missed, the next run creates that week's focus idempotently.
5. Store immutable weekly history in `weeklyFocus/{weekStart}` and a materialized current pointer in `meta/weeklyFocus`.
6. Manual override is an authenticated server mutation with `expiresAt: weekEnd`; it does not erase the scored recommendation.
7. Define objective from an existing goal objective/milestone. If absent, require user confirmation rather than fabricating one.
8. Show weekly focus, rationale, override state, and all other tracked goals in Session and Progress.

### Tests

- deterministic tie-breaking;
- missed Monday recovery;
- override expiry;
- deleted/finished focused goal recovery;
- all non-primary goals remain visible and tracked.

### Acceptance coverage

#7.

## Phase 6 — Session and mind-dump memory

### Changes

1. Consolidate mind-dump extraction into nightly preparation when a dump exists.
2. Generate candidates with type, content, confidence, source, date, and evidence references.
3. Deduplicate by normalized content plus source-aware stable hash.
4. High-confidence candidates may be proposed for Persona, but no AI result directly overwrites Persona.
5. Store ambiguous and high-confidence proposals in `memoryCandidates`; server policy determines whether a safe factual candidate may also become active memory.
6. Add Persona review UI for approve, reject, edit-before-approve, and delete.
7. Perform approval through an authenticated function and transaction.
8. Store Coach notes and patterns as dedicated records. Materialize them into Persona views instead of replacing the entire board document.
9. Require multi-date evidence before activating a pattern.

### Firestore/security work

- add read rules for memory candidates and active memories;
- remove direct client writes to coach-managed memory;
- validate allowed status transitions server-side;
- preserve user ability to edit/delete approved Persona information.

### Tests

- weak assumptions stay pending;
- duplicate candidates merge provenance rather than duplicate;
- pattern requires evidence across dates;
- unauthorized approval fails;
- concurrent Persona edit is not lost.

### Acceptance coverage

#8, #16, #17, and #18.

## Phase 7 — Dream capture and insights

### Changes

1. Add optional collapsible Dream Log in the Mind stage.
2. Save the raw narrative separately in `dreams/{date}` with current-day edit rules.
3. Extract narrative summary, emotions, people, places, symbols, and themes during the consolidated nightly call.
4. Compare normalized themes with the prior 30 finalized dream records deterministically.
5. Create a recurring insight only after a defined recurrence threshold, including dates and confidence.
6. Add relevant dream insight IDs to evidence and Coach context.
7. Prompt and output validation must label all connections as hypotheses and reject diagnosis, prediction, or factual interpretation.
8. Do not automatically copy dream content into Persona.

### Tests

- isolated symbol does not become a recurring theme;
- recurring theme retains source dates;
- Coach wording remains hypothetical;
- dream data remains separate from Persona;
- missing dreams consume no extraction work beyond the consolidated nightly operation.

### Acceptance coverage

#9 and #18.

## Phase 8 — Server-authoritative locking and history

### Primary files

- `netlify/functions/_orchestrator.js`
- authenticated daily-state Netlify handler(s)
- `firestore.rules`
- `src/lib/data.js`
- Session and Workbook read-only UI

### Changes

1. Route current-day journal and workbook writes through an authenticated server endpoint that calculates the Karachi date itself.
2. Reject writes when the requested date is earlier than server-computed today, even if `closedAt` is missing because cron ran late.
3. Restrict direct client writes to journal, workbook, memory, focus, and lock-controlled collections in Firestore rules.
4. At closure, atomically:
   - set journal `complete` and `closedAt`;
   - set workbook `editable: false` and `closedAt`;
   - finalize commitments and coaching turns;
   - create time, task-execution, and goal-progress snapshots;
   - create daily evidence if it does not already exist.
5. Make closure idempotent and safe after partial failure.
6. Preserve late integration data as corrections, never by modifying the original snapshot.
7. Keep client `isDayLocked()` only for immediate UX; security must not depend on the browser clock.
8. Show historical sessions and workbooks in read-only mode.

### Tests

- write at 23:59:59 PKT succeeds;
- write at 00:00:00 PKT for yesterday fails without waiting for cron;
- creating a new past journal/workbook fails;
- updating an open-looking historical document fails;
- forced orchestration preserves finalized evidence;
- delayed cron closes the correct date;
- lock operation is idempotent after partial failure;
- Rules Emulator rejects unauthorized and historical writes.

### Acceptance coverage

#13, #14, and #15.

## Phase 9 — Progress and visualization consolidation

### Changes

1. Audit `Visualize.jsx` against Progress and list unique features before moving code.
2. Extract reusable Future You and journey components instead of copying the page wholesale.
3. Add them as lazy-loaded Progress tabs/sections to avoid increasing the already-large initial bundle.
4. Drive charts from deterministic `progressViews/current` and finalized snapshots.
5. Label projections with evidence window, confidence, and insufficient-data states.
6. Keep `/visualize` and `/visualize/:goalId` as backward-compatible redirects to the correct Progress tab/goal.
7. Remove dead visualization code only after route and visual regression checks pass.

### Tests

- deep link preserves selected goal;
- sparse evidence displays an insufficient-data state;
- finalized history drives historical charts;
- initial bundle does not eagerly include the full visualization feature.

## Phase 10 — AI boundary, acceptance suite, and final audit

### Gemini boundary

1. Add an explicit `responseFormat: "json" | "text"` request field; do not force JSON mode globally.
2. Allow JSON mode only for known structured operations.
3. Validate request size, messages, operation type, output schema, and token ceiling server-side.
4. Add a Firestore-backed or transactional daily usage ledger keyed by Karachi date.
5. Count every provider HTTP request, including fallback-model attempts.
6. Use operation idempotency keys to return cached structured results on retry.
7. Consolidate nightly preparation/extraction and the specified live synthesis operations.
8. Remove the unused client `geminiApiKey` setting and correct comments implying personal AI keys belong in localStorage.

### Acceptance suite

Automate all 18 scenarios from `22_ACCEPTANCE_TESTS.md` at the lowest reliable layer:

- pure unit tests for classification, scoring, relevance, dates, and fallback behavior;
- handler/integration tests for orchestration, budget, idempotency, and critical mutations;
- Firebase Rules Emulator tests for ownership and immutability;
- component/workflow tests for session stages and workbook behavior;
- a short manual smoke checklist for real Todoist, Toggl, Calendar, Firebase Auth, and scheduled Netlify behavior.

Do not claim an external integration passed based only on a mocked unit test.

### Final gate

- all 18 acceptance scenarios pass or have a documented real-integration verification result;
- build, lint, unit, integration, rules, and UI test commands pass;
- no client-side AI or provider secrets;
- no client-controlled critical mutation;
- every important question has validated evidence and potential impact;
- historical records cannot be rewritten after Karachi midnight;
- Gemini usage cannot exceed the configured server budget;
- v1 records remain readable or are migrated safely;
- the user experiences one Coach throughout the workflow.

## Implementation sequence and delivery gates

Follow the phases in numerical order. Each phase is independently deployable and must meet these gates before the next begins:

1. schema and backward compatibility documented in code;
2. smallest safe reuse of existing behavior;
3. tests for the new behavior passing;
4. production build passing;
5. Firestore rules updated alongside any new collection;
6. manual smoke check of the affected workflow;
7. no unrelated cleanup bundled into the phase.

## Explicitly out of scope

- OpenAI or multi-provider routing;
- client-side Gemini keys or direct Gemini calls;
- independent agent chat interfaces;
- automatic dream interpretation;
- unreviewed speculative Persona facts;
- replacing React, Firebase, Netlify, Todoist, Toggl, or Calendar integrations;
- rewriting working pages when a focused extraction or extension is sufficient.

## Definition of Done

The implementation is complete only when the Coach starts from finalized evidence, reviews meaningful prior commitments and outcomes, follows the user's current answers, produces an executable workbook, cleans the backlog before adding work, advances one transparent weekly focus, learns safely from approved memory, treats dreams as hypotheses, respects a real Gemini budget, and cannot rewrite history after midnight.
