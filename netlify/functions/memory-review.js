import { requireOwner } from './_auth.js';
import { adminConfigured, adminDb } from './_firebaseAdmin.js';

function response(statusCode, body) {
  return { statusCode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
}

export async function handler(event) {
  const authError = await requireOwner(event);
  if (authError) return authError;
  if (event.httpMethod !== 'POST') return response(405, { error: 'Method not allowed' });
  if (!adminConfigured()) return response(503, { error: 'Firebase Admin is not configured for memory review' });
  try {
    const { candidateId, action, content } = JSON.parse(event.body || '{}');
    if (!candidateId || !['approve', 'reject'].includes(action)) return response(400, { error: 'Invalid review action' });
    const db = adminDb();
    const uid = process.env.ALLOWED_USER_UID;
    const candidateRef = db.doc(`users/${uid}/memoryCandidates/${candidateId}`);
    await db.runTransaction(async (transaction) => {
      const snap = await transaction.get(candidateRef);
      if (!snap.exists) throw new Error('Memory candidate was not found');
      const candidate = snap.data();
      if (candidate.status !== 'pending') throw new Error('Memory candidate has already been reviewed');
      const reviewedAt = new Date().toISOString();
      transaction.update(candidateRef, { status: action === 'approve' ? 'approved' : 'rejected', reviewedAt });
      if (action === 'approve') {
        transaction.set(db.doc(`users/${uid}/memories/${candidateId}`), {
          ...candidate,
          content: String(content || candidate.content).trim().slice(0, 700),
          text: String(content || candidate.content).trim().slice(0, 700),
          status: 'active',
          approvedAt: reviewedAt,
          updatedAt: reviewedAt,
        });
      }
    });
    return response(200, { ok: true });
  } catch (error) {
    return response(400, { error: error.message || 'Could not review memory' });
  }
}
