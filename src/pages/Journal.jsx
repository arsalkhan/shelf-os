import { useEffect, useMemo, useRef, useState } from 'react';
import { IconCheck, IconLock, IconPencil } from '@tabler/icons-react';
import { format, parseISO } from 'date-fns';
import { useApp } from '../context/AppContext';
import DateStrip from '../components/DateStrip';
import { getJournalEntry, saveTodayJournalEntry, getRecentJournalEntries, todayKey } from '../lib/data';

const FALLBACK_QUESTIONS = [
  'What mattered most today?',
  'Where did your time actually go, versus where you wanted it to go?',
  'What do you want tomorrow to look like?',
];

function greeting() {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

export default function Journal() {
  const { uid } = useApp();
  const [today, setToday] = useState({ date: todayKey(), questions: FALLBACK_QUESTIONS });
  const [answers, setAnswers] = useState({});
  const [history, setHistory] = useState([]);
  const [selectedDate, setSelectedDate] = useState(todayKey());
  const [loading, setLoading] = useState(true);
  const [saveState, setSaveState] = useState('');
  const saveTimerRef = useRef(null);
  const answersRef = useRef(answers);
  const editVersionRef = useRef(0);

  const currentDateKey = todayKey();
  const entriesByDate = useMemo(
    () => Object.fromEntries(history.map((entry) => [entry.date, entry])),
    [history]
  );
  const isTodaySelected = selectedDate === currentDateKey;
  const selectedEntry = isTodaySelected ? today : entriesByDate[selectedDate];

  useEffect(() => {
    answersRef.current = answers;
  }, [answers]);

  useEffect(() => {
    if (!uid) return;
    let active = true;
    (async () => {
      try {
        const [entry, recent] = await Promise.all([
          getJournalEntry(uid, currentDateKey),
          getRecentJournalEntries(uid, 30),
        ]);
        if (!active) return;
        setHistory(recent.filter((item) => item.date !== currentDateKey));
        if (entry) {
          setToday(entry);
          setAnswers(entry.answers || {});
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
      window.clearTimeout(saveTimerRef.current);
    };
  }, [uid, currentDateKey]);

  async function persistAnswers(nextAnswers = answersRef.current) {
    window.clearTimeout(saveTimerRef.current);
    const savingVersion = editVersionRef.current;
    setSaveState('saving');
    try {
      await saveTodayJournalEntry(uid, { questions: today.questions, answers: nextAnswers });
      setToday((entry) => ({ ...entry, answers: nextAnswers }));
      if (editVersionRef.current === savingVersion) setSaveState('saved');
    } catch {
      setSaveState('error');
    }
  }

  function updateAnswer(index, value) {
    editVersionRef.current += 1;
    setSaveState('saving');
    const next = { ...answersRef.current, [index]: value };
    answersRef.current = next;
    setAnswers(next);
    window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => persistAnswers(next), 700);
  }

  return (
    <div className="journal-page">
      <DateStrip
        selectedDate={selectedDate}
        onSelect={setSelectedDate}
        title={<>{greeting()}, <em>Arsal.</em></>}
        disableFuture
        markedDates={new Set([
          ...Object.keys(entriesByDate),
          ...(today.answers ? [currentDateKey] : []),
        ])}
        ariaLabel="Journal dates"
      />

      <section className="journal-entry">
        <header className="journal-entry-header">
          <div>
            <p>{isTodaySelected ? 'Present day' : 'Journal archive'}</p>
            <h2>{format(parseISO(selectedDate), 'EEEE, MMMM d')}</h2>
          </div>
          <span className={isTodaySelected ? 'is-editable' : 'is-readonly'}>
            {isTodaySelected ? <IconPencil size={14} /> : <IconLock size={14} />}
            {isTodaySelected ? 'Editable' : 'Read only'}
          </span>
        </header>

        {loading ? (
          <div className="journal-loading">
            <span /><span /><span />
          </div>
        ) : isTodaySelected ? (
          <>
            <div className="journal-prompts">
              {today.questions.map((question, index) => (
                <label key={question}>
                  <span><b>0{index + 1}</b>{question}</span>
                  <textarea
                    value={answers[index] || ''}
                    onChange={(event) => updateAnswer(index, event.target.value)}
                    onBlur={() => {
                      if (saveState === 'saving') persistAnswers();
                    }}
                    rows={3}
                    placeholder="Write without editing yourself…"
                  />
                </label>
              ))}
            </div>
            <div className={`journal-autosave ${saveState}`} role="status" aria-live="polite">
              {saveState === 'saving' && <><span /> Saving automatically…</>}
              {saveState === 'saved' && <><IconCheck size={16} /> Saved automatically</>}
              {saveState === 'error' && <>Could not save. Keep this page open and retry.</>}
              {!saveState && <>Changes save automatically</>}
            </div>
          </>
        ) : !selectedEntry ? (
          <div className="journal-empty">
            <span>{format(parseISO(selectedDate), 'dd')}</span>
            <p>No entry was written on this day.</p>
          </div>
        ) : (
          <div className="journal-readonly">
            {(selectedEntry.questions || []).map((question, index) => (
              selectedEntry.answers?.[index] ? (
                <article key={question}>
                  <span>0{index + 1}</span>
                  <div>
                    <h3>{question}</h3>
                    <p>{selectedEntry.answers[index]}</p>
                  </div>
                </article>
              ) : null
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
