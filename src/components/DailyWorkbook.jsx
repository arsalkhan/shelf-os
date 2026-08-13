import { IconCheck, IconHeartbeat, IconLock, IconSparkles } from '@tabler/icons-react';

function updateArray(items, index, patch) {
  return items.map((item, itemIndex) => itemIndex === index ? { ...item, ...patch } : item);
}

export default function DailyWorkbook({ workbook, locked = false, onChange }) {
  function set(patch) {
    if (!locked) onChange({ ...workbook, ...patch });
  }

  return (
    <article className={`daily-workbook ${locked ? 'is-locked' : ''}`}>
      <header className="workbook-cover">
        <div>
          <span><IconSparkles size={15} /> Daily coaching workbook</span>
          <h1>{workbook.focus || 'Today, with intention.'}</h1>
        </div>
        <p>{locked ? <><IconLock size={13} /> Closed at midnight</> : 'Editable until midnight'}</p>
      </header>

      <section className="workbook-health-signal">
        <header><IconHeartbeat size={17} /><span>Today’s health signal</span></header>
        <div>
          {[
            ['sleep_minutes', 'Sleep', 'minutes'],
            ['sleep_quality', 'Sleep quality', '1–5'],
            ['energy', 'Energy', '1–5'],
            ['mood', 'Mood', '1–5'],
            ['exercise_minutes', 'Exercise', 'minutes'],
          ].map(([field, label, placeholder]) => (
            <label key={field}>
              <span>{label}</span>
              <input
                type="number"
                value={workbook.health?.[field] ?? ''}
                placeholder={placeholder}
                readOnly={locked}
                min={['sleep_quality', 'energy', 'mood'].includes(field) ? 1 : 0}
                max={['sleep_quality', 'energy', 'mood'].includes(field) ? 5 : 1440}
                onChange={(event) => set({
                  health: { ...(workbook.health || {}), [field]: event.target.value },
                })}
              />
            </label>
          ))}
        </div>
      </section>

      <section className="workbook-statement">
        <span>01 · Why today matters</span>
        <textarea
          value={workbook.whyTodayMatters || ''}
          readOnly={locked}
          onChange={(event) => set({ whyTodayMatters: event.target.value })}
          rows={3}
        />
      </section>

      <section>
        <div className="workbook-section-title"><span>02</span><h2>Today’s commitments</h2></div>
        <div className="workbook-checklist">
          {(workbook.commitments || []).map((item, index) => (
            <label key={item.id || `${item.label}-${index}`}>
              <input
                type="checkbox"
                checked={Boolean(item.complete)}
                disabled={locked}
                onChange={(event) => set({
                  commitments: updateArray(workbook.commitments, index, { complete: event.target.checked }),
                })}
              />
              <span><IconCheck size={13} />{item.label}</span>
            </label>
          ))}
        </div>
      </section>

      <section>
        <div className="workbook-section-title"><span>03</span><h2>Definition of success</h2></div>
        <div className="workbook-checklist">
          {(workbook.successCriteria || []).map((item, index) => (
            <label key={`${item.label}-${index}`}>
              <input
                type="checkbox"
                checked={Boolean(item.complete)}
                disabled={locked}
                onChange={(event) => set({
                  successCriteria: updateArray(workbook.successCriteria, index, { complete: event.target.checked }),
                })}
              />
              <span><IconCheck size={13} />{item.label}</span>
            </label>
          ))}
        </div>
      </section>

      <section>
        <div className="workbook-section-title"><span>04</span><h2>Action planning</h2></div>
        <div className="workbook-action-grid">
          {(workbook.actionPlans || []).map((plan, index) => (
            <article key={`${plan.task}-${index}`}>
              <h3>{plan.task}</h3>
              {[
                ['why', 'Why does this matter today?'],
                ['briefPlan', 'Brief execution plan'],
                ['when', 'When will I do it?'],
                ['where', 'Where will I work?'],
                ['obstacle', 'What obstacle is most likely?'],
                ['ifObstacleThen', 'If that happens, then I will…'],
              ].map(([field, label]) => (
                <label key={field}>
                  <span>{label}</span>
                  <textarea
                    rows={['why', 'briefPlan'].includes(field) ? 2 : 1}
                    value={plan[field] || (field === 'obstacle' ? plan.interruption : plan.response) || ''}
                    readOnly={locked}
                    onChange={(event) => set({
                      actionPlans: updateArray(workbook.actionPlans, index, { [field]: event.target.value }),
                    })}
                  />
                </label>
              ))}
            </article>
          ))}
        </div>
      </section>

      <section>
        <div className="workbook-section-title"><span>05</span><h2>Habit checklist</h2></div>
        <div className="workbook-habits">
          {(workbook.habits || []).map((habit, index) => (
            <label key={`${habit.label}-${index}`}>
              <input
                type="checkbox"
                checked={Boolean(habit.complete)}
                disabled={locked}
                onChange={(event) => set({
                  habits: updateArray(workbook.habits, index, { complete: event.target.checked }),
                })}
              />
              <span>{habit.label}</span>
            </label>
          ))}
        </div>
      </section>

      <section className="workbook-experiment">
        <div className="workbook-section-title"><span>06</span><h2>Coach experiment</h2></div>
        <strong>{workbook.experiment?.instruction}</strong>
        <ul>{(workbook.experiment?.observe || []).map((item) => <li key={item}>{item}</li>)}</ul>
        <textarea
          value={workbook.experiment?.notes || ''}
          readOnly={locked}
          onChange={(event) => set({
            experiment: { ...workbook.experiment, notes: event.target.value },
          })}
          placeholder="What did you notice?"
          rows={4}
        />
      </section>

      <section className="workbook-statement">
        <span>07 · Journal prompt</span>
        <strong>{workbook.journalPrompt || 'What deserves an honest written reflection today?'}</strong>
        <textarea
          value={workbook.journalAnswer || ''}
          readOnly={locked}
          onChange={(event) => set({ journalAnswer: event.target.value })}
          rows={5}
          placeholder="Write without editing yourself…"
        />
      </section>

      <section>
        <div className="workbook-section-title"><span>08</span><h2>Reflection checkpoints</h2></div>
        <div className="workbook-checkpoints">
          {Object.entries(workbook.checkpoints || {}).map(([period, checkpoint]) => (
            <label key={period}>
              <span>{period}</span>
              <strong>{checkpoint.prompt}</strong>
              <textarea
                value={checkpoint.answer || ''}
                readOnly={locked}
                onChange={(event) => set({
                  checkpoints: {
                    ...workbook.checkpoints,
                    [period]: { ...checkpoint, answer: event.target.value },
                  },
                })}
                rows={3}
              />
            </label>
          ))}
        </div>
      </section>

      <section>
        <div className="workbook-section-title"><span>09</span><h2>Evening reflection</h2></div>
        <div className="workbook-evening">
          {(workbook.eveningQuestions || []).map((item, index) => (
            <label key={`${item.question}-${index}`}>
              <span>{item.question}</span>
              <textarea
                value={item.answer || ''}
                readOnly={locked}
                onChange={(event) => set({
                  eveningQuestions: updateArray(workbook.eveningQuestions, index, { answer: event.target.value }),
                })}
                rows={3}
              />
            </label>
          ))}
        </div>
      </section>

      <footer>
        <span>Coach notes for tomorrow</span>
        <p>{workbook.tomorrowNote}</p>
      </footer>
    </article>
  );
}
