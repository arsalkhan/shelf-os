// Client wrapper — calls our Netlify Function, which holds the real token.
import { getAuthToken } from './firebase';

const FN = '/.netlify/functions/todoist';

async function call(action, payload) {
  const token = await getAuthToken();
  const res = await fetch(FN, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({ action, payload }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || data.message || `Todoist ${action} failed: ${res.status}`);
  }
  return data;
}

export const getTasks = (filter) => call('getTasks', { filter });
export const getProjects = () => call('getProjects', {});
export const completeTask = (taskId) => call('completeTask', { taskId });
export const createTask = (task) => call('createTask', task);
export const updateTask = (taskId, patch) => {
  const { _shelfAction, ...cleanPatch } = patch;
  return call('updateTask', { taskId, patch: cleanPatch, _shelfAction });
};
export const deleteTask = (taskId) => call('deleteTask', { taskId });
export const getCompletedToday = () => call('getCompletedToday', {});
export const getCompletedByDueDate = (date) => call('getCompletedByDueDate', { date });
