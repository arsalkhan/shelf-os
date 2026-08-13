import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from './_firebaseAdmin.js';
import { compact, envelope, karachiDate, parseJson, shiftDate, stableId } from './_agentUtils.js';
import {
  calendarEvidence,
  todoistBacklogEvidence,
  todoistEvidence,
  togglEvidence,
} from './_serverConnectors.js';
import { sortGoalsByFocus } from '../../src/lib/goalPriority.js';
import {
  BRIEF_SCHEMA_VERSION,
  EVIDENCE_SCHEMA_VERSION,
  asText,
  assertCompactDocument,
  normalizeQuestion,
  validEvidenceRefs,
  validateMemoryCandidate,
} from '../../src/lib/contracts.js';
import { selectWeeklyFocus, weekBounds } from '../../src/lib/weeklyFocus.js';
import {
  buildEvidenceRegistry,
  classifyTodoistBacklog,
  compactTask,
  recurringDreamThemes,
  summarizeWorkbook,
} from './_evidenceAnalysis.js';
import { reserveGeminiRequest } from './_geminiBudget.js';

const MODELS = ['gemini-3.5-flash', 'gemini-2.5-flash'];

export const AGENT_REGISTRY = [
  { id: 'goal', cadence: 'daily', role: 'Measures goal position, velocity, confidence, and finish eligibility.' },
  { id: 'habit', cadence: 'daily', role: 'Measures habit opportunities, completion, streak evidence, and goal contribution.' },
  { id: 'pattern', cadence: 'evidence-gated', role: 'Records recurring observations only after three observations across seven days.' },
  { id: 'memory', cadence: 'daily', role: 'Stores deduplicated durable lessons, preferences, and constraints with provenance.' },
  { id: 'prediction', cadence: 'daily', role: 'Calculates evidence-bound current-pace forecasts and risks.' },
  { id: 'future-projection', cadence: 'forecast-gated', role: 'Translates measurable forecasts into scenarios and course corrections.' },
  { id: 'weekly-review', cadence: 'weekly', role: 'Closes and compares the completed week.' },
  { id: 'monthly-review', cadence: 'monthly', role: 'Closes the month and records trajectory changes and priorities.' },
  { id: 'visualization', cadence: 'daily', role: 'Deterministically materializes validated Progress metrics.' },
  { id: 'coach', cadence: 'daily', role: 'Routes specialists and prepares the guided daily coaching session.' },
];

function inferredTarget(text, startDate) {
  const match = String(text || '').match(/\b(\d+)\s*(month|months|year|years)\b/i);
  if (!match) return null;
  const date = new Date(`${startDate}T12:00:00Z`);
  if (match[2].toLowerCase().startsWith('month')) date.setUTCMonth(date.getUTCMonth() + Number(match[1]));
  else date.setUTCFullYear(date.getUTCFullYear() + Number(match[1]));
  return date.toISOString().slice(0, 10);
}

function personaGoals(persona, observedDate, existing = new Map()) {
  const goalColumn = (persona?.board?.columns || [])
    .find((column) => /^goals?$/i.test(column.title || ''));
  return sortGoalsByFocus((goalColumn?.cards || []).map((card) => {
    const id = card.id || stableId('goal', card.title);
    const stored = existing.get(id) || {};
    const startedAt = card.startedAt || stored.startedAt || observedDate;
    return {
    id,
    title: card.title,
    context: card.content || '',
    startedAt,
    targetDate: card.targetDate || stored.targetDate || inferredTarget(`${card.title} ${card.content}`, startedAt),
    baseline: card.baseline ?? stored.baseline ?? null,
    current: card.current ?? stored.current ?? null,
    target: card.target ?? stored.target ?? null,
    unit: card.unit || stored.unit || '',
    milestones: Array.isArray(card.milestones) ? card.milestones : stored.milestones || [],
  };
  }));
}

function taskSummary(tasks, observedDate) {
  const total = tasks.length;
  const completed = tasks.filter((task) => task.completed).length;
  const overdue = tasks.filter((task) => (
    !task.completed && task.due?.date && task.due.date.slice(0, 10) < observedDate
  )).length;
  return { total, completed, overdue, completionRate: total ? completed / total : null };
}

function personaHabits(persona, workbook) {
  const habitColumn = (persona?.board?.columns || [])
    .find((column) => /^habits?$/i.test(column.title || ''));
  const definitions = (habitColumn?.cards || []).map((card) => ({
    id: card.id || stableId('habit', card.title),
    title: card.title,
    linkedGoal: card.linkedGoal || null,
  }));
  const workbookHabits = workbook?.habits || [];
  const byTitle = new Map(workbookHabits.map((habit) => [
    String(habit.label || '').toLowerCase().trim(),
    habit,
  ]));
  return definitions.map((habit) => ({
    ...habit,
    scheduled: true,
    complete: Boolean(byTitle.get(String(habit.title || '').toLowerCase().trim())?.complete),
  }));
}

export function routingFor(outputs) {
  const invoked = [
    'goal',
    'habit',
    ...(outputs.pattern?.findings?.length ? ['pattern'] : []),
    ...(outputs.memory?.findings?.length ? ['memory'] : []),
    ...(outputs.prediction?.metrics?.forecasts?.length ? ['prediction'] : []),
    ...(outputs['future-projection']?.metrics?.eligibleForecasts > 0 ? ['future-projection'] : []),
    'visualization',
    ...(outputs.weeklyReview ? ['weekly-review'] : []),
    ...(outputs.monthlyReview ? ['monthly-review'] : []),
    'coach',
  ];
  return {
    invoked,
    reasons: invoked.map((agent) => {
      const registration = AGENT_REGISTRY.find((item) => item.id === agent);
      return `${agent}: ${registration?.role || 'Included by the orchestrator.'}`;
    }),
  };
}

function timeSummary(entries) {
  const byArea = { S: 0, H: 0, E: 0, L: 0, F: 0 };
  const minutes = (entries || []).reduce((sum, entry) => {
    const seconds = entry.duration > 0
      ? entry.duration
      : Math.max(0, (Date.now() - new Date(entry.start).getTime()) / 1000);
    const entryMinutes = seconds / 60;
    const text = `${entry.description || ''} ${(entry.tags || []).join(' ')}`;
    const area = text.match(/(?:^|\s|#)([SHELF])(?:\s|$|:|-)/i)?.[1]?.toUpperCase();
    if (area) byArea[area] += entryMinutes;
    return sum + entryMinutes;
  }, 0);
  return {
    entries: entries.length,
    minutes: Math.round(minutes),
    byArea: Object.fromEntries(Object.entries(byArea).map(([area, value]) => [area, Math.round(value)])),
  };
}

function normalizePreparedCoach(value, fallback, evidence) {
  const observations = (Array.isArray(value?.observations) ? value.observations : [])
    .map((item) => typeof item === 'string' ? { text: item, evidenceRefs: [] } : item)
    .map((item) => ({
      text: asText(item?.text, 500),
      evidenceRefs: validEvidenceRefs(item?.evidenceRefs, evidence.registry),
    }))
    .filter((item) => item.text && item.evidenceRefs.length)
    .slice(0, 6);
  const questions = (items) => (Array.isArray(items) ? items : [])
    .map((item) => normalizeQuestion(item))
    .map((item) => item ? { ...item, evidenceRefs: validEvidenceRefs(item.evidenceRefs, evidence.registry) } : null)
    .filter((item) => item?.question && item.evidenceRefs.length && item.potentialImpact)
    .slice(0, 4);
  return {
    ...fallback,
    ...value,
    welcome: asText(value?.welcome || fallback.welcome, 500),
    observations: observations.length ? observations : fallback.observations,
    openingQuestions: questions(value?.openingQuestions).length
      ? questions(value.openingQuestions) : fallback.openingQuestions,
    workbookReview: questions(value?.workbookReview),
    themes: (value?.themes || []).map((item) => asText(item, 220)).filter(Boolean).slice(0, 8),
    mindDumpThemes: (value?.mindDumpThemes || []).map((item) => asText(item, 220)).filter(Boolean).slice(0, 8),
    dreamThemes: (value?.dreamThemes || []).map((item) => asText(item, 220)).filter(Boolean).slice(0, 8),
    mindDumpCandidates: (value?.mindDumpCandidates || [])
      .map((item) => validateMemoryCandidate(item, {
        sourceType: 'mind_dump', sourceId: `journal:${evidence.date}`, sourceDate: evidence.date,
      }))
      .filter(Boolean)
      .slice(0, 12),
  };
}

export function goalMetrics(goal, snapshots, asOfDate = karachiDate()) {
  const numeric = [goal.baseline, goal.current, goal.target]
    .every((value) => Number.isFinite(Number(value)));
  const milestones = goal.milestones || [];
  const totalWeight = milestones.reduce((sum, item) => sum + (Number(item.weight) || 1), 0);
  const completeWeight = milestones
    .filter((item) => item.complete)
    .reduce((sum, item) => sum + (Number(item.weight) || 1), 0);
  let progress = null;
  if (numeric && Number(goal.target) !== Number(goal.baseline)) {
    progress = (Number(goal.current) - Number(goal.baseline))
      / (Number(goal.target) - Number(goal.baseline));
  } else if (totalWeight) {
    progress = completeWeight / totalWeight;
  }
  const dated = snapshots
    .filter((snapshot) => Number.isFinite(snapshot.progress))
    .sort((a, b) => a.date.localeCompare(b.date));
  const asOf = new Date(`${asOfDate}T12:00:00Z`).getTime();
  const recent = dated.filter((snapshot) => {
    const age = asOf - new Date(`${snapshot.date}T12:00:00Z`).getTime();
    return age >= 0 && age <= 28 * 86400000;
  });
  const activeDays = recent.length > 1
    ? Math.max(1, (new Date(recent.at(-1).date) - new Date(recent[0].date)) / 86400000)
    : 0;
  const velocity = activeDays
    ? (recent.at(-1).progress - recent[0].progress) / activeDays
    : null;
  let predictedFinish = null;
  if (dated.length >= 2 && activeDays >= 14 && velocity > 0 && Number.isFinite(progress)) {
    predictedFinish = shiftDate(asOfDate, Math.max(0, Math.ceil((1 - progress) / velocity)));
  }
  return {
    progress: Number.isFinite(progress) ? Math.max(0, Math.min(1, progress)) : null,
    velocity,
    predictedFinish,
    forecastEligible: dated.length >= 2 && activeDays >= 14,
  };
}

async function prepareWithGemini(evidence, outputs, privateInputs = {}) {
  const fallbackRef = evidence.registry?.[0]?.id || '';
  const fallback = {
    routing: {
      invoked: ['goal', 'habit', 'pattern', 'memory', 'prediction'],
      reasons: ['Goal and Habit run daily; the remaining specialists preserve continuity.'],
    },
    welcome: 'I reviewed yesterday’s progress and prepared today’s coaching session.',
    observations: [
      { text: `Yesterday recorded ${evidence.todoistSummary.completed} completed tasks from ${evidence.todoistSummary.total} scheduled.`, evidenceRefs: fallbackRef ? [fallbackRef] : [] },
      { text: `Toggl recorded ${evidence.togglSummary.minutes} minutes across ${evidence.togglSummary.entries} entries.`, evidenceRefs: evidence.registry?.some((item) => item.id === 'toggl.total_minutes') ? ['toggl.total_minutes'] : [] },
    ],
    openingQuestions: [
      { question: fallbackRef ? 'What most influenced this result yesterday?' : 'What current decision would make today meaningfully different?', evidenceRefs: fallbackRef ? [fallbackRef] : [], potentialImpact: 'Identify one controllable change for today.', goalId: null },
    ],
    workbookReview: [],
    mindDumpCandidates: [],
    mindDumpThemes: [],
    dreamThemes: [],
    themes: [],
    strategySeed: 'Protect the highest-impact work before reactive work begins.',
  };
  const key = process.env.SHELF_GEMINI_API_KEY || process.env.GEMINI_API_KEY;
  if (!key) return fallback;
  const prompt = `You are the SHELF Coach orchestrator preparing a once-daily guided coaching session.
Use only supplied evidence. Do not diagnose, moralize, invent facts, or conduct the live session.
Goal and Habit agents are mandatory. Route Pattern, Memory, Prediction, Weekly Review, and Monthly Review only when relevant.
Every observation and important question must cite IDs that exist in EVIDENCE.registry. Never invent an ID.
Extract durable mind-dump candidates conservatively. Treat dream connections only as hypotheses.
Return JSON only:
{"routing":{"invoked":["goal"],"reasons":["..."]},"welcome":"one sentence","observations":[{"text":"...","evidenceRefs":["..."]}],"openingQuestions":[{"question":"...","evidenceRefs":["..."],"potentialImpact":"...","goalId":null}],"workbookReview":[{"question":"...","evidenceRefs":["..."],"potentialImpact":"...","goalId":null}],"themes":["..."],"strategySeed":"one sentence","mindDumpCandidates":[{"type":"value|preference|concern|aspiration|belief|relationship|habit|goal|event","content":"...","confidence":0.0,"evidenceRefs":["..."]}],"mindDumpThemes":["..."],"dreamThemes":["..."]}

EVIDENCE:
${compact({ evidence, outputs, privateInputs }, 15000)}`;

  try {
    for (const model of MODELS) {
      await reserveGeminiRequest(process.env.ALLOWED_USER_UID, `nightly:${evidence.date}:prepare`);
      const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: prompt }] },
          contents: [{ role: 'user', parts: [{ text: 'Prepare the daily session package.' }] }],
          generationConfig: {
            maxOutputTokens: 1200,
            temperature: 0.35,
            responseMimeType: 'application/json',
          },
        }),
      }
    );
      const data = await response.json();
      if (response.ok) {
        const text = data?.candidates?.[0]?.content?.parts?.map((part) => part.text).join('');
        return normalizePreparedCoach(parseJson(text, fallback), fallback, evidence);
      }
      if (![400, 404, 429, 500, 502, 503, 504].includes(response.status)) break;
    }
  } catch {}
  return fallback;
}

async function setRun(runRef, stage, extra = {}) {
  await runRef.set({ stage, updatedAt: new Date().toISOString(), ...extra }, { merge: true });
}

export async function runDailyOrchestration({ closeDate, force = false } = {}) {
  const db = adminDb();
  const uid = process.env.ALLOWED_USER_UID;
  if (!uid) throw new Error('ALLOWED_USER_UID is not configured');
  const observedDate = closeDate || shiftDate(karachiDate(), -1);
  const sessionDate = shiftDate(observedDate, 1);
  const runId = `daily-${observedDate}`;
  const runRef = db.doc(`users/${uid}/agentRuns/${runId}`);
  const existing = await runRef.get();
  const existingRun = existing.data() || {};
  if (existing.exists && existingRun.stage === 'complete' && !force) return existingRun;

  await runRef.set({
    runId,
    type: 'daily',
    observedDate,
    sessionDate,
    stage: 'created',
    createdAt: existingRun.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  }, { merge: true });
  await setRun(runRef, 'ingesting');

  const userRef = db.doc(`users/${uid}`);
  const [
    journalSnap,
    workbookSnap,
    healthSnap,
    personaSnap,
    configSnap,
    goalsSnap,
    recentEvidenceSnap,
    credentialSnap,
    memorySnap,
    dreamSnap,
    weeklyFocusSnap,
    actionSnap,
    dreamInsightSnap,
    observedHabitSnapshots,
  ] = await Promise.all([
    userRef.collection('journal').doc(observedDate).get(),
    userRef.collection('workbooks').doc(observedDate).get(),
    userRef.collection('healthDays').doc(observedDate).get(),
    userRef.collection('meta').doc('persona').get(),
    userRef.collection('meta').doc('agentConfig').get(),
    userRef.collection('goals').get(),
    userRef.collection('dailyEvidence').orderBy('date', 'desc').limit(30).get(),
    db.doc(`serverCredentials/${uid}/providers/google`).get(),
    userRef.collection('memories').orderBy('updatedAt', 'desc').limit(12).get().catch(() => ({ docs: [] })),
    userRef.collection('dreams').orderBy('date', 'desc').limit(30).get().catch(() => ({ docs: [] })),
    userRef.collection('meta').doc('weeklyFocus').get(),
    userRef.collection('actions').orderBy('updatedAt', 'desc').limit(100).get().catch(() => ({ docs: [] })),
    userRef.collection('dreamInsights').orderBy('date', 'desc').limit(30).get().catch(() => ({ docs: [] })),
    userRef.collection('habitSnapshots').where('date', '==', observedDate).get().catch(() => ({ docs: [] })),
  ]);
  const agentConfig = configSnap.data() || {};
  const [todoistResult, todoistBacklogResult, togglResult, calendarResult] = await Promise.allSettled([
    todoistEvidence(observedDate),
    todoistBacklogEvidence(observedDate),
    togglEvidence(observedDate),
    calendarEvidence(observedDate, credentialSnap.data(), agentConfig.googleCalendarId || 'primary'),
  ]);
  const tasks = todoistResult.status === 'fulfilled' ? todoistResult.value : [];
  const todoistBacklog = todoistBacklogResult.status === 'fulfilled' ? todoistBacklogResult.value : [];
  const timeEntries = togglResult.status === 'fulfilled' ? togglResult.value : [];
  const calendarEvents = calendarResult.status === 'fulfilled' ? calendarResult.value : [];
  const coverage = {
    todoist: todoistResult.status === 'fulfilled',
    todoistBacklog: todoistBacklogResult.status === 'fulfilled',
    toggl: togglResult.status === 'fulfilled',
    calendar: calendarResult.status === 'fulfilled',
    health: healthSnap.exists,
    journal: journalSnap.exists,
  };
  const persona = personaSnap.data() || {};
  const storedGoals = new Map(goalsSnap.docs.map((doc) => [doc.id, doc.data()]));
  const goals = personaGoals(persona, observedDate, storedGoals);
  const habits = personaHabits(persona, workbookSnap.data());
  const historicalEvidence = recentEvidenceSnap.docs.map((doc) => doc.data());
  const compactTasks = tasks.slice(0, 40).map(compactTask);
  const workbookSummary = summarizeWorkbook(workbookSnap.data());
  const todoistAnalysis = classifyTodoistBacklog(
    todoistBacklog,
    historicalEvidence.slice(0, 14),
    observedDate,
    actionSnap.docs.map((doc) => doc.data())
  );
  const personaSummary = {
    sections: (persona?.board?.columns || []).slice(0, 10).map((column) => ({
      title: asText(column.title, 80),
      items: (column.cards || []).slice(0, 5).map((card) => ({
        id: String(card.id || ''), title: asText(card.title, 160), context: asText(card.content, 260),
      })),
    })),
    recentMemories: memorySnap.docs.slice(0, 8).map((doc) => ({
      id: doc.id, type: doc.data()?.type || 'memory', text: asText(doc.data()?.text || doc.data()?.content, 300),
    })),
  };
  const latestDream = dreamSnap.docs.find((doc) => doc.data()?.date === observedDate)?.data() || null;
  const evidenceId = `daily-${observedDate}`;
  let evidence = {
    schemaVersion: EVIDENCE_SCHEMA_VERSION,
    id: evidenceId,
    date: observedDate,
    timezone: 'Asia/Karachi',
    status: 'finalized',
    immutable: true,
    todoistTasks: compactTasks,
    todoistSummary: taskSummary(tasks, observedDate),
    todoistAnalysis,
    todoistBacklogSummary: taskSummary(todoistBacklog, observedDate),
    togglSummary: timeSummary(timeEntries),
    calendarSummary: {
      events: calendarEvents.length,
      scheduledMinutes: Math.round(calendarEvents.reduce((sum, item) => {
        const start = new Date(item.start?.dateTime || item.start?.date || 0);
        const end = new Date(item.end?.dateTime || item.end?.date || 0);
        return sum + Math.max(0, end - start) / 60000;
      }, 0)),
    },
    healthSummary: healthSnap.exists ? healthSnap.data() : null,
    workbookSummary,
    sessionSummary: journalSnap.exists ? {
      stage: journalSnap.data()?.stage || null,
      complete: Boolean(journalSnap.data()?.complete),
      turns: (journalSnap.data()?.coachingTurns || []).slice(0, 20).map((turn) => ({
        id: turn.id || null,
        phase: turn.phase || null,
        question: asText(turn.question, 400),
        answer: asText(turn.answer, 800),
        evidenceRefs: (turn.evidenceRefs || []).slice(0, 6),
        goalId: turn.goalId || null,
        decision: asText(turn.decision, 400) || null,
      })),
      generatedTasks: (journalSnap.data()?.generatedTasks || []).slice(0, 8).map(compactTask),
    } : null,
    goalSummary: goals.slice(0, 20),
    weeklyFocus: weeklyFocusSnap.exists ? weeklyFocusSnap.data() : null,
    personaSummary,
    mindDumpSummary: journalSnap.data()?.mindDump ? {
      present: true,
      wordCount: String(journalSnap.data().mindDump).trim().split(/\s+/).filter(Boolean).length,
    } : null,
    dreamSummary: latestDream?.insight || (latestDream ? { present: true } : null),
    coverage,
    finalizedAt: new Date().toISOString(),
  };
  if (journalSnap.exists && !journalSnap.data()?.closedAt) {
    await journalSnap.ref.set({ closedAt: new Date().toISOString(), complete: true }, { merge: true });
  }
  if (workbookSnap.exists && !workbookSnap.data()?.closedAt) {
    await workbookSnap.ref.set({ closedAt: new Date().toISOString(), editable: false }, { merge: true });
  }

  await setRun(runRef, 'routing');
  const snapshotQuery = await userRef.collection('goalSnapshots').orderBy('date', 'desc').limit(300).get();
  const previousSnapshots = snapshotQuery.docs.map((doc) => doc.data());
  let goalResults = goals.map((goal) => ({
    ...goal,
    ...goalMetrics(goal, previousSnapshots.filter((snapshot) => snapshot.goalId === goal.id), observedDate),
  }));
  const observedPeriod = { start: observedDate, end: observedDate };
  const evidenceIds = [evidenceId];
  const dailySeries = [...historicalEvidence, evidence]
    .filter((item, index, items) => items.findIndex((other) => other.date === item.date) === index)
    .sort((a, b) => a.date.localeCompare(b.date));
  const lowCompletionDays = dailySeries.filter((item) => (
    item.todoistSummary?.total >= 2 && item.todoistSummary?.completionRate < 0.6
  ));
  const patternSpan = lowCompletionDays.length >= 3
    ? differenceInDays(lowCompletionDays.at(-1).date, lowCompletionDays[0].date)
    : 0;
  const detectedPatterns = patternSpan >= 7 ? [{
    id: stableId('low-completion', lowCompletionDays.map((item) => item.date).join(',')),
    title: 'Plan-to-completion gap',
    observation: `Task completion was below 60% on ${lowCompletionDays.length} recorded days spanning ${patternSpan} days.`,
    evidenceIds: lowCompletionDays.map((item) => item.id),
  }] : [];
  const recentTaskGoalIds = compactTasks.map((task) => {
    const linked = String(tasks.find((item) => String(item.id) === task.id)?.description || '').match(/Linked goal:\s*(.+)/i);
    return goals.find((goal) => goal.title === linked?.[1])?.id;
  }).filter(Boolean);
  const focusBounds = weekBounds(sessionDate);
  const storedFocus = weeklyFocusSnap.data();
  const weeklyFocus = storedFocus?.weekStart === focusBounds.weekStart
    ? storedFocus
    : selectWeeklyFocus(goalResults, {
      asOfDate: sessionDate,
      recentTaskGoalIds,
      shelfMinutes: evidence.togglSummary.byArea,
    });
  goalResults = goalResults.map((goal) => ({
    ...goal,
    isPrimary: Boolean(weeklyFocus && goal.id === weeklyFocus.goalId),
  }));
  evidence = {
    ...evidence,
    weeklyFocus,
    goalSummary: goalResults,
    registry: buildEvidenceRegistry({
      tasks: compactTasks,
      analysis: todoistAnalysis,
      workbookSummary,
      timeSummary: evidence.togglSummary,
      goals: goalResults,
      patterns: detectedPatterns,
    }),
  };
  assertCompactDocument(evidence);
  const evidenceRef = userRef.collection('dailyEvidence').doc(observedDate);
  const candidateEvidence = evidence;
  let evidenceAlreadyFinalized = false;
  await db.runTransaction(async (transaction) => {
    const current = await transaction.get(evidenceRef);
    if (!current.exists) transaction.create(evidenceRef, evidence);
    else {
      evidenceAlreadyFinalized = true;
      evidence = current.data();
    }
  });
  if (force && evidenceAlreadyFinalized) {
    await userRef.collection('evidenceCorrections').doc(`${observedDate}-${Date.now()}`).set({
      schemaVersion: EVIDENCE_SCHEMA_VERSION,
      originalEvidenceId: evidenceId,
      observedDate,
      candidate: candidateEvidence,
      reason: 'Forced orchestration detected data after finalization.',
      createdAt: new Date().toISOString(),
    });
  }
  const outputs = {
    goal: envelope('goal', runId, observedPeriod, evidenceIds, {
      confidence: coverage.todoist && coverage.toggl ? 0.72 : 0.45,
      findings: goalResults.map((goal) => ({
        goalId: goal.id,
        title: goal.title,
        progress: goal.progress,
        predictedFinish: goal.predictedFinish,
      })),
      metrics: { goals: goalResults },
    }),
    habit: envelope('habit', runId, observedPeriod, evidenceIds, {
      confidence: coverage.journal ? 0.65 : 0.4,
      findings: habits.map((habit) => ({
        habitId: habit.id,
        title: habit.title,
        scheduled: habit.scheduled,
        complete: habit.complete,
        linkedGoal: habit.linkedGoal,
      })),
      metrics: {
        opportunities: habits.length,
        completions: habits.filter((habit) => habit.complete).length,
        adherence: habits.length
          ? habits.filter((habit) => habit.complete).length / habits.length
          : null,
        plannedTasks: evidence.todoistSummary.total,
        completedTasks: evidence.todoistSummary.completed,
        trackedMinutes: evidence.togglSummary.minutes,
      },
    }),
    pattern: envelope('pattern', runId, observedPeriod, evidenceIds, {
      confidence: detectedPatterns.length ? 0.78 : 0.2,
      findings: detectedPatterns,
      recommendations: detectedPatterns.length
        ? ['Use the live session to distinguish planning overload from execution constraints.']
        : ['Patterns require three observations spanning at least seven days.'],
    }),
    memory: envelope('memory', runId, observedPeriod, evidenceIds, {
      confidence: coverage.journal ? 0.55 : 0.2,
      findings: [],
    }),
    prediction: envelope('prediction', runId, observedPeriod, evidenceIds, {
      confidence: goalResults.some((goal) => goal.forecastEligible) ? 0.7 : 0.25,
      metrics: {
        forecasts: goalResults.map((goal) => ({
          goalId: goal.id,
          predictedFinish: goal.predictedFinish,
          velocity: goal.velocity,
          eligible: goal.forecastEligible,
        })),
      },
    }),
    'future-projection': envelope('future-projection', runId, observedPeriod, evidenceIds, {
      confidence: goalResults.some((goal) => goal.forecastEligible) ? 0.68 : 0.25,
      findings: goalResults.map((goal) => ({
        goalId: goal.id,
        title: goal.title,
        scenario: goal.predictedFinish
          ? `At the measured pace, this goal is projected for ${goal.predictedFinish}.`
          : 'The system is still building enough evidence for a dated projection.',
      })),
      recommendations: goalResults
        .filter((goal) => !goal.forecastEligible)
        .map((goal) => `Keep recording measurable progress for ${goal.title}.`),
      metrics: {
        eligibleForecasts: goalResults.filter((goal) => goal.forecastEligible).length,
      },
    }),
    visualization: envelope('visualization', runId, observedPeriod, evidenceIds, {
      confidence: 1,
      metrics: {
        goals: goalResults,
        shelfBalance: evidence.togglSummary,
        freshness: evidence.finalizedAt,
      },
      promptVersion: 'deterministic-v1',
    }),
  };

  const sessionDay = new Date(`${sessionDate}T12:00:00+05:00`);
  if (sessionDay.getUTCDay() === 1) {
    outputs.weeklyReview = envelope('weekly-review', runId, {
      start: shiftDate(observedDate, -6),
      end: observedDate,
    }, evidenceIds, {
      confidence: 0.6,
      findings: [`Weekly review closed on ${observedDate}.`],
      metrics: { latestDay: evidence.todoistSummary },
    });
  }
  if (sessionDate.endsWith('-01')) {
    outputs.monthlyReview = envelope('monthly-review', runId, {
      start: observedDate.slice(0, 7),
      end: observedDate,
    }, evidenceIds, {
      confidence: 0.6,
      findings: [`Monthly review closed on ${observedDate}.`],
      metrics: { latestDay: evidence.todoistSummary },
    });
  }

  await setRun(runRef, 'analyzing');
  const batch = db.batch();
  if (outputs.weeklyReview) {
    batch.set(userRef.collection('reviews').doc(`week-${observedDate}`), {
      ...outputs.weeklyReview,
      title: `Week ending ${observedDate}`,
      type: 'weekly',
    });
  }
  if (outputs.monthlyReview) {
    batch.set(userRef.collection('reviews').doc(`month-${observedDate.slice(0, 7)}`), {
      ...outputs.monthlyReview,
      title: `Month ending ${observedDate}`,
      type: 'monthly',
    });
  }
  if (weeklyFocus) {
    batch.set(userRef.collection('weeklyFocus').doc(weeklyFocus.weekStart), {
      ...weeklyFocus,
      selectedAt: weeklyFocus.selectedAt || new Date().toISOString(),
    }, { merge: true });
    batch.set(userRef.collection('meta').doc('weeklyFocus'), {
      ...weeklyFocus,
      selectedAt: weeklyFocus.selectedAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
  }
  goalResults.forEach((goal) => {
    if (!previousSnapshots.some((snapshot) => snapshot.goalId === goal.id && snapshot.date === observedDate)) {
      batch.create(userRef.collection('goalSnapshots').doc(`${goal.id}_${observedDate}`), {
        goalId: goal.id,
        date: observedDate,
        progress: goal.progress,
        velocity: goal.velocity,
        predictedFinish: goal.predictedFinish,
        targetDate: goal.targetDate,
        evidenceIds,
        generatedAt: new Date().toISOString(),
      });
    }
    batch.set(userRef.collection('goals').doc(goal.id), {
      ...goal,
      updatedAt: new Date().toISOString(),
    }, { merge: true });
  });
  habits.forEach((habit) => {
    batch.set(userRef.collection('habits').doc(habit.id), {
      id: habit.id,
      title: habit.title,
      linkedGoal: habit.linkedGoal,
      updatedAt: new Date().toISOString(),
    }, { merge: true });
    if (!observedHabitSnapshots.docs.some((doc) => doc.data()?.habitId === habit.id)) {
      batch.create(userRef.collection('habitSnapshots').doc(`${habit.id}_${observedDate}`), {
        habitId: habit.id,
        date: observedDate,
        scheduled: habit.scheduled,
        complete: habit.complete,
        evidenceIds,
        generatedAt: new Date().toISOString(),
      });
    }
  });
  detectedPatterns.forEach((pattern) => {
    batch.set(userRef.collection('insights').doc(pattern.id), {
      ...pattern,
      type: 'pattern',
      runId,
      confidence: outputs.pattern.confidence,
      generatedAt: new Date().toISOString(),
    }, { merge: true });
  });
  batch.set(userRef.collection('progressViews').doc('current'), {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    observedThrough: observedDate,
    goals: goalResults,
    habits: outputs.habit.metrics,
    patterns: detectedPatterns,
    shelfBalance: evidence.togglSummary,
    evidenceIds,
    latestRunId: runId,
    weeklyFocus,
  }, { merge: true });
  await batch.commit();

  await setRun(runRef, 'acting', {
    actionSummary: {
      proposed: 0,
      applied: 0,
      autonomyEnabled: Boolean(agentConfig.autonomyEnabled),
      note: 'Daily task actions are finalized during the guided coaching strategy step.',
    },
  });
  const prepared = !force
    && existingRun.preparedCoach
    && (existingRun.preparedCoach.openingQuestions || []).every((item) => typeof item === 'object')
    ? existingRun.preparedCoach
    : await prepareWithGemini(evidence, outputs, {
      mindDump: asText(journalSnap.data()?.mindDump, 3000),
      dreamNarrative: asText(latestDream?.narrative, 3000),
      previousDreamThemes: dreamInsightSnap.docs.map((doc) => ({
        date: doc.data()?.date, themes: doc.data()?.themes || [],
      })),
    });
  const recurringDreams = recurringDreamThemes(
    prepared.dreamThemes || [],
    dreamInsightSnap.docs.map((doc) => doc.data()),
    2
  );
  const routing = routingFor(outputs);
  const memoryFindings = (prepared.themes || []).map((theme) => ({
    id: stableId('memory', theme.toLowerCase().trim()),
    content: theme,
    type: 'event',
    sourceType: 'session',
    sourceId: `journal:${observedDate}`,
    sourceDate: observedDate,
    evidenceRefs: evidence.registry?.slice(0, 3).map((item) => item.id) || [],
    confidence: 0.55,
    status: 'pending',
  }));
  outputs.memory = envelope('memory', runId, observedPeriod, evidenceIds, {
    confidence: coverage.journal ? 0.55 : 0.2,
    findings: memoryFindings,
  });
  outputs.coach = envelope('coach', runId, observedPeriod, evidenceIds, {
    confidence: Object.values(coverage).filter(Boolean).length / Object.keys(coverage).length,
    findings: prepared.observations || [],
    recommendations: [prepared.strategySeed, ...(prepared.openingQuestions || []).map((item) => item.question)].filter(Boolean),
    metrics: { routing },
    promptVersion: 'coach-session-v1',
  });
  const insightBatch = db.batch();
  Object.entries(outputs).forEach(([agent, output]) => {
    insightBatch.set(runRef.collection('outputs').doc(agent), output);
  });
  (prepared.observations || []).forEach((observation, index) => {
    const id = `${runId}-observation-${index + 1}`;
    insightBatch.set(userRef.collection('insights').doc(id), {
      id,
      runId,
      type: 'coach-observation',
      text: observation.text,
      evidenceIds: observation.evidenceRefs,
      confidence: 0.7,
      generatedAt: new Date().toISOString(),
    });
  });
  [...memoryFindings, ...(prepared.mindDumpCandidates || [])].forEach((candidate) => {
    const id = stableId('memory-candidate', `${candidate.sourceId}:${candidate.type}:${candidate.content.toLowerCase()}`);
    insightBatch.set(userRef.collection('memoryCandidates').doc(id), {
      ...candidate,
      id,
      createdAt: new Date().toISOString(),
      reviewedAt: null,
    }, { merge: true });
  });
  if (latestDream && (prepared.dreamThemes || []).length) {
    const id = `dream-${observedDate}`;
    insightBatch.set(userRef.collection('dreamInsights').doc(id), {
      id,
      date: observedDate,
      dreamId: observedDate,
      themes: prepared.dreamThemes,
      recurringThemes: recurringDreams,
      wording: 'Themes are hypotheses, not interpretations or predictions.',
      evidenceIds: [`dream:${observedDate}`],
      createdAt: new Date().toISOString(),
    }, { merge: true });
  }
  await insightBatch.commit();
  await setRun(runRef, 'preparing-session', {
    routing,
    preparedCoach: prepared,
    agentRegistryVersion: 1,
  });
  await userRef.collection('dailyBriefs').doc(sessionDate).set({
    schemaVersion: BRIEF_SCHEMA_VERSION,
    date: sessionDate,
    preparedFrom: observedDate,
    runId,
    evidenceId,
    evidenceRegistry: evidence.registry || [],
    status: 'ready',
    welcome: prepared.welcome,
    observations: prepared.observations || [],
    openingQuestions: prepared.openingQuestions || [],
    workbookReview: prepared.workbookReview || [],
    backlogReview: todoistAnalysis.filter((item) => item.classification !== 'active').slice(0, 12),
    weeklyFocus,
    mindDumpThemes: prepared.mindDumpThemes || [],
    dreamThemes: recurringDreams,
    themes: prepared.themes || [],
    strategySeed: prepared.strategySeed || '',
    routing,
    evidenceCoverage: coverage,
    agentOutputIds: Object.keys(outputs).map((agent) => `${runId}/outputs/${agent}`),
    preparedAt: new Date().toISOString(),
  });
  await userRef.collection('journal').doc(sessionDate).set({
    date: sessionDate,
    sessionVersion: 5,
    complete: false,
    preparedBriefId: sessionDate,
    createdAt: FieldValue.serverTimestamp(),
  }, { merge: true });

  const complete = {
    stage: 'complete',
    completedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    runId,
    observedDate,
    sessionDate,
  };
  await runRef.set(complete, { merge: true });
  return complete;
}

function differenceInDays(later, earlier) {
  return Math.round(
    (new Date(`${later}T12:00:00Z`) - new Date(`${earlier}T12:00:00Z`)) / 86400000
  );
}
