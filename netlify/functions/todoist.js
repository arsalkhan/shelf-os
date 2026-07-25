// Netlify Function: /.netlify/functions/todoist
// Proxies Todoist's API so your token lives only in Netlify's environment
// variables, never in the browser bundle. Set TODOIST_TOKEN in Netlify's
// Site settings -> Environment variables.
import { requireOwner } from './_auth.js';

export async function handler(event) {
  const authError = await requireOwner(event);
  if (authError) return authError;

  const token = process.env.TODOIST_TOKEN;
  if (!token) {
    return { statusCode: 500, body: JSON.stringify({ error: 'TODOIST_TOKEN not set in Netlify env vars' }) };
  }

  const { action, payload } = JSON.parse(event.body || '{}');
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  const api = 'https://api.todoist.com/api/v1';

  try {
    let res, data;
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
          ? `${api}/tasks?limit=200`
          : `${api}/tasks/filter?query=${encodeURIComponent(filter)}&limit=200`;
        res = await fetch(endpoint, { headers });
        data = await res.json();
        if (res.ok) data = data.results || [];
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
    return { statusCode: 200, body: JSON.stringify(data) };
  } catch (err) {
    return { statusCode: 500, body: JSON.stringify({ error: err.message }) };
  }
}
