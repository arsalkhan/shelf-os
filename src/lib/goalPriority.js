const REVENUE_FOCUS = /\b(7[\s-]*figure|seven[\s-]*figure|sales|revenue|monthly income)\b/i;

export function goalFocusScore(goal) {
  const text = `${goal?.title || ''} ${goal?.context || goal?.content || goal?.summary || ''}`;
  if (/\b(7[\s-]*figure|seven[\s-]*figure)\b/i.test(text)) return 100;
  if (REVENUE_FOCUS.test(text)) return 90;
  return Number(goal?.priority) || 0;
}

export function sortGoalsByFocus(goals = []) {
  return [...goals]
    .map((goal) => ({
      ...goal,
      isPrimary: goal.isPrimary || goalFocusScore(goal) === 100,
      priority: Math.max(Number(goal.priority) || 0, goalFocusScore(goal)),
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
