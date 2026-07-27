import test from 'node:test';
import assert from 'node:assert/strict';
import { parseHealthCsv, validateHealthDay } from '../src/lib/health.js';

test('health CSV parses quoted notes and numeric metrics', () => {
  const rows = parseHealthCsv(
    'date,sleep_minutes,energy,notes\n2026-07-28,420,4,"Felt focused, calm"'
  );
  assert.deepEqual(rows, [{
    date: '2026-07-28',
    sleep_minutes: 420,
    energy: 4,
    notes: 'Felt focused, calm',
  }]);
});

test('health validation rejects unsafe ranges', () => {
  assert.throws(
    () => validateHealthDay({ date: '2026-07-28', energy: 9 }),
    /energy must be between 1 and 5/
  );
  assert.throws(
    () => validateHealthDay({ date: 'July 28', energy: 4 }),
    /YYYY-MM-DD/
  );
});
