import { useEffect, useState } from 'react';
import { useApp } from '../context/AppContext';
import { getTasks, createTask, completeTask, deleteTask as deleteTodoistTask, updateTask } from '../lib/todoist';
import { getLocalTasks, saveLocalTasks } from '../lib/data';

export default function Tasks() {
  const { uid } = useApp();
  const [todoistTasks, setTodoistTasks] = useState([]);
  const [localTasks, setLocalTasks] = useState([]);
  const [newContent, setNewContent] = useState('');
  const [error, setError] = useState('');

  async function loadTodoist() {
    try { setTodoistTasks(await getTasks('all')); }
    catch { setError('Todoist not connected — check Netlify env vars.'); }
  }

  useEffect(() => {
    loadTodoist();
    if (uid) getLocalTasks(uid).then(setLocalTasks);
  }, [uid]);

  async function addTask() {
    if (!newContent.trim()) return;
    try {
      await createTask({ content: newContent.trim() });
      setNewContent('');
      loadTodoist();
    } catch { setError('Could not add task to Todoist.'); }
  }

  async function toggleDone(task) {
    setTodoistTasks((prev) => prev.map((t) => (t.id === task.id ? { ...t, completed: !t.completed } : t)));
    try { if (!task.completed) await completeTask(task.id); } catch { setError('Could not update task.'); }
  }

  async function editContent(task, content) {
    setTodoistTasks((prev) => prev.map((t) => (t.id === task.id ? { ...t, content } : t)));
  }

  async function saveEdit(task) {
    try { await updateTask(task.id, { content: task.content }); } catch { setError('Could not save edit.'); }
  }

  async function removeTask(task) {
    setTodoistTasks((prev) => prev.filter((t) => t.id !== task.id));
    try { await deleteTodoistTask(task.id); } catch { setError('Could not delete task.'); }
  }

  async function addLocal() {
    const next = [...localTasks, { id: crypto.randomUUID(), content: '', done: false }];
    setLocalTasks(next);
    await saveLocalTasks(uid, next);
  }

  async function updateLocal(id, patch) {
    const next = localTasks.map((t) => (t.id === id ? { ...t, ...patch } : t));
    setLocalTasks(next);
    await saveLocalTasks(uid, next);
  }

  async function removeLocal(id) {
    const next = localTasks.filter((t) => t.id !== id);
    setLocalTasks(next);
    await saveLocalTasks(uid, next);
  }

  return (
    <div className="max-w-2xl mx-auto px-4 py-8 space-y-10">
      <header>
        <h1 className="font-display text-3xl">Tasks</h1>
        <p className="text-sm mt-1" style={{ color: 'var(--paper-dim)' }}>
          Synced from Todoist, plus anything you add directly here.
        </p>
      </header>

      {error && (
        <div className="text-sm rounded-md px-4 py-3" style={{ background: 'var(--ink-raised)', color: 'var(--paper-dim)' }}>
          {error}
        </div>
      )}

      <section>
        <div className="flex gap-2 mb-4">
          <input
            value={newContent}
            onChange={(e) => setNewContent(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && addTask()}
            placeholder="Add a task (goes to Todoist)"
            className="focus-ring flex-1 text-sm rounded-md px-3 py-2"
            style={{ background: 'var(--ink-raised)', border: '1px solid var(--ink-line)' }}
          />
          <button
            onClick={addTask}
            className="focus-ring text-sm px-4 py-2 rounded-md font-display"
            style={{ background: 'var(--shelf-h)', color: 'white' }}
          >
            Add
          </button>
        </div>

        <ul className="space-y-2">
          {todoistTasks.map((task) => (
            <li key={task.id} className="flex items-center gap-3 rounded-md px-4 py-2.5" style={{ background: 'var(--ink-raised)' }}>
              <button
                onClick={() => toggleDone(task)}
                className="focus-ring w-5 h-5 rounded-full border shrink-0"
                style={{ borderColor: 'var(--shelf-h)', background: task.completed ? 'var(--shelf-h)' : 'transparent' }}
              />
              <input
                value={task.content}
                onChange={(e) => editContent(task, e.target.value)}
                onBlur={() => saveEdit(task)}
                className="focus-ring flex-1 bg-transparent text-sm"
                style={{ textDecoration: task.completed ? 'line-through' : 'none', opacity: task.completed ? 0.5 : 1 }}
              />
              <button onClick={() => removeTask(task)} className="focus-ring text-xs opacity-50 hover:opacity-100">
                Delete
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <div className="flex items-center justify-between mb-3">
          <h2 className="font-display text-sm uppercase tracking-wide" style={{ color: 'var(--paper-dim)' }}>
            Local notes / side tasks
          </h2>
          <button onClick={addLocal} className="focus-ring text-xs opacity-70 hover:opacity-100">+ Add</button>
        </div>
        <ul className="space-y-2">
          {localTasks.map((task) => (
            <li key={task.id} className="flex items-center gap-3 rounded-md px-4 py-2.5" style={{ background: 'var(--ink-raised)' }}>
              <button
                onClick={() => updateLocal(task.id, { done: !task.done })}
                className="focus-ring w-5 h-5 rounded-full border shrink-0"
                style={{ borderColor: 'var(--shelf-l)', background: task.done ? 'var(--shelf-l)' : 'transparent' }}
              />
              <input
                value={task.content}
                onChange={(e) => updateLocal(task.id, { content: e.target.value })}
                placeholder="..."
                className="focus-ring flex-1 bg-transparent text-sm"
                style={{ textDecoration: task.done ? 'line-through' : 'none', opacity: task.done ? 0.5 : 1 }}
              />
              <button onClick={() => removeLocal(task.id)} className="focus-ring text-xs opacity-50 hover:opacity-100">
                Delete
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
