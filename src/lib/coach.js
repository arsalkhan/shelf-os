import { getAuthToken } from './firebase';
import { getTaskShelfArea } from './shelf';

const FN = '/.netlify/functions/coach';
const MAX_HISTORY_MESSAGES = 8;
const MAX_MESSAGE_CHARS = 2000;
const MAX_PERSONA_CHARS = 6000;
const CORE_PERSONA_COLUMNS = new Set([
  'Constants',
  'Goals',
  'Remember',
  'Themes',
  'Systems',
  'Habits to Add',
  'Habits to stop',
  'Coach Notes',
  'Patterns',
]);

function truncate(text, max) {
  const value = String(text || '').trim();
  return value.length > max ? `${value.slice(0, max)}…` : value;
}

export async function askCoach(systemPrompt, messages, options = {}) {
  const token = await getAuthToken();
  const compactMessages = messages
    .slice(-MAX_HISTORY_MESSAGES)
    .map((message) => ({ ...message, text: truncate(message.text, MAX_MESSAGE_CHARS) }));
  const res = await fetch(FN, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      systemPrompt: truncate(systemPrompt, 9000),
      messages: compactMessages,
      maxOutputTokens: options.maxOutputTokens,
    }),
  });
  if (!res.ok) {
    const error = await res.json().catch(() => ({}));
    const message = typeof error.error === 'string'
      ? error.error
      : error.error?.message || `Coach call failed: ${res.status}`;
    const requestError = new Error(message);
    requestError.code = error.code || '';
    throw requestError;
  }
  const data = await res.json();
  return data.text;
}

export function buildSystemPrompt({ persona, todayTasks, shelfMinutesToday, lastJournalEntry }) {
  const boardColumns = persona?.board?.columns;
  const personaText = Array.isArray(boardColumns)
    ? truncate(
      boardColumns
        .filter((column) => CORE_PERSONA_COLUMNS.has(column.title))
        .map((column) => {
          const cardLimit = column.title === 'Remember' ? 5 : 6;
          const cards = (column.cards || []).slice(0, cardLimit)
            .map((card) => (
              `- ${truncate(card.title, 240)}${card.content ? `: ${truncate(card.content, 500)}` : ''}`
            ))
            .join('\n');
          return cards ? `### ${column.title}\n${cards}` : '';
        })
        .filter(Boolean)
        .join('\n\n'),
      MAX_PERSONA_CHARS
    )
    : Object.entries(persona || {})
      .slice(0, 12)
      .map(([key, value]) => (
        `- ${key}: ${truncate(typeof value === 'string' ? value : JSON.stringify(value), 500)}`
      ))
      .join('\n');

  const tasksText = (todayTasks || [])
    .slice(0, 20)
    .map((task) => {
      const area = getTaskShelfArea(task);
      return `- [${task.completed ? 'x' : ' '}] [${area.label}] ${task.content}${task.priority ? ` (priority ${task.priority})` : ''}`;
    })
    .join('\n');

  const shelfText = Object.entries(shelfMinutesToday || {})
    .map(([area, minutes]) => `- ${area}: ${Math.round(minutes)} min`)
    .join('\n');

  return `You are the user's personal accountability coach inside SHELF OS.
SHELF = Spiritual, Health, Entertainment, Love, Finance.
Be direct, warm, concise, and specific. Ground advice in supplied data.
Use clean Markdown: short headings, **bold key points**, and bullets or numbered steps where useful.
Never return a dense wall of text. Keep normal replies below 250 words.
Always end with **Next action:** followed by one concrete action.

## Compact persona
${personaText || '(not filled in yet)'}

## Today's tasks
${tasksText || '(no tasks synced yet)'}

## Time today
${shelfText || '(no time tracked yet)'}

## Latest journal
${truncate(lastJournalEntry, 1800) || '(no journal entry yet)'}
`;
}
