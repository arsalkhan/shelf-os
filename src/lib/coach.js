import { getAuthToken } from './firebase';

const FN = '/.netlify/functions/coach';

export async function askCoach(systemPrompt, messages) {
  const token = await getAuthToken();
  const res = await fetch(FN, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({ systemPrompt, messages }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || `Coach call failed: ${res.status}`);
  }
  const data = await res.json();
  return data.text;
}

// Builds the system prompt injected into every coach conversation: persona,
// today's tasks/time, and the most recent journal entry. This is what makes
// the coach feel like it "knows" you instead of starting from zero each time.
export function buildSystemPrompt({ persona, todayTasks, shelfMinutesToday, lastJournalEntry }) {
  const boardColumns = persona?.board?.columns;
  const personaText = Array.isArray(boardColumns)
    ? boardColumns
      .map((column) => {
        const cards = (column.cards || [])
          .map((card) => `- ${card.title}${card.content ? `: ${card.content}` : ''}`)
          .join('\n');
        return cards ? `### ${column.title}\n${cards}` : '';
      })
      .filter(Boolean)
      .join('\n\n')
    : Object.entries(persona || {})
      .map(([k, v]) => `- ${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`)
      .join('\n');

  const tasksText = (todayTasks || [])
    .map((t) => `- [${t.completed ? 'x' : ' '}] ${t.content}${t.priority ? ` (priority ${t.priority})` : ''}`)
    .join('\n');

  const shelfText = Object.entries(shelfMinutesToday || {})
    .map(([area, mins]) => `- ${area}: ${Math.round(mins)} min`)
    .join('\n');

  return `You are the user's personal accountability coach inside their SHELF OS app.
SHELF stands for Spiritual, Health, Entertainment, Love, Finances — the five areas the
user tracks their time and effort against. Be direct, warm, and specific. Always end
with one clear next action. Do not be generic — ground every response in the data below.

## Who they are (persona / values / goals)
${personaText || '(not filled in yet — gently prompt them to fill in the Persona tab)'}

## Today's tasks (from Todoist)
${tasksText || '(no tasks synced yet)'}

## Time invested today by SHELF area (from Toggl)
${shelfText || '(no time tracked yet today)'}

## Most recent journal entry
${lastJournalEntry || '(no journal entry yet)'}
`;
}
