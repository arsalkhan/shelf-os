import { useEffect, useMemo, useRef, useState } from 'react';
import {
  IconArrowLeft,
  IconArrowRight,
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
import { getTasks } from '../lib/todoist';
import { getRangeEntries } from '../lib/toggl';
import { askCoach, buildSystemPrompt } from '../lib/coach';

const briefCache = new Map();
const briefRequests = new Map();

function prepareBrief(date, systemPrompt) {
  if (briefCache.has(date)) return Promise.resolve(briefCache.get(date));
  if (briefRequests.has(date)) return briefRequests.get(date);
  const request = askCoach(systemPrompt, [{
    role: 'user',
    text: `Prepare today's private coaching brief. In 2 concise sentences, explain why the highest-priority task matters and name one pattern from the supplied context that deserves attention. No heading, bullets, markdown, or generic encouragement.`,
  }]).then((brief) => {
    const cleanBrief = brief.replaceAll('**', '').trim();
    briefCache.set(date, cleanBrief);
    return cleanBrief;
  }).finally(() => briefRequests.delete(date));
  briefRequests.set(date, request);
  return request;
}

function greeting() {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good Morning';
  if (hour < 18) return 'Good Afternoon';
  return 'Good Evening';
}

function minutes(entries = []) {
  return Math.round(entries.reduce((total, entry) => {
    const duration = entry.duration > 0
      ? entry.duration
      : Math.max(0, (Date.now() - new Date(entry.start).getTime()) / 1000);
    return total + duration / 60;
  }, 0));
}

function formatDuration(totalMinutes) {
  if (!totalMinutes) return '0m';
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return hours ? `${hours}h ${mins}m` : `${mins}m`;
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
  const [yesterdayTasks, setYesterdayTasks] = useState([]);
  const [yesterdayMinutes, setYesterdayMinutes] = useState(0);
  const [goal, setGoal] = useState(null);
  const [persona, setPersona] = useState({});
  const [coachBrief, setCoachBrief] = useState('');
  const [loading, setLoading] = useState(true);
  const [started, setStarted] = useState(false);
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState({});
  const [saveState, setSaveState] = useState('');
  const preparedForRef = useRef('');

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
      let dateTasks = [];
      try { dateTasks = await getTasks(selectedDate === currentDate ? 'today' : selectedDate); } catch { /* surfaced as empty */ }
      if (!active) return;
      setEntry(storedEntry);
      setAnswers(storedEntry?.answers || {});
      setHistory(recent);
      setPersona(persona);
      setGoal(extractGoal(persona));
      setTasks(dateTasks || []);
      setStarted(false);
      setStep(0);
      setLoading(false);
    })();
    return () => { active = false; };
  }, [uid, selectedDate, currentDate]);

  useEffect(() => {
    if (!uid) return;
    (async () => {
      try {
        const [previousTasks, entries] = await Promise.all([
          getTasks(yesterday),
          settings.togglWorkspaceId ? getRangeEntries(yesterday, yesterday) : Promise.resolve([]),
        ]);
        setYesterdayTasks(previousTasks || []);
        setYesterdayMinutes(minutes(entries));
      } catch { /* session remains useful with partial context */ }
    })();
  }, [uid, yesterday, settings.togglWorkspaceId]);

  useEffect(() => {
    if (!uid || selectedDate !== currentDate || loading || preparedForRef.current === currentDate) return;
    preparedForRef.current = currentDate;
    const previousEntry = history.find((item) => item.date < currentDate);
    const latestReflection = previousEntry
      ? Object.values(previousEntry.answers || {}).join('\n')
      : '';
    const systemPrompt = buildSystemPrompt({
      persona,
      todayTasks: tasks,
      shelfMinutesToday: { 'Yesterday tracked': yesterdayMinutes },
      lastJournalEntry: latestReflection,
    });
    prepareBrief(currentDate, systemPrompt)
      .then(setCoachBrief)
      .catch(() => { /* deterministic brief remains available */ });
  }, [currentDate, history, loading, persona, selectedDate, tasks, uid, yesterdayMinutes]);

  const sortedTasks = useMemo(
    () => [...tasks].sort((a, b) => (b.priority || 1) - (a.priority || 1)),
    [tasks]
  );
  const mission = sortedTasks.find((task) => !task.completed)?.content || 'Protect your most important work';
  const completedYesterday = yesterdayTasks.filter((task) => task.completed).length;
  const isToday = selectedDate === currentDate;
  const isPast = selectedDate < currentDate;
  const report = isToday ? entry : history.find((item) => item.date === selectedDate) || entry;

  const cards = [
    {
      eyebrow: 'Pattern 01 · Momentum',
      icon: IconTargetArrow,
      title: goal?.title || 'Your primary direction',
      metric: yesterdayMinutes ? formatDuration(yesterdayMinutes) : `${sortedTasks.length} priorities`,
      metricLabel: yesterdayMinutes ? 'tracked yesterday' : 'prepared for today',
      observation: yesterdayMinutes
        ? `You invested ${formatDuration(yesterdayMinutes)} yesterday. Consistency is visible; the next gain comes from choosing one measurable outcome.`
        : 'Your schedule is prepared, but the coach needs a clearer signal about what progress should look like.',
      question: 'What would meaningful progress look like by the end of today?',
      placeholder: 'Describe the result, not the effort…',
    },
    {
      eyebrow: 'Pattern 02 · Yesterday',
      icon: IconClock,
      title: format(parseISO(yesterday), 'EEEE'),
      metric: `${completedYesterday}/${yesterdayTasks.length || 0}`,
      metricLabel: 'planned tasks completed',
      observation: yesterdayTasks.length
        ? `${yesterdayTasks.length - completedYesterday} planned commitments remained open. The point is not judgment—it is to understand the constraint.`
        : 'There was no clear task signal yesterday. Ambiguity can be as costly as avoidance.',
      question: 'What actually determined how yesterday went?',
      placeholder: 'Be specific about the decision, distraction, or constraint…',
    },
    {
      eyebrow: 'Reflection 03 · Clear the room',
      icon: IconSparkles,
      title: 'Mind dump',
      metric: 'Anything',
      metricLabel: 'is welcome here',
      observation: 'Ideas, stress, dreams, unfinished thoughts, business opportunities—put down whatever is occupying attention.',
      question: 'What is on your mind right now?',
      placeholder: 'Write without editing yourself…',
    },
  ];

  async function persist(nextAnswers, complete = false) {
    setSaveState('saving');
    try {
      const payload = {
        questions: cards.map((card) => card.question),
        answers: nextAnswers,
        complete,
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
    const nextAnswers = { ...answers };
    await persist(nextAnswers);
    setStep((current) => Math.min(current + 1, cards.length));
  }

  async function commit() {
    await persist(answers, true);
  }

  if (loading) {
    return <div className="experience-loading"><span /><p>Preparing your session…</p></div>;
  }

  return (
    <div className="session-page page-frame">
      <header className="page-welcome">
        <p className="eyebrow">Private coaching office</p>
        <h1>{greeting()},<br /><em>Arsal.</em></h1>
        <p>Today&apos;s coaching session is ready.</p>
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
                  <article key={question}>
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
            <p>Today&apos;s mission</p>
            <span className="prepared-badge"><i /> Prepared</span>
          </div>
          <h2>{mission}</h2>
          <div className="mission-reason">
            <span>Why this matters</span>
            <p>
              {coachBrief || goal?.content || `This is the highest-leverage commitment on today’s list. Your coach placed it first so the day begins with intention.`}
            </p>
          </div>
          <button type="button" className="gold-button" onClick={() => setStarted(true)}>
            {entry?.complete ? 'Review Session' : 'Begin Session'} <IconArrowRight size={19} />
          </button>
        </section>
      ) : entry?.complete ? (
        <section className="session-complete">
          <span><IconCheck size={25} /></span>
          <p className="eyebrow">Session complete</p>
          <h2>You know what today asks of you.</h2>
          <p>The commitments are set. Leave this room and begin with the first one.</p>
          <div className="commitment-list">
            {(entry.commitments || []).map((item) => <div key={item}><IconCheck size={15} /><span>{item}</span></div>)}
          </div>
          <button type="button" className="quiet-button" onClick={() => { setStep(0); setEntry({ ...entry, complete: false }); }}>
            Review reflections
          </button>
        </section>
      ) : step < cards.length ? (
        <section className="coaching-stage">
          <div className="session-progress" aria-label={`Step ${step + 1} of ${cards.length + 1}`}>
            {[0, 1, 2, 3].map((item) => <span key={item} className={item <= step ? 'is-active' : ''} />)}
          </div>
          <article className="coaching-card" key={step}>
            {(() => {
              const card = cards[step];
              const Icon = card.icon;
              return (
                <>
                  <div className="coaching-card-header"><Icon size={18} /><span>{card.eyebrow}</span></div>
                  <h2>{card.title}</h2>
                  <div className="coaching-metric"><strong>{card.metric}</strong><span>{card.metricLabel}</span></div>
                  <div className="coach-observation"><span>Coach observation</span><p>{card.observation}</p></div>
                  <label className="reflection-field">
                    <span>{card.question}</span>
                    <textarea
                      rows={5}
                      value={answers[step] || ''}
                      onChange={(event) => setAnswers({ ...answers, [step]: event.target.value })}
                      placeholder={card.placeholder}
                      autoFocus
                    />
                  </label>
                  <div className="coaching-actions">
                    <button type="button" className="back-button" onClick={() => step ? setStep(step - 1) : setStarted(false)} aria-label="Go back">
                      <IconArrowLeft size={19} />
                    </button>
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
          <div className="session-progress">{[0, 1, 2, 3].map((item) => <span key={item} className="is-active" />)}</div>
          <p className="eyebrow">Final step</p>
          <h2>Today&apos;s commitment</h2>
          <p className="commit-intro">The session becomes real when the day has edges.</p>
          <div className="commitment-list">
            {sortedTasks.filter((task) => !task.completed).slice(0, 4).map((task) => (
              <div key={task.id}><IconCheck size={15} /><span>{task.content}</span></div>
            ))}
            {!sortedTasks.some((task) => !task.completed) && (
              <div><IconCheck size={15} /><span>{mission}</span></div>
            )}
          </div>
          <button type="button" className="gold-button" onClick={commit}>
            I Commit <IconCheck size={19} />
          </button>
        </section>
      )}

      {saveState && <div className={`save-whisper ${saveState}`}>{saveState === 'error' ? 'Could not save' : saveState === 'saving' ? 'Saving…' : 'Session saved'}</div>}
    </div>
  );
}
