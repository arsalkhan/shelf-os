const DAY_MS = 86400000;

function daysUntil(date, asOfDate) {
  if (!date) return null;
  return Math.ceil((new Date(`${date}T12:00:00Z`) - new Date(`${asOfDate}T12:00:00Z`)) / DAY_MS);
}

export function weekBounds(dateKey) {
  const date = new Date(`${dateKey}T12:00:00Z`);
  const mondayOffset = (date.getUTCDay() + 6) % 7;
  const start = new Date(date.getTime() - mondayOffset * DAY_MS);
  const end = new Date(start.getTime() + 6 * DAY_MS);
  return { weekStart: start.toISOString().slice(0, 10), weekEnd: end.toISOString().slice(0, 10) };
}

export function weeklyFocusScore(goal, { asOfDate, recentTaskGoalIds = [], shelfMinutes = {} } = {}) {
  const rationale = [];
  let score = 0;
  const deadline = daysUntil(goal?.targetDate, asOfDate);
  if (deadline !== null) {
    const points = deadline <= 0 ? 30 : Math.max(0, 30 - Math.floor(deadline / 7) * 3);
    score += points;
    if (points) rationale.push(`Deadline contributes ${points}/30.`);
  }
  const stalled = goal?.velocity === 0 || goal?.stalled === true;
  if (stalled) { score += 25; rationale.push('No measured progress in the recent window.'); }
  const strategic = Math.max(0, Math.min(20, Number(goal?.strategicImportance) || Number(goal?.priority) / 5 || 0));
  score += strategic;
  if (strategic) rationale.push(`Strategic importance contributes ${strategic}/20.`);
  const dependency = Math.min(15, (goal?.blocks || []).length * 5);
  score += dependency;
  if (dependency) rationale.push(`Dependencies contribute ${dependency}/15.`);
  if (!recentTaskGoalIds.includes(goal?.id)) { score += 7; rationale.push('No recently linked task.'); }
  const area = goal?.shelfArea;
  if (area && Number(shelfMinutes?.[area] || 0) === 0) { score += 3; rationale.push('Its SHELF area received no tracked time.'); }
  return { score, rationale };
}

export function selectWeeklyFocus(goals = [], context = {}) {
  const ranked = goals.map((goal) => ({ ...goal, ...weeklyFocusScore(goal, context) }))
    .sort((left, right) => right.score - left.score
      || String(left.targetDate || '9999').localeCompare(String(right.targetDate || '9999'))
      || String(left.id || left.title).localeCompare(String(right.id || right.title)));
  const selected = ranked[0];
  if (!selected) return null;
  const bounds = weekBounds(context.asOfDate);
  return {
    schemaVersion: 1,
    goalId: selected.id,
    title: selected.title,
    objective: selected.objective || selected.milestones?.find((item) => !item.complete)?.title || '',
    ...bounds,
    score: selected.score,
    rationale: selected.rationale,
    manualOverride: false,
  };
}
