import test from 'node:test';
import assert from 'node:assert/strict';
import { assertCompactDocument, validateQuestion, validateMemoryCandidate } from '../src/lib/contracts.js';
import { classifyTodoistBacklog, recurringDreamThemes, summarizeWorkbook } from '../netlify/functions/_evidenceAnalysis.js';
import { selectWeeklyFocus, weekBounds } from '../src/lib/weeklyFocus.js';

test('questions must cite an existing evidence registry id', () => {
  const registry = [{ id: 'todoist.task.1.missed' }];
  assert.equal(validateQuestion({ question: 'Why?', evidenceRefs: ['invented'] }, registry), null);
  assert.deepEqual(validateQuestion({
    question: 'What prevented this task?', evidenceRefs: ['todoist.task.1.missed'], potentialImpact: 'Change the plan.',
  }, registry)?.evidenceRefs, ['todoist.task.1.missed']);
});

test('Todoist analysis distinguishes recurring and repeatedly postponed tasks', () => {
  const history = [
    { todoistTasks: [{ id: 'a', dueDate: '2026-08-01' }] },
    { todoistTasks: [{ id: 'a', dueDate: '2026-08-03' }] },
  ];
  const result = classifyTodoistBacklog([
    { id: 'a', content: 'Proposal', due: { date: '2026-08-06' } },
    { id: 'b', content: 'Weekly review', due: { date: '2026-08-13', is_recurring: true } },
  ], history, '2026-08-13');
  assert.equal(result[0].classification, 'postponed_pattern');
  assert.equal(result[1].classification, 'recurring');
});

test('workbook summaries retain commitments and obstacle responses', () => {
  const summary = summarizeWorkbook({
    commitments: [{ id: 'c1', label: 'Send proposal', complete: false }],
    actionPlans: [{ task: 'Send proposal', obstacle: 'Perfectionism', ifObstacleThen: 'Send the useful draft.' }],
  });
  assert.equal(summary.commitments[0].label, 'Send proposal');
  assert.equal(summary.obstacles[0].response, 'Send the useful draft.');
});

test('weekly focus is deterministic and uses Karachi Monday bounds', () => {
  assert.deepEqual(weekBounds('2026-08-13'), { weekStart: '2026-08-10', weekEnd: '2026-08-16' });
  const focus = selectWeeklyFocus([
    { id: 'later', title: 'Later', targetDate: '2026-12-01' },
    { id: 'soon', title: 'Soon', targetDate: '2026-08-15' },
  ], { asOfDate: '2026-08-13' });
  assert.equal(focus.goalId, 'soon');
});

test('memory candidates are bounded and remain pending', () => {
  const candidate = validateMemoryCandidate({ type: 'value', content: '  Family matters.  ', confidence: 2 }, {
    sourceType: 'mind_dump', sourceId: 'journal:2026-08-12', sourceDate: '2026-08-12',
  });
  assert.equal(candidate.content, 'Family matters.');
  assert.equal(candidate.confidence, 1);
  assert.equal(candidate.status, 'pending');
});

test('dream themes become context only after recurring on prior dates', () => {
  const recurring = recurringDreamThemes(['being lost', 'water'], [
    { date: '2026-08-01', themes: ['Being lost'] },
    { date: '2026-08-04', themes: ['being-lost'] },
    { date: '2026-08-06', themes: ['water'] },
  ]);
  assert.deepEqual(recurring, ['being lost']);
});

test('isolated dream themes do not become Coach context', () => {
  assert.deepEqual(recurringDreamThemes(['a new symbol'], [
    { date: '2026-08-01', themes: ['another symbol'] },
  ]), []);
});

test('evidence documents enforce a serialized size ceiling', () => {
  assert.throws(() => assertCompactDocument({ raw: 'x'.repeat(100) }, 40), /exceeds/);
  assert.equal(assertCompactDocument({ compact: true }, 100) > 0, true);
});

test('weekly focus selection does not remove non-primary goals', () => {
  const goals = [{ id: 'a', title: 'A' }, { id: 'b', title: 'B', stalled: true }];
  const focus = selectWeeklyFocus(goals, { asOfDate: '2026-08-13' });
  assert.equal(focus.goalId, 'b');
  assert.deepEqual(goals.map((goal) => goal.id), ['a', 'b']);
});
