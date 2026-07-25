import { useEffect, useMemo, useState } from 'react';
import {
  IconArrowLeft,
  IconArrowRight,
  IconBrain,
  IconCheck,
  IconClock,
  IconFlag3,
  IconSparkles,
  IconTargetArrow,
  IconX,
} from '@tabler/icons-react';
import { format, parseISO, subDays } from 'date-fns';
import DateStrip from '../components/DateStrip';
import VoiceTextarea from '../components/VoiceTextarea';
import { useApp } from '../context/AppContext';
import {
  getJournalEntry,
  getPersona,
  getRecentJournalEntries,
  saveTodayJournalEntry,
  todayKey,
} from '../lib/data';
import { getCompletedByDueDate, getTasks } from '../lib/todoist';
import { applyCoachTodoistActions } from '../lib/todoistCommitments';
import { getRangeEntries } from '../lib/toggl';
import { getEventsForDate, hasAccess } from '../lib/calendar';
import { askCoach } from '../lib/coach';
import { recordCoachMemory } from '../lib/coachMemory';
import { buildCoachPrompt, compactContext } from '../lib/coachPrompt';
import { getTaskShelfArea } from '../lib/shelf';
import { SHELF_AREAS } from '../lib/settings';

const SESSION_VERSION = 3;
const preparedCache = new Map();
const preparedRequests = new Map();
const closingRequests = new Map();
const CARD_ICONS = [IconClock, IconTargetArrow, IconBrain];
const SESSION_CACHE_PREFIX = 'shelf-os-session';

const MIND_DUMP = {
  question: 'What is currently on your mind?',
  placeholder: 'Write anything. This stays with your coach until the end of the session…',
};

function sessionCacheKey(uid, date) {
  return `${SESSION_CACHE_PREFIX}:${uid}:${date}`;
}

function readCachedSession(uid, date) {
  if (!uid || typeof localStorage === 'undefined') return null;
  try {
    return JSON.parse(localStorage.getItem(sessionCacheKey(uid, date))) || null;
  } catch {
    return null;
  }
}

function cacheSession(uid, date, entry) {
  if (!uid || typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(sessionCacheKey(uid, date), JSON.stringify(entry));
  } catch {
    // Firestore remains the source of truth if local storage is unavailable.
  }
}

function latestSession(remote, cached) {
  if (!remote) return cached;
  if (!cached) return remote;
  const remoteTime = Date.parse(remote.updatedAt || '') || 0;
  const cachedTime = Date.parse(cached.updatedAt || '') || 0;
  return cachedTime > remoteTime ? cached : remote;
}

function isFinishedSession(entry) {
  if (!entry || entry.sessionVersion !== SESSION_VERSION) return false;
  if (entry.complete) return true;
  const questionCount = entry.questions?.length
    || (entry.coachCards?.length ? entry.coachCards.length + 1 : 0);
  if (!questionCount) return false;
  const answeredEveryQuestion = Array.from(
    { length: questionCount },
    (_, index) => String(entry.answers?.[index] || '').trim()
  ).every(Boolean);
  return answeredEveryQuestion
    && Boolean(String(entry.summary || entry.closing || '').trim())
    && Array.isArray(entry.commitments);
}

function entryMinutes(entry) {
  const seconds = entry.duration > 0
    ? entry.duration
    : Math.max(0, (Date.now() - new Date(entry.start).getTime()) / 1000);
  return Math.round(seconds / 60);
}

function totalMinutes(entries = []) {
  return entries.reduce((total, entry) => total + entryMinutes(entry), 0);
}

function formatDuration(minutes) {
  if (!minutes) return '0m';
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return hours ? `${hours}h ${remainder}m` : `${remainder}m`;
}

function commitmentContent(commitment) {
  return typeof commitment === 'string' ? commitment : commitment?.content || 'Untitled commitment';
}

function taskIdentity(task) {
  return String(task?.id || task?.task_id || task?.taskId || '');
}

function normalizedTaskTitle(value) {
  return String(value || '').toLowerCase().replace(/\s+/g, ' ').trim();
}

function taskDueDate(task) {
  return task?.due?.date || task?.due?.datetime?.slice(0, 10) || task?.due_date || null;
}

function commitmentStatus(commitment, taskEvidence, sessionDate) {
  if (!taskEvidence.available) return { state: 'unknown', label: 'Status unavailable' };
  const commitmentId = typeof commitment === 'object' ? String(commitment.id || '') : '';
  const title = normalizedTaskTitle(commitmentContent(commitment));
  const matches = (task) => (
    (commitmentId && taskIdentity(task) === commitmentId)
    || normalizedTaskTitle(task?.content) === title
  );
  if (taskEvidence.completed.some(matches)) return { state: 'done', label: 'Completed' };
  const activeTask = taskEvidence.active.find(matches);
  const dueDate = taskDueDate(activeTask);
  if (activeTask && dueDate && dueDate > sessionDate) {
    return {
      state: 'rescheduled',
      label: `Rescheduled to ${format(parseISO(dueDate), 'MMM d')}`,
    };
  }
  return { state: 'missed', label: 'Not completed' };
}

function advanceWithKeyboard(event, action, disabled = false) {
  if (disabled || event.repeat || event.key !== 'Enter' || (!event.metaKey && !event.ctrlKey)) return;
  event.preventDefault();
  void action();
}

function compactPersona(persona) {
  const prioritySections = new Set(['Mission', 'Vision', 'Values', 'Goals', 'Habits', 'Health', 'Coach Notes', 'Patterns']);
  return (persona?.board?.columns || [])
    .filter((column) => prioritySections.has(column.title))
    .slice(0, 8)
    .map((column) => ({
    section: column.title,
    memories: (column.cards || []).slice(0, column.title === 'Goals' ? 10 : 4).map((card) => ({
      title: card.title,
      context: String(card.content || '').slice(0, 280),
    })),
  }));
}

function sessionEvidenceContext(evidence) {
  return `### Persona, Mission, Goals, Coach Notes, and Patterns
${compactContext(evidence.persona || [], 2400)}

### Primary Goal
${compactContext(evidence.primaryGoal || null, 500)}

### Yesterday's Todoist Commitments
${compactContext(evidence.yesterdayTasks || [], 1400)}

### Yesterday's Toggl Time Logs
${compactContext(evidence.yesterdayToggl || [], 1300)}

### Yesterday's Calendar
${compactContext(evidence.yesterdayCalendar || [], 900)}

### Recent Coaching Sessions
${compactContext(evidence.previousSessions || [], 1200)}

### Today's Todoist Plan
${compactContext(evidence.todayTasks || [], 1400)}`;
}

function togglArea(entry, projectIds) {
  const areaCode = Object.entries(projectIds || {}).find(
    ([, projectId]) => projectId && String(projectId) === String(entry.project_id)
  )?.[0];
  return SHELF_AREAS.find((area) => area.code === areaCode)?.label || 'Unclassified';
}

function parseCoachPackage(text) {
  const clean = String(text || '').replace(/```(?:json)?|```/gi, '').trim();
  const start = clean.indexOf('{');
  const end = clean.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('Coach package was not valid JSON');
  const parsed = JSON.parse(clean.slice(start, end + 1));
  if (!Array.isArray(parsed.cards) || !parsed.cards.length) throw new Error('Coach package had no cards');
  return {
    brief: String(parsed.brief || '').trim(),
    cards: parsed.cards.slice(0, 3).map((card, index) => ({
      eyebrow: String(card.eyebrow || `Evidence ${index + 1}`),
      title: String(card.title || 'Yesterday'),
      metric: String(card.metric || ''),
      metricLabel: String(card.metricLabel || ''),
      observation: String(card.observation || ''),
      question: String(card.question || ''),
      placeholder: 'Answer with the specific constraint, decision, or pattern…',
      icon: CARD_ICONS[index % CARD_ICONS.length],
    })).filter((card) => card.observation && card.question),
    taskActions: (Array.isArray(parsed.taskActions) ? parsed.taskActions : []).slice(0, 6).map((action) => ({
      action: action.action === 'reschedule' ? 'reschedule' : 'create',
      taskId: action.taskId ? String(action.taskId) : '',
      content: String(action.content || '').trim(),
      shelfArea: ['S', 'H', 'E', 'L', 'F'].includes(String(action.shelfArea || '').toUpperCase())
        ? String(action.shelfArea).toUpperCase()
        : 'F',
      dueDate: /^\d{4}-\d{2}-\d{2}$/.test(String(action.dueDate || ''))
        ? String(action.dueDate)
        : format(new Date(), 'yyyy-MM-dd'),
      dueTime: /^\d{2}:\d{2}$/.test(String(action.dueTime || '')) ? String(action.dueTime) : '',
      reason: String(action.reason || '').trim(),
    })).filter((action) => (
      (action.action === 'create' && action.content)
      || (action.action === 'reschedule' && action.taskId)
    )),
  };
}

function restoreCoachPackage(storedEntry) {
  return {
    brief: String(storedEntry?.coachBrief || ''),
    cards: (storedEntry?.coachCards || []).map((card, index) => ({
      ...card,
      icon: CARD_ICONS[index % CARD_ICONS.length],
    })),
    taskActions: Array.isArray(storedEntry?.coachTaskActions) ? storedEntry.coachTaskActions : [],
  };
}

function fallbackPackage({ tasks, entries, goal }) {
  const completed = tasks.filter((task) => task.completed).length;
  const tracked = totalMinutes(entries);
  const largest = [...entries].sort((a, b) => entryMinutes(b) - entryMinutes(a))[0];
  const largestMinutes = largest ? entryMinutes(largest) : 0;
  const cards = [
    {
      eyebrow: 'Yesterday · Commitments',
      title: 'Plan versus completion',
      metric: `${completed}/${tasks.length}`,
      metricLabel: 'scheduled tasks completed',
      observation: tasks.length
        ? `Yesterday contained ${tasks.length} scheduled Todoist tasks. ${completed} were completed and ${tasks.length - completed} remained open.`
        : 'There were no scheduled Todoist tasks yesterday, so there is no task-completion signal to evaluate.',
      question: tasks.length
        ? 'What specifically explains the gap between what was planned and what was completed?'
        : 'What prevented yesterday from having a clearly defined plan?',
      placeholder: 'Name the decision, constraint, or assumption…',
      icon: IconClock,
    },
    {
      eyebrow: 'Yesterday · Time',
      title: largest?.description || 'Tracked attention',
      metric: formatDuration(largestMinutes || tracked),
      metricLabel: largest ? 'largest tracked block' : 'total tracked time',
      observation: largest
        ? `${largest.description || 'Unlabeled work'} was the largest Toggl entry yesterday at ${formatDuration(largestMinutes)}. Total tracked time was ${formatDuration(tracked)}.`
        : 'Toggl contains no tracked entries for yesterday, so the coach cannot compare intention with actual time allocation.',
      question: largest
        ? 'Was this the highest-impact use of that block of time? Why or why not?'
        : 'What explains the absence of a reliable time record yesterday?',
      placeholder: 'Evaluate the allocation objectively…',
      icon: IconTargetArrow,
    },
    {
      eyebrow: 'Direction · Goal alignment',
      title: goal?.title || 'Long-term direction',
      metric: goal ? 'Visible' : 'Unclear',
      metricLabel: 'goal signal in Persona',
      observation: goal
        ? `Your Persona identifies “${goal.title}” as a current direction. Yesterday recorded ${formatDuration(tracked)} of tracked activity across ${entries.length} entries.`
        : `Your Persona does not currently expose a clear primary goal. Yesterday recorded ${formatDuration(tracked)} of tracked activity.`,
      question: goal
        ? 'Which activity yesterday contributed most directly to this goal, and which activity displaced it?'
        : 'What outcome should the coach use to judge whether today was well spent?',
      placeholder: 'Connect activity to a concrete outcome…',
      icon: IconBrain,
    },
  ];
  return {
    brief: tasks.length
      ? `Yesterday produced ${completed} completed commitments from ${tasks.length} scheduled tasks and ${formatDuration(tracked)} of tracked time. Today’s session is prepared around the gap between stated priorities and actual allocation.`
      : `Yesterday has ${formatDuration(tracked)} of tracked time but no clear task plan. Today’s session is prepared around restoring a measurable structure.`,
    cards,
    taskActions: [],
  };
}

function prepareSession(date, evidence, fallback) {
  if (preparedCache.has(date)) return Promise.resolve(preparedCache.get(date));
  if (preparedRequests.has(date)) return preparedRequests.get(date);
  const systemPrompt = buildCoachPrompt(
    `Prepare a private daily coaching session.
Use only the supplied evidence. Never invent a count, duration, recurrence, causal claim, health fact, or percentage.
Create exactly three coaching conversations. Each must focus on one concrete discrepancy, allocation, pattern, or goal-alignment question.
Each observation must cite specific supplied evidence. Questions must require reflection, not yes/no answers.
Todoist is the only source of truth for commitments.
You may propose up to four Todoist actions:
- create: only when today's existing Todoist plan lacks a necessary high-impact action. Assign one SHELF code, due date, and HH:mm due time so it appears on the Calendar timeline.
- reschedule: only for an explicitly supplied incomplete Todoist task. Reuse its exact task ID and choose a realistic new date and HH:mm time.
Never duplicate an existing task. Never turn prose into a commitment unless it will be created in Todoist.
Return strict JSON only:
{"brief":"2 concise sentences","cards":[{"eyebrow":"short evidence label","title":"2-5 words","metric":"short real value","metricLabel":"what the value means","observation":"2 concise evidence-based sentences","question":"one direct question"}],"taskActions":[{"action":"create|reschedule","taskId":"exact id for reschedule or empty","content":"task title for create","shelfArea":"S|H|E|L|F","dueDate":"YYYY-MM-DD","dueTime":"HH:mm","reason":"brief goal link"}]}`,
    sessionEvidenceContext(evidence),
    8500
  );

  const request = askCoach(systemPrompt, [{
    role: 'user',
    text: 'Prepare the session now. Return only the requested JSON object.',
  }])
    .then(parseCoachPackage)
    .catch(() => fallback)
    .then((result) => {
      preparedCache.set(date, result);
      return result;
    })
    .finally(() => preparedRequests.delete(date));
  preparedRequests.set(date, request);
  return request;
}

function prepareClosing(date, evidence, mindDump, reflections) {
  if (closingRequests.has(date)) return closingRequests.get(date);
  const prompt = buildCoachPrompt(
    `Close a structured executive coaching session.
Refer naturally to the user's mind dump. Connect one concrete concern or idea from it to one evidence-based reflection from the session.
Do not analyze every item. Do not praise, motivate, or introduce new claims. Write 2 calm sentences, plain text only.
Do not use Markdown.`,
    {
      mindDump,
      reflections,
      primaryGoal: evidence.primaryGoal,
      yesterdayTasks: evidence.yesterdayTasks,
      yesterdayToggl: evidence.yesterdayToggl,
      previousSessions: evidence.previousSessions,
    },
    4500
  );
  const request = askCoach(prompt, [{
    role: 'user',
    text: 'Write the closing observation now.',
  }]).finally(() => closingRequests.delete(date));
  closingRequests.set(date, request);
  return request;
}

function extractGoal(persona) {
  const columns = persona?.board?.columns || [];
  const goalColumn = columns.find((column) => /goal|mission|vision/i.test(column.title));
  return goalColumn?.cards?.[0] || null;
}

export default function Session() {
  const { uid, settings } = useApp();
  const currentDate = todayKey();
  const yesterday = format(subDays(new Date(), 1), 'yyyy-MM-dd');
  const initialEntry = readCachedSession(uid, currentDate);
  const [selectedDate, setSelectedDate] = useState(currentDate);
  const [entry, setEntry] = useState(initialEntry);
  const [history, setHistory] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [prepared, setPrepared] = useState({ brief: '', cards: [], taskActions: [] });
  const [evidence, setEvidence] = useState({});
  const [loading, setLoading] = useState(!isFinishedSession(initialEntry));
  const [started, setStarted] = useState(isFinishedSession(initialEntry));
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState({});
  const [closing, setClosing] = useState('');
  const [closingLoading, setClosingLoading] = useState(false);
  const [saveState, setSaveState] = useState('');
  const [taskSyncing, setTaskSyncing] = useState(false);
  const [taskSyncError, setTaskSyncError] = useState('');
  const [todoistLiveAvailable, setTodoistLiveAvailable] = useState(false);
  const [pastTaskEvidence, setPastTaskEvidence] = useState({ active: [], completed: [], available: false });

  useEffect(() => {
    if (!uid) return;
    let active = true;
    (async () => {
      const cachedEntry = readCachedSession(uid, selectedDate);
      if (!isFinishedSession(cachedEntry)) setLoading(true);
      const [remoteEntry, recent] = await Promise.all([
        getJournalEntry(uid, selectedDate).catch(() => null),
        getRecentJournalEntries(uid, 40).catch(() => []),
      ]);
      if (!active) return;

      const storedEntry = latestSession(remoteEntry, cachedEntry);
      const savedAnswers = storedEntry?.sessionVersion === SESSION_VERSION ? storedEntry.answers || {} : {};
      const savedPackage = restoreCoachPackage(storedEntry);
      setEntry(storedEntry);
      setAnswers(savedAnswers);
      setHistory(recent);
      setStarted(false);
      setStep(0);
      setClosing(storedEntry?.closing || '');
      setPrepared(savedPackage);
      setEvidence({});
      setPastTaskEvidence({ active: [], completed: [], available: false });
      setTaskSyncError('');
      setTodoistLiveAvailable(false);

      const completedToday = selectedDate === currentDate && isFinishedSession(storedEntry);
      if (completedToday) {
        const [activeResult, completedResult] = await Promise.allSettled([
          getTasks('today'),
          getCompletedByDueDate(currentDate),
        ]);
        if (!active) return;
        const activeTasks = activeResult.status === 'fulfilled' ? activeResult.value || [] : [];
        const completedTasks = completedResult.status === 'fulfilled' ? completedResult.value || [] : [];
        const liveTodoistTasks = new Map(
          [...activeTasks, ...completedTasks].map((task) => [String(task.id), task])
        );
        setTodoistLiveAvailable(
          activeResult.status === 'fulfilled' && completedResult.status === 'fulfilled'
        );
        const recoveredEntry = {
          ...storedEntry,
          complete: true,
          summary: storedEntry.summary || storedEntry.closing || '',
        };
        setEntry(recoveredEntry);
        cacheSession(uid, currentDate, recoveredEntry);
        setTasks([...liveTodoistTasks.values()]);
        setStarted(true);
        setLoading(false);
        if (!remoteEntry?.complete || remoteEntry.updatedAt !== recoveredEntry.updatedAt) {
          saveTodayJournalEntry(uid, recoveredEntry).catch(() => {});
        }
        return;
      }

      if (selectedDate < currentDate) {
        const [activeResult, completedResult] = await Promise.allSettled([
          getTasks('all'),
          getCompletedByDueDate(selectedDate),
        ]);
        if (!active) return;
        setPastTaskEvidence({
          active: activeResult.status === 'fulfilled' ? activeResult.value || [] : [],
          completed: completedResult.status === 'fulfilled' ? completedResult.value || [] : [],
          available: activeResult.status === 'fulfilled' && completedResult.status === 'fulfilled',
        });
        setTasks([]);
        setLoading(false);
        return;
      }

      const dateTasksPromise = getTasks(selectedDate === currentDate ? 'today' : selectedDate).catch(() => []);
      if (selectedDate > currentDate) {
        const dateTasks = await dateTasksPromise;
        if (!active) return;
        setTasks(dateTasks || []);
        setLoading(false);
        return;
      }

      if (selectedDate === currentDate) {
        const [persona, dateTasks] = await Promise.all([
          getPersona(uid),
          dateTasksPromise,
        ]);
        if (!active) return;
        setTasks(dateTasks || []);
        const [yesterdayActive, yesterdayCompleted, yesterdayEntries, yesterdayEvents] = await Promise.all([
          getTasks(yesterday).catch(() => []),
          getCompletedByDueDate(yesterday).catch(() => []),
          getRangeEntries(yesterday, yesterday).catch(() => []),
          hasAccess() ? getEventsForDate(yesterday, settings.googleCalendarId).catch(() => []) : [],
        ]);
        if (!active) return;
        const uniqueYesterdayTasks = new Map(
          [...yesterdayActive, ...yesterdayCompleted].map((task) => [String(task.id), task])
        );
        const previousSessions = recent
          .filter((item) => item.date < currentDate)
          .slice(0, 3)
          .map((item) => ({
            date: item.date,
            complete: Boolean(item.complete),
            reflections: (item.questions || []).map((question, index) => ({
              question,
              answer: item.answers?.[index] || '',
            })).filter((item) => item.answer),
          }));
        const yesterdayTaskData = [...uniqueYesterdayTasks.values()].slice(0, 30).map((task) => ({
          id: String(task.id),
          content: task.content,
          completed: Boolean(task.completed),
          priority: task.priority,
          shelfArea: getTaskShelfArea(task).code,
          scheduledAt: task.due?.datetime || task.due?.date || null,
        }));
        const yesterdayEntryData = (yesterdayEntries || []).slice(0, 30).map((item) => ({
          description: item.description || 'Unlabeled time',
          start: item.start,
          minutes: entryMinutes(item),
          shelfArea: togglArea(item, settings.togglProjectIds),
        }));
        const preparedEvidence = {
          date: currentDate,
          yesterday,
          persona: compactPersona(persona),
          primaryGoal: extractGoal(persona),
          yesterdayTasks: yesterdayTaskData,
          yesterdayToggl: yesterdayEntryData,
          yesterdayCalendar: yesterdayEvents.slice(0, 20).map((event) => ({
            title: event.summary || 'Calendar event',
            start: event.start?.dateTime || event.start?.date,
            end: event.end?.dateTime || event.end?.date,
          })),
          previousSessions,
          todayTasks: dateTasks.slice(0, 25).map((task) => ({
            id: String(task.id),
            content: task.content,
            priority: task.priority,
            shelfArea: getTaskShelfArea(task).code,
            scheduledAt: task.due?.datetime || task.due?.date || null,
          })),
        };
        const fallback = fallbackPackage({
          tasks: [...uniqueYesterdayTasks.values()],
          entries: yesterdayEntries || [],
          goal: extractGoal(persona),
        });
        const hasSavedPackage = storedEntry?.sessionVersion === SESSION_VERSION && savedPackage.cards.length;
        const sessionPackage = hasSavedPackage
          ? savedPackage
          : await prepareSession(currentDate, preparedEvidence, fallback);
        if (!active) return;
        setEvidence(preparedEvidence);
        setPrepared(sessionPackage);
        if (Object.values(savedAnswers).some((answer) => String(answer || '').trim())) {
          const firstUnanswered = Array.from(
            { length: sessionPackage.cards.length + 1 },
            (_, index) => index
          ).find((index) => !String(savedAnswers[index] || '').trim());
          setStep(firstUnanswered ?? sessionPackage.cards.length + 1);
          setStarted(true);
        }
      }
      setLoading(false);
    })().catch(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [currentDate, selectedDate, settings.googleCalendarId, settings.togglProjectIds, uid, yesterday]);

  useEffect(() => {
    if (!uid || typeof window === 'undefined') return undefined;
    const syncCachedSession = () => {
      const cachedEntry = readCachedSession(uid, currentDate);
      if (cachedEntry) saveTodayJournalEntry(uid, cachedEntry).catch(() => {});
    };
    window.addEventListener('online', syncCachedSession);
    return () => window.removeEventListener('online', syncCachedSession);
  }, [currentDate, uid]);

  const sortedTasks = useMemo(
    () => [...tasks].sort((a, b) => (b.priority || 1) - (a.priority || 1)),
    [tasks]
  );
  const mission = sortedTasks.find((task) => !task.completed)?.content || 'Protect your most important work';
  const isToday = selectedDate === currentDate;
  const isPast = selectedDate < currentDate;
  const report = isToday ? entry : history.find((item) => item.date === selectedDate) || entry;
  const coachingCards = prepared.cards;
  const totalSteps = coachingCards.length + 2;
  const sessionComplete = isFinishedSession(entry);

  function commitmentRecords(sourceTasks = sortedTasks) {
    return sourceTasks.filter((task) => !task.completed).map((task) => ({
      id: String(task.id),
      content: task.content,
      scheduledAt: task.due?.datetime || task.due?.date || currentDate,
    }));
  }

  async function persist(nextAnswers, complete = false, closingText = closing, commitments = commitmentRecords()) {
    setSaveState('saving');
    try {
      const payload = {
        sessionVersion: SESSION_VERSION,
        questions: [MIND_DUMP.question, ...coachingCards.map((card) => card.question)],
        answers: nextAnswers,
        coachBrief: prepared.brief,
        coachCards: coachingCards.map(({ icon: _icon, ...card }) => card),
        coachTaskActions: prepared.taskActions || [],
        complete,
        closing: closingText,
        summary: closingText,
        commitments,
      };
      const optimisticEntry = {
        ...entry,
        ...payload,
        date: currentDate,
        updatedAt: new Date().toISOString(),
      };
      setEntry(optimisticEntry);
      cacheSession(uid, currentDate, optimisticEntry);
      await saveTodayJournalEntry(uid, payload);
      setSaveState('saved');
    } catch {
      setSaveState('error');
    }
  }

  async function continueSession() {
    await persist(answers);
    const nextStep = Math.min(step + 1, coachingCards.length + 1);
    setStep(nextStep);
    if (nextStep === coachingCards.length + 1 && !closing && answers[0]?.trim()) {
      setClosingLoading(true);
      const reflections = coachingCards.map((card, index) => ({
        question: card.question,
        answer: answers[index + 1] || '',
      }));
      try {
        const text = await prepareClosing(currentDate, evidence, answers[0], reflections);
        setClosing(text);
        await persist(answers, false, text);
      } catch {
        setClosing('Your mind dump remains part of the record. The unresolved items should be reviewed against the commitments below at the end of the day.');
      } finally {
        setClosingLoading(false);
      }
    }
  }

  async function commit() {
    setTaskSyncing(true);
    setTaskSyncError('');
    try {
      const syncedTasks = await applyCoachTodoistActions(prepared.taskActions || []);
      setTasks(syncedTasks || []);
      setTodoistLiveAvailable(true);
      const commitments = commitmentRecords(syncedTasks || []);
      await persist(answers, true, closing, commitments);
      const questions = [MIND_DUMP.question, ...coachingCards.map((card) => card.question)];
      void recordCoachMemory({
        uid,
        date: currentDate,
        questions,
        answers,
        summary: closing,
        commitments,
        evidence,
      }).catch(() => {});
    } catch (error) {
      setTaskSyncError(error.message || 'Could not sync commitments to Todoist.');
    } finally {
      setTaskSyncing(false);
    }
  }

  function saveDictatedAnswer(index, value) {
    const nextAnswers = { ...answers, [index]: value };
    setAnswers(nextAnswers);
    void persist(nextAnswers);
  }

  if (loading) {
    return <div className="experience-loading"><span /><p>Opening your session…</p></div>;
  }

  return (
    <div className="session-page page-frame">
      <header className="compact-route-title"><h1>Session</h1></header>

      <DateStrip
        selectedDate={selectedDate}
        onSelect={setSelectedDate}
        pastDays={14}
        futureDays={14}
        markedDates={new Set(history.filter(isFinishedSession).map((item) => item.date))}
        ariaLabel="Coaching session dates"
      />

      {isPast ? (
        <section className="session-report">
          <div className="section-label"><span>Session report</span><time>{format(parseISO(selectedDate), 'MMMM d, yyyy')}</time></div>
          {report ? (
            <>
              <h2>{isFinishedSession(report) ? 'A day examined.' : 'An unfinished conversation.'}</h2>
              <div className="report-reflections">
                {(report.questions || []).map((question, index) => report.answers?.[index] && (
                  <article key={`${question}-${index}`}>
                    <span>0{index + 1}</span>
                    <div><h3>{question}</h3><p>{report.answers[index]}</p></div>
                  </article>
                ))}
              </div>
              {(report.summary || report.closing) && (
                <div className="closing-observation report-summary">
                  <span>Session summary</span>
                  <p>{report.summary || report.closing}</p>
                </div>
              )}
              {!!report.commitments?.length && (
                <div className="commitment-list report-commitments history-commitments">
                  {report.commitments.map((item) => {
                    const status = commitmentStatus(item, pastTaskEvidence, selectedDate);
                    const ItemIcon = status.state === 'done' ? IconCheck : status.state === 'unknown' ? IconClock : IconX;
                    return (
                      <div className={`is-${status.state}`} key={typeof item === 'string' ? item : item.id || item.content}>
                        <ItemIcon size={16} />
                        <span>{commitmentContent(item)}</span>
                        <small>{status.label}</small>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          ) : (
            <div className="quiet-empty"><IconClock size={24} /><p>No session was recorded on this day.</p></div>
          )}
        </section>
      ) : !isToday ? (
        <section className="future-planner">
          <p className="eyebrow">Future planner</p>
          <h2>{format(parseISO(selectedDate), 'EEEE, MMMM d')}</h2>
          <p>{sortedTasks.length ? 'Your coach can already see what you have planned.' : 'There is still room to shape this day.'}</p>
          <div>
            {sortedTasks.slice(0, 5).map((task, index) => (
              <article key={task.id}><span>0{index + 1}</span><strong>{task.content}</strong></article>
            ))}
          </div>
        </section>
      ) : !started ? (
        <section className="mission-card">
          <div className="mission-card-top">
            <span className="mission-mark"><IconFlag3 size={20} /></span>
            <p>Today&apos;s prepared session</p>
            <span className="prepared-badge"><i /> Evidence reviewed</span>
          </div>
          <h2>{mission}</h2>
          <div className="mission-reason">
            <span>Coach&apos;s preparation</span>
            <p>{prepared.brief}</p>
          </div>
          <button type="button" className="gold-button" onClick={() => setStarted(true)}>
            {sessionComplete ? 'Review Session' : 'Enter Session'} <IconArrowRight size={19} />
          </button>
        </section>
      ) : sessionComplete ? (
        <section className="session-complete">
          <span><IconCheck size={25} /></span>
          <p className="eyebrow">Today&apos;s saved session</p>
          <h2>Today&apos;s commitments.</h2>
          {(entry.summary || entry.closing) && (
            <div className="closing-observation">
              <span>Session summary</span>
              <p>{entry.summary || entry.closing}</p>
            </div>
          )}
          <div className="commitment-list">
            {sortedTasks.map((task) => {
              const StatusIcon = task.completed ? IconCheck : IconClock;
              return (
                <div className={task.completed ? 'is-done' : 'is-open'} key={task.id}>
                  <StatusIcon size={15} />
                  <span>{task.content}</span>
                  <small>{task.completed ? 'Completed' : 'Open in Todoist'}</small>
                </div>
              );
            })}
            {!sortedTasks.length && !todoistLiveAvailable && (entry.commitments || []).map((item) => (
              <div className="is-open" key={typeof item === 'string' ? item : item.id || item.content}>
                <IconClock size={15} />
                <span>{commitmentContent(item)}</span>
                <small>Saved Todoist snapshot</small>
              </div>
            ))}
            {!sortedTasks.length && (todoistLiveAvailable || !entry.commitments?.length) && (
              <div><IconClock size={15} /><span>No Todoist commitments are scheduled for today.</span></div>
            )}
          </div>
        </section>
      ) : step === 0 ? (
        <section className="coaching-stage mind-dump-stage">
          <div className="session-progress" aria-label={`Step 1 of ${totalSteps}`}>
            {Array.from({ length: totalSteps }, (_, index) => <span key={index} className={index === 0 ? 'is-active' : ''} />)}
          </div>
          <article className="coaching-card mind-dump-card">
            <div className="coaching-card-header"><IconSparkles size={18} /><span>First · Clear the room</span></div>
            <h2>Before we review yesterday, I&apos;d like to clear your mind.</h2>
            <div className="mind-dump-invitation">
              <p>Write anything that&apos;s currently on your mind.</p>
              <span>Ideas. Dreams. Stress. Excitement. Business thoughts. Frustrations. Random observations. Anything.</span>
            </div>
            <label className="reflection-field mind-dump-field">
              <span className="sr-only">{MIND_DUMP.question}</span>
              <VoiceTextarea
                rows={10}
                value={answers[0] || ''}
                onValueChange={(value) => setAnswers({ ...answers, 0: value })}
                onDictationEnd={(value) => saveDictatedAnswer(0, value)}
                onKeyDown={(event) => advanceWithKeyboard(event, continueSession, !answers[0]?.trim())}
                placeholder={MIND_DUMP.placeholder}
                autoFocus
              />
            </label>
            <div className="coaching-actions">
              <button type="button" className="back-button" onClick={() => setStarted(false)} aria-label="Leave session"><IconArrowLeft size={19} /></button>
              <button type="button" className="gold-button" onClick={continueSession} disabled={!answers[0]?.trim()} aria-keyshortcuts="Meta+Enter Control+Enter">
                Continue <span className="keyboard-shortcut" aria-hidden>⌘ ↵</span> <IconArrowRight size={19} />
              </button>
            </div>
          </article>
        </section>
      ) : step <= coachingCards.length ? (
        <section className="coaching-stage">
          <div className="session-progress" aria-label={`Step ${step + 1} of ${totalSteps}`}>
            {Array.from({ length: totalSteps }, (_, index) => <span key={index} className={index <= step ? 'is-active' : ''} />)}
          </div>
          <article className="coaching-card" key={step}>
            {(() => {
              const card = coachingCards[step - 1];
              const Icon = card.icon || CARD_ICONS[(step - 1) % CARD_ICONS.length];
              return (
                <>
                  <div className="coaching-card-header"><Icon size={18} /><span>{card.eyebrow}</span></div>
                  <h2>{card.title}</h2>
                  {(card.metric || card.metricLabel) && (
                    <div className="coaching-metric"><strong>{card.metric}</strong><span>{card.metricLabel}</span></div>
                  )}
                  <div className="coach-observation"><span>Coach observation</span><p>{card.observation}</p></div>
                  <label className="reflection-field">
                    <span>{card.question}</span>
                    <VoiceTextarea
                      rows={6}
                      value={answers[step] || ''}
                      onValueChange={(value) => setAnswers({ ...answers, [step]: value })}
                      onDictationEnd={(value) => saveDictatedAnswer(step, value)}
                      onKeyDown={(event) => advanceWithKeyboard(event, continueSession, !answers[step]?.trim())}
                      placeholder={card.placeholder}
                      autoFocus
                    />
                  </label>
                  <div className="coaching-actions">
                    <button type="button" className="back-button" onClick={() => setStep(step - 1)} aria-label="Previous conversation"><IconArrowLeft size={19} /></button>
                    <button type="button" className="gold-button" onClick={continueSession} disabled={!answers[step]?.trim()} aria-keyshortcuts="Meta+Enter Control+Enter">
                      Continue <span className="keyboard-shortcut" aria-hidden>⌘ ↵</span> <IconArrowRight size={19} />
                    </button>
                  </div>
                </>
              );
            })()}
          </article>
        </section>
      ) : (
        <section className="commit-card">
          <div className="session-progress">
            {Array.from({ length: totalSteps }, (_, index) => <span key={index} className="is-active" />)}
          </div>
          <p className="eyebrow">Closing · Commitment</p>
          <h2>Today&apos;s structure</h2>
          <div className="closing-observation">
            <span>Coach&apos;s closing observation</span>
            <p>{closingLoading ? 'Connecting the session…' : closing}</p>
          </div>
          <div className="commitment-list">
            {sortedTasks.filter((task) => !task.completed).map((task) => (
              <div key={task.id}><IconCheck size={15} /><span>{task.content}</span></div>
            ))}
            {!sortedTasks.some((task) => !task.completed) && (
              <div><IconClock size={15} /><span>No Todoist tasks are currently scheduled for today.</span></div>
            )}
          </div>
          {!!prepared.taskActions?.length && (
            <div className="coach-todoist-plan">
              <span>Coach-proposed Todoist changes</span>
              {prepared.taskActions.map((action, index) => {
                const existingTask = evidence.yesterdayTasks?.find((task) => String(task.id) === String(action.taskId));
                const area = SHELF_AREAS.find((item) => item.code === action.shelfArea);
                return (
                  <div key={`${action.action}-${action.taskId || action.content}-${index}`}>
                    <small>{action.action === 'create' ? 'Create' : 'Reschedule'} · {area?.label || 'Finance'}</small>
                    <strong>{action.content || existingTask?.content || 'Todoist task'}</strong>
                    <p>{action.dueDate}{action.dueTime ? ` at ${action.dueTime}` : ''}{action.reason ? ` · ${action.reason}` : ''}</p>
                  </div>
                );
              })}
            </div>
          )}
          {taskSyncError && <p className="todoist-sync-error">{taskSyncError}</p>}
          <div className="coaching-actions">
            <button type="button" className="back-button" onClick={() => setStep(coachingCards.length)} aria-label="Previous conversation"><IconArrowLeft size={19} /></button>
            <button
              type="button"
              className="gold-button"
              onClick={commit}
              onKeyDown={(event) => advanceWithKeyboard(event, commit, closingLoading || taskSyncing)}
              disabled={closingLoading || taskSyncing}
              aria-keyshortcuts="Meta+Enter Control+Enter"
              autoFocus
            >
              {taskSyncing ? 'Syncing Todoist…' : prepared.taskActions?.length ? 'Sync & Commit' : 'I Commit'}
              <span className="keyboard-shortcut" aria-hidden>⌘ ↵</span> <IconCheck size={19} />
            </button>
          </div>
        </section>
      )}

      {saveState && <div className={`save-whisper ${saveState}`}>{saveState === 'error' ? 'Could not save' : saveState === 'saving' ? 'Saving…' : 'Session saved'}</div>}
    </div>
  );
}
