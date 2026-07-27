import { getAuthToken } from './firebase';
import { startServerCalendarConnection } from './agents';

const CONNECTION_KEY = 'shelf-os-google-calendar-server-connected';

if (typeof window !== 'undefined') {
  const params = new URLSearchParams(window.location.search);
  if (params.get('calendar') === 'connected') {
    localStorage.setItem(CONNECTION_KEY, 'true');
    params.delete('calendar');
    window.history.replaceState({}, '', `${window.location.pathname}${params.size ? `?${params}` : ''}`);
  }
}

export async function requestAccess() {
  return startServerCalendarConnection();
}

export function hasAccess() {
  return typeof localStorage !== 'undefined' && localStorage.getItem(CONNECTION_KEY) === 'true';
}

export async function getEventsForDate(dateKey, calendarId = 'primary') {
  const token = await getAuthToken();
  const response = await fetch('/.netlify/functions/calendar-api', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({ action: 'eventsForDate', date: dateKey, calendarId }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 409) localStorage.removeItem(CONNECTION_KEY);
    throw new Error(data.error || 'Google Calendar request failed');
  }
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
