import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  IconActivity,
  IconArrowLeft,
  IconArrowRight,
  IconBrain,
  IconCalendarTime,
  IconChevronRight,
  IconClock,
} from '@tabler/icons-react';
import {
  addDays,
  addMonths,
  addYears,
  differenceInCalendarDays,
  format,
  parseISO,
  subDays,
  subMonths,
  subYears,
} from 'date-fns';
import { useApp } from '../context/AppContext';
import {
  getPersona,
  getRecentActions,
  getRecentAgentRuns,
  getRecentReviews,
  getRecentWorkbooks,
  observeProgressView,
  overrideWeeklyFocus,
  todayKey,
} from '../lib/data';
import { undoAgentAction } from '../lib/agents';
import DailyWorkbook from '../components/DailyWorkbook';
import { sortGoalsByFocus } from '../lib/goalPriority';

const WINDOWS = [
  { id: 'month', label: 'Month' },
  { id: 'quarter', label: 'Quarter' },
  { id: 'year', label: 'Year' },
  { id: '5-years', label: '5 Years' },
  { id: '10-years', label: '10 Years' },
];

const AREA_COLORS = {
  SPIRITUAL: 'var(--shelf-s)',
  HEALTH: 'var(--shelf-h)',
  PERSONAL: 'var(--shelf-e)',
  RELATIONSHIP: 'var(--shelf-l)',
  FINANCIAL: 'var(--shelf-f)',
};

const progressMemory = new Map();
const FutureVisualization = lazy(() => import('./Visualize'));

function rangeFor(windowId, anchor) {
  if (windowId === 'month') return { start: subDays(anchor, 7), end: addDays(anchor, 24) };
  if (windowId === 'quarter') return { start: subMonths(anchor, 1), end: addMonths(anchor, 2) };
  if (windowId === 'year') return { start: subMonths(anchor, 2), end: addMonths(anchor, 10) };
  if (windowId === '5-years') return { start: subYears(anchor, 1), end: addYears(anchor, 4) };
  return { start: subYears(anchor, 2), end: addYears(anchor, 8) };
}

function shiftAnchor(windowId, date, direction) {
  if (windowId === 'month') return addMonths(date, direction);
  if (windowId === 'quarter') return addMonths(date, direction * 3);
  if (windowId === 'year') return addYears(date, direction);
  if (windowId === '5-years') return addYears(date, direction * 5);
  return addYears(date, direction * 10);
}

function ticksFor(windowId, range) {
  const ticks = [];
  let cursor = range.start;
  const step = windowId === 'month' ? 3 : windowId === 'quarter' ? 14 : windowId === 'year' ? 2 : 12;
  while (cursor <= range.end) {
    ticks.push(cursor);
    cursor = windowId === 'month' || windowId === 'quarter'
      ? addDays(cursor, step)
      : addMonths(cursor, step);
  }
  return ticks;
}

function percent(date, range) {
  const total = differenceInCalendarDays(range.end, range.start) || 1;
  return Math.max(0, Math.min(100, differenceInCalendarDays(date, range.start) / total * 100));
}

function categories(goal) {
  const match = String(goal.context || '').match(/SHELF:\s*([A-Z]+)/i);
  return match?.[1]?.toUpperCase() || 'PERSONAL';
}

function goalsFromPersona(persona) {
  const column = (persona?.board?.columns || []).find((item) => /^goals?$/i.test(item.title || ''));
  return (column?.cards || []).map((card) => {
    const startedAt = card.startedAt || format(new Date(), 'yyyy-MM-dd');
    const duration = `${card.title || ''} ${card.content || ''}`.match(/\b(\d+)\s*(month|months|year|years)\b/i);
    let targetDate = card.targetDate || null;
    if (!targetDate && duration) {
      const start = parseISO(startedAt);
      targetDate = format(
        duration[2].toLowerCase().startsWith('month')
          ? addMonths(start, Number(duration[1]))
          : addYears(start, Number(duration[1])),
        'yyyy-MM-dd'
      );
    }
    return {
    id: card.id,
    title: card.title,
    context: card.content || '',
    startedAt,
    targetDate,
    predictedFinish: null,
    progress: null,
    forecastEligible: false,
    milestones: card.milestones || [],
  };
  });
}

function formatPercent(value) {
  return Number.isFinite(value) ? `${Math.round(value * 100)}%` : 'Unmeasured';
}

function dateLabel(value) {
  if (!value) return 'Building forecast';
  try { return format(parseISO(value), 'MMM d, yyyy'); } catch { return value; }
}

export default function Progress() {
  const { uid } = useApp();
  const [searchParams, setSearchParams] = useSearchParams();
  const [windowId, setWindowId] = useState('year');
  const [anchor, setAnchor] = useState(new Date());
  const [record, setRecord] = useState(() => (
    progressMemory.get(uid) || { goals: [], generatedAt: null, observedThrough: null }
  ));
  const [runs, setRuns] = useState([]);
  const [actions, setActions] = useState([]);
  const [reviews, setReviews] = useState([]);
  const [workbooks, setWorkbooks] = useState([]);
  const [selectedId, setSelectedId] = useState('');
  const [selectedWorkbook, setSelectedWorkbook] = useState(null);
  const [actionError, setActionError] = useState('');
  const [focusChoice, setFocusChoice] = useState('');
  const range = useMemo(() => rangeFor(windowId, anchor), [windowId, anchor]);
  const ticks = useMemo(() => ticksFor(windowId, range), [windowId, range]);
  const goals = useMemo(() => sortGoalsByFocus(record?.goals || []), [record?.goals]);
  const selected = goals.find((goal) => goal.id === selectedId) || null;
  const weeklyReview = reviews.find((review) => review.type === 'weekly');
  const monthlyReview = reviews.find((review) => review.type === 'monthly');
  const shelfMinutes = record?.shelfBalance?.byArea || {};
  const maxShelfMinutes = Math.max(1, ...Object.values(shelfMinutes).map(Number));

  useEffect(() => {
    if (!uid) return;
    let active = true;
    let personaFallbackRequested = false;

    const stopProgress = observeProgressView(uid, (progress) => {
      if (!active) return;
      if (progress) {
        progressMemory.set(uid, progress);
        setRecord(progress);
        return;
      }
      if (personaFallbackRequested) return;
      personaFallbackRequested = true;
      getPersona(uid).then((persona) => {
        if (!active) return;
        const fallback = {
          goals: goalsFromPersona(persona),
          generatedAt: null,
          observedThrough: null,
        };
        progressMemory.set(uid, fallback);
        setRecord(fallback);
      }).catch(() => {});
    }, () => {});

    Promise.all([
        getRecentAgentRuns(uid).catch(() => []),
        getRecentActions(uid).catch(() => []),
        getRecentReviews(uid).catch(() => []),
        getRecentWorkbooks(uid).catch(() => []),
    ]).then(([recentRuns, recentActions, recentReviews, recentWorkbooks]) => {
      if (!active) return;
      setRuns(recentRuns);
      setActions(recentActions);
      setReviews(recentReviews);
      setWorkbooks(recentWorkbooks.filter((item) => (
        Boolean(item.closedAt) || item.date < todayKey()
      )));
    });

    return () => {
      active = false;
      stopProgress();
    };
  }, [uid]);

  async function undo(actionId) {
    setActionError('');
    try {
      await undoAgentAction(actionId);
      setActions((items) => items.map((item) => item.id === actionId ? { ...item, status: 'undone' } : item));
    } catch (error) {
      setActionError(error.message || 'Undo failed');
    }
  }

  async function setWeeklyFocus() {
    if (!focusChoice) return;
    setActionError('');
    try {
      const focus = await overrideWeeklyFocus(focusChoice);
      setRecord((current) => ({
        ...current,
        weeklyFocus: focus,
        goals: (current.goals || []).map((goal) => ({ ...goal, isPrimary: goal.id === focus.goalId })),
      }));
    } catch (error) {
      setActionError(error.message || 'Could not update weekly focus');
    }
  }

  const progressView = searchParams.get('view') === 'future' ? 'future' : 'evidence';
  if (progressView === 'future') {
    return (
      <div className="progress-page page-frame">
        <div className="timeline-window-tabs" aria-label="Progress view">
          <button type="button" onClick={() => setSearchParams({})}>Evidence</button>
          <button type="button" className="is-active">Future & journeys</button>
        </div>
        <Suspense fallback={<div className="experience-loading"><span /><p>Opening future view…</p></div>}>
          <FutureVisualization />
        </Suspense>
      </div>
    );
  }

  return (
    <div className="progress-page page-frame">
      <header className="progress-title">
        <div><p>Trajectory, not productivity</p><h1>Progress</h1></div>
        <span><IconActivity size={14} /> Evidence through {record?.observedThrough || 'today'}</span>
      </header>
      <div className="timeline-window-tabs" aria-label="Progress view">
        <button type="button" className="is-active">Evidence</button>
        <button type="button" onClick={() => setSearchParams({ view: 'future' })}>Future & journeys</button>
      </div>

      <section className="goal-timeline-shell">
        <header className="timeline-toolbar">
          <div className="timeline-window-tabs">
            {WINDOWS.map((item) => (
              <button
                type="button"
                className={windowId === item.id ? 'is-active' : ''}
                onClick={() => setWindowId(item.id)}
                key={item.id}
              >{item.label}</button>
            ))}
          </div>
          <div className="timeline-navigation">
            <button type="button" onClick={() => setAnchor(shiftAnchor(windowId, anchor, -1))} aria-label="Previous period"><IconArrowLeft size={16} /></button>
            <button type="button" onClick={() => setAnchor(new Date())}>Today</button>
            <button type="button" onClick={() => setAnchor(shiftAnchor(windowId, anchor, 1))} aria-label="Next period"><IconArrowRight size={16} /></button>
          </div>
        </header>

        <div className="goal-timeline">
          <div className="timeline-ruler">
            {ticks.map((tick) => (
              <span style={{ left: `${percent(tick, range)}%` }} key={tick.toISOString()}>
                {windowId === 'month' || windowId === 'quarter'
                  ? format(tick, 'd MMM')
                  : windowId === 'year' ? format(tick, 'MMM') : format(tick, 'yyyy')}
              </span>
            ))}
          </div>
          <div className="timeline-grid" aria-hidden>
            {ticks.map((tick) => <i style={{ left: `${percent(tick, range)}%` }} key={tick.toISOString()} />)}
          </div>
          {new Date() >= range.start && new Date() <= range.end && (
            <div className="timeline-today" style={{ left: `${percent(new Date(), range)}%` }}><span>Today</span></div>
          )}
          <div className="timeline-lanes">
            {goals.map((goal) => {
              const fallbackStart = subDays(new Date(), 1);
              const start = goal.startedAt ? parseISO(goal.startedAt) : fallbackStart;
              const finishValue = goal.predictedFinish || goal.targetDate;
              const finish = finishValue ? parseISO(finishValue) : addDays(start, 90);
              const left = percent(start, range);
              const right = percent(finish, range);
              const width = Math.max(8, right - left);
              const area = categories(goal);
              return (
                <button
                  type="button"
                  className={`timeline-goal-bar ${finishValue ? '' : 'is-building'} ${goal.isPrimary ? 'is-primary' : ''}`}
                  style={{
                    left: `${left}%`,
                    width: `${width}%`,
                    '--goal-color': AREA_COLORS[area],
                    '--goal-progress': `${Number.isFinite(goal.progress) ? goal.progress * 100 : 0}%`,
                  }}
                  onClick={() => setSelectedId(goal.id)}
                  key={goal.id}
                >
                  <i />
                  <span>{goal.title}</span>
                  <small>{goal.isPrimary ? 'Primary focus · ' : ''}{finishValue ? dateLabel(finishValue) : 'Building forecast'}</small>
                </button>
              );
            })}
            {!goals.length && <div className="timeline-empty">Add goals in Persona to begin measuring a trajectory.</div>}
          </div>
        </div>
      </section>

      <section className="progress-evidence-grid">
        <article>
          <span><IconActivity size={17} /> Weekly focus</span>
          <strong>{record?.weeklyFocus?.title || 'Awaiting next orchestration'}</strong>
          <p>{record?.weeklyFocus?.objective || record?.weeklyFocus?.rationale?.[0] || 'One goal becomes primary while every goal remains tracked.'}</p>
          {!!goals.length && (
            <div className="timeline-navigation">
              <select value={focusChoice} onChange={(event) => setFocusChoice(event.target.value)} aria-label="Override weekly focus">
                <option value="">Choose override…</option>
                {goals.map((goal) => <option value={goal.id} key={goal.id}>{goal.title}</option>)}
              </select>
              <button type="button" disabled={!focusChoice} onClick={setWeeklyFocus}>Set for this week</button>
            </div>
          )}
        </article>
        <article>
          <span><IconBrain size={17} /> Agent preparation</span>
          <strong>{runs[0]?.stage === 'complete' ? 'Latest run complete' : 'Evidence accumulating'}</strong>
          <p>{runs[0]?.routing?.invoked?.length || 0} specialists routed in the latest prepared session.</p>
          <div className="agent-run-pills">
            {(runs[0]?.routing?.invoked || ['goal', 'habit']).map((agent) => <i key={agent}>{agent}</i>)}
          </div>
        </article>
        <article>
          <span><IconCalendarTime size={17} /> Reviews</span>
          <strong>{reviews.length ? reviews[0].title || 'Latest review ready' : 'Building review history'}</strong>
          <p>Weekly reviews need a closed week; monthly reviews appear after the final midnight close.</p>
        </article>
        <article>
          <span><IconClock size={17} /> Action ledger</span>
          <strong>{actions.length} recorded actions</strong>
          <p>Autonomous changes retain their reason, evidence, status, and compensating undo record.</p>
        </article>
      </section>

      <section className="progress-signal-grid">
        <article>
          <span>Habit adherence</span>
          <strong>{Number.isFinite(record?.habits?.adherence)
            ? `${Math.round(record.habits.adherence * 100)}%`
            : 'Building evidence'}</strong>
          <p>{record?.habits?.completions || 0} of {record?.habits?.opportunities || 0} recorded opportunities completed.</p>
        </article>
        <article>
          <span>Detected patterns</span>
          <strong>{record?.patterns?.length || 0} validated</strong>
          <p>{record?.patterns?.[0]?.observation || 'A pattern needs three observations spanning at least seven days.'}</p>
        </article>
        <article>
          <span>Weekly review</span>
          <strong>{weeklyReview?.title || 'Building review history'}</strong>
          <p>{weeklyReview?.findings?.[0] || 'Prepared automatically at the Sunday-to-Monday close.'}</p>
        </article>
        <article>
          <span>Monthly review</span>
          <strong>{monthlyReview?.title || 'Building review history'}</strong>
          <p>{monthlyReview?.findings?.[0] || 'Prepared automatically at the final-day close.'}</p>
        </article>
        <article className="progress-balance-card">
          <span>Cross-SHELF balance</span>
          <div>
            {Object.entries({ S: 'Spiritual', H: 'Health', E: 'Personal', L: 'Love', F: 'Financial' }).map(([area, label]) => (
              <div key={area}>
                <i>{area}</i>
                <span><b style={{ width: `${(Number(shelfMinutes[area]) || 0) / maxShelfMinutes * 100}%` }} /></span>
                <small>{label} · {Number(shelfMinutes[area]) || 0}m</small>
              </div>
            ))}
          </div>
        </article>
      </section>

      {!!actions.length && (
        <section className="progress-action-ledger">
          <header><span>Autonomous action ledger</span><strong>{actions.length} retained</strong></header>
          {actionError && <p>{actionError}</p>}
          <div>
            {actions.slice(0, 8).map((action) => (
              <article key={action.id}>
                <span><i className={`is-${action.status}`} />{action.provider}</span>
                <strong>{action.action?.replace(/Task$/, ' task')}</strong>
                <small>{action.reason}</small>
                <button
                  type="button"
                  disabled={action.status !== 'applied'}
                  onClick={() => undo(action.id)}
                >{action.status === 'undone' ? 'Undone' : 'Undo'}</button>
              </article>
            ))}
          </div>
        </section>
      )}

      {!!workbooks.length && (
        <section className="progress-workbook-archive">
          <header><span>Daily workbook archive</span><strong>Read-only record</strong></header>
          <div>
            {workbooks.map((item) => (
              <button type="button" onClick={() => setSelectedWorkbook(item)} key={item.date}>
                <span>{format(parseISO(item.date), 'MMM d')}</span>
                <strong>{item.focus || 'Daily coaching workbook'}</strong>
                <IconChevronRight size={15} />
              </button>
            ))}
          </div>
        </section>
      )}

      {selected && (
        <>
          <button className="progress-drawer-scrim" type="button" onClick={() => setSelectedId('')} aria-label="Close goal detail" />
          <aside className="progress-goal-drawer">
            <button type="button" onClick={() => setSelectedId('')}><IconArrowRight size={18} /> Close</button>
            <p className="eyebrow">{categories(selected)} · Goal trajectory</p>
            <h2>{selected.title}</h2>
            <div className="goal-position-grid">
              <div><span>Where you started</span><strong>{selected.baseline ?? 'Baseline pending'}</strong></div>
              <IconChevronRight size={18} />
              <div><span>Where you are now</span><strong>{selected.current ?? formatPercent(selected.progress)}</strong></div>
              <IconChevronRight size={18} />
              <div><span>Finish line</span><strong>{dateLabel(selected.predictedFinish)}</strong></div>
            </div>
            <section>
              <span>Measured progress</span>
              <div className="drawer-progress"><i style={{ width: formatPercent(selected.progress) === 'Unmeasured' ? '0%' : formatPercent(selected.progress) }} /></div>
              <p>{formatPercent(selected.progress)} · {selected.forecastEligible ? 'Forecast supported by recent velocity.' : 'At least 14 active days and two progress observations are required.'}</p>
            </section>
            <section className="drawer-facts">
              <div><span>Target date</span><strong>{dateLabel(selected.targetDate)}</strong></div>
              <div><span>Current velocity</span><strong>{selected.velocity ? `${(selected.velocity * 100).toFixed(2)}% / day` : 'Not established'}</strong></div>
              <div><span>Confidence</span><strong>{selected.forecastEligible ? 'Evidence-backed' : 'Building'}</strong></div>
            </section>
            <section>
              <span>Milestones</span>
              {(selected.milestones || []).length ? (
                <ul>{selected.milestones.map((item) => <li key={item.title || item.label}>{item.title || item.label}</li>)}</ul>
              ) : <p>No measurable milestones have been defined yet.</p>}
            </section>
          </aside>
        </>
      )}

      {selectedWorkbook && (
        <>
          <button className="progress-drawer-scrim" type="button" onClick={() => setSelectedWorkbook(null)} aria-label="Close workbook archive" />
          <aside className="progress-workbook-drawer">
            <button type="button" onClick={() => setSelectedWorkbook(null)}><IconArrowRight size={18} /> Close</button>
            <DailyWorkbook workbook={selectedWorkbook} locked onChange={() => {}} />
          </aside>
        </>
      )}
    </div>
  );
}
