import { useEffect, useRef, useState } from 'react';
import { useApp } from '../context/AppContext';
import { getPersona, getJournalEntry, todayKey } from '../lib/data';
import { getTasks } from '../lib/todoist';
import { getTodayEntries } from '../lib/toggl';
import { askCoach, buildSystemPrompt } from '../lib/coach';
import { SHELF_AREAS } from '../lib/settings';

export default function Coach() {
  const { uid, settings } = useApp();
  const [systemPrompt, setSystemPrompt] = useState('');
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [ready, setReady] = useState(false);
  const scrollRef = useRef(null);

  useEffect(() => {
    if (!uid) return;
    (async () => {
      const [persona, journalEntry] = await Promise.all([
        getPersona(uid),
        getJournalEntry(uid, todayKey()),
      ]);
      let todayTasks = [];
      try { todayTasks = await getTasks('today | overdue'); } catch { /* noop */ }

      let shelfMinutesToday = {};
      try {
        if (settings.togglWorkspaceId) {
          const entries = await getTodayEntries();
          const totals = Object.fromEntries(SHELF_AREAS.map((a) => [a.label, 0]));
          for (const e of entries || []) {
            const area = Object.entries(settings.togglProjectIds || {}).find(
              ([, pid]) => pid && String(pid) === String(e.project_id)
            )?.[0];
            const shelfLabel = SHELF_AREAS.find((a) => a.code === area)?.label;
            if (!shelfLabel) continue;
            const durSec = e.duration > 0 ? e.duration : (Date.now() - new Date(e.start).getTime()) / 1000;
            totals[shelfLabel] += durSec / 60;
          }
          shelfMinutesToday = totals;
        }
      } catch { /* noop */ }

      const lastJournalEntry = journalEntry
        ? Object.values(journalEntry.answers || {}).join('\n')
        : '';

      setSystemPrompt(buildSystemPrompt({ persona, todayTasks, shelfMinutesToday, lastJournalEntry }));
      setMessages([{ role: 'assistant', text: "I've got today's picture. What's on your mind?" }]);
      setReady(true);
    })();
  }, [uid, settings.togglWorkspaceId]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages]);

  async function send() {
    if (!input.trim() || sending) return;
    const next = [...messages, { role: 'user', text: input.trim() }];
    setMessages(next);
    setInput('');
    setSending(true);
    try {
      const reply = await askCoach(systemPrompt, next);
      setMessages((m) => [...m, { role: 'assistant', text: reply }]);
    } catch {
      setMessages((m) => [...m, { role: 'assistant', text: 'Coach is offline — check the Gemini key in Netlify env vars.' }]);
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="max-w-2xl mx-auto px-4 py-8 flex flex-col h-[calc(100vh-4.5rem)]">
      <header className="mb-4">
        <h1 className="font-display text-3xl">Coach</h1>
        <p className="text-sm mt-1" style={{ color: 'var(--paper-dim)' }}>
          Knows your persona, today's tasks, and time so far.
        </p>
      </header>

      <div ref={scrollRef} className="flex-1 overflow-y-auto space-y-3 pb-4">
        {!ready && <p className="text-sm" style={{ color: 'var(--paper-dim)' }}>Loading context...</p>}
        {messages.map((m, i) => (
          <div
            key={i}
            className="max-w-[85%] rounded-lg px-4 py-2.5 text-sm"
            style={{
              marginLeft: m.role === 'user' ? 'auto' : 0,
              background: m.role === 'user' ? 'var(--shelf-s)' : 'var(--ink-raised)',
              color: m.role === 'user' ? 'white' : 'var(--paper)',
            }}
          >
            {m.text}
          </div>
        ))}
        {sending && <p className="text-sm" style={{ color: 'var(--paper-dim)' }}>Coach is thinking...</p>}
      </div>

      <form
        onSubmit={(e) => { e.preventDefault(); send(); }}
        className="flex gap-2 pt-2 border-t"
        style={{ borderColor: 'var(--ink-line)' }}
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Talk to your coach..."
          className="focus-ring flex-1 text-sm rounded-md px-3 py-2.5"
          style={{ background: 'var(--ink-raised)', border: '1px solid var(--ink-line)' }}
        />
        <button
          type="submit"
          disabled={sending}
          className="focus-ring text-sm px-4 py-2.5 rounded-md font-display"
          style={{ background: 'var(--shelf-s)', color: 'white' }}
        >
          Send
        </button>
      </form>
    </div>
  );
}
