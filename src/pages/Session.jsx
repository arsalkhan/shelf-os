import { useEffect, useMemo, useRef, useState } from 'react';
import {
  IconArrowRight,
  IconBrain,
  IconCheck,
  IconLoader2,
  IconSparkles,
  IconTargetArrow,
} from '@tabler/icons-react';
import { format, subDays } from 'date-fns';
import ActionDock from '../components/ActionDock';
import VoiceTextarea from '../components/VoiceTextarea';
import DailyWorkbook from '../components/DailyWorkbook';
import { useApp } from '../context/AppContext';
import {
  getDailyBrief,
  getHealthDay,
  getJournalEntry,
  getPersona,
  getWorkbook,
  saveHealthDay,
  saveTodayJournalEntry,
  saveWorkbook,
  todayKey,
} from '../lib/data';
import { getTasks } from '../lib/todoist';
import { applyCoachTodoistActions } from '../lib/todoistCommitments';
import { triggerDailyPreparation } from '../lib/agents';
import {
  createCoachReflection,
  createDailyStrategy,
  createTaskPlan,
  createWorkbook,
  ensureWorkbookTasks,
  fallbackCoachingQuestion,
  nextCoachingTurn,
} from '../lib/sessionCoach';
import { primaryGoalFromPersona } from '../lib/goalPriority';

const STAGES = ['Welcome', 'Mind', 'Review', 'Coaching', 'Reflection', 'Strategy', 'Tasks', 'Workbook'];
const MIN_DEEP_QUESTIONS = 6;
const MAX_DEEP_QUESTIONS = 12;

const FALLBACK_BRIEF = {
  welcome: 'I reviewed the latest available evidence and prepared today’s coaching session.',
  observations: ['Today’s session will connect yesterday’s execution with the direction you want to build.'],
  openingQuestions: [
    'What most influenced the gap between what you planned yesterday and what actually happened?',
    'Which choice from yesterday should be repeated or changed today?',
  ],
  themes: [],
  strategySeed: 'Protect meaningful work before reactive work begins.',
  evidenceCoverage: {},
};

const EMPTY_HEALTH = {
  sleep_minutes: '',
  sleep_quality: '',
  energy: '',
  mood: '',
  exercise_minutes: '',
};

function greeting() {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

function deepCount(turns) {
  return turns.filter((turn) => turn.phase === 'deep').length;
}

function compactPersona(persona) {
  return (persona?.board?.columns || []).slice(0, 12).map((column) => ({
    section: column.title,
    items: (column.cards || []).slice(0, 8).map((card) => ({
      title: card.title,
      context: card.content || '',
    })),
  }));
}

export default function Session() {
  const { uid } = useApp();
  const date = todayKey();
  const yesterday = format(subDays(new Date(), 1), 'yyyy-MM-dd');
  const [stage, setStage] = useState('welcome');
  const [brief, setBrief] = useState(FALLBACK_BRIEF);
  const [persona, setPersona] = useState({});
  const [existingTasks, setExistingTasks] = useState([]);
  const [mindDump, setMindDump] = useState('');
  const [health, setHealth] = useState(EMPTY_HEALTH);
  const [turns, setTurns] = useState([]);
  const [reviewIndex, setReviewIndex] = useState(0);
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [reflection, setReflection] = useState(null);
  const [strategy, setStrategy] = useState(null);
  const [taskPlan, setTaskPlan] = useState([]);
  const [workbook, setWorkbook] = useState(null);
  const [loading, setLoading] = useState(true);
  const [thinking, setThinking] = useState(false);
  const [saveState, setSaveState] = useState('');
  const [error, setError] = useState('');
  const workbookTimer = useRef(null);

  const stageIndex = Math.max(0, STAGES.findIndex((item) => item.toLowerCase() === stage));
  const context = useMemo(() => ({
    date,
    brief,
    mindDump,
    health,
    turns,
    reflection,
    strategy,
    tasks: taskPlan,
    existingTasks: existingTasks.map((task) => ({
      id: String(task.id),
      content: task.content,
      description: task.description || '',
      due: task.due,
      priority: task.priority,
      projectId: task.project_id || null,
    })),
    persona: compactPersona(persona),
    primaryGoal: primaryGoalFromPersona(persona),
  }), [date, brief, mindDump, health, turns, reflection, strategy, taskPlan, existingTasks, persona]);

  useEffect(() => {
    if (!uid) return;
    let active = true;
    (async () => {
      const [storedBrief, entry, storedWorkbook, storedHealth, storedPersona, tasks] = await Promise.all([
        getDailyBrief(uid, date).catch(() => null),
        getJournalEntry(uid, date).catch(() => null),
        getWorkbook(uid, date).catch(() => null),
        getHealthDay(uid, date).catch(() => null),
        getPersona(uid).catch(() => ({})),
        getTasks('all').catch(() => []),
      ]);
      if (!active) return;
      setBrief(storedBrief || FALLBACK_BRIEF);
      setPersona(storedPersona || {});
      setExistingTasks(tasks || []);
      setMindDump(entry?.mindDump || entry?.answers?.[0] || '');
      setHealth({ ...EMPTY_HEALTH, ...(storedHealth || {}) });
      setTurns(entry?.coachingTurns || []);
      setReflection(entry?.coachReflection || null);
      setStrategy(entry?.strategy || null);
      setTaskPlan(entry?.generatedTasks || []);
      setReviewIndex(Number(entry?.reviewIndex) || 0);
      setQuestion(
        entry?.currentQuestion
        || storedBrief?.openingQuestions?.[Number(entry?.reviewIndex) || 0]
        || FALLBACK_BRIEF.openingQuestions[0]
      );
      if (storedWorkbook) {
        const todayTasks = (tasks || []).filter((task) => (
          String(task.due?.date || task.due?.datetime || '').startsWith(date)
        ));
        const revenueTasks = (tasks || []).filter((task) => (
          /\b(sale|sales|revenue|lead|prospect|proposal|outreach|client|pipeline|follow.?up|offer|close|closing|business development)\b/i
            .test(`${task.content || ''} ${task.description || ''}`)
        )).sort((left, right) => (right.priority || 1) - (left.priority || 1)).slice(0, 4);
        const workbookTodoistTasks = todayTasks.length ? todayTasks : revenueTasks;
        const savedTasks = entry?.generatedTasks?.length
          ? entry.generatedTasks
          : workbookTodoistTasks.map((task) => ({
            content: task.content,
            dueTime: task.due?.datetime?.slice(11, 16) || '',
            estimatedMinutes: task.duration?.amount || 45,
            linkedGoal: primaryGoalFromPersona(storedPersona)?.title || '',
            reason: task.description || '',
          }));
        const hydratedWorkbook = {
          ...ensureWorkbookTasks(storedWorkbook, savedTasks),
          health: { ...EMPTY_HEALTH, ...(storedHealth || {}), ...(storedWorkbook.health || {}) },
        };
        setWorkbook(hydratedWorkbook);
        if (
          savedTasks.length
          && (!(storedWorkbook.successCriteria || []).length || !(storedWorkbook.actionPlans || []).length)
        ) {
          saveWorkbook(uid, date, hydratedWorkbook).catch(() => {});
        }
        setStage('execution');
      } else if (entry?.sessionVersion === 4 && entry?.stage) {
        setStage(entry.stage);
      }
      setLoading(false);

      if (!storedBrief) {
        triggerDailyPreparation(yesterday)
          .then(async () => {
            for (let attempt = 0; attempt < 20 && active; attempt += 1) {
              const prepared = await getDailyBrief(uid, date).catch(() => null);
              if (prepared) {
                setBrief(prepared);
                break;
              }
              await new Promise((resolve) => window.setTimeout(resolve, 2000));
            }
          })
          .catch(() => {});
      }
    })();
    return () => {
      active = false;
      window.clearTimeout(workbookTimer.current);
    };
  }, [date, uid, yesterday]);

  useEffect(() => {
    if (stage !== 'coaching' || !question || !turns.length) return;
    const normalized = question.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const alreadyAnswered = turns.some((turn) => (
      turn.question?.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() === normalized
    ));
    if (alreadyAnswered) {
      setQuestion(fallbackCoachingQuestion(turns, deepCount(turns) + 1));
    }
  }, [question, stage, turns]);

  async function persistSession(patch = {}) {
    setSaveState('saving');
    try {
      await saveTodayJournalEntry(uid, {
        sessionVersion: 4,
        stage,
        mindDump,
        coachingTurns: turns,
        coachReflection: reflection,
        strategy,
        generatedTasks: taskPlan,
        ...patch,
      });
      setSaveState('saved');
    } catch {
      setSaveState('error');
    }
  }

  async function finishMindDump() {
    if (!mindDump.trim()) return;
    setThinking(true);
    setError('');
    try {
      await persistSession({ stage: 'review', mindDump });
      setReviewIndex(0);
      setQuestion(brief.openingQuestions?.[0] || 'What deserves an honest review from yesterday?');
      setStage('review');
    } catch (requestError) {
      setError(requestError.message || 'Could not save your opening context.');
    } finally {
      setThinking(false);
    }
  }

  async function submitReviewAnswer() {
    if (!answer.trim()) return;
    const nextTurns = [...turns, { phase: 'review', question, answer: answer.trim() }];
    setTurns(nextTurns);
    setAnswer('');
    const nextIndex = reviewIndex + 1;
    if (nextIndex < (brief.openingQuestions?.length || 0)) {
      setReviewIndex(nextIndex);
      setQuestion(brief.openingQuestions[nextIndex]);
      await saveTodayJournalEntry(uid, {
        sessionVersion: 4,
        stage: 'review',
        mindDump,
        coachingTurns: nextTurns,
        reviewIndex: nextIndex,
        currentQuestion: brief.openingQuestions[nextIndex],
      });
      return;
    }
    setThinking(true);
    const next = await nextCoachingTurn({
      brief,
      mindDump,
      turns: nextTurns,
      questionNumber: 1,
    });
    setQuestion(next.nextQuestion || 'What important truth about today have you not acted on yet?');
    setStage('coaching');
    await saveTodayJournalEntry(uid, {
      sessionVersion: 4,
      stage: 'coaching',
      mindDump,
      coachingTurns: nextTurns,
      currentQuestion: next.nextQuestion || 'What important truth about today have you not acted on yet?',
    });
    setThinking(false);
  }

  async function buildReflection(nextTurns = turns) {
    setThinking(true);
    setStage('reflection');
    const result = await createCoachReflection({ ...context, turns: nextTurns });
    setReflection(result);
    await saveTodayJournalEntry(uid, {
      sessionVersion: 4,
      stage: 'reflection',
      mindDump,
      coachingTurns: nextTurns,
      coachReflection: result,
    });
    setThinking(false);
  }

  async function submitDeepAnswer() {
    if (!answer.trim() || thinking) return;
    const nextTurns = [...turns, { phase: 'deep', question, answer: answer.trim() }];
    const count = deepCount(nextTurns);
    setTurns(nextTurns);
    setAnswer('');
    if (count >= MAX_DEEP_QUESTIONS) {
      await buildReflection(nextTurns);
      return;
    }
    setThinking(true);
    const next = await nextCoachingTurn({
      brief,
      mindDump,
      turns: nextTurns,
      questionNumber: count + 1,
    });
    if (count >= MIN_DEEP_QUESTIONS && next.readyForReflection) {
      setThinking(false);
      await buildReflection(nextTurns);
      return;
    }
    setQuestion(next.nextQuestion || 'What would change if you handled that differently today?');
    await saveTodayJournalEntry(uid, {
      sessionVersion: 4,
      stage: 'coaching',
      mindDump,
      coachingTurns: nextTurns,
      currentQuestion: next.nextQuestion || 'What would change if you handled that differently today?',
    });
    setThinking(false);
  }

  async function prepareStrategy() {
    setThinking(true);
    const value = await createDailyStrategy(context);
    setStrategy(value);
    setStage('strategy');
    await saveTodayJournalEntry(uid, {
      sessionVersion: 4,
      stage: 'strategy',
      mindDump,
      coachingTurns: turns,
      coachReflection: reflection,
      strategy: value,
    });
    setThinking(false);
  }

  async function prepareTasks() {
    setThinking(true);
    const result = await createTaskPlan({ ...context, strategy });
    setTaskPlan(result.tasks || []);
    setStage('tasks');
    await saveTodayJournalEntry(uid, {
      sessionVersion: 4,
      stage: 'tasks',
      mindDump,
      coachingTurns: turns,
      coachReflection: reflection,
      strategy,
      generatedTasks: result.tasks || [],
    });
    setThinking(false);
  }

  function updateTask(index, patch) {
    setTaskPlan((items) => items.map((item, itemIndex) => (
      itemIndex === index ? { ...item, ...patch } : item
    )));
  }

  async function syncTasksAndGenerateWorkbook() {
    setThinking(true);
    setError('');
    try {
      const actions = taskPlan.filter((task) => task.content?.trim()).map((task) => ({
        action: task.action === 'reschedule' && task.taskId ? 'reschedule' : 'create',
        taskId: task.taskId ? String(task.taskId) : '',
        content: task.content.trim(),
        priority: Number(task.priority) || 1,
        estimatedMinutes: Number(task.estimatedMinutes) || 30,
        shelfArea: task.shelfArea || 'F',
        linkedGoal: task.linkedGoal || '',
        dueDate: date,
        dueTime: task.dueTime || '',
        reason: task.reason || '',
      }));
      const synced = await applyCoachTodoistActions(actions);
      setExistingTasks(synced || []);
      const generated = await createWorkbook({ ...context, tasks: taskPlan });
      const value = {
        ...generated,
        health: { ...health },
        sessionDate: date,
        sourceRunId: brief.runId || null,
        createdAt: new Date().toISOString(),
      };
      await Promise.all([
        saveWorkbook(uid, date, value),
        saveHealthDay(uid, date, { ...value.health, source: 'workbook' }),
      ]);
      await saveTodayJournalEntry(uid, {
        sessionVersion: 4,
        stage: 'execution',
        complete: true,
        mindDump,
        coachingTurns: turns,
        coachReflection: reflection,
        strategy,
        generatedTasks: taskPlan,
        workbookCreatedAt: value.createdAt,
      });
      setWorkbook(value);
      setStage('execution');
    } catch (requestError) {
      setError(requestError.message || 'Could not create today’s workbook.');
    } finally {
      setThinking(false);
    }
  }

  function updateWorkbook(next) {
    setWorkbook(next);
    setSaveState('saving');
    window.clearTimeout(workbookTimer.current);
    workbookTimer.current = window.setTimeout(async () => {
      try {
        await Promise.all([
          saveWorkbook(uid, date, next),
          saveHealthDay(uid, date, { ...(next.health || {}), source: 'workbook' }),
        ]);
        setSaveState('saved');
      } catch {
        setSaveState('error');
      }
    }, 650);
  }

  if (loading) {
    return <div className="experience-loading"><span /><p>Opening today’s prepared session…</p></div>;
  }

  if (stage === 'execution' && workbook) {
    return (
      <div className="workbook-page page-frame has-action-dock">
        <header className="workbook-route-header">
          <div><span>Execution mode</span><strong>{format(new Date(), 'EEEE, MMMM d')}</strong></div>
          <p className={`workbook-save-state ${saveState}`}>{saveState === 'saving' ? 'Saving…' : saveState === 'error' ? 'Save failed' : 'Saved'}</p>
        </header>
        <DailyWorkbook workbook={workbook} locked={Boolean(workbook.closedAt)} onChange={updateWorkbook} />
        {!workbook.closedAt && (
          <ActionDock>
            <button
              type="button"
              className="gold-button"
              onClick={() => {
                setWorkbook(null);
                if (strategy) setStage('strategy');
                else void prepareStrategy();
              }}
            >
              Rebuild plan
            </button>
          </ActionDock>
        )}
      </div>
    );
  }

  const showDock = stage === 'welcome'
    || stage === 'mind'
    || stage === 'review'
    || stage === 'coaching'
    || (stage === 'reflection' && reflection && !thinking)
    || (stage === 'strategy' && strategy)
    || (stage === 'tasks' && !thinking);

  return (
    <div className={`guided-session page-frame${showDock ? ' has-action-dock' : ''}`}>
      <header className="guided-progress">
        <div>
          <span>Daily coaching session</span>
          <strong>{stageIndex + 1} / {STAGES.length}</strong>
        </div>
        <nav aria-label="Session progress">
          {STAGES.map((item, index) => (
            <i className={index <= stageIndex ? 'is-complete' : ''} key={item} title={item} />
          ))}
        </nav>
      </header>

      {error && <p className="guided-error">{error}</p>}

      {stage === 'welcome' && (
        <section className="session-welcome">
          <span className="session-orbit"><IconSparkles size={27} /></span>
          <p>{greeting()}, Arsal.</p>
          <h1>{brief.welcome}</h1>
          <div className="prepared-evidence">
            {Object.entries(brief.evidenceCoverage || {}).map(([source, available]) => (
              <span className={available ? 'is-ready' : ''} key={source}><i />{source}</span>
            ))}
          </div>
          <p className="session-duration">Let’s spend the next 10–15 minutes planning today with intention.</p>
        </section>
      )}

      {stage === 'mind' && (
        <section className="session-writing-stage">
          <p className="eyebrow">First · Clear the room</p>
          <h1>What is occupying your thoughts today?</h1>
          <p>There are no right or wrong answers. Your coach will hold this context for the rest of the session.</p>
          <VoiceTextarea
            rows={8}
            value={mindDump}
            onValueChange={setMindDump}
            placeholder="Ideas, pressure, excitement, decisions, frustrations—anything…"
          />
        </section>
      )}

      {(stage === 'review' || stage === 'coaching') && (
        <section className="coaching-conversation">
          <header>
            <span>{stage === 'review' ? <IconTargetArrow size={18} /> : <IconBrain size={18} />}</span>
            <div>
              <p>{stage === 'review' ? 'Yesterday review' : `Deep coaching · ${Math.max(1, deepCount(turns) + 1)}`}</p>
              <small>{stage === 'review' ? 'Evidence before interpretation' : 'Each question follows your previous answer'}</small>
            </div>
          </header>
          {stage === 'review' && brief.observations?.[reviewIndex] && (
            <aside><span>Coach observation</span><p>{brief.observations[reviewIndex]}</p></aside>
          )}
          <h1>{question}</h1>
          <VoiceTextarea
            rows={6}
            value={answer}
            onValueChange={setAnswer}
            placeholder="Answer honestly and specifically…"
            autoFocus
          />
        </section>
      )}

      {stage === 'reflection' && (
        <section className="coach-reflection-stage">
          {thinking || !reflection ? (
            <div className="session-thinking"><IconLoader2 className="spin" /><p>Your coach is connecting the conversation…</p></div>
          ) : (
            <>
              <p className="eyebrow">Coach reflection</p>
              <h1>{reflection.title || 'Today’s themes'}</h1>
              <div>
                {(reflection.themes || []).map((theme, index) => (
                  <article key={theme}><span>0{index + 1}</span><p>{theme}</p></article>
                ))}
              </div>
              <aside>{reflection.explanation}</aside>
            </>
          )}
        </section>
      )}

      {stage === 'strategy' && strategy && (
        <section className="strategy-stage">
          <p className="eyebrow">Today’s strategy · Primary goal</p>
          <h1 contentEditable suppressContentEditableWarning onBlur={(event) => setStrategy({
            ...strategy,
            focus: event.currentTarget.textContent,
          })}>{strategy.focus}</h1>
          <aside className="strategy-importance">
            <span>Why this is the priority</span>
            <p>{strategy.whyImportant || strategy.rationale}</p>
          </aside>
          <p>{strategy.rationale}</p>
          <ol className="strategy-plan">
            {(strategy.planSteps || strategy.rules || []).map((step, index) => (
              <li key={step}><span>0{index + 1}</span><p>{step}</p></li>
            ))}
          </ol>
          <div>{(strategy.rules || []).map((rule) => <span key={rule}><IconCheck size={14} />{rule}</span>)}</div>
          <p className="strategy-adjustment">Tap the strategy headline to adjust it before accepting.</p>
        </section>
      )}

      {stage === 'tasks' && (
        <section className="task-plan-stage">
          <p className="eyebrow">Commitments · Todoist</p>
          <h1>Turn the strategy into a small number of executable commitments.</h1>
          {thinking ? (
            <div className="session-thinking"><IconLoader2 className="spin" /><p>Building the task plan…</p></div>
          ) : (
            <div className="generated-task-list">
              {taskPlan.map((task, index) => (
                <article key={`${task.content}-${index}`}>
                  <span className={`task-action-badge is-${task.action || (task.taskId ? 'reschedule' : 'create')}`}>
                    {task.action === 'reschedule' || task.taskId ? 'Reschedule from backlog' : 'Create new'}
                  </span>
                  <input
                    className="task-title-input"
                    value={task.content}
                    onChange={(event) => updateTask(index, { content: event.target.value })}
                  />
                  <div>
                    <label>Time<input type="time" value={task.dueTime || ''} onChange={(event) => updateTask(index, { dueTime: event.target.value })} /></label>
                    <label>Minutes<input type="number" value={task.estimatedMinutes || 30} onChange={(event) => updateTask(index, { estimatedMinutes: event.target.value })} /></label>
                    <label>SHELF<select value={task.shelfArea || 'F'} onChange={(event) => updateTask(index, { shelfArea: event.target.value })}>
                      <option value="S">Spirit</option><option value="H">Health</option><option value="E">Enjoyment</option><option value="L">Love</option><option value="F">Finance</option>
                    </select></label>
                    <label>Priority<select value={task.priority || 1} onChange={(event) => updateTask(index, { priority: Number(event.target.value) })}>
                      <option value="1">Normal</option><option value="2">Medium</option><option value="3">High</option><option value="4">Urgent</option>
                    </select></label>
                  </div>
                  <p>{task.reason}</p>
                  <button type="button" onClick={() => setTaskPlan((items) => items.filter((_, itemIndex) => itemIndex !== index))}>Remove</button>
                </article>
              ))}
              {!taskPlan.length && <p className="quiet-empty">The strategy does not require another Todoist task.</p>}
            </div>
          )}
        </section>
      )}

      {showDock && (
        <ActionDock>
          {stage === 'welcome' && (
            <button type="button" className="gold-button" onClick={() => setStage('mind')}>
              Begin Session <IconArrowRight size={18} />
            </button>
          )}
          {stage === 'mind' && (
            <button type="button" className="gold-button" disabled={!mindDump.trim() || thinking} onClick={finishMindDump}>
              Continue <IconArrowRight size={18} />
            </button>
          )}
          {(stage === 'review' || stage === 'coaching') && (
            <>
              {stage === 'coaching' && deepCount(turns) >= MIN_DEEP_QUESTIONS && (
                <button type="button" className="quiet-button" onClick={() => buildReflection()}>
                  Reflect
                </button>
              )}
              <button
                type="button"
                className="gold-button"
                disabled={!answer.trim() || thinking}
                onClick={stage === 'review' ? submitReviewAnswer : submitDeepAnswer}
              >
                {thinking ? <IconLoader2 className="spin" size={18} /> : <>Answer <IconArrowRight size={18} /></>}
              </button>
            </>
          )}
          {stage === 'reflection' && reflection && !thinking && (
            <button type="button" className="gold-button" onClick={prepareStrategy}>
              Build today’s strategy <IconArrowRight size={18} />
            </button>
          )}
          {stage === 'strategy' && strategy && (
            <button type="button" className="gold-button" onClick={prepareTasks}>
              Accept strategy <IconArrowRight size={18} />
            </button>
          )}
          {stage === 'tasks' && !thinking && (
            <button type="button" className="gold-button" onClick={syncTasksAndGenerateWorkbook}>
              Sync & generate workbook <IconArrowRight size={18} />
            </button>
          )}
        </ActionDock>
      )}
    </div>
  );
}
