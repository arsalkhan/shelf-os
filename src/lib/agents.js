import { getAuthToken } from './firebase';

export async function triggerDailyPreparation(closeDate, force = false) {
  const token = await getAuthToken();
  const response = await fetch('/.netlify/functions/agent-control', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({ action: 'run', closeDate, force }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Could not prepare the daily session');
  return data;
}

export async function startServerCalendarConnection() {
  const token = await getAuthToken();
  const response = await fetch('/.netlify/functions/google-oauth-start', {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Could not start Google Calendar connection');
  window.location.assign(data.url);
}

export async function undoAgentAction(actionId) {
  const token = await getAuthToken();
  const response = await fetch('/.netlify/functions/agent-control', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({ action: 'undo', actionId }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Could not undo this action');
  return data;
}
