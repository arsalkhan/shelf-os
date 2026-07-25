import { getPersona, savePersona } from './data';

export const REQUIRED_PERSONA_GOALS = [
  { id: 'goal-make-a-charity', title: 'To make a charity', category: 'SPIRITUAL' },
  { id: 'goal-thought-leader', title: 'To be a thought leader', category: 'PERSONAL' },
  { id: 'goal-work-from-anywhere', title: 'To work from anywhere in the world', category: 'FINANCIAL' },
  { id: 'goal-seven-figure-income', title: 'To earn a 7 figure income in PK', category: 'FINANCIAL' },
  { id: 'goal-travel-the-world', title: 'Travel the world', category: 'PERSONAL' },
  { id: 'goal-family-umrah', title: 'Go to umrah with entire fam', category: 'SPIRITUAL' },
  { id: 'goal-home-environment', title: 'Have the best type of environment in home', category: 'RELATIONSHIP' },
  { id: 'goal-phd', title: 'Doing my PhD', category: 'PERSONAL' },
  {
    id: 'goal-health-numbers',
    title: 'Staying away from supplements and medicines and maintaining a good number of everything',
    category: 'HEALTH',
    context: 'Vitamins, minerals, BMI, blood pressure, blood sugar, and heart rate.',
  },
];

const migrations = new Map();

function normalizedText(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[‘’“”'"`]/g, '')
    .replace(/[^a-z0-9$]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function matchingGoals(card) {
  const text = normalizedText(`${card.title || ''} ${card.content || ''}`);
  return REQUIRED_PERSONA_GOALS.filter((goal) => text.includes(normalizedText(goal.title)));
}

function retainedContext(card) {
  return String(card?.content || '')
    .split('\n')
    .filter((line) => !/^\s*(?:shelf|categor(?:y|ies))\s*[:—–-]/i.test(line))
    .join('\n')
    .trim();
}

function residualCombinedCard(card) {
  const titleContainsRequiredGoal = matchingGoals({ title: card.title, content: '' }).length > 0;
  const remainingLines = String(card.content || '')
    .split('\n')
    .filter((line) => !matchingGoals({ title: line, content: '' }).length)
    .filter((line) => !/^\s*(?:shelf|categor(?:y|ies))\s*[:—–-]/i.test(line))
    .filter((line) => line.trim());
  if (!remainingLines.length && titleContainsRequiredGoal) return null;
  if (!remainingLines.length && !String(card.title || '').trim()) return null;
  return {
    ...card,
    title: titleContainsRequiredGoal ? 'Additional goal' : card.title,
    content: remainingLines.join('\n'),
  };
}

export function reconcilePersonaGoals(persona) {
  const goalMigrationComplete = persona?._migrations?.personaGoalCards === 1;
  const sourceColumns = Array.isArray(persona?.board?.columns) ? persona.board.columns : [];
  const columns = sourceColumns.map((column) => ({
    ...column,
    cards: Array.isArray(column.cards) ? [...column.cards] : [],
  }));
  let goalsColumn = columns.find((column) => /^goals?$/i.test(String(column.title || '').trim()));
  if (!goalsColumn) {
    goalsColumn = { id: 'column-goals', title: 'Goals', cards: [] };
    columns.push(goalsColumn);
  }

  if (!goalMigrationComplete) {
    const analyzed = goalsColumn.cards.map((card) => ({ card, matches: matchingGoals(card) }));
    const unrelatedCards = [
      ...analyzed.filter((item) => !item.matches.length).map((item) => item.card),
      ...analyzed
        .filter((item) => item.matches.length > 1)
        .map((item) => residualCombinedCard(item.card))
        .filter(Boolean),
    ];
    const individualCards = analyzed.filter((item) => item.matches.length === 1);

    const requiredCards = REQUIRED_PERSONA_GOALS.map((goal) => {
      const existing = individualCards.find((item) => item.matches[0].id === goal.id)?.card;
      const existingContext = retainedContext(existing);
      const context = [goal.context, existingContext]
        .filter(Boolean)
        .filter((item, index, items) => items.indexOf(item) === index)
        .join('\n');
      return {
        id: existing?.id || goal.id,
        title: goal.title,
        content: [`SHELF: ${goal.category}`, context].filter(Boolean).join('\n'),
      };
    });

    goalsColumn.cards = [...unrelatedCards, ...requiredCards];
  }

  if (!columns.some((column) => column.title.toLowerCase() === 'coach notes')) {
    columns.push({ id: 'column-coach-notes', title: 'Coach Notes', cards: [] });
  }
  if (!columns.some((column) => column.title.toLowerCase() === 'patterns')) {
    columns.push({ id: 'column-patterns', title: 'Patterns', cards: [] });
  }
  const nextPersona = {
    ...persona,
    version: Math.max(Number(persona?.version) || 0, 3),
    _migrations: { ...(persona?._migrations || {}), personaGoalCards: 1 },
    board: { ...(persona?.board || {}), columns },
  };
  const changed = JSON.stringify(persona) !== JSON.stringify(nextPersona);
  return { persona: nextPersona, changed };
}

export function ensurePersonaGoals(uid) {
  if (!uid) return Promise.resolve(null);
  if (migrations.has(uid)) return migrations.get(uid);
  const request = getPersona(uid)
    .then(async (persona) => {
      const reconciled = reconcilePersonaGoals(persona);
      if (reconciled.changed) await savePersona(uid, reconciled.persona);
      return reconciled.persona;
    })
    .finally(() => migrations.delete(uid));
  migrations.set(uid, request);
  return request;
}
