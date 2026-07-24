// Netlify Function: /.netlify/functions/todoist
// Proxies Todoist's API so your token lives only in Netlify's environment
// variables, never in the browser bundle. Set TODOIST_TOKEN in Netlify's
// Site settings -> Environment variables.

export async function handler(event) {
  const token = process.env.TODOIST_TOKEN;
  if (!token) {
    return { statusCode: 500, body: JSON.stringify({ error: 'TODOIST_TOKEN not set in Netlify env vars' }) };
  }

  const { action, payload } = JSON.parse(event.body || '{}');
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };

  try {
    let res, data;
    switch (action) {
      case 'getTasks': {
        const filter = payload?.filter || 'today | overdue';
        res = await fetch(`https://api.todoist.com/rest/v2/tasks?filter=${encodeURIComponent(filter)}`, { headers });
        data = await res.json();
        break;
      }
      case 'completeTask': {
        res = await fetch(`https://api.todoist.com/rest/v2/tasks/${payload.taskId}/close`, { method: 'POST', headers });
        data = res.ok ? { ok: true } : await res.json();
        break;
      }
      case 'createTask': {
        res = await fetch('https://api.todoist.com/rest/v2/tasks', {
          method: 'POST', headers, body: JSON.stringify(payload),
        });
        data = await res.json();
        break;
      }
      case 'updateTask': {
        res = await fetch(`https://api.todoist.com/rest/v2/tasks/${payload.taskId}`, {
          method: 'POST', headers, body: JSON.stringify(payload.patch),
        });
        data = res.ok ? { ok: true } : await res.json();
        break;
      }
      case 'deleteTask': {
        res = await fetch(`https://api.todoist.com/rest/v2/tasks/${payload.taskId}`, { method: 'DELETE', headers });
        data = res.ok ? { ok: true } : await res.json();
        break;
      }
      case 'getCompletedToday': {
        const since = new Date();
        since.setHours(0, 0, 0, 0);
        res = await fetch(`https://api.todoist.com/sync/v9/completed/get_all?since=${since.toISOString()}`, { headers });
        data = await res.json();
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
