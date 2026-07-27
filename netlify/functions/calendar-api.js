import { requireOwner } from './_auth.js';
import { adminConfigured, adminDb } from './_firebaseAdmin.js';
import { calendarEvidence } from './_serverConnectors.js';

export async function handler(event) {
  const authError = await requireOwner(event);
  if (authError) return authError;
  if (!adminConfigured()) {
    return { statusCode: 503, body: JSON.stringify({ error: 'Firebase Admin is not configured' }) };
  }
  try {
    const { action, date, calendarId } = JSON.parse(event.body || '{}');
    if (action !== 'eventsForDate' || !/^\d{4}-\d{2}-\d{2}$/.test(date || '')) {
      return { statusCode: 400, body: JSON.stringify({ error: 'Valid action and date required' }) };
    }
    const uid = process.env.ALLOWED_USER_UID;
    const credentialSnap = await adminDb().doc(`serverCredentials/${uid}/providers/google`).get();
    if (!credentialSnap.exists) {
      return { statusCode: 409, body: JSON.stringify({ error: 'Reconnect Google Calendar in Settings' }) };
    }
    const items = await calendarEvidence(date, credentialSnap.data(), calendarId || 'primary');
    return { statusCode: 200, body: JSON.stringify({ items }) };
  } catch (error) {
    return { statusCode: 500, body: JSON.stringify({ error: error.message }) };
  }
}
