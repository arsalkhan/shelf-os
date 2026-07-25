import { useEffect, useRef, useState } from 'react';
import { IconArrowUp, IconSparkles } from '@tabler/icons-react';
import MarkdownMessage from '../components/MarkdownMessage';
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
      try { todayTasks = await getTasks('today'); } catch { /* noop */ }

      let shelfMinutesToday = {};
      try {
        if (settings.togglWorkspaceId) {
          const entries = await getTodayEntries();
          const totals = Object.fromEntries(SHELF_AREAS.map((area) => [area.label, 0]));
          for (const entry of entries || []) {
            const area = Object.entries(settings.togglProjectIds || {}).find(
              ([, projectId]) => projectId && String(projectId) === String(entry.project_id)
            )?.[0];
            const shelfLabel = SHELF_AREAS.find((item) => item.code === area)?.label;
            if (!shelfLabel) continue;
            const durationSeconds = entry.duration > 0
              ? entry.duration
              : (Date.now() - new Date(entry.start).getTime()) / 1000;
            totals[shelfLabel] += durationSeconds / 60;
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
  }, [uid, settings.togglProjectIds, settings.togglWorkspaceId]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, sending]);

  function resizeComposer(event) {
    const textarea = event.currentTarget;
    textarea.style.height = 'auto';
    textarea.style.height = `${Math.min(textarea.scrollHeight, 132)}px`;
  }

  async function send() {
    if (!input.trim() || sending) return;
    const next = [...messages, { role: 'user', text: input.trim() }];
    setMessages(next);
    setInput('');
    setSending(true);
    try {
      const reply = await askCoach(systemPrompt, next);
      setMessages((current) => [...current, { role: 'assistant', text: reply }]);
    } catch (error) {
      const quotaReached = error.code === 'RESOURCE_EXHAUSTED'
        || error.message?.toLowerCase().includes('quota');
      setMessages((current) => [
        ...current,
        {
          role: 'assistant',
          text: quotaReached
            ? '**Gemini free quota reached.** Try again after the quota resets.'
            : `**Coach request failed.** ${error.message || 'Please try again.'}`,
        },
      ]);
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="coach-page">
      <header className="coach-header">
        <p className="coach-kicker"><IconSparkles size={14} /> Personal context</p>
        <h1>Coach</h1>
        <p>Knows your persona, today's tasks, and time so far.</p>
      </header>

      <div ref={scrollRef} className="coach-thread">
        {!ready && <p className="coach-status">Loading context…</p>}
        {messages.map((message, index) => (
          <div
            key={index}
            className={`coach-message ${message.role === 'user' ? 'is-user' : 'is-coach'}`}
          >
            {message.role === 'assistant' ? (
              <div className="coach-markdown">
                <MarkdownMessage>{message.text}</MarkdownMessage>
              </div>
            ) : (
              <p>{message.text}</p>
            )}
          </div>
        ))}
        {sending && (
          <div className="coach-thinking" aria-label="Coach is thinking">
            <span /><span /><span />
          </div>
        )}
      </div>

      <form
        onSubmit={(event) => { event.preventDefault(); send(); }}
        className="coach-composer"
      >
        <div className="coach-composer-inner">
          <textarea
            value={input}
            onChange={(event) => { setInput(event.target.value); resizeComposer(event); }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                send();
              }
            }}
            placeholder="Message your coach…"
            rows={1}
            aria-label="Message your coach"
          />
          <button type="submit" disabled={sending || !input.trim()} aria-label="Send message">
            <IconArrowUp size={21} stroke={2.2} />
          </button>
        </div>
        <p>Enter to send · Shift + Enter for a new line</p>
      </form>
    </div>
  );
}
