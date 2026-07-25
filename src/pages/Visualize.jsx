import { useEffect, useMemo, useState } from 'react';
import {
  IconArrowLeft,
  IconArrowRight,
  IconBrain,
  IconChevronDown,
  IconHeart,
  IconHeartbeat,
  IconMountain,
  IconSparkles,
  IconTargetArrow,
  IconWallet,
} from '@tabler/icons-react';
import { format, subDays } from 'date-fns';
import { useNavigate, useParams } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { getHistory, getRecentJournalEntries } from '../lib/data';
import { ensurePersonaGoals } from '../lib/personaGoals';
import { getRangeEntries } from '../lib/toggl';
import { askCoach } from '../lib/coach';
import futureHorizon from '../assets/future-horizon.webp';

const projectionCache = new Map();
const projectionRequests = new Map();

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

function minutes(entries = []) {
  return Math.round(entries.reduce((total, entry) => total + Math.max(0, entry.duration) / 60, 0));
}

function formatDuration(totalMinutes) {
  const hours = Math.floor(totalMinutes / 60);
  const remainder = totalMinutes % 60;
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

function explicitProgress(text) {
  const match = String(text || '').match(/\b(\d{1,3})\s*%/);
  if (!match) return null;
  return Math.min(100, Number(match[1]));
}

function explicitDate(text) {
  return String(text || '').match(/\b(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+20\d{2}\b/i)?.[0] || null;
}

function fallbackProjection(goals, signals) {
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
        ? `${formatDuration(categoryMinutes)} was tracked in related SHELF areas during the evidence window. The Persona definition does not yet provide enough historical checkpoints to verify the completion rate.`
        : 'There is not enough category-linked time or milestone history to establish a reliable trajectory.',
      currentMetrics: [
        { label: 'Related time', value: formatDuration(categoryMinutes) },
        { label: 'Completed sessions', value: String(signals.completedSessions) },
        { label: 'Recorded task completions', value: String(signals.tasksCompleted) },
      ],
      recommendation: progress === null || !estimatedCompletion
        ? 'Add a measurable current value, target, and deadline to this Goal in Persona.'
        : 'Record the next milestone result so the projection can be recalibrated from evidence.',
      journey: ['Today', 'Establish the next measurable milestone', goal.title],
      milestones: ['Define current baseline', 'Record first milestone result'],
    };
  });
  const knownDates = goalResults.map((goal) => goal.estimatedCompletion).filter(Boolean);
  const knownConfidence = goalResults.map((goal) => goal.confidence).filter(Number.isFinite);
  return {
    futureYou: {
      projectedDate: knownDates[0] || null,
      confidence: knownConfidence.length
        ? Math.round(knownConfidence.reduce((sum, value) => sum + value, 0) / knownConfidence.length)
        : null,
      outcomes: goals.slice(0, 5).map((goal) => goal.title),
      assessment: `The current evidence contains ${signals.completedSessions} completed coaching sessions, ${signals.tasksCompleted} recorded task completions, and ${formatDuration(signals.totalMinutes)} of tracked time. Goal projections remain limited wherever Persona lacks explicit milestones and deadlines.`,
    },
    goals: goalResults,
    coachObservation: `SHELF time is currently strongest in ${signals.strongestArea || 'no classified area'}. This is an allocation signal, not proof of Goal completion; future sessions should continue collecting milestone results.`,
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
          progress: generated.progress !== null && generated.progress !== undefined && Number.isFinite(Number(generated.progress))
            ? Math.min(100, Number(generated.progress))
            : base.progress,
          confidence: generated.confidence !== null && generated.confidence !== undefined && Number.isFinite(Number(generated.confidence))
            ? Math.min(100, Number(generated.confidence))
            : base.confidence,
          currentMetrics: Array.isArray(generated.currentMetrics) ? generated.currentMetrics.slice(0, 5) : base.currentMetrics,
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

function prepareProjection(goals, signals, fallback) {
  const key = JSON.stringify({
    goals: goals.map((goal) => [goal.id, goal.title, goal.summary]),
    signals,
  });
  if (projectionCache.has(key)) return Promise.resolve(projectionCache.get(key));
  if (projectionRequests.has(key)) return projectionRequests.get(key);
  const evidence = {
    currentDate: format(new Date(), 'yyyy-MM-dd'),
    goals: goals.map((goal) => ({
      id: goal.id,
      title: goal.title,
      smartDefinition: goal.summary,
      shelfCategories: goal.categories.map((area) => area.title),
    })),
    signals,
  };
  const prompt = `You are the projection engine for a private Life Operating System.
Visualize ONLY the supplied long-term Goals. Daily tasks are evidence signals, never outcomes or goal cards.
Every claim must be grounded in supplied evidence. Never invent body metrics, revenue, percentages, dates, recurrence, milestones already completed, or causal claims.
When evidence is insufficient, use null for progress/date/confidence and state exactly what is missing.
Journeys may decompose a stated Goal into reasonable future milestones, but must not claim they are complete.
Coach language is calm, objective, concise, and never motivational.
Return strict JSON only:
{"futureYou":{"projectedDate":string|null,"confidence":number|null,"outcomes":[string],"assessment":"short evidence paragraph"},"goals":[{"id":"exact supplied id","progress":number|null,"estimatedCompletion":string|null,"confidence":number|null,"assessment":"evidence-based","currentMetrics":[{"label":"...","value":"..."}],"recommendation":"specific change","journey":["Today","milestone","goal"],"milestones":["..."]}],"coachObservation":"objective cross-SHELF observation"}

EVIDENCE:
${JSON.stringify(evidence)}`;
  const request = askCoach(prompt, [{ role: 'user', text: 'Create the evidence-bound projection. Return JSON only.' }], { maxOutputTokens: 1600 })
    .then((text) => parseProjection(text, goals, fallback))
    .catch(() => fallback)
    .then((projection) => {
      projectionCache.set(key, projection);
      return projection;
    })
    .finally(() => projectionRequests.delete(key));
  projectionRequests.set(key, request);
  return request;
}

function VisualizeLoading() {
  return (
    <div className="future-loading">
      <div className="future-loading-hero" />
      <div className="future-loading-line" />
      <div className="future-loading-cards"><span /><span /></div>
      <p>Projecting from recorded evidence…</p>
    </div>
  );
}

export default function Visualize() {
  const { uid, settings } = useApp();
  const { goalId } = useParams();
  const navigate = useNavigate();
  const [goals, setGoals] = useState([]);
  const [projection, setProjection] = useState(null);
  const [selectedGoalId, setSelectedGoalId] = useState('');
  const [openAreas, setOpenAreas] = useState(new Set());
  const [signals, setSignals] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!uid) return;
    let active = true;
    (async () => {
      setLoading(true);
      const end = new Date();
      const start = subDays(end, 89);
      const [persona, history, entries, sessions] = await Promise.all([
        ensurePersonaGoals(uid),
        getHistory(uid, 90),
        getRangeEntries(format(start, 'yyyy-MM-dd'), format(end, 'yyyy-MM-dd')).catch(() => []),
        getRecentJournalEntries(uid, 90).catch(() => []),
      ]);
      if (!active) return;
      const personaGoals = collectGoals(persona);
      const areaMinutes = Object.fromEntries(GOAL_AREAS.map((area) => [area.code, 0]));
      for (const entry of entries || []) {
        const code = Object.entries(settings.togglProjectIds || {}).find(
          ([, projectId]) => projectId && String(projectId) === String(entry.project_id)
        )?.[0];
        if (code && areaMinutes[code] !== undefined) areaMinutes[code] += Math.max(0, entry.duration) / 60;
      }
      const strongestCode = Object.entries(areaMinutes).sort((a, b) => b[1] - a[1])[0]?.[0];
      const progressSignals = {
        evidenceWindowDays: 90,
        totalMinutes: minutes(entries),
        areaMinutes: Object.fromEntries(Object.entries(areaMinutes).map(([code, value]) => [code, Math.round(value)])),
        strongestArea: GOAL_AREAS.find((area) => area.code === strongestCode)?.title || null,
        tasksCompleted: history.reduce((sum, day) => sum + (day.tasksCompleted || 0), 0),
        completedSessions: sessions.filter((session) => session.complete).length,
        recordedDays: history.length,
      };
      setGoals(personaGoals);
      setSignals(progressSignals);
      if (!personaGoals.length) {
        setProjection(null);
        setLoading(false);
        return;
      }
      const fallback = fallbackProjection(personaGoals, progressSignals);
      const prepared = await prepareProjection(personaGoals, progressSignals, fallback);
      if (!active) return;
      setProjection(prepared);
      const initialGoal = goalId && personaGoals.some((goal) => goal.id === goalId)
        ? goalId
        : personaGoals[0].id;
      setSelectedGoalId(initialGoal);
      setOpenAreas(new Set(personaGoals.flatMap((goal) => goal.categories.map((area) => area.code))));
      setLoading(false);
    })();
    return () => { active = false; };
  }, [goalId, settings.togglProjectIds, uid]);

  const selectedGoal = goals.find((goal) => goal.id === selectedGoalId) || goals[0];
  const selectedProjection = projection?.goals.find((goal) => goal.id === selectedGoal?.id);
  const detailGoal = goalId ? goals.find((goal) => goal.id === goalId) : null;
  const detailProjection = projection?.goals.find((goal) => goal.id === detailGoal?.id);

  const groupedGoals = useMemo(() => GOAL_AREAS.map((area) => ({
    ...area,
    goals: goals.filter((goal) => goal.categories.some((category) => category.code === area.code)),
  })), [goals]);

  function toggleArea(code) {
    setOpenAreas((current) => {
      const next = new Set(current);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });
  }

  if (loading) {
    return (
      <div className="visualize-page page-frame">
        <header className="compact-page-header"><p className="eyebrow">Who you are becoming</p><h1>Visualize</h1><p>Opening a window into your future.</p></header>
        <VisualizeLoading />
      </div>
    );
  }

  if (!goals.length) {
    return (
      <div className="visualize-page page-frame">
        <header className="compact-page-header"><p className="eyebrow">Who you are becoming</p><h1>Visualize</h1><p>Goals define the destination.</p></header>
        <section className="future-empty">
          <IconTargetArrow size={28} />
          <h2>No long-term Goals are defined.</h2>
          <p>Add SMART Goal memories inside the Goals section of Persona. Visualize will only project real Goals—it will never substitute tasks or placeholder outcomes.</p>
          <button type="button" className="gold-button" onClick={() => navigate('/persona')}>Open Persona <IconArrowRight size={17} /></button>
        </section>
      </div>
    );
  }

  if (detailGoal && detailProjection) {
    return (
      <div className="goal-detail-page page-frame">
        <button type="button" className="goal-detail-back" onClick={() => navigate('/visualize')}><IconArrowLeft size={17} /> All Goals</button>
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
          <p className="eyebrow">Coach prediction</p>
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
            <p className="eyebrow">Supporting metrics</p>
            <div className="detail-metrics">
              {(detailProjection.currentMetrics || []).map((metric) => <div key={metric.label}><span>{metric.label}</span><strong>{metric.value}</strong></div>)}
            </div>
          </section>
        </div>

        <section className="goal-history">
          <p className="eyebrow">Historical evidence</p>
          <div><span>Evidence window</span><strong>{signals.evidenceWindowDays} days</strong></div>
          <div><span>Tracked time</span><strong>{formatDuration(signals.totalMinutes)}</strong></div>
          <div><span>Completed sessions</span><strong>{signals.completedSessions}</strong></div>
          <div><span>Recorded task completions</span><strong>{signals.tasksCompleted}</strong></div>
        </section>

        <section className="goal-detail-recommendation">
          <p className="eyebrow">Coach recommendation</p>
          <h2>{detailProjection.recommendation}</h2>
        </section>
      </div>
    );
  }

  return (
    <div className="visualize-page page-frame">
      <header className="compact-page-header">
        <p className="eyebrow">Who you are becoming</p>
        <h1>Visualize</h1>
        <p>If you continue making decisions like today, who will you become?</p>
      </header>

      <section className="future-you-hero">
        <img src={futureHorizon} alt="" />
        <div className="future-you-content">
          <p className="eyebrow">Future You</p>
          <div className="future-you-meta">
            <div><span>Projected date</span><strong>{projection.futureYou.projectedDate || 'Evidence forming'}</strong></div>
            <div><span>Confidence</span><strong>{projection.futureYou.confidence ?? '—'}{projection.futureYou.confidence !== null && '%'}</strong></div>
          </div>
          <h2>If your present consistency continues:</h2>
          <ul>{projection.futureYou.outcomes.map((outcome) => <li key={outcome}>{outcome}</li>)}</ul>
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
          <p>{goals.length} separate goals, organized by the category saved in Persona.</p>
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
                      const result = projection.goals.find((item) => item.id === goal.id) || {
                        progress: null,
                        estimatedCompletion: null,
                        confidence: null,
                        assessment: 'Projection evidence is still being prepared for this goal.',
                        currentMetrics: [],
                        recommendation: 'Add a measurable baseline, target, and deadline in Persona.',
                      };
                      return (
                        <article
                          className="future-goal-card"
                          key={goal.id}
                          role="button"
                          tabIndex={0}
                          onClick={() => navigate(`/visualize/${encodeURIComponent(goal.id)}`)}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter' || event.key === ' ') {
                              event.preventDefault();
                              navigate(`/visualize/${encodeURIComponent(goal.id)}`);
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
