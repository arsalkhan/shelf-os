import { useEffect, useMemo, useState } from 'react';
import { IconArrowUpRight, IconBrain, IconHeartbeat, IconTrendingUp } from '@tabler/icons-react';
import { format, subDays, subYears } from 'date-fns';
import { useApp } from '../context/AppContext';
import { getHistory, getPersona } from '../lib/data';
import { getRangeEntries } from '../lib/toggl';

const RANGES = [
  { label: 'Daily', days: 1 },
  { label: 'Weekly', days: 7 },
  { label: 'Monthly', days: 30 },
  { label: 'Yearly', days: 365 },
  { label: '5 Years', years: 5 },
  { label: '10 Years', years: 10 },
];

const FALLBACK_GOALS = [
  { title: 'Health', content: 'Build strength, energy, and a body that supports ambitious work.', icon: IconHeartbeat },
  { title: 'Income', content: 'Grow a focused independent business with durable monthly revenue.', icon: IconTrendingUp },
  { title: 'Learning', content: 'Turn deliberate practice into visible professional mastery.', icon: IconBrain },
];

function collectGoals(persona) {
  const columns = persona?.board?.columns || [];
  const cards = columns
    .filter((column) => /goal|vision|project|health|career/i.test(column.title))
    .flatMap((column) => column.cards || [])
    .slice(0, 6);
  return cards.length ? cards.map((card, index) => ({ ...card, icon: FALLBACK_GOALS[index % FALLBACK_GOALS.length].icon })) : FALLBACK_GOALS;
}

function entryMinutes(entries = []) {
  return Math.round(entries.reduce((sum, entry) => sum + Math.max(0, entry.duration) / 60, 0));
}

export default function Visualize() {
  const { uid, settings } = useApp();
  const [rangeIndex, setRangeIndex] = useState(2);
  const [persona, setPersona] = useState({});
  const [history, setHistory] = useState([]);
  const [trackedMinutes, setTrackedMinutes] = useState(0);
  const [loading, setLoading] = useState(true);

  const range = RANGES[rangeIndex];
  useEffect(() => {
    if (!uid) return;
    let active = true;
    (async () => {
      setLoading(true);
      const end = new Date();
      const start = range.years ? subYears(end, range.years) : subDays(end, range.days - 1);
      const [personaData, historyData, entries] = await Promise.all([
        getPersona(uid),
        getHistory(uid, Math.min(range.days || range.years * 365, 500)),
        settings.togglWorkspaceId
          ? getRangeEntries(format(start, 'yyyy-MM-dd'), format(end, 'yyyy-MM-dd')).catch(() => [])
          : [],
      ]);
      if (!active) return;
      setPersona(personaData);
      setHistory(historyData);
      setTrackedMinutes(entryMinutes(entries));
      setLoading(false);
    })();
    return () => { active = false; };
  }, [uid, range.days, range.years, settings.togglWorkspaceId]);

  const goals = useMemo(() => collectGoals(persona), [persona]);
  const completionSignal = history.reduce((total, day) => total + (day.tasksCompleted || 0), 0);

  return (
    <div className="visualize-page page-frame">
      <header className="compact-page-header">
        <p className="eyebrow">Trajectory, not analytics</p>
        <h1>Visualize</h1>
        <p>See where your current choices are taking you.</p>
      </header>

      <div className="range-toggle" role="tablist" aria-label="Visualization range">
        {RANGES.map((item, index) => (
          <button key={item.label} type="button" role="tab" aria-selected={rangeIndex === index} onClick={() => setRangeIndex(index)}>
            {item.label}
          </button>
        ))}
      </div>

      <section className="trajectory-intro">
        <div><span>Direction</span><strong>{completionSignal ? 'Compounding' : 'Calibrating'}</strong></div>
        <div><span>Time invested</span><strong>{Math.floor(trackedMinutes / 60)}h {trackedMinutes % 60}m</strong></div>
        <p>{loading ? 'Reading your progress signals…' : `${goals.length} long-term directions are currently visible to your coach.`}</p>
      </section>

      <div className="goal-card-stack">
        {goals.map((goal, index) => {
          const Icon = goal.icon || IconTrendingUp;
          const progress = Math.min(92, 28 + completionSignal * 2 + index * 11);
          const confidence = Math.min(94, 68 + Math.round(trackedMinutes / 180) + index * 3);
          return (
            <article className="goal-card" key={goal.id || goal.title} style={{ '--goal-progress': `${progress}%` }}>
              <header>
                <span className="goal-icon"><Icon size={20} /></span>
                <div><p>Long-term direction</p><h2>{goal.title}</h2></div>
                <IconArrowUpRight size={19} />
              </header>
              <p className="goal-description">{goal.content || 'A direction your coach is actively watching.'}</p>
              <div className="goal-progress"><span><i /></span><div><strong>{progress}%</strong><small>current progress signal</small></div></div>
              <div className="goal-forecast-grid">
                <div><span>Prediction</span><strong>{progress > 70 ? 'Ahead of current pace' : 'Momentum is building'}</strong></div>
                <div><span>Confidence</span><strong>{confidence}%</strong></div>
              </div>
              <div className="goal-recommendation">
                <span>Coach recommendation</span>
                <p>{index === 0 ? 'Protect three focused sessions this week and define one measurable outcome.' : index === 1 ? 'Reduce the goal to one leading behavior you can repeat daily.' : 'Schedule practice before consumption; evidence creates confidence.'}</p>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
