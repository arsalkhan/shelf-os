import { useEffect, useRef, useState } from 'react';
import { useApp } from '../context/AppContext';
import { getJournalEntry, saveTodayJournalEntry, getRecentJournalEntries, todayKey } from '../lib/data';
import { askCoach } from '../lib/coach';
import { format, parseISO } from 'date-fns';

const FALLBACK_QUESTIONS = [
  'What mattered most today?',
  'Where did your time actually go, versus where you wanted it to go?',
  'What do you want tomorrow to look like?',
];

export default function Journal() {
  const { uid } = useApp();
  const [today, setToday] = useState({ date: todayKey(), questions: FALLBACK_QUESTIONS });
  const [answers, setAnswers] = useState({});
  const [history, setHistory] = useState([]);
  const [loadingQuestions, setLoadingQuestions] = useState(false);
  const [saved, setSaved] = useState(false);
  const writingRef = useRef(false);

  useEffect(() => {
    if (!uid) return;
    (async () => {
      const [entry, recent] = await Promise.all([
        getJournalEntry(uid, todayKey()),
        getRecentJournalEntries(uid, 14),
      ]);
      const past = recent.filter((r) => r.date !== todayKey());
      setHistory(past);

      if (entry) {
        setToday(entry);
        setAnswers(entry.answers || {});
      } else {
        setLoadingQuestions(true);
        try {
          const recap = past
            .slice(0, 5)
            .map((p) => `${p.date}: ${Object.values(p.answers || {}).join(' / ')}`)
            .join('\n');
          const text = await askCoach(
            'You write exactly 3 short, specific daily journal questions (one per line, no numbering, ' +
            'no preamble) for the user based on their recent entries below. Make at least one question ' +
            'reference something concrete from their recent history if possible.',
            [{ role: 'user', text: recap || 'No prior entries yet — ask 3 good opening questions.' }]
          );
          const lines = text.split('\n').map((l) => l.replace(/^[-*\d.]+\s*/, '').trim()).filter(Boolean);
          if (lines.length >= 3 && !writingRef.current) {
            setToday({ date: todayKey(), questions: lines.slice(0, 3) });
          }
        } catch { /* fall back to static questions */ }
        setLoadingQuestions(false);
      }
    })();
  }, [uid]);

  async function save() {
    await saveTodayJournalEntry(uid, { questions: today.questions, answers });
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  }

  return (
    <div className="max-w-2xl mx-auto px-4 py-8 space-y-10">
      <header>
        <h1 className="font-display text-3xl">Journal</h1>
        <p className="text-sm mt-1" style={{ color: 'var(--paper-dim)' }}>
          {loadingQuestions ? 'Preparing today\'s questions...' : "Today's entry"}
        </p>
      </header>

      <section className="space-y-5">
        {today.questions.map((q, i) => (
          <div key={i}>
            <label className="text-sm block mb-2">{q}</label>
            <textarea
              value={answers[i] || ''}
              onChange={(e) => {
                writingRef.current = true;
                setAnswers((a) => ({ ...a, [i]: e.target.value }));
              }}
              rows={3}
              className="focus-ring w-full text-sm rounded-md px-3 py-2"
              style={{ background: 'var(--ink-raised)', border: '1px solid var(--ink-line)' }}
            />
          </div>
        ))}
        <button
          onClick={save}
          className="focus-ring text-sm px-4 py-2 rounded-md font-display"
          style={{ background: 'var(--shelf-s)', color: 'white' }}
        >
          {saved ? 'Saved ✓' : 'Save entry'}
        </button>
      </section>

      <section>
        <h2 className="font-display text-sm uppercase tracking-wide mb-3" style={{ color: 'var(--paper-dim)' }}>
          Previous entries
        </h2>
        {history.length === 0 ? (
          <p className="text-sm" style={{ color: 'var(--paper-dim)' }}>No previous entries yet.</p>
        ) : (
          <div className="space-y-4">
            {history.map((h) => (
              <div key={h.date} className="rounded-md px-4 py-3" style={{ background: 'var(--ink-raised)' }}>
                <div className="font-mono text-xs mb-2" style={{ color: 'var(--paper-dim)' }}>
                  {format(parseISO(h.date), 'EEE, MMM d')}
                </div>
                {(h.questions || []).map((q, i) => (
                  h.answers?.[i] ? (
                    <div key={i} className="mb-2 last:mb-0">
                      <div className="text-xs mb-0.5" style={{ color: 'var(--paper-dim)' }}>{q}</div>
                      <div className="text-sm">{h.answers[i]}</div>
                    </div>
                  ) : null
                ))}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
