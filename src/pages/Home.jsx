import { useEffect, useRef, useState } from 'react';
import { useApp } from '../context/AppContext';
import DateStrip from '../components/DateStrip';
import { SHELF_AREAS } from '../lib/settings';
import { getTasks, completeTask, getCompletedByDueDate } from '../lib/todoist';
import { getTodayEntries } from '../lib/toggl';
import { getTodayEvents, hasAccess } from '../lib/calendar';
import { getHistory, saveDailySummary, todayKey } from '../lib/data';
import { format, parseISO } from 'date-fns';
import { IconCheck, IconLock, IconPencil } from '@tabler/icons-react';

const PRIORITY_META = {
  4: { label: 'Urgent', className: 'priority-urgent' },
  3: { label: 'High', className: 'priority-high' },
  2: { label: 'Medium', className: 'priority-medium' },
  1: { label: 'Normal', className: 'priority-normal' },
};

function taskDateTime(task) {
  if (task.due?.datetime) return task.due.datetime;
  return task.due?.date?.includes('T') ? task.due.date : null;
}

function taskTimestamp(task) {
  const dateTime = taskDateTime(task);
  if (!dateTime) return Number.POSITIVE_INFINITY;
  const timestamp = parseISO(dateTime).getTime();
  return Number.isNaN(timestamp) ? Number.POSITIVE_INFINITY : timestamp;
}

function agendaTime(task) {
  const dateTime = taskDateTime(task);
  if (!dateTime) return 'Anytime';
  const date = parseISO(dateTime);
  return format(date, date.getMinutes() === 0 ? 'h a' : 'h:mm a');
}

function sortAgenda(tasks) {
  return [...tasks].sort((a, b) => {
    const timeDifference = taskTimestamp(a) - taskTimestamp(b);
    if (timeDifference !== 0) return timeDifference;
    return (b.priority || 1) - (a.priority || 1);
  });
}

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
  const [selectedDate, setSelectedDate] = useState(todayKey());
  const [tasksLoading, setTasksLoading] = useState(true);
  const [events, setEvents] = useState([]);
  const [shelfMinutes, setShelfMinutes] = useState({});
  const [history, setHistory] = useState([]);
  const [error, setError] = useState('');
  const taskCacheRef = useRef(new Map());

  async function loadOverview() {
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

  useEffect(() => { loadOverview(); /* eslint-disable-next-line */ }, [uid, settings.togglWorkspaceId]);

  useEffect(() => {
    let active = true;
    const cached = taskCacheRef.current.get(selectedDate);
    if (cached) {
      setTasks(cached);
      setTasksLoading(false);
      return () => { active = false; };
    }

    setTasksLoading(true);
    setError('');
    (async () => {
      try {
        const filter = selectedDate === todayKey() ? 'today' : selectedDate;
        const [activeTasks, completedTasks] = await Promise.all([
          getTasks(filter),
          selectedDate <= todayKey() ? getCompletedByDueDate(selectedDate) : Promise.resolve([]),
        ]);
        const uniqueTasks = new Map();
        [...(activeTasks || []), ...(completedTasks || [])].forEach((task) => {
          uniqueTasks.set(String(task.id), task);
        });
        const next = sortAgenda([...uniqueTasks.values()]);
        taskCacheRef.current.set(selectedDate, next);
        if (active) setTasks(next);
      } catch {
        if (active) setError('Could not load Todoist tasks for this date.');
      } finally {
        if (active) setTasksLoading(false);
      }
    })();
    return () => { active = false; };
  }, [selectedDate]);

  async function markDone(task) {
    if (selectedDate !== todayKey()) return;
    setTasks((prev) => prev.map((t) => (t.id === task.id ? { ...t, completed: true } : t)));
    taskCacheRef.current.set(
      selectedDate,
      (taskCacheRef.current.get(selectedDate) || []).map((item) => (
        item.id === task.id ? { ...item, completed: true } : item
      ))
    );
    try {
      await completeTask(task.id);
      if (uid) {
        const doneCount = tasks.filter((t) => t.completed).length + 1;
        await saveDailySummary(uid, todayKey(), { date: todayKey(), tasksCompleted: doneCount, shelfMinutes });
      }
    } catch { setError('Could not mark done — check Todoist connection.'); }
  }

  const totalMinutes = Object.values(shelfMinutes).reduce((a, b) => a + b, 0) || 1;
  const isTodaySelected = selectedDate === todayKey();
  const selectedDateLabel = format(parseISO(selectedDate), 'EEEE, MMMM d');
  const markedTaskDates = new Set(
    [...taskCacheRef.current.entries()]
      .filter(([, dateTasks]) => dateTasks.length > 0)
      .map(([date]) => date)
  );

  return (
    <div className="home-page">
      <DateStrip
        selectedDate={selectedDate}
        onSelect={setSelectedDate}
        title={<>Plan your <em>day.</em></>}
        futureDays={14}
        markedDates={markedTaskDates}
        ariaLabel="Task dates"
      />

      <div className="home-content">
      {error && (
        <div className="text-sm rounded-md px-4 py-3" style={{ background: 'var(--ink-raised)', color: 'var(--paper-dim)' }}>
          {error}
        </div>
      )}

      <section className="agenda-section">
        <header className="agenda-heading">
          <div>
            <p>{isTodaySelected ? 'Present day' : selectedDate < todayKey() ? 'Past schedule' : 'Upcoming'}</p>
            <h2>{selectedDateLabel}</h2>
          </div>
          <span className={isTodaySelected ? 'is-editable' : 'is-readonly'}>
            {isTodaySelected ? <IconPencil size={12} /> : <IconLock size={12} />}
            {isTodaySelected ? `${tasks.filter((task) => !task.completed).length} left` : 'Read only'}
          </span>
        </header>
        <ul className="agenda-list">
          {tasksLoading && (
            <li className="agenda-empty">Loading this date…</li>
          )}
          {!tasksLoading && tasks.length === 0 && (
            <li className="agenda-empty">Nothing scheduled on this date.</li>
          )}
          {!tasksLoading && tasks.map((task, index) => {
            const priority = PRIORITY_META[task.priority] || PRIORITY_META[1];
            return (
            <li
              key={task.id}
              className={[
                'agenda-row',
                priority.className,
                task.completed ? 'is-complete' : '',
                !isTodaySelected ? 'is-readonly' : '',
              ].filter(Boolean).join(' ')}
              style={{ '--agenda-delay': `${Math.min(index * 35, 280)}ms` }}
            >
              <time dateTime={taskDateTime(task) || task.due?.date || undefined}>
                {agendaTime(task)}
              </time>
              <span className="agenda-node" aria-hidden />
              <article className="agenda-card">
              <button
                onClick={() => markDone(task)}
                disabled={task.completed || !isTodaySelected}
                className="agenda-checkbox focus-ring"
                aria-label={`Mark ${task.content} complete`}
              >
                {task.completed && <IconCheck size={15} stroke={2.7} />}
              </button>
              <div className="agenda-card-copy">
                <strong>{task.content}</strong>
                <span>
                  <i aria-hidden />
                  {priority.label} priority
                </span>
              </div>
              </article>
            </li>
            );
          })}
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
    </div>
  );
}
