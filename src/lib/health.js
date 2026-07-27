export const HEALTH_FIELDS = [
  'date',
  'sleep_minutes',
  'sleep_quality',
  'energy',
  'mood',
  'weight_kg',
  'exercise_minutes',
  'steps',
  'resting_hr',
  'systolic_bp',
  'diastolic_bp',
  'blood_glucose_mg_dl',
  'notes',
];

const RANGES = {
  sleep_minutes: [0, 1440],
  sleep_quality: [1, 5],
  energy: [1, 5],
  mood: [1, 5],
  weight_kg: [20, 400],
  exercise_minutes: [0, 1440],
  steps: [0, 200000],
  resting_hr: [20, 250],
  systolic_bp: [50, 300],
  diastolic_bp: [30, 200],
  blood_glucose_mg_dl: [20, 1000],
};

function csvCells(line) {
  const cells = [];
  let value = '';
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (char === '"' && line[index + 1] === '"') {
      value += '"';
      index += 1;
    } else if (char === '"') {
      quoted = !quoted;
    } else if (char === ',' && !quoted) {
      cells.push(value.trim());
      value = '';
    } else {
      value += char;
    }
  }
  cells.push(value.trim());
  return cells;
}

export function validateHealthDay(input) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date || '')) throw new Error('Every row needs a YYYY-MM-DD date');
  const value = { date: input.date, notes: String(input.notes || '').slice(0, 2000) };
  Object.entries(RANGES).forEach(([field, [min, max]]) => {
    if (input[field] === undefined || input[field] === '') return;
    const number = Number(input[field]);
    if (!Number.isFinite(number) || number < min || number > max) {
      throw new Error(`${field} must be between ${min} and ${max}`);
    }
    value[field] = number;
  });
  return value;
}

export function parseHealthCsv(text) {
  const lines = String(text || '').split(/\r?\n/).filter((line) => line.trim());
  if (lines.length < 2) throw new Error('CSV must contain a header and at least one data row');
  const headers = csvCells(lines[0]).map((item) => item.toLowerCase());
  if (!headers.includes('date')) throw new Error('CSV header must include date');
  return lines.slice(1).map((line) => {
    const cells = csvCells(line);
    const row = Object.fromEntries(headers.map((header, index) => [header, cells[index] || '']));
    return validateHealthDay(row);
  });
}
