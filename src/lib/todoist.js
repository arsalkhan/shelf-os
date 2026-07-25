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
  if (!res.ok) throw new Error(`Todoist ${action} failed: ${res.status}`);
  return res.json();
}

export const getTasks = (filter) => call('getTasks', { filter });
export const completeTask = (taskId) => call('completeTask', { taskId });
export const createTask = (task) => call('createTask', task);
export const updateTask = (taskId, patch) => call('updateTask', { taskId, patch });
export const deleteTask = (taskId) => call('deleteTask', { taskId });
export const getCompletedToday = () => call('getCompletedToday', {});
export const getCompletedByDueDate = (date) => call('getCompletedByDueDate', { date });
