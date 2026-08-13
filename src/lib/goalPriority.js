export function goalFocusScore(goal) {
  return Number(goal?.priority) || 0;
}

export function sortGoalsByFocus(goals = []) {
  return [...goals]
    .map((goal) => ({
      ...goal,
      isPrimary: Boolean(goal.isPrimary),
      priority: Number(goal.priority) || goalFocusScore(goal),
    }))
    .sort((left, right) => (
      (right.priority || 0) - (left.priority || 0)
      || String(left.title || '').localeCompare(String(right.title || ''))
    ));
}

export function primaryGoalFromPersona(persona) {
  const column = (persona?.board?.columns || []).find((item) => /^goals?$/i.test(item.title || ''));
  return sortGoalsByFocus((column?.cards || []).map((card) => ({
    id: card.id,
    title: card.title,
    context: card.content || '',
  })))[0] || null;
}
