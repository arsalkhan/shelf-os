import crypto from 'node:crypto';
import { requireOwner } from './_auth.js';

function signedState(payload) {
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = crypto
    .createHmac('sha256', process.env.SHELF_INTERNAL_SECRET || '')
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${signature}`;
}

export async function handler(event) {
  const authError = await requireOwner(event);
  if (authError) return authError;
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET || !process.env.SHELF_INTERNAL_SECRET) {
    return { statusCode: 503, body: JSON.stringify({ error: 'Server-side Google OAuth is not configured' }) };
  }
  const origin = process.env.URL || process.env.DEPLOY_PRIME_URL;
  const redirectUri = `${origin}/.netlify/functions/google-oauth-callback`;
  const state = signedState({
    uid: process.env.ALLOWED_USER_UID,
    expiresAt: Date.now() + 10 * 60 * 1000,
  });
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID,
    redirect_uri: redirectUri,
    response_type: 'code',
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    scope: 'https://www.googleapis.com/auth/calendar.events',
    state,
  }).toString();
  return { statusCode: 200, body: JSON.stringify({ url: url.toString() }) };
}
