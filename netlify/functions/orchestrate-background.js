import { runDailyOrchestration } from './_orchestrator.js';
import { adminConfigured } from './_firebaseAdmin.js';

export async function handler(event) {
  const secret = event.headers?.['x-shelf-internal-secret'];
  if (!process.env.SHELF_INTERNAL_SECRET || secret !== process.env.SHELF_INTERNAL_SECRET) {
    return { statusCode: 403, body: JSON.stringify({ error: 'Access denied' }) };
  }
  if (!adminConfigured()) {
    return { statusCode: 503, body: JSON.stringify({ error: 'Firebase Admin is not configured' }) };
  }
  try {
    const result = await runDailyOrchestration(JSON.parse(event.body || '{}'));
    return { statusCode: 200, body: JSON.stringify(result) };
  } catch (error) {
    return { statusCode: 500, body: JSON.stringify({ error: error.message }) };
  }
}

export const config = { background: true };
