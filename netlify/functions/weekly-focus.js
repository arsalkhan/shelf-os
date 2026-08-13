import { requireOwner } from './_auth.js';
import { adminConfigured, adminDb } from './_firebaseAdmin.js';
import { karachiDate } from './_agentUtils.js';
import { weekBounds } from '../../src/lib/weeklyFocus.js';

function response(statusCode, body) {
  return { statusCode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
}

export async function handler(event) {
  const authError = await requireOwner(event);
  if (authError) return authError;
  if (event.httpMethod !== 'POST') return response(405, { error: 'Method not allowed' });
  if (!adminConfigured()) return response(503, { error: 'Firebase Admin is not configured for weekly focus' });
  try {
    const { goalId } = JSON.parse(event.body || '{}');
    if (!goalId) return response(400, { error: 'Choose a goal' });
    const db = adminDb();
    const uid = process.env.ALLOWED_USER_UID;
    const goalSnap = await db.doc(`users/${uid}/goals/${goalId}`).get();
    if (!goalSnap.exists) return response(404, { error: 'Goal not found' });
    const goal = goalSnap.data();
    const bounds = weekBounds(karachiDate());
    const focus = {
      schemaVersion: 1, goalId, title: goal.title,
      objective: goal.objective || goal.milestones?.find((item) => !item.complete)?.title || '',
      ...bounds, manualOverride: true, selectedAt: new Date().toISOString(),
      rationale: ['Selected manually for the current week.'],
    };
    const batch = db.batch();
    batch.set(db.doc(`users/${uid}/meta/weeklyFocus`), focus);
    batch.set(db.doc(`users/${uid}/weeklyFocus/${bounds.weekStart}`), focus, { merge: true });
    await batch.commit();
    return response(200, { focus });
  } catch (error) {
    return response(400, { error: error.message || 'Could not update weekly focus' });
  }
}
