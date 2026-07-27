// Netlify Function: /.netlify/functions/todoist
// Proxies Todoist's API so your token lives only in Netlify's environment
// variables, never in the browser bundle. Set TODOIST_TOKEN in Netlify's
// Site settings -> Environment variables.
import { requireOwner } from './_auth.js';
import crypto from 'node:crypto';
import { adminDb } from './_firebaseAdmin.js';

const MUTATING_ACTIONS = new Set(['completeTask', 'createTask', 'updateTask', 'deleteTask']);

function actionId(action, payload) {
  const explicit = payload?._shelfAction?.idempotencyKey;
  if (explicit) return String(explicit).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 100);
  return crypto.createHash('sha256')
    .update(JSON.stringify({ action, payload }))
    .digest('hex')
    .slice(0, 24);
}

function cleanPayload(payload) {
  if (!payload || typeof payload !== 'object') return payload;
  const { _shelfAction: _audit, ...clean } = payload;
  return clean;
}

export async function handler(event) {
  const authError = await requireOwner(event);
  if (authError) return authError;

  const token = process.env.TODOIST_TOKEN;
  if (!token) {
    return { statusCode: 500, body: JSON.stringify({ error: 'TODOIST_TOKEN not set in Netlify env vars' }) };
  }

  const { action, payload: rawPayload } = JSON.parse(event.body || '{}');
  const payload = cleanPayload(rawPayload);
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  const api = 'https://api.todoist.com/api/v1';

  try {
    const auditId = MUTATING_ACTIONS.has(action) ? actionId(action, rawPayload) : null;
    const actionRef = auditId && process.env.FIREBASE_SERVICE_ACCOUNT_JSON
      ? adminDb().doc(`users/${process.env.ALLOWED_USER_UID}/actions/${auditId}`)
      : null;
    if (actionRef) {
      const previous = await actionRef.get();
      if (previous.exists && previous.data().status === 'applied') {
        return {
          statusCode: 200,
          body: JSON.stringify(previous.data().result || { ok: true, idempotent: true }),
        };
      }
    }

    let res, data;
    let before = null;
    if (actionRef && ['updateTask', 'deleteTask', 'completeTask'].includes(action) && payload?.taskId) {
      const beforeResponse = await fetch(`${api}/tasks/${payload.taskId}`, { headers });
      if (beforeResponse.ok) before = await beforeResponse.json();
    }
    switch (action) {
      case 'getProjects': {
        res = await fetch(`${api}/projects?limit=200`, { headers });
        data = await res.json();
        if (res.ok) data = data.results || [];
        break;
      }
      case 'getTasks': {
        const filter = payload?.filter || 'today | overdue';
        const endpoint = filter === 'all'
          ? `${api}/tasks`
          : `${api}/tasks/filter?query=${encodeURIComponent(filter)}`;
        const tasks = [];
        let cursor = null;
        do {
          const url = new URL(endpoint);
          url.searchParams.set('limit', '200');
          if (cursor) url.searchParams.set('cursor', cursor);
          res = await fetch(url, { headers });
          data = await res.json();
          if (!res.ok) break;
          tasks.push(...(data.results || []));
          cursor = data.next_cursor || null;
        } while (cursor);
        if (res.ok) data = tasks;
        break;
      }
      case 'completeTask': {
        res = await fetch(`${api}/tasks/${payload.taskId}/close`, { method: 'POST', headers });
        data = res.ok ? { ok: true } : await res.json();
        break;
      }
      case 'createTask': {
        res = await fetch(`${api}/tasks`, {
          method: 'POST', headers, body: JSON.stringify(payload),
        });
        data = await res.json();
        break;
      }
      case 'updateTask': {
        res = await fetch(`${api}/tasks/${payload.taskId}`, {
          method: 'POST', headers, body: JSON.stringify(payload.patch),
        });
        data = res.ok ? { ok: true } : await res.json();
        break;
      }
      case 'deleteTask': {
        res = await fetch(`${api}/tasks/${payload.taskId}`, { method: 'DELETE', headers });
        data = res.ok ? { ok: true } : await res.json();
        break;
      }
      case 'getCompletedToday': {
        const since = new Date();
        since.setHours(0, 0, 0, 0);
        const until = new Date(since);
        until.setDate(until.getDate() + 1);
        res = await fetch(
          `${api}/tasks/completed/by_completion_date?since=${encodeURIComponent(since.toISOString())}&until=${encodeURIComponent(until.toISOString())}&limit=200`,
          { headers }
        );
        data = await res.json();
        if (res.ok) data = data.results || [];
        break;
      }
      case 'getCompletedByDueDate': {
        const date = payload?.date;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) {
          return { statusCode: 400, body: JSON.stringify({ error: 'Valid date required' }) };
        }
        const until = new Date(`${date}T00:00:00Z`);
        until.setUTCDate(until.getUTCDate() + 1);
        res = await fetch(
          `${api}/tasks/completed/by_due_date?since=${encodeURIComponent(`${date}T00:00:00Z`)}&until=${encodeURIComponent(until.toISOString())}&limit=200`,
          { headers }
        );
        data = await res.json();
        if (res.ok) data = (data.items || []).map((task) => ({ ...task, completed: true }));
        break;
      }
      default:
        return { statusCode: 400, body: JSON.stringify({ error: 'Unknown action' }) };
    }
    if (!res.ok) return { statusCode: res.status, body: JSON.stringify(data) };
    if (actionRef) {
      await actionRef.set({
        id: auditId,
        provider: 'todoist',
        action,
        status: 'applied',
        reason: rawPayload?._shelfAction?.reason || 'User action in SHELF',
        evidenceIds: rawPayload?._shelfAction?.evidenceIds || [],
        before,
        request: payload,
        result: data,
        externalId: String(data?.id || payload?.taskId || ''),
        appliedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        undoExpiresAt: new Date(Date.now() + 365 * 86400000).toISOString(),
      });
    }
    return { statusCode: 200, body: JSON.stringify(data) };
  } catch (err) {
    return { statusCode: 500, body: JSON.stringify({ error: err.message }) };
  }
}
