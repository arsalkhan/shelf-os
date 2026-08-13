import { askCoach } from './coach';
import { buildCoachPrompt, compactContext } from './coachPrompt';
import { validEvidenceRefs } from './contracts';

const FALLBACK_QUESTIONS = [
  'What is the most important decision you are avoiding today, and what makes it difficult?',
  'What emotion appears immediately before you postpone the work that matters most?',
  'What evidence supports that reaction, and what evidence challenges it?',
  'Which constraint is genuinely outside your control, and which part can you influence today?',
  'What would a successful first thirty minutes look like in observable terms?',
  'What interruption is most likely to break that plan, and how will you respond?',
  'What are you protecting by keeping the current pattern unchanged?',
  'Which long-term goal pays the highest cost if this behavior continues?',
  'What smaller commitment would still count as meaningful progress today?',
  'Who or what environment could make the desired behavior easier?',
  'What will you deliberately say no to so the strategy has enough room?',
  'At the end of today, what evidence would show that this conversation changed your behavior?',
];

function normalizedQuestion(value) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function questionSimilarity(left, right) {
  const a = new Set(normalizedQuestion(left).split(' ').filter(Boolean));
  const b = new Set(normalizedQuestion(right).split(' ').filter(Boolean));
  if (!a.size || !b.size) return 0;
  const overlap = [...a].filter((word) => b.has(word)).length;
  return overlap / Math.max(a.size, b.size);
}

export function fallbackCoachingQuestion(turns = [], questionNumber = 1) {
  const asked = turns.map((turn) => turn.question).filter(Boolean);
  const ordered = [
    ...FALLBACK_QUESTIONS.slice(Math.max(0, questionNumber - 1)),
    ...FALLBACK_QUESTIONS.slice(0, Math.max(0, questionNumber - 1)),
  ];
  return ordered.find((candidate) => (
    asked.every((previous) => questionSimilarity(candidate, previous) < 0.72)
  )) || `What new action will question ${questionNumber} help you decide today?`;
}

function parseJson(text, fallback) {
  try {
    const clean = String(text || '').replace(/```(?:json)?|```/gi, '').trim();
    return JSON.parse(clean.slice(clean.indexOf('{'), clean.lastIndexOf('}') + 1));
  } catch {
    return fallback;
  }
}

function contextFingerprint(value) {
  const text = JSON.stringify(value || {}).slice(0, 12000);
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

async function structured(assignment, context, fallback, maxOutputTokens = 1200) {
  const prompt = buildCoachPrompt(
    `${assignment}
Use only the prepared evidence and the user's answers. Never diagnose or invent a fact.
Return strict JSON only.`,
    compactContext(context, 12000),
    13000
  );
  try {
    const text = await askCoach(prompt, [{
      role: 'user',
      text: 'Return the requested JSON now.',
    }], {
      maxOutputTokens,
      responseFormat: 'json',
      operationType: 'structured-session',
      operationId: context?.operationId || `${context?.date || 'session'}:${assignment.slice(0, 36)}:${contextFingerprint(context)}`,
    });
    return parseJson(text, fallback);
  } catch {
    return fallback;
  }
}

export function nextCoachingTurn({ brief, mindDump, turns, questionNumber }) {
  const registry = brief?.evidenceRegistry || brief?.registry || [];
  const fallbackEvidence = [...registry].sort((left, right) => (right.importance || 0) - (left.importance || 0))[0];
  const fallbackQuestion = fallbackEvidence
    ? `Looking at “${fallbackEvidence.summary}”, what is the most important change you can make today?`
    : fallbackCoachingQuestion(turns, questionNumber);
  const fallback = {
    acknowledgement: '',
    theme: 'Priority and execution',
    nextQuestion: questionNumber <= 8 ? fallbackQuestion : '',
    evidenceRefs: fallbackEvidence ? [fallbackEvidence.id] : [],
    potentialImpact: 'Choose one observable adjustment for today.',
    goalId: null,
    interpretation: '',
    emergingPattern: null,
    possibleFollowUp: '',
    readyForReflection: questionNumber > 6,
  };
  return structured(
    `Continue a guided daily coaching session.
Ask exactly one adaptive question based on the latest answer and prepared evidence.
Questions may examine priorities, emotions, energy, focus, avoidance, decisions, relationships, health, and goals.
Do not ask more than one question. After six meaningful answers, readyForReflection may be true when the important issue is sufficiently understood.
Use only evidence IDs present in brief.evidenceRegistry. A reference is required unless this is explicitly a current-state question.
Return:
{"acknowledgement":"one evidence-bound sentence or empty","theme":"short theme","nextQuestion":"one direct question or empty","evidenceRefs":["valid id"],"potentialImpact":"decision or behavior this can change","goalId":"goal id or null","interpretation":"observation separated from inference","emergingPattern":null,"possibleFollowUp":"...","readyForReflection":boolean}`,
    { brief, mindDump, turns, questionNumber },
    fallback,
    500
  ).then((result) => {
    const readyForReflection = questionNumber > 6 && Boolean(result.readyForReflection);
    const refs = validEvidenceRefs(result.evidenceRefs || (result.evidenceRef ? [result.evidenceRef] : []), registry);
    const repeated = !result.nextQuestion || turns.some(
      (turn) => questionSimilarity(result.nextQuestion, turn.question) >= 0.72
    );
    const invalid = !refs.length || !String(result.potentialImpact || '').trim();
    return {
      ...result,
      readyForReflection,
      evidenceRefs: invalid ? fallback.evidenceRefs : refs,
      potentialImpact: invalid ? fallback.potentialImpact : result.potentialImpact,
      nextQuestion: (repeated || invalid) && !readyForReflection
        ? fallbackQuestion
        : result.nextQuestion,
    };
  });
}

export function createCoachReflection(context) {
  const fallback = {
    title: 'Today’s themes',
    themes: ['Protect the work that matters before reactive work begins.'],
    explanation: 'Today’s choices matter because repeated allocation becomes long-term direction.',
  };
  return structured(
    `Summarize what the coaching conversation established.
Separate observation from inference. Produce two to four concise themes and explain why they matter.
Return:
{"title":"Today's Themes","themes":["..."],"explanation":"2-3 sentences"}`,
    context,
    fallback,
    700
  );
}

export function createDailyStrategy(context) {
  const goalTitle = context.primaryGoal?.title || 'the highest-priority goal';
  const fallback = {
    focus: `Move ${goalTitle} forward before reactive work begins.`,
    whyImportant: `This is the current leverage goal. Building dependable sales and revenue creates the financial and psychological room required to pursue the rest of the goal system with less pressure.`,
    rationale: 'Revenue grows from repeated pipeline activity, not occasional bursts. Today should therefore protect direct sales execution before administrative work.',
    planSteps: [
      'Review the active Todoist sales backlog and select the highest-leverage open commitment.',
      'Schedule one uninterrupted revenue block before messages and administration.',
      'Finish the selected outreach or proposal work and record the result.',
      'Review the pipeline at the end of the block and define the next follow-up.',
    ],
    rules: ['Start the first revenue task at its scheduled time.', 'Keep messages closed until the block ends.'],
  };
  return structured(
    `Propose one practical strategy for today, not a generic task list.
The supplied primaryGoal is the user's highest-priority goal and must lead the strategy.
Explain why progress on it creates leverage and psychological freedom for the other goals.
Provide a concrete ordered plan for advancing it today while respecting the user's evidence and available backlog.
Return:
{"focus":"one sentence","whyImportant":"2 sentences","rationale":"2 sentences","planSteps":["3-5 ordered steps"],"rules":["2-4 implementation rules"]}`,
    context,
    fallback,
    1000
  );
}

export function createTaskPlan(context) {
  const primaryGoal = context.primaryGoal?.title || 'Seven-figure monthly sales and revenue';
  const focusWords = /\b(sale|sales|revenue|lead|prospect|proposal|outreach|client|pipeline|follow.?up|offer|close|closing|business development)\b/i;
  const revenueTaskScore = (task) => {
    const text = `${task.content || ''} ${task.description || ''}`;
    const directness = /\bproposals?\b/i.test(text) ? 100
      : /\b(outreach|prospect|lead|follow.?up)\b/i.test(text) ? 80
        : /\b(sales|revenue|client|pipeline|offer|closing)\b/i.test(text) ? 60
          : 0;
    const overdue = task.due && String(task.due.date || task.due.datetime || '') < context.date ? 20 : 0;
    return directness + overdue + (Number(task.priority) || 1) * 5;
  };
  const executionPlanFor = (task) => {
    const text = `${task.content || ''} ${task.description || ''}`;
    if (/\bproposals?\b/i.test(text)) {
      return 'Choose the best-fit prospects first. Tailor each proposal around the prospect’s problem, desired outcome, relevant proof, and one clear next step; send the strongest proposals before improving the rest, then log every follow-up date.';
    }
    if (/\b(outreach|prospect|lead|follow.?up|nurture)\b/i.test(text)) {
      return 'Start with the highest-intent leads, personalize the opening around a real business signal, make one clear offer, and record the response or next follow-up immediately.';
    }
    if (/\b(sales system|pipeline)\b/i.test(text)) {
      return 'Define the next pipeline stage, the entry and exit criteria, and the one reusable template needed today. Test the system on a live prospect before polishing it.';
    }
    return `Start at the scheduled time, protect ${task.estimatedMinutes || 45} focused minutes, and finish with a concrete pipeline result and recorded next action.`;
  };
  const relevantBacklog = (context.existingTasks || [])
    .filter((task) => focusWords.test(`${task.content || ''} ${task.description || ''}`))
    .sort((left, right) => revenueTaskScore(right) - revenueTaskScore(left))
    .slice(0, 4);
  const times = ['09:00', '11:00', '14:00', '16:00'];
  const fallbackTasks = relevantBacklog.map((task, index) => ({
    action: 'reschedule',
    taskId: String(task.id),
    content: task.content,
    priority: Math.max(2, Number(task.priority) || 1),
    estimatedMinutes: 45,
    shelfArea: 'F',
    linkedGoal: primaryGoal,
    dueTime: times[index],
    reason: `This existing backlog commitment directly supports ${primaryGoal}.`,
    briefPlan: executionPlanFor(task),
  }));
  if (!fallbackTasks.length) {
    fallbackTasks.push({
      action: 'create',
      taskId: '',
      content: 'Complete one focused sales outreach block',
      priority: 4,
      estimatedMinutes: 60,
      shelfArea: 'F',
      linkedGoal: primaryGoal,
      dueTime: '09:00',
      reason: `Direct pipeline activity is the minimum daily evidence required for ${primaryGoal}.`,
      briefPlan: 'Select ten well-matched prospects, tailor the offer to each prospect’s specific problem, send the strongest proposals first, and schedule every follow-up before ending the block.',
    });
  }
  const fallback = { tasks: fallbackTasks };
  return structured(
    `Propose two to five high-impact Todoist tasks required by today's accepted strategy.
The primaryGoal is the highest-priority goal.
Read the complete supplied existingTasks backlog, not only today's tasks.
First reschedule relevant existing backlog tasks into today using their exact task IDs.
Create a new task only when the backlog has a concrete execution gap. Never duplicate an existing task.
Every selected task must advance the primary goal and include a realistic duration, priority, SHELF area, goal link, due time, and evidence-based reason.
Return:
{"tasks":[{"action":"reschedule|create","taskId":"exact existing id or empty","content":"...","priority":1|2|3|4,"estimatedMinutes":number,"shelfArea":"S|H|E|L|F","linkedGoal":"goal title","dueTime":"HH:mm","reason":"..."}]}`,
    context,
    fallback,
    1400
  ).then((result) => {
    const validTasks = Array.isArray(result.tasks)
      ? result.tasks.filter((task) => task?.content?.trim())
      : [];
    const normalizedAiTasks = validTasks.map((task) => ({
      ...task,
      action: task.action === 'reschedule' && task.taskId ? 'reschedule' : 'create',
      taskId: task.taskId ? String(task.taskId) : '',
      linkedGoal: task.linkedGoal || primaryGoal,
      shelfArea: task.shelfArea || 'F',
      estimatedMinutes: Number(task.estimatedMinutes) || 45,
      priority: Math.max(1, Math.min(4, Number(task.priority) || 2)),
    }));
    const forcedBacklog = fallbackTasks.map((backlogTask) => {
      const aiMatch = normalizedAiTasks.find((task) => (
        (task.taskId && task.taskId === backlogTask.taskId)
        || normalizedTitle(task.content) === normalizedTitle(backlogTask.content)
      ));
      return {
        ...backlogTask,
        ...(aiMatch || {}),
        action: backlogTask.action,
        taskId: backlogTask.taskId,
        content: backlogTask.content,
        briefPlan: aiMatch?.briefPlan || backlogTask.briefPlan,
      };
    });
    const additions = normalizedAiTasks.filter((task) => (
      !forcedBacklog.some((backlogTask) => (
        (task.taskId && task.taskId === backlogTask.taskId)
        || normalizedTitle(task.content) === normalizedTitle(backlogTask.content)
      ))
    ));
    return {
      ...result,
      tasks: [...forcedBacklog, ...additions].slice(0, 5),
    };
  });
}

function normalizedTitle(value) {
  return String(value || '').toLowerCase().replace(/\s+/g, ' ').trim();
}

export function ensureWorkbookTasks(workbook, tasks = []) {
  const taskCriteria = tasks
    .filter((task) => task.content?.trim())
    .map((task) => ({ label: task.content.trim(), complete: false }));
  const extraCriteria = (workbook.successCriteria || []).filter((criterion) => (
    !taskCriteria.some((item) => normalizedTitle(item.label) === normalizedTitle(criterion.label))
  ));
  const actionPlans = tasks
    .filter((task) => task.content?.trim())
    .map((task) => {
      const generated = (workbook.actionPlans || []).find(
        (plan) => normalizedTitle(plan.task) === normalizedTitle(task.content)
      ) || {};
      return {
        task: task.content.trim(),
        why: generated.why || task.reason || `This commitment advances ${task.linkedGoal || 'today’s primary goal'}.`,
        briefPlan: generated.briefPlan
          || task.briefPlan
          || `Start at ${task.dueTime || 'the scheduled time'}, work for ${task.estimatedMinutes || 45} focused minutes, and record the concrete result before moving on.`,
        when: generated.when || task.dueTime || '',
        where: generated.where || '',
        obstacle: generated.obstacle || generated.interruption || '',
        ifObstacleThen: generated.ifObstacleThen || generated.response || '',
      };
    });
  return {
    ...workbook,
    commitments: tasks.filter((task) => task.content?.trim()).map((task, index) => ({
      id: String(task.taskId || `commitment-${index + 1}`),
      label: task.content.trim(),
      complete: Boolean((workbook.commitments || []).find((item) => (
        String(item.id) === String(task.taskId || `commitment-${index + 1}`)
        || normalizedTitle(item.label) === normalizedTitle(task.content)
      ))?.complete),
    })),
    successCriteria: [...taskCriteria, ...extraCriteria],
    actionPlans,
  };
}

export function createWorkbook(context) {
  const fallback = {
    focus: context.strategy?.focus || 'Protect meaningful work.',
    whyTodayMatters: context.strategy?.rationale || '',
    successCriteria: (context.tasks || []).map((task) => ({ label: task.content, complete: false })),
    commitments: (context.tasks || []).map((task, index) => ({
      id: String(task.taskId || `commitment-${index + 1}`), label: task.content, complete: false,
    })),
    actionPlans: (context.tasks || []).map((task) => ({
      task: task.content,
      why: task.reason || '',
      briefPlan: `Start at ${task.dueTime || 'the scheduled time'}, protect ${task.estimatedMinutes || 45} focused minutes, and record the result.`,
      when: task.dueTime || '',
      where: '',
      obstacle: '',
      ifObstacleThen: '',
    })),
    habits: [
      { label: 'Exercise', complete: false },
      { label: 'Water target', complete: false },
      { label: 'Family time', complete: false },
      { label: 'No social media before deep work', complete: false },
    ],
    experiment: {
      instruction: 'Begin the first priority within five minutes of its scheduled time.',
      observe: ['What emotions appeared?', 'What actually happened?', 'Was the anticipated discomfort accurate?'],
      notes: '',
    },
    checkpoints: {
      morning: { prompt: 'How do I feel?', answer: '' },
      afternoon: { prompt: 'What is helping or slowing me down?', answer: '' },
      evening: { prompt: 'What was today’s biggest lesson?', answer: '' },
    },
    eveningQuestions: [
      { question: 'What thought appeared immediately before you delayed or began the hardest task?', answer: '' },
      { question: 'What evidence supported or challenged that thought today?', answer: '' },
      { question: 'What would you try differently tomorrow?', answer: '' },
    ],
    journalPrompt: `What would acting in alignment with ${context.brief?.weeklyFocus?.title || context.primaryGoal?.title || 'your priorities'} look like today?`,
    memoryCandidates: [],
    tomorrowNote: 'Tomorrow we will review the strategy, experiment, and what today’s evidence changed.',
  };
  return structured(
    `Generate a personalized Daily Coaching Workbook.
It must contain: focus, why today matters, today's commitments, definition of success, implementation plan per major task, personalized habit checklist, one behavioral experiment, a unique journal prompt tied to evidence and weekly focus, morning/afternoon/evening checkpoints, three tailored evening questions, a note for tomorrow, and only durable evidence-backed memory candidates from the completed session.
Return:
{"focus":"...","whyTodayMatters":"...","commitments":[{"id":"task id","label":"...","complete":false}],"successCriteria":[{"label":"...","complete":false}],"actionPlans":[{"task":"exact Todoist task","why":"...","briefPlan":"2-3 sentence execution plan","when":"...","where":"","obstacle":"","ifObstacleThen":""}],"habits":[{"label":"...","complete":false}],"experiment":{"instruction":"...","observe":["..."],"notes":""},"journalPrompt":"one tailored question","checkpoints":{"morning":{"prompt":"...","answer":""},"afternoon":{"prompt":"...","answer":""},"evening":{"prompt":"...","answer":""}},"eveningQuestions":[{"question":"...","answer":""}],"tomorrowNote":"...","memoryCandidates":[{"type":"value|preference|concern|aspiration|belief|relationship|habit|goal|event|pattern","content":"...","confidence":0.0,"evidenceRefs":["valid evidence id"]}]}`,
    context,
    fallback,
    1600
  ).then((result) => ensureWorkbookTasks({ ...fallback, ...result }, context.tasks || []));
}
