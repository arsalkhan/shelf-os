import test from 'node:test';
import assert from 'node:assert/strict';
import { dayBounds, karachiDate, shiftDate, stableId } from '../netlify/functions/_agentUtils.js';
import { goalMetrics } from '../netlify/functions/_orchestrator.js';

test('Karachi day boundaries close at local midnight', () => {
  assert.equal(karachiDate(new Date('2026-07-27T19:00:00.000Z')), '2026-07-28');
  assert.deepEqual(dayBounds('2026-07-28'), {
    start: '2026-07-27T19:00:00.000Z',
    end: '2026-07-28T19:00:00.000Z',
  });
  assert.equal(shiftDate('2026-01-01', -1), '2025-12-31');
});

test('stable ids are deterministic', () => {
  assert.equal(stableId('goal', 'Health'), stableId('goal', 'Health'));
  assert.notEqual(stableId('goal', 'Health'), stableId('goal', 'Finance'));
});

test('goal forecast waits for fourteen days and two observations', () => {
  const goal = { baseline: 0, current: 30, target: 100, milestones: [] };
  const insufficient = goalMetrics(goal, [
    { date: '2026-07-20', progress: 0.1 },
    { date: '2026-07-28', progress: 0.3 },
  ]);
  assert.equal(insufficient.forecastEligible, false);
  assert.equal(insufficient.predictedFinish, null);

  const eligible = goalMetrics(goal, [
    { date: '2026-07-01', progress: 0.1 },
    { date: '2026-07-20', progress: 0.3 },
  ]);
  assert.equal(eligible.forecastEligible, true);
  assert.ok(eligible.velocity > 0);
});
