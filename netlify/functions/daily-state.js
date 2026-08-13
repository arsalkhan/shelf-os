import { requireOwner } from './_auth.js';
import { adminConfigured, adminDb } from './_firebaseAdmin.js';
import { karachiDate, stableId } from './_agentUtils.js';
import { validateMemoryCandidate } from '../../src/lib/contracts.js';

const COLLECTIONS = {
  journal: 'journal',
  workbook: 'workbooks',
  dream: 'dreams',
  history: 'history',
};

function response(statusCode, body) {
  return { statusCode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
}

function cleanPayload(type, payload, date) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('Invalid daily state');
  const value = structuredClone(payload);
  delete value.closedAt;
  delete value.editable;
  value.date = date;
  value.updatedAt = new Date().toISOString();
  if (type === 'journal') {
    value.mindDump = String(value.mindDump || '').slice(0, 12000);
    value.coachingTurns = (Array.isArray(value.coachingTurns) ? value.coachingTurns : []).slice(0, 30);
  }
  if (type === 'dream') value.narrative = String(value.narrative || '').slice(0, 12000);
  if (Buffer.byteLength(JSON.stringify(value)) > 700_000) throw new Error('Daily state is too large');
  return value;
}

export async function handler(event) {
  const authError = await requireOwner(event);
  if (authError) return authError;
  if (event.httpMethod !== 'POST') return response(405, { error: 'Method not allowed' });
  if (!adminConfigured()) return response(503, { error: 'Firebase Admin is not configured for protected writes' });
  try {
    const { type, date, payload } = JSON.parse(event.body || '{}');
    const collection = COLLECTIONS[type];
    if (!collection) return response(400, { error: 'Unsupported daily state type' });
    const today = karachiDate();
    if (date !== today) return response(409, { error: 'Historical records are read-only', code: 'DAY_LOCKED' });
    const value = cleanPayload(type, payload, date);
    const memoryCandidates = type === 'workbook'
      ? (value.memoryCandidates || []).map((item) => validateMemoryCandidate(item, {
        sourceType: 'session', sourceId: `journal:${date}`, sourceDate: date,
      })).filter(Boolean).slice(0, 8)
      : [];
    delete value.memoryCandidates;
    const ref = adminDb().doc(`users/${process.env.ALLOWED_USER_UID}/${collection}/${date}`);
    await adminDb().runTransaction(async (transaction) => {
      const current = await transaction.get(ref);
      if (current.data()?.closedAt) {
        const error = new Error('This day is closed');
        error.code = 'DAY_LOCKED';
        throw error;
      }
      transaction.set(ref, value, { merge: true });
      memoryCandidates.forEach((candidate) => {
        const id = stableId('memory-candidate', `${candidate.sourceId}:${candidate.type}:${candidate.content.toLowerCase()}`);
        transaction.set(adminDb().doc(`users/${process.env.ALLOWED_USER_UID}/memoryCandidates/${id}`), {
          ...candidate, id, createdAt: new Date().toISOString(), reviewedAt: null,
        }, { merge: true });
      });
    });
    return response(200, { ok: true, updatedAt: value.updatedAt });
  } catch (error) {
    return response(error.code === 'DAY_LOCKED' ? 409 : 400, {
      error: error.message || 'Could not save daily state', code: error.code || 'INVALID_STATE',
    });
  }
}
