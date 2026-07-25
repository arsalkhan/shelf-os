// Client wrapper — calls our Netlify Function, which holds the real token.
import { getAuthToken } from './firebase';

const FN = '/.netlify/functions/toggl';

async function call(action, payload) {
  const token = await getAuthToken();
  const res = await fetch(FN, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({ action, payload }),
  });
  if (!res.ok) throw new Error(`Toggl ${action} failed: ${res.status}`);
  return res.json();
}

export const getCurrentEntry = () => call('currentEntry', {});
export const startEntry = (description, projectId) => call('startEntry', { description, projectId });
export const stopEntry = (entryId) => call('stopEntry', { entryId });
export const getTodayEntries = () => call('todayEntries', {});
export const getRangeEntries = (startDate, endDate) => {
  const start = new Date(`${startDate}T00:00:00`);
  const end = new Date(`${endDate}T23:59:59.999`);
  return call('rangeEntries', {
    startDate: start.toISOString(),
    endDate: end.toISOString(),
  });
};
export const getProjects = () => call('projects', {});

// Relabeling = the "never-stopping timer": stop whatever's running (if
// anything) and immediately start a new entry. From the user's side it
// feels like one continuous timer that just gets a new label.
export async function relabel(description, projectId) {
  const current = await getCurrentEntry();
  if (current && current.id) {
    await stopEntry(current.id);
  }
  return startEntry(description, projectId);
}
