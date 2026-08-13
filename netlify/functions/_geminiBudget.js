import crypto from 'node:crypto';
import { adminConfigured, adminDb } from './_firebaseAdmin.js';
import { karachiDate } from './_agentUtils.js';

export const GEMINI_DAILY_REQUEST_LIMIT = 15;
const localUsage = new Map();
const localCache = new Map();

function localLedgerEnabled() {
  return !adminConfigured()
    && (process.env.NETLIFY_DEV === 'true' || process.env.NODE_ENV === 'development');
}

function requireLedger() {
  if (!adminConfigured() && !localLedgerEnabled()) {
    const error = new Error('Firebase Admin is required for the production Gemini budget');
    error.code = 'GEMINI_BUDGET_UNAVAILABLE';
    throw error;
  }
}

function cacheId(operationId) {
  return crypto.createHash('sha256').update(String(operationId || '')).digest('hex');
}

export async function cachedGeminiResult(uid, operationId) {
  if (!operationId) return null;
  requireLedger();
  if (localLedgerEnabled()) return localCache.get(`${uid}:${operationId}`) || null;
  const snap = await adminDb().doc(`users/${uid}/geminiCache/${cacheId(operationId)}`).get();
  return snap.exists ? snap.data()?.text || null : null;
}

export async function storeGeminiResult(uid, operationId, text) {
  if (!operationId || !text) return;
  requireLedger();
  if (localLedgerEnabled()) {
    localCache.set(`${uid}:${operationId}`, String(text));
    return;
  }
  await adminDb().doc(`users/${uid}/geminiCache/${cacheId(operationId)}`).set({
    operationId: String(operationId).slice(0, 240),
    text: String(text),
    createdAt: new Date().toISOString(),
  });
}

export async function reserveGeminiRequest(uid, operationId) {
  const date = karachiDate();
  requireLedger();
  if (localLedgerEnabled()) {
    const key = `${uid}:${date}`;
    const used = localUsage.get(key) || 0;
    if (used >= GEMINI_DAILY_REQUEST_LIMIT) {
      const error = new Error('Daily Gemini request budget exhausted');
      error.code = 'GEMINI_DAILY_BUDGET';
      throw error;
    }
    localUsage.set(key, used + 1);
    return { used: used + 1, remaining: GEMINI_DAILY_REQUEST_LIMIT - used - 1, local: true };
  }
  const db = adminDb();
  const ref = db.doc(`users/${uid}/geminiUsage/${date}`);
  return db.runTransaction(async (transaction) => {
    const snap = await transaction.get(ref);
    const used = Number(snap.data()?.requests) || 0;
    if (used >= GEMINI_DAILY_REQUEST_LIMIT) {
      const error = new Error('Daily Gemini request budget exhausted');
      error.code = 'GEMINI_DAILY_BUDGET';
      throw error;
    }
    transaction.set(ref, {
      date,
      requests: used + 1,
      limit: GEMINI_DAILY_REQUEST_LIMIT,
      lastOperationId: String(operationId || '').slice(0, 240),
      updatedAt: new Date().toISOString(),
    }, { merge: true });
    return { used: used + 1, remaining: GEMINI_DAILY_REQUEST_LIMIT - used - 1 };
  });
}
