import { adminDb } from './_firebaseAdmin.js';

function taskPatch(task = {}) {
  return Object.fromEntries(Object.entries({
    content: task.content,
    description: task.description,
    project_id: task.project_id,
    priority: task.priority,
    labels: task.labels,
    due_date: task.due?.date,
    deadline_date: task.deadline?.date,
  }).filter(([, value]) => value !== undefined && value !== null));
}

export async function undoAction(actionId) {
  const uid = process.env.ALLOWED_USER_UID;
  const ref = adminDb().doc(`users/${uid}/actions/${actionId}`);
  const snap = await ref.get();
  if (!snap.exists) throw new Error('Action not found');
  const action = snap.data();
  if (action.status === 'undone') return action;
  if (new Date(action.undoExpiresAt).getTime() < Date.now()) throw new Error('Undo period has expired');
  if (action.provider !== 'todoist') throw new Error('This provider does not support undo yet');
  const token = process.env.TODOIST_TOKEN;
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  const api = 'https://api.todoist.com/api/v1';
  let response;
  let replacement = null;
  if (action.action === 'createTask') {
    response = await fetch(`${api}/tasks/${action.externalId}`, { method: 'DELETE', headers });
  } else if (action.action === 'deleteTask') {
    response = await fetch(`${api}/tasks`, {
      method: 'POST',
      headers,
      body: JSON.stringify(taskPatch(action.before)),
    });
    replacement = await response.json().catch(() => null);
  } else if (action.action === 'completeTask') {
    response = await fetch(`${api}/tasks/${action.externalId}/reopen`, { method: 'POST', headers });
  } else if (action.action === 'updateTask') {
    response = await fetch(`${api}/tasks/${action.externalId}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(taskPatch(action.before)),
    });
  } else {
    throw new Error('Unsupported action type');
  }
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error || `Todoist undo failed: ${response.status}`);
  }
  await ref.set({
    status: 'undone',
    undoneAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    undoResult: replacement || { ok: true },
  }, { merge: true });
  return { ...action, status: 'undone' };
}
