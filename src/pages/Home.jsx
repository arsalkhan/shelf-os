import { useEffect, useState } from 'react';
import { useApp } from '../context/AppContext';
import { SHELF_AREAS } from '../lib/settings';
import { getTasks, completeTask } from '../lib/todoist';
import { getTodayEntries } from '../lib/toggl';
import { getTodayEvents, hasAccess } from '../lib/calendar';
import { getHistory, saveDailySummary, todayKey } from '../lib/data';
import { format, parseISO } from 'date-fns';

function minutesByArea(entries, projectIds) {
  const totals = Object.fromEntries(SHELF_AREAS.map((a) => [a.code, 0]));
  for (const e of entries) {
    const area = Object.entries(projectIds || {}).find(([, pid]) => pid && String(pid) === String(e.project_id))?.[0];
    if (!area) continue;
    const durationSec = e.duration > 0 ? e.duration : (Date.now() - new Date(e.start).getTime()) / 1000;
    totals[area] += durationSec / 60;
  }
  return totals;
}

export default function Home() {
  const { uid, settings } = useApp();
  const [tasks, setTasks] = useState([]);
  const [events, setEvents] = useState([]);
  const [shelfMinutes, setShelfMinutes] = useState({});
  const [history, setHistory] = useState([]);
  const [error, setError] = useState('');

  async function load() {
    try {
      const t = await getTasks('today | overdue');
      setTasks((t || []).sort((a, b) => (b.priority || 1) - (a.priority || 1)));
    } catch { setError((e) => e || 'Connect Todoist in Netlify env vars to see tasks.'); }

    try {
      if (settings.togglWorkspaceId) {
        const entries = await getTodayEntries();
        setShelfMinutes(minutesByArea(entries || [], settings.togglProjectIds));
      }
    } catch { /* silent - shown via TimerBar already */ }

    if (hasAccess()) {
      try { setEvents(await getTodayEvents(settings.googleCalendarId)); } catch { /* noop */ }
    }

    if (uid) {
      try { setHistory(await getHistory(uid, 14)); } catch { /* noop */ }
    }
  }

  useEffect(() => { load(); /* eslint-disable-next-line */ }, [uid, settings.togglWorkspaceId]);

  async function markDone(task) {
    setTasks((prev) => prev.map((t) => (t.id === task.id ? { ...t, completed: true } : t)));
    try {
      await completeTask(task.id);
      if (uid) {
        const doneCount = tasks.filter((t) => t.completed).length + 1;
        await saveDailySummary(uid, todayKey(), { date: todayKey(), tasksCompleted: doneCount, shelfMinutes });
      }
    } catch { setError('Could not mark done — check Todoist connection.'); }
  }

  const totalMinutes = Object.values(shelfMinutes).reduce((a, b) => a + b, 0) || 1;

  return (
    <div className="max-w-3xl mx-auto px-4 py-8 space-y-10">
      <header>
        <h1 className="font-display text-3xl">{format(new Date(), 'EEEE, MMMM d')}</h1>
        <p className="text-sm mt-1" style={{ color: 'var(--paper-dim)' }}>
          Here's what matters today.
        </p>
      </header>

      {error && (
        <div className="text-sm rounded-md px-4 py-3" style={{ background: 'var(--ink-raised)', color: 'var(--paper-dim)' }}>
          {error}
        </div>
      )}

      {/* Most important tasks */}
      <section>
        <h2 className="font-display text-sm uppercase tracking-wide mb-3" style={{ color: 'var(--paper-dim)' }}>
          Most important today
        </h2>
        <ul className="space-y-2">
          {tasks.length === 0 && (
            <li className="text-sm" style={{ color: 'var(--paper-dim)' }}>Nothing synced from Todoist yet.</li>
          )}
          {tasks.map((task) => (
            <li
              key={task.id}
              className="flex items-center gap-3 rounded-md px-4 py-3"
              style={{ background: 'var(--ink-raised)' }}
            >
              <button
                onClick={() => markDone(task)}
                disabled={task.completed}
                className="focus-ring w-5 h-5 rounded-full border shrink-0"
                style={{
                  borderColor: 'var(--shelf-h)',
                  background: task.completed ? 'var(--shelf-h)' : 'transparent',
                }}
                aria-label="Mark done"
              />
              <span className={task.completed ? 'line-through opacity-50' : ''}>{task.content}</span>
              {task.due?.datetime && (
                <span className="ml-auto font-mono text-xs" style={{ color: 'var(--paper-dim)' }}>
                  {format(parseISO(task.due.datetime), 'HH:mm')}
                </span>
              )}
            </li>
          ))}
        </ul>
      </section>

      {/* Calendar time blocks */}
      <section>
        <h2 className="font-display text-sm uppercase tracking-wide mb-3" style={{ color: 'var(--paper-dim)' }}>
          Time-blocked on your calendar
        </h2>
        {!hasAccess() ? (
          <p className="text-sm" style={{ color: 'var(--paper-dim)' }}>
            Connect Google Calendar in Settings to see today's blocks here.
          </p>
        ) : events.length === 0 ? (
          <p className="text-sm" style={{ color: 'var(--paper-dim)' }}>No events today.</p>
        ) : (
          <ul className="space-y-1.5">
            {events.map((ev) => (
              <li key={ev.id} className="flex gap-3 text-sm">
                <span className="font-mono w-28 shrink-0" style={{ color: 'var(--paper-dim)' }}>
                  {ev.start?.dateTime ? format(parseISO(ev.start.dateTime), 'HH:mm') : 'All day'}
                </span>
                <span>{ev.summary}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* SHELF breakdown today */}
      <section>
        <h2 className="font-display text-sm uppercase tracking-wide mb-3" style={{ color: 'var(--paper-dim)' }}>
          Where today went — SHELF
        </h2>
        <div className="flex h-3 rounded-full overflow-hidden mb-3" style={{ background: 'var(--ink-line)' }}>
          {SHELF_AREAS.map((a) => (
            <div
              key={a.code}
              style={{ width: `${((shelfMinutes[a.code] || 0) / totalMinutes) * 100}%`, background: a.color }}
              title={`${a.label}: ${Math.round(shelfMinutes[a.code] || 0)} min`}
            />
          ))}
        </div>
        <div className="grid grid-cols-5 gap-2 text-center">
          {SHELF_AREAS.map((a) => (
            <div key={a.code}>
              <div className="font-mono text-sm">{Math.round(shelfMinutes[a.code] || 0)}m</div>
              <div className="text-xs" style={{ color: a.color }}>{a.label}</div>
            </div>
          ))}
        </div>
      </section>

      {/* History - read only */}
      <section>
        <h2 className="font-display text-sm uppercase tracking-wide mb-3" style={{ color: 'var(--paper-dim)' }}>
          History
        </h2>
        {history.length === 0 ? (
          <p className="text-sm" style={{ color: 'var(--paper-dim)' }}>Nothing recorded yet — check back tomorrow.</p>
        ) : (
          <ul className="space-y-2">
            {history.map((h) => (
              <li key={h.date} className="flex items-center justify-between text-sm rounded-md px-4 py-2"
                  style={{ background: 'var(--ink-raised)' }}>
                <span className="font-mono">{h.date}</span>
                <span style={{ color: 'var(--paper-dim)' }}>{h.tasksCompleted || 0} tasks done</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
