import { useEffect, useMemo, useState } from 'react';
import {
  IconCalendarEvent,
  IconCheck,
  IconClock,
  IconLink,
  IconTargetArrow,
} from '@tabler/icons-react';
import { format, parseISO } from 'date-fns';
import DateStrip from '../components/DateStrip';
import { useApp } from '../context/AppContext';
import { getEventsForDate, hasAccess } from '../lib/calendar';
import { getRangeEntries } from '../lib/toggl';
import {
  completeTask,
  getCompletedByDueDate,
  getTasks,
  updateTask,
} from '../lib/todoist';
import { saveDailySummary, todayKey } from '../lib/data';
import { SHELF_AREAS } from '../lib/settings';
import { getTaskShelfArea, labelsForShelfArea } from '../lib/shelf';

const START_HOUR = 0;
const END_HOUR = 24;
const HOUR_HEIGHT = 82;
const HOURS = Array.from({ length: END_HOUR - START_HOUR }, (_, index) => index + START_HOUR);
function safeDate(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function eventStart(event) {
  return safeDate(event.start?.dateTime || (event.start?.date ? `${event.start.date}T09:00:00` : null));
}

function eventDuration(event) {
  const start = eventStart(event);
  const end = safeDate(event.end?.dateTime || (event.end?.date ? `${event.end.date}T10:00:00` : null));
  if (!start || !end) return 60;
  return Math.max(20, Math.round((end - start) / 60000));
}

function taskStart(task) {
  return safeDate(task.due?.datetime || task.due?.date);
}

function durationLabel(seconds) {
  const mins = Math.max(1, Math.round(seconds / 60));
  if (mins >= 60) {
    const remainder = mins % 60;
    return `${Math.floor(mins / 60)}h${remainder ? ` ${remainder}m` : ''}`;
  }
  return `${mins}m`;
}

function blockPosition(date, durationMinutes) {
  const minutesFromStart = ((date.getHours() - START_HOUR) * 60) + date.getMinutes();
  const top = Math.max(0, (minutesFromStart / 60) * HOUR_HEIGHT);
  const availableHeight = ((END_HOUR - START_HOUR) * HOUR_HEIGHT) - top;
  const height = Math.min(availableHeight, Math.max(44, (durationMinutes / 60) * HOUR_HEIGHT));
  return { top: `${top}px`, height: `${height}px` };
}

export default function Calendar() {
  const { settings, uid } = useApp();
  const [selectedDate, setSelectedDate] = useState(todayKey());
  const [tasks, setTasks] = useState([]);
  const [events, setEvents] = useState([]);
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [taskError, setTaskError] = useState('');

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      const [activeTasks, completedTasks, tracked, calendarEvents] = await Promise.all([
        getTasks(selectedDate === todayKey() ? 'today' : selectedDate).catch(() => []),
        selectedDate <= todayKey() ? getCompletedByDueDate(selectedDate).catch(() => []) : [],
        getRangeEntries(selectedDate, selectedDate).catch(() => []),
        hasAccess() ? getEventsForDate(selectedDate, settings.googleCalendarId).catch(() => []) : [],
      ]);
      if (!active) return;
      const uniqueTasks = new Map(
        [...activeTasks, ...completedTasks].map((task) => [String(task.id), task])
      );
      const dayTasks = [...uniqueTasks.values()];
      setTasks(dayTasks);
      setEntries(tracked || []);
      setEvents(calendarEvents || []);
      setLoading(false);
      if (uid && selectedDate === todayKey()) {
        const shelfMinutes = Object.fromEntries(SHELF_AREAS.map((area) => [area.code, 0]));
        for (const entry of tracked || []) {
          const areaCode = Object.entries(settings.togglProjectIds || {}).find(
            ([, projectId]) => projectId && String(projectId) === String(entry.project_id)
          )?.[0];
          if (!areaCode) continue;
          const seconds = entry.duration > 0
            ? entry.duration
            : Math.max(0, (Date.now() - new Date(entry.start).getTime()) / 1000);
          shelfMinutes[areaCode] += Math.round(seconds / 60);
        }
        void saveDailySummary(uid, selectedDate, {
          date: selectedDate,
          tasksCompleted: dayTasks.filter((task) => task.completed).length,
          shelfMinutes,
        }).catch(() => {});
      }
    })();
    return () => { active = false; };
  }, [selectedDate, settings.googleCalendarId, settings.togglProjectIds, uid]);

  const planned = useMemo(() => [
    ...events.map((event) => ({
      id: `event-${event.id}`,
      title: event.summary || 'Calendar block',
      date: eventStart(event),
      duration: eventDuration(event),
      type: 'event',
      meta: 'Google Calendar',
      accent: '#9bac91',
    })),
    ...tasks.map((task) => {
      const area = getTaskShelfArea(task);
      return {
        id: `task-${task.id}`,
        taskId: task.id,
        title: task.content,
        date: taskStart(task),
        duration: 50,
        type: task.completed ? 'done' : 'task',
        areaCode: area.code,
        areaLabel: area.label,
        accent: area.color,
      };
    }),
  ].filter((block) => block.date).sort((a, b) => a.date - b.date), [events, tasks]);

  const actual = useMemo(() => entries.map((entry) => {
    const areaCode = Object.entries(settings.togglProjectIds || {}).find(
      ([, projectId]) => projectId && String(projectId) === String(entry.project_id)
    )?.[0];
    const area = SHELF_AREAS.find((item) => item.code === areaCode);
    const seconds = entry.duration > 0
      ? entry.duration
      : Math.max(0, (Date.now() - new Date(entry.start).getTime()) / 1000);
    return {
      id: `entry-${entry.id}`,
      title: entry.description || 'Unlabeled time',
      date: safeDate(entry.start),
      duration: Math.max(1, seconds / 60),
      durationLabel: durationLabel(seconds),
      meta: area?.label || 'Toggl Track',
      accent: area?.color || '#9bac91',
      running: entry.duration < 0,
    };
  }).filter((block) => block.date).sort((a, b) => a.date - b.date), [entries, settings.togglProjectIds]);

  const trackedMinutes = Math.round(actual.reduce((total, block) => total + block.duration, 0));
  const todoistCommitmentCount = tasks.length;
  const timelineHeight = (END_HOUR - START_HOUR) * HOUR_HEIGHT;
  const selectedDayType = selectedDate < todayKey()
    ? 'Daily report'
    : selectedDate > todayKey()
      ? 'Future plan'
      : 'Live comparison';

  async function markTaskComplete(taskId) {
    const previous = tasks;
    setTaskError('');
    setTasks((current) => current.map((task) => (
      String(task.id) === String(taskId) ? { ...task, completed: true } : task
    )));
    try {
      await completeTask(taskId);
    } catch {
      setTasks(previous);
      setTaskError('Could not complete this task. Check the Todoist connection.');
    }
  }

  async function assignTaskArea(taskId, areaCode) {
    const previous = tasks;
    const task = tasks.find((item) => String(item.id) === String(taskId));
    if (!task) return;
    const labels = labelsForShelfArea(task.labels, areaCode);
    setTaskError('');
    setTasks((current) => current.map((item) => (
      String(item.id) === String(taskId) ? { ...item, labels } : item
    )));
    try {
      await updateTask(taskId, { labels });
    } catch {
      setTasks(previous);
      setTaskError('Could not save the SHELF area to Todoist.');
    }
  }

  return (
    <div className="calendar-page page-frame">
      <header className="compact-route-title"><h1>Calendar</h1></header>

      <DateStrip
        selectedDate={selectedDate}
        onSelect={setSelectedDate}
        pastDays={10}
        futureDays={14}
        markedDates={new Set([selectedDate])}
      />

      <section className="comparison-summary">
        <div>
          <span>{selectedDayType}</span>
          <strong>{format(parseISO(selectedDate), 'EEEE, MMMM d')}</strong>
        </div>
        <div className="comparison-stats">
          <span><b>{todoistCommitmentCount}</b> Todoist commitments</span>
          <span><b>{Math.floor(trackedMinutes / 60)}h {trackedMinutes % 60}m</b> tracked</span>
        </div>
      </section>

      <section className="comparison-panel">
        <header className="comparison-legend">
          <div className="plan-legend">
            <span><IconTargetArrow size={15} /> Planned</span>
            <small>Todoist + Calendar</small>
          </div>
          <span className="axis-label">Time</span>
          <div className="actual-legend">
            <span><IconClock size={15} /> Actual</span>
            <small>Toggl Track</small>
          </div>
        </header>

        {loading ? (
          <div className="comparison-loading"><span /><span /><span /></div>
        ) : (
          <div className="comparison-timeline" style={{ height: `${timelineHeight}px` }}>
            {HOURS.map((hour) => {
              const top = (hour - START_HOUR) * HOUR_HEIGHT;
              return (
                <div className="comparison-hour" key={hour} style={{ top: `${top}px` }}>
                  <span />
                  <time>{format(new Date(2020, 1, 1, hour % 24), 'h a')}</time>
                  <span />
                </div>
              );
            })}
            <div className="comparison-hour comparison-day-end" style={{ top: `${timelineHeight - 1}px` }}>
              <span />
              <time>11:59 PM</time>
              <span />
            </div>

            <div className="timeline-spine" aria-hidden />

            <div className="timeline-lane planned-lane" aria-label="Planned schedule">
              {planned.map((block, index) => (
                <article
                  className={`comparison-block planned-block is-${block.type}`}
                  key={block.id}
                  style={{
                    ...blockPosition(block.date, block.duration),
                    '--block-accent': block.accent,
                    '--block-delay': `${Math.min(index * 35, 350)}ms`,
                  }}
                >
                  {block.taskId ? (
                    <header className="task-block-controls">
                      <select
                        value={block.areaCode}
                        onChange={(event) => assignTaskArea(block.taskId, event.target.value)}
                        aria-label={`SHELF area for ${block.title}`}
                        onClick={(event) => event.stopPropagation()}
                      >
                        {SHELF_AREAS.map((area) => (
                          <option value={area.code} key={area.code}>{area.label}</option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="timeline-task-checkbox"
                        onClick={() => markTaskComplete(block.taskId)}
                        disabled={block.type === 'done'}
                        aria-label={block.type === 'done' ? `${block.title} completed` : `Mark ${block.title} completed`}
                      >
                        {block.type === 'done' && <IconCheck size={11} />}
                      </button>
                    </header>
                  ) : (
                    <header className="calendar-event-source"><span>Calendar</span></header>
                  )}
                  <strong>{block.title}</strong>
                </article>
              ))}
              {!planned.length && (
                <div className="lane-empty planned-empty">
                  <IconCalendarEvent size={18} />
                  <p>No timed tasks</p>
                  {!hasAccess() && <span><IconLink size={11} /> Calendar not connected</span>}
                </div>
              )}
            </div>

            <div className="timeline-lane actual-lane" aria-label="Actual Toggl activity">
              {actual.map((block, index) => (
                <article
                  className={`comparison-block actual-block ${block.running ? 'is-running' : ''}`}
                  key={block.id}
                  style={{
                    ...blockPosition(block.date, block.duration),
                    '--block-accent': block.accent,
                    '--block-delay': `${Math.min(index * 35, 350)}ms`,
                  }}
                  aria-label={`${block.title}, ${block.durationLabel}`}
                >
                  <header><strong>{block.title}</strong><b>{block.durationLabel}</b></header>
                </article>
              ))}
              {!actual.length && (
                <div className="lane-empty actual-empty">
                  <IconClock size={18} />
                  <p>No tracked reality yet</p>
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      {taskError && <p className="calendar-task-error" role="alert">{taskError}</p>}
      <p className="comparison-footnote">
        Your coach reads the distance between both sides—not to judge the day, but to improve the next one.
      </p>
    </div>
  );
}
