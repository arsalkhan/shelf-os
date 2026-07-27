import { requireOwner } from './_auth.js';
import { runDailyOrchestration } from './_orchestrator.js';
import { undoAction } from './_undoAction.js';
import { adminConfigured } from './_firebaseAdmin.js';

export async function handler(event) {
  const authError = await requireOwner(event);
  if (authError) return authError;
  if (!adminConfigured()) {
    return {
      statusCode: 503,
      body: JSON.stringify({ error: 'FIREBASE_SERVICE_ACCOUNT_JSON is required for agent orchestration' }),
    };
  }
  try {
    const { action, closeDate, force } = JSON.parse(event.body || '{}');
    if (action === 'undo') {
      const result = await undoAction(JSON.parse(event.body || '{}').actionId);
      return { statusCode: 200, body: JSON.stringify(result) };
    }
    if (action !== 'run') return { statusCode: 400, body: JSON.stringify({ error: 'Unknown action' }) };
    const siteUrl = process.env.URL || process.env.DEPLOY_PRIME_URL;
    if (siteUrl && process.env.SHELF_INTERNAL_SECRET) {
      await fetch(`${siteUrl}/.netlify/functions/orchestrate-background`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-SHELF-Internal-Secret': process.env.SHELF_INTERNAL_SECRET,
        },
        body: JSON.stringify({ closeDate, force: Boolean(force) }),
      });
      return { statusCode: 202, body: JSON.stringify({ dispatched: true }) };
    }
    const result = await runDailyOrchestration({ closeDate, force: Boolean(force) });
    return { statusCode: 200, body: JSON.stringify(result) };
  } catch (error) {
    return { statusCode: 500, body: JSON.stringify({ error: error.message }) };
  }
}
