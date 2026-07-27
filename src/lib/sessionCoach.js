import { askCoach } from './coach';
import { buildCoachPrompt, compactContext } from './coachPrompt';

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
    }], { maxOutputTokens });
    return parseJson(text, fallback);
  } catch {
    return fallback;
  }
}

export function nextCoachingTurn({ brief, mindDump, turns, questionNumber }) {
  const fallbackQuestion = fallbackCoachingQuestion(turns, questionNumber);
  const fallback = {
    acknowledgement: '',
    theme: 'Priority and execution',
    nextQuestion: questionNumber <= 12 ? fallbackQuestion : '',
    readyForReflection: questionNumber > 6,
  };
  return structured(
    `Continue a guided daily coaching session.
Ask exactly one adaptive question based on the latest answer and prepared evidence.
Questions may examine priorities, emotions, energy, focus, avoidance, decisions, relationships, health, and goals.
Do not ask more than one question. After six meaningful answers, readyForReflection may be true when the important issue is sufficiently understood.
Return:
{"acknowledgement":"one evidence-bound sentence or empty","theme":"short theme","nextQuestion":"one direct question or empty","readyForReflection":boolean}`,
    { brief, mindDump, turns, questionNumber },
    fallback,
    500
  ).then((result) => {
    const readyForReflection = questionNumber > 6 && Boolean(result.readyForReflection);
    const repeated = !result.nextQuestion || turns.some(
      (turn) => questionSimilarity(result.nextQuestion, turn.question) >= 0.72
    );
    return {
      ...result,
      readyForReflection,
      nextQuestion: repeated && !readyForReflection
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
  const fallback = {
    focus: 'Protect one meaningful block before checking reactive work.',
    rationale: 'A protected first block converts intention into observable progress.',
    rules: ['Start the first priority at its scheduled time.', 'Keep messages closed until the block ends.'],
  };
  return structured(
    `Propose one practical strategy for today, not a generic task list.
It must connect the conversation to long-term goals and fit the available day.
Return:
{"focus":"one sentence","rationale":"2 sentences","rules":["2-4 implementation rules"]}`,
    context,
    fallback,
    700
  );
}

export function createTaskPlan(context) {
  const fallback = { tasks: [] };
  return structured(
    `Propose zero to five high-impact Todoist tasks required by today's accepted strategy.
Do not duplicate supplied existing tasks. Each task needs a realistic duration, priority, SHELF area, goal link, and local due time.
Return:
{"tasks":[{"content":"...","priority":1|2|3|4,"estimatedMinutes":number,"shelfArea":"S|H|E|L|F","linkedGoal":"goal title","dueTime":"HH:mm","reason":"..."}]}`,
    context,
    fallback,
    1000
  );
}

export function createWorkbook(context) {
  const fallback = {
    focus: context.strategy?.focus || 'Protect meaningful work.',
    whyTodayMatters: context.strategy?.rationale || '',
    successCriteria: (context.tasks || []).map((task) => ({ label: task.content, complete: false })),
    actionPlans: (context.tasks || []).map((task) => ({
      task: task.content,
      why: task.reason || '',
      when: task.dueTime || '',
      where: '',
      interruption: '',
      response: '',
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
    tomorrowNote: 'Tomorrow we will review the strategy, experiment, and what today’s evidence changed.',
  };
  return structured(
    `Generate a personalized Daily Coaching Workbook.
It must contain: focus, why today matters, definition of success, implementation plan per major task, personalized habit checklist, one behavioral experiment, morning/afternoon/evening checkpoints, three tailored evening questions, and a note for tomorrow.
Return:
{"focus":"...","whyTodayMatters":"...","successCriteria":[{"label":"...","complete":false}],"actionPlans":[{"task":"...","why":"...","when":"...","where":"","interruption":"","response":""}],"habits":[{"label":"...","complete":false}],"experiment":{"instruction":"...","observe":["..."],"notes":""},"checkpoints":{"morning":{"prompt":"...","answer":""},"afternoon":{"prompt":"...","answer":""},"evening":{"prompt":"...","answer":""}},"eveningQuestions":[{"question":"...","answer":""}],"tomorrowNote":"..."}`,
    context,
    fallback,
    1600
  );
}
