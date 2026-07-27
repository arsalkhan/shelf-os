import crypto from 'node:crypto';
import { adminConfigured, adminDb } from './_firebaseAdmin.js';
import { encryptSecret } from './_serverConnectors.js';

function verifyState(value) {
  const [encoded, signature] = String(value || '').split('.');
  if (!encoded || !signature) throw new Error('OAuth state is missing');
  const expected = crypto
    .createHmac('sha256', process.env.SHELF_INTERNAL_SECRET || '')
    .update(encoded)
    .digest();
  const supplied = Buffer.from(signature, 'base64url');
  if (expected.length !== supplied.length || !crypto.timingSafeEqual(expected, supplied)) {
    throw new Error('OAuth state is invalid');
  }
  const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
  if (payload.expiresAt < Date.now() || payload.uid !== process.env.ALLOWED_USER_UID) {
    throw new Error('OAuth state expired');
  }
  return payload;
}

export async function handler(event) {
  const appUrl = process.env.URL || '/';
  try {
    if (!adminConfigured()) throw new Error('Firebase Admin is not configured');
    const { code, state, error } = event.queryStringParameters || {};
    if (error) throw new Error(error);
    const payload = verifyState(state);
    const redirectUri = `${process.env.URL || process.env.DEPLOY_PRIME_URL}/.netlify/functions/google-oauth-callback`;
    const response = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: process.env.GOOGLE_CLIENT_ID || '',
        client_secret: process.env.GOOGLE_CLIENT_SECRET || '',
        code: code || '',
        grant_type: 'authorization_code',
        redirect_uri: redirectUri,
      }),
    });
    const tokens = await response.json();
    if (!response.ok || !tokens.refresh_token) {
      throw new Error(tokens.error_description || 'Google did not return an offline refresh token');
    }
    await adminDb().doc(`serverCredentials/${payload.uid}/providers/google`).set({
      refreshToken: encryptSecret(tokens.refresh_token),
      scope: tokens.scope || '',
      connectedAt: new Date().toISOString(),
      status: 'connected',
    }, { merge: true });
    return {
      statusCode: 302,
      headers: { Location: `${appUrl}/?calendar=connected` },
      body: '',
    };
  } catch (error) {
    return {
      statusCode: 302,
      headers: { Location: `${appUrl}/?calendar=error&message=${encodeURIComponent(error.message)}` },
      body: '',
    };
  }
}
