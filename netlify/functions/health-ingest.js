import crypto from 'node:crypto';
import { adminConfigured, adminDb } from './_firebaseAdmin.js';

const NUMBER_RANGES = {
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

function authorized(event) {
  const supplied = event.headers?.['x-shelf-health-token'] || '';
  const configured = process.env.HEALTH_SHORTCUT_TOKEN_SHA256 || '';
  if (!supplied || !configured) return false;
  const digest = crypto.createHash('sha256').update(supplied).digest('hex');
  const a = Buffer.from(digest);
  const b = Buffer.from(configured);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function normalized(payload) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(payload.date || '')) throw new Error('date must be YYYY-MM-DD');
  const result = {
    date: payload.date,
    source: 'apple-shortcut',
    notes: String(payload.notes || '').slice(0, 2000),
    updatedAt: new Date().toISOString(),
  };
  Object.entries(NUMBER_RANGES).forEach(([field, [min, max]]) => {
    if (payload[field] === undefined || payload[field] === '') return;
    const value = Number(payload[field]);
    if (!Number.isFinite(value) || value < min || value > max) {
      throw new Error(`${field} must be between ${min} and ${max}`);
    }
    result[field] = value;
  });
  return result;
}

export async function handler(event) {
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: JSON.stringify({ error: 'POST required' }) };
  }
  if (!authorized(event)) {
    return { statusCode: 401, body: JSON.stringify({ error: 'Invalid health ingestion token' }) };
  }
  if (!adminConfigured()) {
    return { statusCode: 503, body: JSON.stringify({ error: 'Firebase Admin is not configured' }) };
  }
  try {
    const value = normalized(JSON.parse(event.body || '{}'));
    const uid = process.env.ALLOWED_USER_UID;
    await adminDb().doc(`users/${uid}/healthDays/${value.date}`).set(value, { merge: true });
    return { statusCode: 200, body: JSON.stringify({ ok: true, date: value.date }) };
  } catch (error) {
    return { statusCode: 400, body: JSON.stringify({ error: error.message }) };
  }
}
