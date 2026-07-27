import crypto from 'node:crypto';
import { dayBounds } from './_agentUtils.js';

async function jsonFetch(url, options = {}) {
  const response = await fetch(url, options);
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(data?.error?.message || data?.error || `${response.status} from ${new URL(url).hostname}`);
  }
  return data;
}

async function todoistPages(endpoint, headers, resultKey = 'results') {
  const items = [];
  let cursor = null;
  do {
    const url = new URL(endpoint);
    url.searchParams.set('limit', '200');
    if (cursor) url.searchParams.set('cursor', cursor);
    const data = await jsonFetch(url, { headers });
    items.push(...(data[resultKey] || []));
    cursor = data.next_cursor || null;
  } while (cursor);
  return items;
}

export async function todoistEvidence(dateKey) {
  const token = process.env.TODOIST_TOKEN;
  if (!token) throw new Error('TODOIST_TOKEN is not configured');
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  const until = new Date(`${dateKey}T00:00:00Z`);
  until.setUTCDate(until.getUTCDate() + 1);
  const [active, completed] = await Promise.all([
    todoistPages(
      `https://api.todoist.com/api/v1/tasks/filter?query=${encodeURIComponent(dateKey)}`,
      headers
    ),
    todoistPages(
      `https://api.todoist.com/api/v1/tasks/completed/by_due_date?since=${encodeURIComponent(`${dateKey}T00:00:00Z`)}&until=${encodeURIComponent(until.toISOString())}`,
      headers,
      'items'
    ),
  ]);
  const tasks = new Map();
  active.forEach((task) => tasks.set(String(task.id), { ...task, completed: false }));
  completed.forEach((task) => tasks.set(String(task.id), { ...task, completed: true }));
  return [...tasks.values()];
}

export async function todoistBacklogEvidence(observedDate) {
  const token = process.env.TODOIST_TOKEN;
  if (!token) throw new Error('TODOIST_TOKEN is not configured');
  const tasks = await todoistPages(
    'https://api.todoist.com/api/v1/tasks',
    { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }
  );
  return tasks.map((task) => ({
    ...task,
    completed: false,
    evidenceState: task.due?.date && task.due.date.slice(0, 10) < observedDate
      ? 'overdue'
      : 'active',
  }));
}

export async function togglEvidence(dateKey) {
  const token = process.env.TOGGL_API_TOKEN;
  if (!token) throw new Error('TOGGL_API_TOKEN is not configured');
  const bounds = dayBounds(dateKey);
  return jsonFetch(
    `https://api.track.toggl.com/api/v9/me/time_entries?start_date=${encodeURIComponent(bounds.start)}&end_date=${encodeURIComponent(bounds.end)}`,
    {
      headers: {
        Authorization: `Basic ${Buffer.from(`${token}:api_token`).toString('base64')}`,
        'Content-Type': 'application/json',
      },
    }
  );
}

function encryptionKey() {
  const raw = process.env.CREDENTIALS_ENCRYPTION_KEY;
  if (!raw) throw new Error('CREDENTIALS_ENCRYPTION_KEY is not configured');
  return crypto.createHash('sha256').update(raw).digest();
}

export function encryptSecret(value) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return {
    value: encrypted.toString('base64'),
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    version: 1,
  };
}

export function decryptSecret(payload) {
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    encryptionKey(),
    Buffer.from(payload.iv, 'base64')
  );
  decipher.setAuthTag(Buffer.from(payload.tag, 'base64'));
  return Buffer.concat([
    decipher.update(Buffer.from(payload.value, 'base64')),
    decipher.final(),
  ]).toString('utf8');
}

export async function googleAccessToken(credential) {
  const data = await jsonFetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID || '',
      client_secret: process.env.GOOGLE_CLIENT_SECRET || '',
      refresh_token: decryptSecret(credential.refreshToken),
      grant_type: 'refresh_token',
    }),
  });
  return data.access_token;
}

export async function calendarEvidence(dateKey, credential, calendarId = 'primary') {
  if (!credential?.refreshToken) throw new Error('Google Calendar is not connected for offline access');
  const token = await googleAccessToken(credential);
  const bounds = dayBounds(dateKey);
  const url = new URL(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events`);
  url.searchParams.set('timeMin', bounds.start);
  url.searchParams.set('timeMax', bounds.end);
  url.searchParams.set('singleEvents', 'true');
  url.searchParams.set('orderBy', 'startTime');
  const data = await jsonFetch(url, { headers: { Authorization: `Bearer ${token}` } });
  return data.items || [];
}
