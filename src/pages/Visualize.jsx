import { useEffect, useMemo, useState } from 'react';
import {
  IconArrowLeft,
  IconArrowRight,
  IconBrain,
  IconChevronDown,
  IconCloudCheck,
  IconHeart,
  IconHeartbeat,
  IconLock,
  IconMountain,
  IconSparkles,
  IconTargetArrow,
  IconWallet,
} from '@tabler/icons-react';
import {
  addDays,
  addYears,
  differenceInCalendarDays,
  format,
  formatDistanceToNowStrict,
  parseISO,
  startOfWeek,
  subDays,
  subYears,
} from 'date-fns';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import {
  getCachedVisualization,
  getHistory,
  getRecentJournalEntries,
  getVisualization,
  getVisualizationEvidence,
  saveVisualization,
  saveVisualizationEvidenceWeek,
} from '../lib/data';
import { ensurePersonaGoals } from '../lib/personaGoals';
import { getRangeEntries } from '../lib/toggl';
import { askCoach } from '../lib/coach';
import { buildCoachPrompt } from '../lib/coachPrompt';
import futureHorizon from '../assets/future-horizon.webp';

const CACHE_VERSION = 1;
const COACH_CACHE_DAYS = 7;
const visualizationMemory = new Map();
const projectionRequests = new Map();

const TIMEFRAMES = [
  { id: 'week', label: 'Week', days: 7, minWeeks: 0 },
  { id: 'month', label: 'Month', days: 30, minWeeks: 0 },
  { id: 'year', label: 'Year', years: 1, minWeeks: 12 },
  { id: '5-years', label: '5 Years', years: 5, minWeeks: 52 },
  { id: '10-years', label: '10 Years', years: 10, minWeeks: 104 },
];

const GOAL_AREAS = [
  {
    code: 'S',
    title: 'Spiritual',
    color: 'var(--shelf-s)',
    icon: IconSparkles,
    aliases: ['spirit', 'spiritual'],
    words: ['allah', 'charity', 'faith', 'hajj', 'islam', 'prayer', 'quran', 'spirit', 'spiritual', 'umrah'],
  },
  {
    code: 'H',
    title: 'Health',
    color: 'var(--shelf-h)',
    icon: IconHeartbeat,
    aliases: ['health', 'healthy'],
    words: ['blood pressure', 'blood sugar', 'bmi', 'body', 'cardio', 'endurance', 'fitness', 'health', 'heart rate', 'medicine', 'mineral', 'sleep', 'strength', 'supplement', 'swim', 'vitamin', 'vo₂', 'weight'],
  },
  {
    code: 'E',
    title: 'Personal',
    color: 'var(--shelf-e)',
    icon: IconMountain,
    aliases: ['enjoyment', 'entertainment', 'personal'],
    words: ['adventure', 'doctorate', 'education', 'enjoy', 'expedition', 'hobby', 'personal', 'phd', 'thought leader', 'travel', 'trek'],
  },
  {
    code: 'L',
    title: 'Relationship',
    color: 'var(--shelf-l)',
    icon: IconHeart,
    aliases: ['love', 'relationship', 'relationships'],
    words: ['family', 'friend', 'home environment', 'love', 'marriage', 'parent', 'relationship'],
  },
  {
    code: 'F',
    title: 'Financial',
    color: 'var(--shelf-f)',
    icon: IconWallet,
    aliases: ['finance', 'financial', 'finances'],
    words: ['7 figure', 'business', 'career', 'client', 'consult', 'finance', 'financial', 'income', 'money', 'revenue', 'salary', 'seven figure', 'work from anywhere', '$'],
  },
];

function timeframeById(value) {
  return TIMEFRAMES.find((item) => item.id === value) || TIMEFRAMES[0];
}

function rangeFor(timeframe, now = new Date()) {
  const historicalStart = timeframe.years
    ? subYears(now, timeframe.years)
    : subDays(now, timeframe.days - 1);
  const futureStart = addDays(now, 1);
  const futureEnd = timeframe.years
    ? addDays(addYears(now, timeframe.years), -1)
    : addDays(now, timeframe.days);
  return {
    historicalStart: format(historicalStart, 'yyyy-MM-dd'),
    historicalEnd: format(now, 'yyyy-MM-dd'),
    futureStart: format(futureStart, 'yyyy-MM-dd'),
    futureEnd: format(futureEnd, 'yyyy-MM-dd'),
  };
}

function shortRange(start, end) {
  return `${format(parseISO(start), 'MMM d, yyyy')} – ${format(parseISO(end), 'MMM d, yyyy')}`;
}

function minutes(entries = []) {
  return Math.round(entries.reduce((total, entry) => {
    const seconds = entry.duration > 0
      ? entry.duration
      : Math.max(0, (Date.now() - new Date(entry.start).getTime()) / 1000);
    return total + (seconds / 60);
  }, 0));
}

function formatDuration(totalMinutes) {
  const hours = Math.floor((totalMinutes || 0) / 60);
  const remainder = Math.round((totalMinutes || 0) % 60);
  return hours ? `${hours}h ${remainder}m` : `${remainder}m`;
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function hasExplicitCategory(source, alias) {
  const escapedAlias = escapeRegExp(alias);
  return new RegExp(
    `(?:^|[\\n\\r]|[-—–:|/,])\\s*${escapedAlias}\\s*(?=$|[\\n\\r,/|])`,
    'i'
  ).test(source);
}

function inferCategories(columnTitle, card) {
  const goalSources = [card.title, card.content].filter(Boolean).map(String);
  const explicit = GOAL_AREAS.filter((area) => (
    area.aliases.some((alias) => goalSources.some((source) => hasExplicitCategory(source, alias)))
  ));
  if (explicit.length) return explicit;
  const text = `${columnTitle} ${goalSources.join(' ')}`.toLowerCase();
  const inferred = GOAL_AREAS.filter((area) => area.words.some((word) => text.includes(word)));
  return inferred.length ? inferred : [GOAL_AREAS[4]];
}

function goalContext(content) {
  const context = String(content || '')
    .split('\n')
    .filter((line) => !/^\s*(?:shelf|categor(?:y|ies))\s*[:—–-]/i.test(line))
    .join('\n')
    .trim();
  return context || 'Add a measurable baseline, target, and deadline in Persona to strengthen this projection.';
}

function collectGoals(persona) {
  const goals = (persona?.board?.columns || [])
    .filter((column) => /goal/i.test(column.title))
    .flatMap((column) => (column.cards || []).map((card, index) => ({
      id: String(card.id || `${column.id || column.title}-${index}`),
      title: card.title,
      summary: goalContext(card.content),
      categories: inferCategories(column.title, card),
    })))
    .filter((goal) => goal.title);
  return [...new Map(goals.map((goal) => [goal.id, goal])).values()];
}

function serializeGoals(goals) {
  return goals.map((goal) => ({
    id: goal.id,
    title: goal.title,
    summary: goal.summary,
    categoryCodes: goal.categories.map((area) => area.code),
  }));
}

function hydrateGoals(goals = []) {
  return goals.map((goal) => ({
    id: String(goal.id),
    title: goal.title,
    summary: goal.summary,
    categories: (goal.categoryCodes || []).map(
      (code) => GOAL_AREAS.find((area) => area.code === code)
    ).filter(Boolean),
  }));
}

function fingerprintGoals(goals) {
  const source = JSON.stringify(serializeGoals(goals));
  let hash = 5381;
  for (let index = 0; index < source.length; index += 1) {
    hash = ((hash << 5) + hash) ^ source.charCodeAt(index);
  }
  return (hash >>> 0).toString(36);
}

function explicitProgress(text) {
  const match = String(text || '').match(/\b(\d{1,3})\s*%/);
  return match ? Math.min(100, Number(match[1])) : null;
}

function explicitDate(text) {
  return String(text || '').match(/\b(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+20\d{2}\b/i)?.[0] || null;
}

function fallbackProjection(goals, signals, period) {
  const goalResults = goals.map((goal) => {
    const progress = explicitProgress(goal.summary);
    const estimatedCompletion = explicitDate(goal.summary);
    const categoryMinutes = goal.categories.reduce(
      (total, area) => total + (signals.areaMinutes[area.code] || 0),
      0
    );
    return {
      id: goal.id,
      progress,
      estimatedCompletion,
      confidence: progress !== null && estimatedCompletion ? 55 : null,
      assessment: categoryMinutes
        ? `${formatDuration(categoryMinutes)} was tracked in related SHELF areas during this evidence window. More milestone history is needed to verify the completion rate.`
        : 'There is not enough category-linked time or milestone history to establish a reliable trajectory.',
      currentMetrics: [
        { label: 'Related time', value: formatDuration(categoryMinutes) },
        { label: 'Completed sessions', value: String(signals.completedSessions) },
        { label: 'Todoist completed', value: String(signals.tasksCompleted) },
      ],
      recommendation: progress === null || !estimatedCompletion
        ? 'Add a measurable current value, target, and deadline to this Goal in Persona.'
        : 'Record the next milestone result so the projection can be recalibrated from evidence.',
      journey: ['Today', `Next ${period.label.toLowerCase()}`, goal.title],
      milestones: ['Define current baseline', 'Record the next measurable result'],
    };
  });
  return {
    futureYou: {
      projectedDate: format(parseISO(period.range.futureEnd), 'MMMM yyyy'),
      confidence: null,
      outcomes: goals.slice(0, 5).map((goal) => goal.title),
      assessment: `This ${period.label.toLowerCase()} view uses ${signals.recordedDays} recorded days, ${signals.completedSessions} completed sessions, ${signals.tasksCompleted} Todoist completions, and ${formatDuration(signals.totalMinutes)} of tracked time.`,
    },
    goals: goalResults,
    coachObservation: `Recorded SHELF time is currently strongest in ${signals.strongestArea || 'no classified area'}. This is an allocation signal, not proof of Goal completion.`,
  };
}

function mergeDailyMetrics(projection, fallback) {
  if (!projection) return fallback;
  const liveById = new Map(fallback.goals.map((goal) => [goal.id, goal]));
  return {
    ...projection,
    goals: (projection.goals || []).map((goal) => ({
      ...goal,
      currentMetrics: liveById.get(goal.id)?.currentMetrics || goal.currentMetrics,
    })),
  };
}

function parseProjection(text, goals, fallback) {
  const clean = String(text || '').replace(/```(?:json)?|```/gi, '').trim();
  const start = clean.indexOf('{');
  const end = clean.lastIndexOf('}');
  if (start < 0 || end <= start) return fallback;
  try {
    const parsed = JSON.parse(clean.slice(start, end + 1));
    const byId = new Map((parsed.goals || []).map((goal) => [String(goal.id), goal]));
    return {
      futureYou: { ...fallback.futureYou, ...(parsed.futureYou || {}) },
      goals: goals.map((goal) => {
        const base = fallback.goals.find((item) => item.id === goal.id);
        const generated = byId.get(goal.id) || {};
        return {
          ...base,
          ...generated,
          id: goal.id,
          progress: generated.progress !== null && generated.progress !== undefined
            && Number.isFinite(Number(generated.progress))
            ? Math.min(100, Number(generated.progress))
            : base.progress,
          confidence: generated.confidence !== null && generated.confidence !== undefined
            && Number.isFinite(Number(generated.confidence))
            ? Math.min(100, Number(generated.confidence))
            : base.confidence,
          currentMetrics: base.currentMetrics,
          journey: Array.isArray(generated.journey) ? generated.journey.slice(0, 8) : base.journey,
          milestones: Array.isArray(generated.milestones) ? generated.milestones.slice(0, 8) : base.milestones,
        };
      }),
      coachObservation: String(parsed.coachObservation || fallback.coachObservation),
    };
  } catch {
    return fallback;
  }
}

function prepareProjection(uid, timeframe, goals, signals, period, fallback) {
  const key = `${uid}:${timeframe.id}:${fingerprintGoals(goals)}:${format(new Date(), 'yyyy-MM-dd')}`;
  if (projectionRequests.has(key)) return projectionRequests.get(key);
  const evidence = {
    timeframe: timeframe.label,
    historicalWindow: period.range,
    futureWindow: { start: period.range.futureStart, end: period.range.futureEnd },
    evidenceCoverage: signals.coverage,
    goals: goals.map((goal) => ({
      id: goal.id,
      title: goal.title,
      smartDefinition: goal.summary,
      shelfCategories: goal.categories.map((area) => area.title),
    })),
    signals,
  };
  const prompt = buildCoachPrompt(
    `Create an evidence-bound ${timeframe.label} progress visualization.
Analyze the supplied historical window and project the equivalent future window.
Visualize only supplied long-term Goals. Tasks and time logs are evidence signals, never outcomes.
Never invent metrics, percentages, dates, recurrence, completed milestones, or causal claims.
When evidence is insufficient, use null and state exactly what is missing.
Return strict JSON only:
{"futureYou":{"projectedDate":string|null,"confidence":number|null,"outcomes":[string],"assessment":"short evidence paragraph"},"goals":[{"id":"exact supplied id","progress":number|null,"estimatedCompletion":string|null,"confidence":number|null,"assessment":"evidence-based","recommendation":"specific change","journey":["Today","milestone","goal"],"milestones":["..."]}],"coachObservation":"objective cross-SHELF observation"}`,
    evidence,
    6200
  );
  const request = askCoach(
    prompt,
    [{ role: 'user', text: 'Create the requested visualization. Return JSON only.' }],
    { maxOutputTokens: 1600 }
  )
    .then((text) => parseProjection(text, goals, fallback))
    .finally(() => projectionRequests.delete(key));
  projectionRequests.set(key, request);
  return request;
}

function emptyEvidenceDay(date) {
  return {
    date,
    areaMinutes: { S: 0, H: 0, E: 0, L: 0, F: 0 },
    totalMinutes: 0,
    todoistScheduled: 0,
    todoistCompleted: 0,
    sessionCompleted: false,
  };
}

function validDateKey(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value || '')) ? value : null;
}

function buildEvidenceWeeks(entries, history, sessions, projectIds, startDate, endDate) {
  const days = new Map();
  const dayFor = (date) => {
    if (!days.has(date)) days.set(date, emptyEvidenceDay(date));
    return days.get(date);
  };
  for (const entry of entries || []) {
    const date = validDateKey(format(new Date(entry.start), 'yyyy-MM-dd'));
    if (!date || date < startDate || date > endDate) continue;
    const code = Object.entries(projectIds || {}).find(
      ([, projectId]) => projectId && String(projectId) === String(entry.project_id)
    )?.[0];
    const entryMinutes = minutes([entry]);
    const day = dayFor(date);
    day.totalMinutes += entryMinutes;
    if (code && day.areaMinutes[code] !== undefined) day.areaMinutes[code] += entryMinutes;
  }
  for (const item of history || []) {
    const date = validDateKey(item.date);
    if (!date || date < startDate || date > endDate) continue;
    dayFor(date).todoistCompleted = Math.max(0, Number(item.tasksCompleted) || 0);
  }
  for (const session of sessions || []) {
    const date = validDateKey(session.date);
    if (!date || date < startDate || date > endDate) continue;
    const day = dayFor(date);
    day.sessionCompleted = Boolean(session.complete);
    day.todoistScheduled = Math.max(day.todoistScheduled, session.commitments?.length || 0);
  }
  const weeks = new Map();
  for (const day of days.values()) {
    const weekStart = format(startOfWeek(parseISO(day.date), { weekStartsOn: 1 }), 'yyyy-MM-dd');
    const week = weeks.get(weekStart) || {
      weekStart,
      weekEnd: format(addDays(parseISO(weekStart), 6), 'yyyy-MM-dd'),
      days: {},
      updatedAt: new Date().toISOString(),
    };
    week.days[day.date] = day;
    weeks.set(weekStart, week);
  }
  return [...weeks.values()];
}

function mergeEvidenceWeeks(existing, incoming) {
  const merged = new Map((existing || []).map((week) => [week.weekStart, {
    ...week,
    days: { ...(week.days || {}) },
  }]));
  for (const week of incoming || []) {
    const current = merged.get(week.weekStart);
    merged.set(week.weekStart, {
      ...(current || {}),
      ...week,
      days: { ...(current?.days || {}), ...(week.days || {}) },
      updatedAt: new Date().toISOString(),
    });
  }
  return [...merged.values()].sort((a, b) => b.weekStart.localeCompare(a.weekStart));
}

function isActiveDay(day) {
  return Boolean(
    day.totalMinutes
    || day.todoistScheduled
    || day.todoistCompleted
    || day.sessionCompleted
  );
}

function activeWeekCount(weeks) {
  return weeks.filter((week) => Object.values(week.days || {}).some(isActiveDay)).length;
}

function aggregateEvidence(weeks, startDate, endDate) {
  const areaMinutes = { S: 0, H: 0, E: 0, L: 0, F: 0 };
  const recordedDates = [];
  let tasksCompleted = 0;
  let tasksScheduled = 0;
  let completedSessions = 0;
  for (const week of weeks) {
    for (const day of Object.values(week.days || {})) {
      if (day.date < startDate || day.date > endDate || !isActiveDay(day)) continue;
      recordedDates.push(day.date);
      tasksCompleted += Number(day.todoistCompleted) || 0;
      tasksScheduled += Number(day.todoistScheduled) || 0;
      completedSessions += day.sessionCompleted ? 1 : 0;
      for (const code of Object.keys(areaMinutes)) {
        areaMinutes[code] += Number(day.areaMinutes?.[code]) || 0;
      }
    }
  }
  const roundedAreas = Object.fromEntries(
    Object.entries(areaMinutes).map(([code, value]) => [code, Math.round(value)])
  );
  const strongestCode = Object.entries(roundedAreas).sort((a, b) => b[1] - a[1])[0]?.[0];
  const uniqueDates = [...new Set(recordedDates)].sort();
  return {
    evidenceWindowDays: differenceInCalendarDays(parseISO(endDate), parseISO(startDate)) + 1,
    totalMinutes: Object.values(roundedAreas).reduce((sum, value) => sum + value, 0),
    areaMinutes: roundedAreas,
    strongestArea: GOAL_AREAS.find((area) => area.code === strongestCode)?.title || null,
    tasksCompleted,
    tasksScheduled,
    completedSessions,
    recordedDays: uniqueDates.length,
    coverage: {
      start: uniqueDates[0] || null,
      end: uniqueDates.at(-1) || null,
      recordedDays: uniqueDates.length,
    },
  };
}

function recordTime(record, field) {
  return Date.parse(record?.[field] || '') || 0;
}

function isMetricsFresh(record) {
  return record?.metricsUpdatedAt?.slice(0, 10) === format(new Date(), 'yyyy-MM-dd');
}

function isCoachFresh(record) {
  return recordTime(record, 'coachExpiresAt') > Date.now();
}

function freshnessLabel(value, fallback) {
  if (!value) return fallback;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return fallback;
  if (format(date, 'yyyy-MM-dd') === format(new Date(), 'yyyy-MM-dd')) return 'today';
  return `${formatDistanceToNowStrict(date)} ago`;
}

function safeRecord(record) {
  return JSON.parse(JSON.stringify(record));
}

function VisualizeLoading() {
  return (
    <div className="future-loading compact">
      <div className="future-loading-line" />
      <div className="future-loading-cards"><span /><span /></div>
      <p>Building the first evidence snapshot…</p>
    </div>
  );
}

function TimeframeStrip({
  current,
  onSelect,
  activeWeeks,
  period,
  metricsUpdatedAt,
  coachGeneratedAt,
  refreshing,
  error,
}) {
  return (
    <section className="visualize-timeframe-shell">
      <nav className="visualize-timeframe-strip" aria-label="Visualization timeframe">
        {TIMEFRAMES.map((item) => {
          const locked = item.minWeeks > activeWeeks;
          return (
            <button
              type="button"
              className={item.id === current.id ? 'is-active' : ''}
              onClick={() => onSelect(item.id)}
              aria-pressed={item.id === current.id}
              key={item.id}
            >
              {locked && <IconLock size={10} />}
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
      <div className="visualize-timeframe-context">
        <div>
          <span>Observed</span>
          <strong>{shortRange(period.range.historicalStart, period.range.historicalEnd)}</strong>
        </div>
        <i />
        <div>
          <span>Projected</span>
          <strong>{shortRange(period.range.futureStart, period.range.futureEnd)}</strong>
        </div>
        <div className={`visualize-freshness ${refreshing ? 'is-refreshing' : ''}`}>
          <IconCloudCheck size={13} />
          <p>
            <span>Metrics {freshnessLabel(metricsUpdatedAt, 'preparing')}</span>
            <small>Coach {freshnessLabel(coachGeneratedAt, 'preparing')}</small>
          </p>
        </div>
      </div>
      {error && <p className="visualize-cache-warning">{error}</p>}
    </section>
  );
}

export default function Visualize() {
  const { uid, settings } = useApp();
  const { goalId } = useParams();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const timeframe = timeframeById(searchParams.get('range'));
  const period = useMemo(() => ({ label: timeframe.label, range: rangeFor(timeframe) }), [timeframe]);
  const [goals, setGoals] = useState([]);
  const [projection, setProjection] = useState(null);
  const [selectedGoalId, setSelectedGoalId] = useState('');
  const [openAreas, setOpenAreas] = useState(new Set());
  const [signals, setSignals] = useState(null);
  const [activeWeeks, setActiveWeeks] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [metricsUpdatedAt, setMetricsUpdatedAt] = useState('');
  const [coachGeneratedAt, setCoachGeneratedAt] = useState('');
  const [cacheError, setCacheError] = useState('');

  useEffect(() => {
    if (!uid) return;
    let active = true;
    const cacheKey = `${uid}:${timeframe.id}`;

    function applyRecord(record) {
      if (!record || !active) return;
      const hydratedGoals = hydrateGoals(record.goals || []);
      setGoals(hydratedGoals);
      setProjection(record.projection || null);
      setSignals(record.signals || null);
      setActiveWeeks(Number(record.availableActiveWeeks) || 0);
      setMetricsUpdatedAt(record.metricsUpdatedAt || '');
      setCoachGeneratedAt(record.coachGeneratedAt || '');
      setOpenAreas(new Set(hydratedGoals.flatMap(
        (goal) => goal.categories.map((area) => area.code)
      )));
      setLoading(false);
    }

    async function persistRecord(record) {
      const clean = safeRecord(record);
      visualizationMemory.set(cacheKey, clean);
      if (active) applyRecord(clean);
      await saveVisualization(uid, timeframe.id, clean);
    }

    async function load() {
      setCacheError('');
      const memoryRecord = visualizationMemory.get(cacheKey);
      if (memoryRecord) applyRecord(memoryRecord);

      const localRecord = memoryRecord || await getCachedVisualization(uid, timeframe.id);
      if (localRecord) {
        visualizationMemory.set(cacheKey, localRecord);
        applyRecord(localRecord);
      } else {
        setLoading(true);
      }

      const remoteRecord = await getVisualization(uid, timeframe.id).catch(() => null);
      let baseRecord = localRecord;
      if (
        remoteRecord
        && (!baseRecord || recordTime(remoteRecord, 'metricsUpdatedAt') >= recordTime(baseRecord, 'metricsUpdatedAt'))
      ) {
        baseRecord = remoteRecord;
        visualizationMemory.set(cacheKey, remoteRecord);
        applyRecord(remoteRecord);
      }

      const persona = await ensurePersonaGoals(uid);
      if (!active) return;
      const currentGoals = collectGoals(persona);
      const goalFingerprint = fingerprintGoals(currentGoals);
      const goalsChanged = goalFingerprint !== baseRecord?.goalFingerprint;
      const metricsFresh = isMetricsFresh(baseRecord);
      const coachFresh = isCoachFresh(baseRecord) && !goalsChanged;

      if (baseRecord && metricsFresh && coachFresh) return;
      setRefreshing(Boolean(baseRecord));

      const evidenceStart = format(subYears(new Date(), 10), 'yyyy-MM-dd');
      const storedWeeks = await getVisualizationEvidence(uid, evidenceStart).catch(() => []);
      if (!active) return;

      const rawRange = timeframe.id === 'month'
        ? period.range
        : {
          historicalStart: format(subDays(new Date(), 6), 'yyyy-MM-dd'),
          historicalEnd: format(new Date(), 'yyyy-MM-dd'),
        };
      const rawDayCount = differenceInCalendarDays(
        parseISO(rawRange.historicalEnd),
        parseISO(rawRange.historicalStart)
      ) + 1;
      const [entries, history, sessions] = await Promise.all([
        getRangeEntries(rawRange.historicalStart, rawRange.historicalEnd).catch(() => []),
        getHistory(uid, Math.min(100, rawDayCount + 10)).catch(() => []),
        getRecentJournalEntries(uid, Math.min(100, rawDayCount + 10)).catch(() => []),
      ]);
      if (!active) return;

      const incomingWeeks = buildEvidenceWeeks(
        entries,
        history,
        sessions,
        settings.togglProjectIds,
        rawRange.historicalStart,
        rawRange.historicalEnd
      );
      const mergedWeeks = mergeEvidenceWeeks(storedWeeks, incomingWeeks);
      await Promise.all(incomingWeeks.map((week) => {
        const merged = mergedWeeks.find((item) => item.weekStart === week.weekStart);
        return saveVisualizationEvidenceWeek(uid, merged);
      })).catch(() => {});
      if (!active) return;

      const availableActiveWeeks = activeWeekCount(mergedWeeks);
      setActiveWeeks(availableActiveWeeks);
      const locked = timeframe.minWeeks > availableActiveWeeks;
      const now = new Date().toISOString();

      if (locked) {
        const lockedRecord = {
          schemaVersion: CACHE_VERSION,
          timeframe: timeframe.id,
          range: period.range,
          goals: serializeGoals(currentGoals),
          goalFingerprint,
          projection: null,
          signals: null,
          availableActiveWeeks,
          metricsUpdatedAt: now,
          coachGeneratedAt: baseRecord?.coachGeneratedAt || null,
          coachExpiresAt: baseRecord?.coachExpiresAt || null,
        };
        await persistRecord(lockedRecord).catch(() => {});
        setRefreshing(false);
        setLoading(false);
        return;
      }

      const nextSignals = aggregateEvidence(
        mergedWeeks,
        period.range.historicalStart,
        period.range.historicalEnd
      );
      const fallback = fallbackProjection(currentGoals, nextSignals, period);
      const displayedProjection = baseRecord?.projection && !goalsChanged
        ? mergeDailyMetrics(baseRecord.projection, fallback)
        : fallback;
      const metricsRecord = {
        schemaVersion: CACHE_VERSION,
        timeframe: timeframe.id,
        range: period.range,
        goals: serializeGoals(currentGoals),
        goalFingerprint,
        projection: displayedProjection,
        signals: nextSignals,
        availableActiveWeeks,
        metricsUpdatedAt: now,
        coachGeneratedAt: baseRecord?.coachGeneratedAt || null,
        coachExpiresAt: baseRecord?.coachExpiresAt || null,
      };
      await persistRecord(metricsRecord).catch(() => {});
      if (!active) return;

      if (!currentGoals.length) {
        setRefreshing(false);
        return;
      }

      if (coachFresh) {
        setRefreshing(false);
        return;
      }

      try {
        const coachedProjection = await prepareProjection(
          uid,
          timeframe,
          currentGoals,
          nextSignals,
          period,
          fallback
        );
        if (!active) return;
        const generatedAt = new Date();
        await persistRecord({
          ...metricsRecord,
          projection: coachedProjection,
          coachGeneratedAt: generatedAt.toISOString(),
          coachExpiresAt: addDays(generatedAt, COACH_CACHE_DAYS).toISOString(),
        });
      } catch {
        if (active) setCacheError('Saved evidence is visible. Coach analysis will retry later.');
      } finally {
        if (active) setRefreshing(false);
      }
    }

    load().catch(() => {
      if (!active) return;
      setRefreshing(false);
      setLoading(false);
      setCacheError('Using the latest saved visualization while connections recover.');
    });
    return () => { active = false; };
  }, [
    period,
    settings.togglProjectIds,
    timeframe,
    uid,
  ]);

  useEffect(() => {
    if (!goals.length) return;
    const initialGoal = goalId && goals.some((goal) => goal.id === goalId)
      ? goalId
      : goals[0].id;
    setSelectedGoalId(initialGoal);
  }, [goalId, goals]);

  const selectedGoal = goals.find((goal) => goal.id === selectedGoalId) || goals[0];
  const selectedProjection = projection?.goals?.find((goal) => goal.id === selectedGoal?.id);
  const detailGoal = goalId ? goals.find((goal) => goal.id === goalId) : null;
  const detailProjection = projection?.goals?.find((goal) => goal.id === detailGoal?.id);
  const locked = timeframe.minWeeks > activeWeeks;
  const groupedGoals = useMemo(() => GOAL_AREAS.map((area) => ({
    ...area,
    goals: goals.filter((goal) => goal.categories.some((category) => category.code === area.code)),
  })), [goals]);

  function selectTimeframe(id) {
    const next = new URLSearchParams(searchParams);
    next.set('range', id);
    setSearchParams(next);
  }

  function toggleArea(code) {
    setOpenAreas((current) => {
      const next = new Set(current);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });
  }

  const chrome = (
    <TimeframeStrip
      current={timeframe}
      onSelect={selectTimeframe}
      activeWeeks={activeWeeks}
      period={period}
      metricsUpdatedAt={metricsUpdatedAt}
      coachGeneratedAt={coachGeneratedAt}
      refreshing={refreshing}
      error={cacheError}
    />
  );

  if (loading) {
    return (
      <div className="visualize-page page-frame">
        <header className="compact-route-title"><h1>Visualize</h1></header>
        {chrome}
        <VisualizeLoading />
      </div>
    );
  }

  if (locked) {
    const remaining = Math.max(0, timeframe.minWeeks - activeWeeks);
    return (
      <div className="visualize-page page-frame">
        <header className="compact-route-title"><h1>Visualize</h1></header>
        {chrome}
        <section className="future-locked">
          <span><IconLock size={21} /></span>
          <p className="eyebrow">{timeframe.label} visualization</p>
          <h2>Evidence before prediction.</h2>
          <p>
            This horizon unlocks after {timeframe.minWeeks} active weeks. SHELF has recorded
            {' '}{activeWeeks}; {remaining} more {remaining === 1 ? 'week is' : 'weeks are'} needed.
          </p>
          <div><i style={{ width: `${Math.min(100, (activeWeeks / timeframe.minWeeks) * 100)}%` }} /></div>
        </section>
      </div>
    );
  }

  if (!goals.length) {
    return (
      <div className="visualize-page page-frame">
        <header className="compact-route-title"><h1>Visualize</h1></header>
        {chrome}
        <section className="future-empty">
          <IconTargetArrow size={28} />
          <h2>No long-term Goals are defined.</h2>
          <p>Add SMART Goal memories inside Persona. Visualize only projects real Goals.</p>
          <button type="button" className="gold-button" onClick={() => navigate('/persona')}>Open Persona <IconArrowRight size={17} /></button>
        </section>
      </div>
    );
  }

  if (detailGoal && detailProjection) {
    return (
      <div className="goal-detail-page page-frame">
        {chrome}
        <button
          type="button"
          className="goal-detail-back"
          onClick={() => navigate(`/visualize?range=${timeframe.id}`)}
        >
          <IconArrowLeft size={17} /> All Goals
        </button>
        <section className="goal-detail-hero">
          <img src={futureHorizon} alt="" />
          <div className="goal-detail-hero-overlay">
            <div className="goal-category-row">
              {detailGoal.categories.map((area) => <span key={area.code} style={{ '--area-color': area.color }}>{area.title}</span>)}
            </div>
            <h1>{detailGoal.title}</h1>
            <p>{detailGoal.summary}</p>
          </div>
        </section>
        <section className="goal-detail-prediction">
          <p className="eyebrow">{timeframe.label} coach prediction</p>
          <div><strong>{detailProjection.progress ?? '—'}{detailProjection.progress !== null && '%'}</strong><span>Goal progress</span></div>
          <div><strong>{detailProjection.confidence ?? '—'}{detailProjection.confidence !== null && '%'}</strong><span>Confidence</span></div>
          <p>{detailProjection.assessment}</p>
        </section>
        <Journey goal={detailGoal} projection={detailProjection} />
        <div className="goal-detail-grid">
          <section>
            <p className="eyebrow">Milestones</p>
            <div className="detail-milestones">
              {(detailProjection.milestones || []).map((milestone, index) => <div key={milestone}><span>0{index + 1}</span><p>{milestone}</p></div>)}
            </div>
          </section>
          <section>
            <p className="eyebrow">Live evidence</p>
            <div className="detail-metrics">
              {(detailProjection.currentMetrics || []).map((metric) => <div key={metric.label}><span>{metric.label}</span><strong>{metric.value}</strong></div>)}
            </div>
          </section>
        </div>
        <section className="goal-history">
          <p className="eyebrow">Historical evidence</p>
          <div><span>Selected window</span><strong>{signals?.evidenceWindowDays || 0} days</strong></div>
          <div><span>Days with evidence</span><strong>{signals?.recordedDays || 0}</strong></div>
          <div><span>Tracked time</span><strong>{formatDuration(signals?.totalMinutes)}</strong></div>
          <div><span>Completed sessions</span><strong>{signals?.completedSessions || 0}</strong></div>
          <div><span>Todoist completions</span><strong>{signals?.tasksCompleted || 0}</strong></div>
        </section>
        <section className="goal-detail-recommendation">
          <p className="eyebrow">Coach recommendation</p>
          <h2>{detailProjection.recommendation}</h2>
        </section>
      </div>
    );
  }

  if (!projection) {
    return (
      <div className="visualize-page page-frame">
        <header className="compact-route-title"><h1>Visualize</h1></header>
        {chrome}
        <VisualizeLoading />
      </div>
    );
  }

  return (
    <div className="visualize-page page-frame">
      <header className="compact-route-title"><h1>Visualize</h1></header>
      {chrome}
      <section className="future-you-hero">
        <img src={futureHorizon} alt="" />
        <div className="future-you-content">
          <p className="eyebrow">{timeframe.label} · Future You</p>
          <div className="future-you-meta">
            <div><span>Future window</span><strong>{projection.futureYou.projectedDate || format(parseISO(period.range.futureEnd), 'MMMM yyyy')}</strong></div>
            <div><span>Confidence</span><strong>{projection.futureYou.confidence ?? '—'}{projection.futureYou.confidence !== null && '%'}</strong></div>
            <div><span>Evidence days</span><strong>{signals?.recordedDays || 0}</strong></div>
          </div>
          <h2>If this pattern continues:</h2>
          <ul>{(projection.futureYou.outcomes || []).map((outcome) => <li key={outcome}>{outcome}</li>)}</ul>
          <p className="future-assessment">{projection.futureYou.assessment}</p>
        </div>
      </section>
      {selectedGoal && selectedProjection && (
        <Journey
          goal={selectedGoal}
          projection={selectedProjection}
          goals={goals}
          onSelect={setSelectedGoalId}
        />
      )}
      <section className="shelf-goals-section">
        <header>
          <p className="eyebrow">Long-term destinations</p>
          <h2>SHELF Goals</h2>
          <p>{goals.length} separate goals viewed through the {timeframe.label.toLowerCase()} evidence window.</p>
        </header>
        <div className="shelf-goal-groups">
          {groupedGoals.map((area) => {
            const Icon = area.icon;
            const open = openAreas.has(area.code);
            return (
              <section className={`shelf-goal-group ${open ? 'is-open' : ''}`} key={area.code} style={{ '--area-color': area.color }}>
                <button type="button" onClick={() => toggleArea(area.code)} aria-expanded={open}>
                  <span><Icon size={18} />{area.title}</span><small>{area.goals.length}</small><IconChevronDown size={18} />
                </button>
                {open && (
                  <div className="shelf-goal-list">
                    {area.goals.map((goal) => {
                      const result = projection.goals.find((item) => item.id === goal.id) || fallbackProjection([goal], signals, period).goals[0];
                      return (
                        <article
                          className="future-goal-card"
                          key={goal.id}
                          role="button"
                          tabIndex={0}
                          onClick={() => navigate(`/visualize/${encodeURIComponent(goal.id)}?range=${timeframe.id}`)}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter' || event.key === ' ') {
                              event.preventDefault();
                              navigate(`/visualize/${encodeURIComponent(goal.id)}?range=${timeframe.id}`);
                            }
                          }}
                        >
                          <header>
                            <div>
                              <span className="goal-area-label"><Icon size={12} />{area.title}</span>
                              <h3>{goal.title}</h3>
                            </div>
                            <IconArrowRight size={17} />
                          </header>
                          <div className="future-goal-progress"><span><i style={{ width: `${result.progress || 0}%` }} /></span><strong>{result.progress ?? '—'}{result.progress !== null && '%'}</strong></div>
                          <div className="future-goal-facts">
                            <div><span>Estimated completion</span><strong>{result.estimatedCompletion || 'Insufficient evidence'}</strong></div>
                            <div><span>Confidence</span><strong>{result.confidence ?? '—'}{result.confidence !== null && '%'}</strong></div>
                          </div>
                          <p>{result.assessment}</p>
                          <div className="future-goal-metrics">
                            {(result.currentMetrics || []).slice(0, 3).map((metric) => <span key={metric.label}><small>{metric.label}</small>{metric.value}</span>)}
                          </div>
                          <footer><span>Recommendation</span><p>{result.recommendation}</p></footer>
                        </article>
                      );
                    })}
                    {!area.goals.length && <p className="shelf-goal-empty">No Goals are currently connected to {area.title}.</p>}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      </section>
      <section className="future-coach-observation">
        <span><IconBrain size={18} /></span>
        <div><p className="eyebrow">Coach observation</p><h2>{projection.coachObservation}</h2></div>
      </section>
    </div>
  );
}

function Journey({ goal, projection, goals = [], onSelect }) {
  return (
    <section className="journey-section">
      <header>
        <div><p className="eyebrow">Journey</p><h2>{goal.title}</h2></div>
        {goals.length > 1 && (
          <div className="journey-goal-selector">
            {goals.map((item) => <button type="button" key={item.id} className={item.id === goal.id ? 'is-active' : ''} onClick={() => onSelect(item.id)}>{item.title}</button>)}
          </div>
        )}
      </header>
      <div className="journey-path">
        {(projection.journey || ['Today', goal.title]).map((milestone, index, all) => (
          <div className={index === 0 ? 'is-today' : index === all.length - 1 ? 'is-destination' : ''} key={`${milestone}-${index}`}>
            <span>{index === 0 ? 'Now' : String(index).padStart(2, '0')}</span>
            <i />
            <p>{milestone}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
