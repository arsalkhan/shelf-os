// Google Calendar needs the user's own consent (OAuth), so unlike Todoist/
// Toggl this runs client-side using Google Identity Services. You create a
// free OAuth Client ID in Google Cloud Console (see SETUP.md) and paste it
// into Settings. The access token lives only in memory for this tab/session.

const SCOPE = 'https://www.googleapis.com/auth/calendar.readonly';
let tokenClient = null;
let accessToken = null;

function loadGis() {
  return new Promise((resolve, reject) => {
    if (window.google?.accounts?.oauth2) return resolve();
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.onload = resolve;
    script.onerror = reject;
    document.head.appendChild(script);
  });
}

export async function requestAccess(clientId) {
  await loadGis();
  return new Promise((resolve, reject) => {
    tokenClient = window.google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: SCOPE,
      callback: (resp) => {
        if (resp.error) return reject(resp);
        accessToken = resp.access_token;
        resolve(accessToken);
      },
    });
    tokenClient.requestAccessToken({ prompt: accessToken ? '' : 'consent' });
  });
}

export function hasAccess() {
  return Boolean(accessToken);
}

export async function getEventsForDate(dateKey, calendarId = 'primary') {
  if (!accessToken) throw new Error('Not connected to Google Calendar yet');
  const start = new Date(`${dateKey}T00:00:00`); start.setHours(0, 0, 0, 0);
  const end = new Date(start); end.setHours(23, 59, 59, 999);
  const url = new URL(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events`);
  url.searchParams.set('timeMin', start.toISOString());
  url.searchParams.set('timeMax', end.toISOString());
  url.searchParams.set('singleEvents', 'true');
  url.searchParams.set('orderBy', 'startTime');

  const res = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!res.ok) throw new Error(`Google Calendar fetch failed: ${res.status}`);
  const data = await res.json();
  return data.items || [];
}

export async function getTodayEvents(calendarId = 'primary') {
  const now = new Date();
  const dateKey = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
  ].join('-');
  return getEventsForDate(dateKey, calendarId);
}
