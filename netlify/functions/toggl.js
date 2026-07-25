// Netlify Function: /.netlify/functions/toggl
// Set TOGGL_API_TOKEN and TOGGL_WORKSPACE_ID in Netlify's env vars.
import { requireOwner } from './_auth.js';

export async function handler(event) {
  const authError = await requireOwner(event);
  if (authError) return authError;

  const token = process.env.TOGGL_API_TOKEN;
  const workspaceId = process.env.TOGGL_WORKSPACE_ID;
  if (!token || !workspaceId) {
    return { statusCode: 500, body: JSON.stringify({ error: 'TOGGL_API_TOKEN or TOGGL_WORKSPACE_ID not set' }) };
  }

  const auth = Buffer.from(`${token}:api_token`).toString('base64');
  const headers = { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json' };

  const { action, payload } = JSON.parse(event.body || '{}');

  try {
    let res, data;
    switch (action) {
      case 'currentEntry': {
        res = await fetch('https://api.track.toggl.com/api/v9/me/time_entries/current', { headers });
        data = await res.json();
        break;
      }
      case 'startEntry': {
        // payload: { description, projectId }
        res = await fetch(`https://api.track.toggl.com/api/v9/workspaces/${workspaceId}/time_entries`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            created_with: 'shelf-os',
            description: payload.description || '',
            project_id: payload.projectId ? Number(payload.projectId) : null,
            start: new Date().toISOString(),
            duration: -1, // running entry
            workspace_id: Number(workspaceId),
          }),
        });
        data = await res.json();
        break;
      }
      case 'stopEntry': {
        res = await fetch(
          `https://api.track.toggl.com/api/v9/workspaces/${workspaceId}/time_entries/${payload.entryId}/stop`,
          { method: 'PATCH', headers }
        );
        data = await res.json();
        break;
      }
      case 'todayEntries': {
        const start = new Date(); start.setHours(0, 0, 0, 0);
        const end = new Date(); end.setHours(23, 59, 59, 999);
        res = await fetch(
          `https://api.track.toggl.com/api/v9/me/time_entries?start_date=${start.toISOString()}&end_date=${end.toISOString()}`,
          { headers }
        );
        data = await res.json();
        break;
      }
      case 'rangeEntries': {
        // payload: local-day boundaries converted to ISO timestamps by the browser
        res = await fetch(
          `https://api.track.toggl.com/api/v9/me/time_entries?start_date=${encodeURIComponent(payload.startDate)}&end_date=${encodeURIComponent(payload.endDate)}`,
          { headers }
        );
        data = await res.json();
        break;
      }
      case 'projects': {
        res = await fetch(`https://api.track.toggl.com/api/v9/workspaces/${workspaceId}/projects`, { headers });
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
