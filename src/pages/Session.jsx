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
} from '@tabler/icons-react';
import { format, parseISO, subDays } from 'date-fns';
import DateStrip from '../components/DateStrip';
import { useApp } from '../context/AppContext';
import {
  getJournalEntry,
  getPersona,
  getRecentJournalEntries,
  saveTodayJournalEntry,
  todayKey,
} from '../lib/data';
import { getCompletedByDueDate, getTasks } from '../lib/todoist';
import { getRangeEntries } from '../lib/toggl';
import { getEventsForDate, hasAccess } from '../lib/calendar';
import { askCoach } from '../lib/coach';
import { getTaskShelfArea } from '../lib/shelf';
import { SHELF_AREAS } from '../lib/settings';

const SESSION_VERSION = 3;
const preparedCache = new Map();
const preparedRequests = new Map();
const closingRequests = new Map();
const CARD_ICONS = [IconClock, IconTargetArrow, IconBrain];

const MIND_DUMP = {
  question: 'What is currently on your mind?',
  placeholder: 'Write anything. This stays with your coach until the end of the session…',
};

function greeting() {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good Morning';
  if (hour < 18) return 'Good Afternoon';
  return 'Good Evening';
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

function compactPersona(persona) {
  return (persona?.board?.columns || []).slice(0, 12).map((column) => ({
    section: column.title,
    memories: (column.cards || []).slice(0, 6).map((card) => ({
      title: card.title,
      context: card.content,
    })),
  }));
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
  };
}

function prepareSession(date, evidence, fallback) {
  if (preparedCache.has(date)) return Promise.resolve(preparedCache.get(date));
  if (preparedRequests.has(date)) return preparedRequests.get(date);
  const systemPrompt = `You are an experienced executive life coach preparing a private daily session.
You are calm, objective, concise, and evidence-based. You never cheerlead.
Use ONLY the supplied evidence. Never invent a count, duration, recurrence, causal claim, health fact, or percentage.
Create exactly three coaching conversations. Each must focus on one concrete discrepancy, allocation, pattern, or goal-alignment question.
Each observation must cite specific supplied evidence. Questions must require reflection, not yes/no answers.
Return strict JSON only:
{"brief":"2 concise sentences","cards":[{"eyebrow":"short evidence label","title":"2-5 words","metric":"short real value","metricLabel":"what the value means","observation":"2 concise evidence-based sentences","question":"one direct question"}]}

EVIDENCE:
${JSON.stringify(evidence)}`;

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
  const prompt = `You are closing a structured executive coaching session.
Refer naturally to the user's mind dump now, for the first time. Connect one concrete concern or idea from it to one evidence-based reflection from the session.
Do not analyze every item. Do not praise, motivate, or introduce new claims. Write 2 calm sentences, plain text only.

MIND DUMP:
${mindDump}

SESSION EVIDENCE:
${JSON.stringify(evidence)}

USER REFLECTIONS:
${JSON.stringify(reflections)}`;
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
  const [selectedDate, setSelectedDate] = useState(currentDate);
  const [entry, setEntry] = useState(null);
  const [history, setHistory] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [prepared, setPrepared] = useState({ brief: '', cards: [] });
  const [evidence, setEvidence] = useState({});
  const [loading, setLoading] = useState(true);
  const [started, setStarted] = useState(false);
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState({});
  const [closing, setClosing] = useState('');
  const [closingLoading, setClosingLoading] = useState(false);
  const [saveState, setSaveState] = useState('');

  useEffect(() => {
    if (!uid) return;
    let active = true;
    (async () => {
      setLoading(true);
      const [storedEntry, recent, persona] = await Promise.all([
        getJournalEntry(uid, selectedDate),
        getRecentJournalEntries(uid, 40),
        getPersona(uid),
      ]);
      const dateTasks = await getTasks(selectedDate === currentDate ? 'today' : selectedDate).catch(() => []);
      if (!active) return;

      setEntry(storedEntry);
      setAnswers(storedEntry?.sessionVersion === SESSION_VERSION ? storedEntry.answers || {} : {});
      setHistory(recent);
      setTasks(dateTasks || []);
      setStarted(false);
      setStep(0);
      setClosing(storedEntry?.closing || '');

      if (selectedDate === currentDate) {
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
        const yesterdayTaskData = [...uniqueYesterdayTasks.values()].map((task) => ({
          content: task.content,
          completed: Boolean(task.completed),
          priority: task.priority,
          shelfArea: getTaskShelfArea(task).label,
          scheduledAt: task.due?.datetime || task.due?.date || null,
        }));
        const yesterdayEntryData = (yesterdayEntries || []).map((item) => ({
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
          yesterdayCalendar: yesterdayEvents.map((event) => ({
            title: event.summary || 'Calendar event',
            start: event.start?.dateTime || event.start?.date,
            end: event.end?.dateTime || event.end?.date,
          })),
          previousSessions,
          todayTasks: dateTasks.map((task) => ({
            content: task.content,
            priority: task.priority,
            shelfArea: getTaskShelfArea(task).label,
            scheduledAt: task.due?.datetime || task.due?.date || null,
          })),
        };
        const fallback = fallbackPackage({
          tasks: [...uniqueYesterdayTasks.values()],
          entries: yesterdayEntries || [],
          goal: extractGoal(persona),
        });
        const sessionPackage = await prepareSession(currentDate, preparedEvidence, fallback);
        if (!active) return;
        setEvidence(preparedEvidence);
        setPrepared(sessionPackage);
      }
      setLoading(false);
    })().catch(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [currentDate, selectedDate, settings.googleCalendarId, settings.togglProjectIds, uid, yesterday]);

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
  const sessionComplete = entry?.sessionVersion === SESSION_VERSION && entry.complete;

  async function persist(nextAnswers, complete = false, closingText = closing) {
    setSaveState('saving');
    try {
      const payload = {
        sessionVersion: SESSION_VERSION,
        questions: [MIND_DUMP.question, ...coachingCards.map((card) => card.question)],
        answers: nextAnswers,
        coachBrief: prepared.brief,
        coachCards: coachingCards.map(({ icon: _icon, ...card }) => card),
        complete,
        closing: closingText,
        commitments: sortedTasks.filter((task) => !task.completed).slice(0, 4).map((task) => task.content),
      };
      await saveTodayJournalEntry(uid, payload);
      setEntry((current) => ({ ...current, ...payload, date: currentDate }));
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
    await persist(answers, true);
  }

  if (loading) {
    return <div className="experience-loading"><span /><p>Your coach is reviewing yesterday…</p></div>;
  }

  return (
    <div className="session-page page-frame">
      <header className="page-welcome">
        <p className="eyebrow">Private coaching office</p>
        <h1>{greeting()},<br /><em>Arsal.</em></h1>
        <p>Today&apos;s coaching session is prepared.</p>
      </header>

      <DateStrip
        selectedDate={selectedDate}
        onSelect={setSelectedDate}
        pastDays={14}
        futureDays={14}
        markedDates={new Set(history.filter((item) => item.complete).map((item) => item.date))}
        ariaLabel="Coaching session dates"
      />

      {isPast ? (
        <section className="session-report">
          <div className="section-label"><span>Session report</span><time>{format(parseISO(selectedDate), 'MMMM d, yyyy')}</time></div>
          {report ? (
            <>
              <h2>{report.complete ? 'A day examined.' : 'An unfinished conversation.'}</h2>
              <div className="report-reflections">
                {(report.questions || []).map((question, index) => report.answers?.[index] && (
                  <article key={`${question}-${index}`}>
                    <span>0{index + 1}</span>
                    <div><h3>{question}</h3><p>{report.answers[index]}</p></div>
                  </article>
                ))}
              </div>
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
          <p className="eyebrow">Session complete</p>
          <h2>The day has a defined structure.</h2>
          {entry.closing && <p className="session-closing-copy">{entry.closing}</p>}
          <div className="commitment-list">
            {(entry.commitments || []).map((item) => <div key={item}><IconCheck size={15} /><span>{item}</span></div>)}
          </div>
          <button type="button" className="quiet-button" onClick={() => { setStep(0); setEntry({ ...entry, complete: false }); }}>
            Review reflections
          </button>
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
              <textarea
                rows={10}
                value={answers[0] || ''}
                onChange={(event) => setAnswers({ ...answers, 0: event.target.value })}
                placeholder={MIND_DUMP.placeholder}
                autoFocus
              />
            </label>
            <div className="coaching-actions">
              <button type="button" className="back-button" onClick={() => setStarted(false)} aria-label="Leave session"><IconArrowLeft size={19} /></button>
              <button type="button" className="gold-button" onClick={continueSession} disabled={!answers[0]?.trim()}>
                Continue <IconArrowRight size={19} />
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
                    <textarea
                      rows={6}
                      value={answers[step] || ''}
                      onChange={(event) => setAnswers({ ...answers, [step]: event.target.value })}
                      placeholder={card.placeholder}
                      autoFocus
                    />
                  </label>
                  <div className="coaching-actions">
                    <button type="button" className="back-button" onClick={() => setStep(step - 1)} aria-label="Previous conversation"><IconArrowLeft size={19} /></button>
                    <button type="button" className="gold-button" onClick={continueSession} disabled={!answers[step]?.trim()}>
                      Continue <IconArrowRight size={19} />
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
            {sortedTasks.filter((task) => !task.completed).slice(0, 4).map((task) => (
              <div key={task.id}><IconCheck size={15} /><span>{task.content}</span></div>
            ))}
            {!sortedTasks.some((task) => !task.completed) && (
              <div><IconCheck size={15} /><span>{mission}</span></div>
            )}
          </div>
          <div className="coaching-actions">
            <button type="button" className="back-button" onClick={() => setStep(coachingCards.length)} aria-label="Previous conversation"><IconArrowLeft size={19} /></button>
            <button type="button" className="gold-button" onClick={commit} disabled={closingLoading}>
              I Commit <IconCheck size={19} />
            </button>
          </div>
        </section>
      )}

      {saveState && <div className={`save-whisper ${saveState}`}>{saveState === 'error' ? 'Could not save' : saveState === 'saving' ? 'Saving…' : 'Session saved'}</div>}
    </div>
  );
}
