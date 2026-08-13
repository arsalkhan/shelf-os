import { MAX_EVIDENCE_ITEMS, asText } from '../../src/lib/contracts.js';

function taskDate(task) {
  return String(task?.due?.date || task?.due?.datetime || task?.dueDate || '').slice(0, 10) || null;
}

function isRecurring(task) {
  return Boolean(task?.recurring || task?.due?.is_recurring || task?.due?.isRecurring || task?.is_recurring);
}

export function compactTask(task) {
  return {
    id: String(task?.id || ''),
    content: asText(task?.content, 240),
    completed: Boolean(task?.completed),
    dueDate: taskDate(task),
    recurring: isRecurring(task),
    priority: Number(task?.priority) || 1,
    projectId: task?.project_id ? String(task.project_id) : null,
    createdAt: task?.created_at || task?.added_at || null,
  };
}

function priorTaskStates(history, taskId) {
  return history
    .flatMap((day) => day?.todoistTasks || day?.todoist || [])
    .filter((task) => String(task?.id) === String(taskId))
    .map((task) => ({ date: taskDate(task) || task?.dueDate || null, recurring: isRecurring(task) || task?.recurring }))
    .filter((item) => item.date);
}

export function classifyTodoistBacklog(tasks = [], history = [], observedDate, actionHistory = []) {
  const shelfReschedules = new Set((actionHistory || [])
    .filter((action) => action?.action === 'updateTask' || action?.action === 'reschedule')
    .map((action) => String(action?.targetId || action?.taskId || '')));
  return tasks.slice(0, MAX_EVIDENCE_ITEMS).map((raw) => {
    const task = compactTask(raw);
    const states = [...priorTaskStates(history, task.id), { date: task.dueDate, recurring: task.recurring }]
      .filter((item) => item.date && !item.recurring);
    let dueChanges = 0;
    for (let index = 1; index < states.length; index += 1) {
      if (states[index].date > states[index - 1].date) dueChanges += 1;
    }
    if (task.recurring) return { ...task, classification: 'recurring', dueChanges: 0, confidence: 1 };
    if (dueChanges >= 2) {
      return {
        ...task,
        classification: 'postponed_pattern',
        dueChanges,
        confidence: history.length >= 10 ? 0.9 : 0.65,
        shelfInitiated: shelfReschedules.has(task.id),
      };
    }
    if (task.dueDate && task.dueDate < observedDate) {
      return { ...task, classification: 'overdue', dueChanges, confidence: 1 };
    }
    const ageDays = task.createdAt
      ? Math.floor((new Date(`${observedDate}T12:00:00Z`) - new Date(task.createdAt)) / 86400000)
      : null;
    if (!task.dueDate && Number.isFinite(ageDays) && ageDays >= 14) {
      return { ...task, classification: 'stale_undated', dueChanges, ageDays, confidence: 0.8 };
    }
    return { ...task, classification: 'active', dueChanges, confidence: history.length ? 0.8 : 0.5 };
  });
}

export function summarizeWorkbook(workbook = {}) {
  if (!workbook || !Object.keys(workbook).length) return null;
  return {
    focus: asText(workbook.focus, 300),
    commitments: (workbook.commitments || workbook.successCriteria || []).slice(0, 8).map((item) => ({
      id: String(item.id || ''),
      label: asText(item.label || item.content, 240),
      complete: Boolean(item.complete),
    })).filter((item) => item.label),
    experiment: workbook.experiment ? {
      instruction: asText(workbook.experiment.instruction, 400),
      notes: asText(workbook.experiment.notes, 500),
    } : null,
    habits: (workbook.habits || []).slice(0, 12).map((item) => ({
      label: asText(item.label, 160), complete: Boolean(item.complete),
    })),
    obstacles: (workbook.actionPlans || []).slice(0, 8).map((item) => ({
      task: asText(item.task, 200),
      obstacle: asText(item.obstacle || item.interruption, 240),
      response: asText(item.ifObstacleThen || item.response, 300),
    })).filter((item) => item.obstacle || item.response),
    journalPrompt: asText(workbook.journalPrompt, 400),
  };
}

export function recurringDreamThemes(currentThemes = [], priorInsights = [], minimumDates = 2) {
  const normalize = (value) => asText(value, 160).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const counts = new Map();
  priorInsights.forEach((insight) => {
    new Set((insight?.themes || []).map(normalize).filter(Boolean)).forEach((theme) => {
      counts.set(theme, (counts.get(theme) || 0) + 1);
    });
  });
  return currentThemes.filter((theme) => (counts.get(normalize(theme)) || 0) >= minimumDates);
}

export function buildEvidenceRegistry({ tasks = [], analysis = [], workbookSummary, timeSummary, goals = [], patterns = [] }) {
  const registry = [];
  tasks.slice(0, 16).forEach((task) => {
    const compact = compactTask(task);
    if (!compact.completed && compact.dueDate) registry.push({
      id: `todoist.task.${compact.id}.missed`,
      kind: 'todoist_missed',
      summary: `Task “${compact.content}” was not completed by ${compact.dueDate}.`,
      sourceIds: [`todoist:${compact.id}`],
      importance: compact.priority / 4,
    });
  });
  analysis.filter((item) => item.classification !== 'active').slice(0, 12).forEach((item) => registry.push({
    id: `todoist.backlog.${item.id}.${item.classification}`,
    kind: `todoist_${item.classification}`,
    summary: `Backlog task “${item.content}” is classified as ${item.classification.replaceAll('_', ' ')}.`,
    sourceIds: [`todoist:${item.id}`],
    importance: item.classification === 'postponed_pattern' ? 0.9 : 0.7,
  }));
  (workbookSummary?.commitments || []).slice(0, 8).forEach((item, index) => registry.push({
    id: `workbook.commitment.${item.id || index + 1}`,
    kind: 'workbook_commitment',
    summary: `Workbook commitment “${item.label}” was ${item.complete ? 'completed' : 'not completed'}.`,
    sourceIds: ['workbook'],
    importance: item.complete ? 0.45 : 0.8,
  }));
  if (Number(timeSummary?.minutes) >= 0) registry.push({
    id: 'toggl.total_minutes', kind: 'time_total',
    summary: `${Number(timeSummary.minutes) || 0} minutes were tracked.`, sourceIds: ['toggl'], importance: 0.55,
  });
  goals.slice(0, 8).forEach((goal) => registry.push({
    id: `goal.${goal.id}.trajectory`, kind: 'goal_trajectory',
    summary: `${goal.title} is ${Number.isFinite(goal.progress) ? `${Math.round(goal.progress * 100)}% complete` : 'not yet measurably tracked'}.`,
    sourceIds: [`goal:${goal.id}`], importance: goal.isPrimary ? 0.95 : 0.6,
  }));
  patterns.slice(0, 8).forEach((pattern) => registry.push({
    id: `pattern.${pattern.id}`, kind: 'pattern', summary: asText(pattern.observation, 400),
    sourceIds: pattern.evidenceIds || [], importance: 0.9,
  }));
  return registry.slice(0, MAX_EVIDENCE_ITEMS);
}
