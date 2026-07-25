import { format, parseISO } from 'date-fns';
import { askCoach } from './coach';
import { buildCoachPrompt } from './coachPrompt';
import { getPersona, savePersona } from './data';

function parseMemoryPackage(text) {
  const clean = String(text || '').replace(/```(?:json)?|```/gi, '').trim();
  const start = clean.indexOf('{');
  const end = clean.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('Coach memory was not valid JSON');
  const parsed = JSON.parse(clean.slice(start, end + 1));
  return {
    note: parsed.note?.content ? {
      title: String(parsed.note.title || 'Session observation'),
      content: String(parsed.note.content),
    } : null,
    pattern: parsed.pattern?.content ? {
      title: String(parsed.pattern.title || 'Observed pattern'),
      content: String(parsed.pattern.content),
    } : null,
  };
}

function upsertCard(column, card) {
  const existing = column.cards.findIndex((item) => item.id === card.id);
  if (existing < 0) return { ...column, cards: [...column.cards, card] };
  return {
    ...column,
    cards: column.cards.map((item, index) => index === existing ? card : item),
  };
}

function ensureColumn(columns, title, id) {
  const existing = columns.find((column) => column.title.toLowerCase() === title.toLowerCase());
  if (existing) return existing;
  const column = { id, title, cards: [] };
  columns.push(column);
  return column;
}

export async function recordCoachMemory({
  uid,
  date,
  questions,
  answers,
  summary,
  commitments,
  evidence,
}) {
  const session = questions.map((question, index) => ({
    question,
    answer: answers[index] || '',
  })).filter((item) => item.answer);
  const prompt = buildCoachPrompt(
    `Maintain the private, coach-managed Coach Notes and Patterns memories.
Create one concise Coach Note grounded in today's session.
Create a Pattern only when the evidence demonstrates the same behavior across at least two separate dates or sessions. Otherwise return null.
Do not diagnose, praise, moralize, or invent causes. Distinguish observation from inference.
Return strict JSON only:
{"note":{"title":"3-7 words","content":"1-2 evidence-based sentences"},"pattern":{"title":"3-7 words","content":"1-2 evidence-based sentences naming the repeated evidence"}|null}`,
    {
      date,
      session,
      summary: summary || '(none)',
      commitments,
      previousSessions: evidence?.previousSessions || [],
      yesterdayTasks: evidence?.yesterdayTasks || [],
      yesterdayToggl: evidence?.yesterdayToggl || [],
    },
    5000
  );

  let memory;
  try {
    const text = await askCoach(prompt, [{
      role: 'user',
      text: 'Write the grounded coach memory now. Return JSON only.',
    }], { maxOutputTokens: 500 });
    memory = parseMemoryPackage(text);
  } catch {
    memory = {
      note: {
        title: 'Session record',
        content: summary || `The session closed with ${commitments.length} recorded commitments.`,
      },
      pattern: null,
    };
  }

  const persona = await getPersona(uid);
  const columns = (persona?.board?.columns || []).map((column) => ({
    ...column,
    cards: Array.isArray(column.cards) ? [...column.cards] : [],
  }));
  const notesColumn = ensureColumn(columns, 'Coach Notes', 'column-coach-notes');
  const patternsColumn = ensureColumn(columns, 'Patterns', 'column-patterns');
  const displayDate = format(parseISO(date), 'MMM d, yyyy');

  const updatedNotes = upsertCard(notesColumn, {
    id: `coach-note-${date}`,
    title: `${displayDate} · ${memory.note?.title || 'Session record'}`,
    content: memory.note?.content || summary || 'Session completed.',
  });
  const notesIndex = columns.findIndex((column) => column.id === notesColumn.id);
  columns[notesIndex] = updatedNotes;

  if (memory.pattern) {
    const updatedPatterns = upsertCard(patternsColumn, {
      id: `coach-pattern-${date}`,
      title: memory.pattern.title,
      content: memory.pattern.content,
    });
    const patternsIndex = columns.findIndex((column) => column.id === patternsColumn.id);
    columns[patternsIndex] = updatedPatterns;
  }

  await savePersona(uid, {
    ...persona,
    version: Math.max(Number(persona?.version) || 0, 3),
    board: { ...(persona?.board || {}), columns },
  });
}
