import { createTask, getProjects, getTasks, updateTask } from './todoist';
import { labelsForShelfArea } from './shelf';

const PROJECT_ALIASES = {
  S: ['spiritual', 'spirit'],
  H: ['health'],
  E: ['entertainment', 'entertainement', 'enjoyment', 'personal'],
  L: ['love', 'relationship', 'relationships'],
  F: ['finance', 'financial', 'finances'],
};

const PROJECT_LABELS = {
  S: 'Spiritual',
  H: 'Health',
  E: 'Entertainment',
  L: 'Love',
  F: 'Finance',
};

function normalized(value) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function projectMap(projects) {
  return Object.fromEntries(Object.entries(PROJECT_ALIASES).map(([code, aliases]) => {
    const project = projects.find((item) => {
      const name = normalized(item.name);
      return aliases.some((alias) => (
        name === alias
        || name.startsWith(`${alias} `)
        || name.endsWith(` ${alias}`)
      ));
    });
    return [code, project || null];
  }));
}

function duePatch(action) {
  if (action.dueTime) {
    const localDate = new Date(`${action.dueDate}T${action.dueTime}:00`);
    if (!Number.isNaN(localDate.getTime())) return { due_datetime: localDate.toISOString() };
  }
  return { due_date: action.dueDate };
}

export async function applyCoachTodoistActions(actions = []) {
  if (!actions.length) return getTasks('today');
  const [projectList, existingTasks] = await Promise.all([getProjects(), getTasks('all')]);
  const projects = projectMap(projectList);
  const knownTasks = [...existingTasks];

  for (const action of actions) {
    const areaCode = PROJECT_ALIASES[action.shelfArea] ? action.shelfArea : 'F';
    if (action.action === 'create') {
      const duplicate = knownTasks.some((task) => (
        normalized(task.content) === normalized(action.content)
        && String(task.due?.date || task.due?.datetime || '').startsWith(action.dueDate)
      ));
      if (duplicate) continue;
      const project = projects[areaCode];
      if (!project) {
        throw new Error(`Create a Todoist project named “${PROJECT_LABELS[areaCode]}” before syncing this commitment.`);
      }
      if (project.is_shared || project.is_collaborative) {
        throw new Error(`SHELF will not create autonomous tasks in the shared Todoist project “${project.name}”.`);
      }
      const created = await createTask({
        content: action.content,
        project_id: project.id,
        labels: labelsForShelfArea(['shelf-os'], areaCode),
        priority: Math.max(1, Math.min(4, Number(action.priority) || 1)),
        description: [
          action.reason,
          action.linkedGoal ? `Linked goal: ${action.linkedGoal}` : '',
          action.estimatedMinutes ? `Estimated duration: ${action.estimatedMinutes} minutes` : '',
        ].filter(Boolean).join('\n'),
        ...(action.estimatedMinutes ? {
          duration: Number(action.estimatedMinutes),
          duration_unit: 'minute',
        } : {}),
        ...duePatch(action),
        _shelfAction: {
          idempotencyKey: [
            'coach-create',
            action.dueDate,
            normalized(action.content),
          ].join('-'),
          reason: action.reason || 'Daily coaching commitment',
          evidenceIds: action.evidenceIds || [],
        },
      });
      knownTasks.push(created);
    } else if (action.action === 'reschedule' && action.taskId) {
      const existingTask = knownTasks.find((task) => String(task.id) === String(action.taskId));
      if (!existingTask) {
        throw new Error('The Todoist task selected for rescheduling is no longer active.');
      }
      const existingProject = projectList.find(
        (project) => String(project.id) === String(existingTask.project_id)
      );
      if (existingProject?.is_shared || existingProject?.is_collaborative) {
        throw new Error(`SHELF will not reschedule tasks in the shared Todoist project “${existingProject.name}”.`);
      }
      await updateTask(action.taskId, {
        ...duePatch(action),
        _shelfAction: {
          idempotencyKey: `coach-reschedule-${action.taskId}-${action.dueDate}-${action.dueTime || 'day'}`,
          reason: action.reason || 'Daily coaching reschedule',
          evidenceIds: action.evidenceIds || [],
        },
      });
      Object.assign(existingTask, {
        due: {
          ...(existingTask.due || {}),
          date: action.dueDate,
          datetime: action.dueTime
            ? new Date(`${action.dueDate}T${action.dueTime}:00`).toISOString()
            : null,
        },
      });
    }
  }

  return getTasks('today');
}
