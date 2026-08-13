import { useEffect, useMemo, useState } from 'react';
import {
  IconBrain,
  IconCheck,
  IconChevronDown,
  IconLock,
  IconPencil,
  IconPlus,
  IconSparkles,
  IconTrash,
  IconX,
} from '@tabler/icons-react';
import { useApp } from '../context/AppContext';
import { getMemoryCandidates, reviewMemoryCandidate, savePersona } from '../lib/data';
import { ensurePersonaGoals } from '../lib/personaGoals';

const MEMORY_SECTIONS = ['Mission', 'Vision', 'Values', 'Goals', 'Habits', 'Health', 'Projects', 'People', 'Beliefs', 'Preferences', 'Coach Notes', 'Patterns'];
const COACH_MANAGED_SECTIONS = new Set(['Coach Notes', 'Patterns']);

function makeId(prefix) {
  return `${prefix}-${crypto.randomUUID?.() || `${Date.now()}-${Math.random()}`}`;
}

function normalizePersona(persona) {
  const stored = persona?.board?.columns;
  const columns = Array.isArray(stored)
    ? stored.map((column, index) => ({
      id: column.id || makeId('column'),
      title: column.title || `Memory ${index + 1}`,
      cards: Array.isArray(column.cards)
        ? column.cards.map((card) => ({
          id: card.id || makeId('card'),
          title: card.title || 'Untitled memory',
          content: card.content || '',
        }))
        : [],
    }))
    : [];

  const legacyEntries = !columns.length
    ? Object.entries(persona || {}).filter(([key]) => !key.startsWith('_') && key !== 'board')
    : [];
  if (legacyEntries.length) {
    columns.push({
      id: makeId('column'),
      title: 'Mission',
      cards: legacyEntries.map(([title, value]) => ({
        id: makeId('card'),
        title,
        content: typeof value === 'string' ? value : JSON.stringify(value),
      })),
    });
  }

  for (const title of MEMORY_SECTIONS) {
    if (!columns.some((column) => column.title.toLowerCase() === title.toLowerCase())) {
      columns.push({ id: makeId('column'), title, cards: [] });
    }
  }
  return columns;
}

export default function Persona() {
  const { uid } = useApp();
  const [columns, setColumns] = useState([]);
  const [expanded, setExpanded] = useState(new Set(['Mission', 'Goals', 'Values']));
  const [editing, setEditing] = useState(null);
  const [saveState, setSaveState] = useState('');
  const [loading, setLoading] = useState(true);
  const [candidates, setCandidates] = useState([]);

  useEffect(() => {
    if (!uid) return;
    let active = true;
    (async () => {
      try {
        const [persona, pending] = await Promise.all([
          ensurePersonaGoals(uid),
          getMemoryCandidates(uid).catch(() => []),
        ]);
        if (active) {
          setColumns(normalizePersona(persona));
          setCandidates(pending.filter((item) => item.status === 'pending'));
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [uid]);

  async function persist(next) {
    setColumns(next);
    setSaveState('saving');
    try {
      await savePersona(uid, {
        version: 3,
        _migrations: { personaGoalCards: 1 },
        board: { columns: next },
      });
      setSaveState('saved');
      window.setTimeout(() => setSaveState(''), 1200);
    } catch {
      setSaveState('error');
    }
  }

  function toggle(title) {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(title)) next.delete(title);
      else next.add(title);
      return next;
    });
  }

  function openNew(column) {
    setEditing({ columnId: column.id, cardId: null, title: '', content: '' });
  }

  function saveMemory(event) {
    event.preventDefault();
    if (!editing.title.trim()) return;
    const targetColumn = columns.find((column) => column.id === editing.columnId);
    if (COACH_MANAGED_SECTIONS.has(targetColumn?.title)) {
      setEditing(null);
      return;
    }
    const next = columns.map((column) => {
      if (column.id !== editing.columnId) return column;
      if (!editing.cardId) {
        return { ...column, cards: [...column.cards, { id: makeId('card'), title: editing.title.trim(), content: editing.content.trim() }] };
      }
      return {
        ...column,
        cards: column.cards.map((card) => card.id === editing.cardId
          ? { ...card, title: editing.title.trim(), content: editing.content.trim() }
          : card),
      };
    });
    persist(next);
    setEditing(null);
  }

  function deleteMemory() {
    const targetColumn = columns.find((column) => column.id === editing.columnId);
    if (COACH_MANAGED_SECTIONS.has(targetColumn?.title)) {
      setEditing(null);
      return;
    }
    const next = columns.map((column) => column.id === editing.columnId
      ? { ...column, cards: column.cards.filter((card) => card.id !== editing.cardId) }
      : column);
    persist(next);
    setEditing(null);
  }

  const memoryCount = useMemo(() => columns.reduce((count, column) => count + column.cards.length, 0), [columns]);

  async function reviewCandidate(candidate, action) {
    setSaveState('saving');
    try {
      await reviewMemoryCandidate(candidate.id, action, candidate.content);
      setCandidates((items) => items.filter((item) => item.id !== candidate.id));
      setSaveState('saved');
    } catch {
      setSaveState('error');
    }
  }

  if (loading) return <div className="experience-loading"><span /><p>Opening coach memory…</p></div>;

  return (
    <div className="persona-memory-page page-frame">
      <header className="compact-page-header persona-memory-header">
        <p className="eyebrow">What your coach knows</p>
        <h1>Persona</h1>
        <p>Your evolving context—learned from sessions and refined by you.</p>
        <div className="memory-status">
          <span><IconBrain size={15} /> {memoryCount} memories</span>
          <span className={saveState}><i />{saveState === 'saving' ? 'Saving' : saveState === 'error' ? 'Not saved' : 'Memory active'}</span>
        </div>
      </header>

      <section className="memory-note">
        <IconSparkles size={18} />
        <p>The coach uses these memories to prepare each daily session. You are always in control of what is remembered.</p>
      </section>

      {!!candidates.length && (
        <section className="memory-section is-open">
          <div className="memory-section-header">
            <span><i />Coach review queue</span>
            <small>{candidates.length}</small>
          </div>
          <div className="memory-section-body">
            {candidates.map((candidate) => (
              <article className="memory-card" key={candidate.id}>
                <div className="coach-managed-memory">
                  <div>
                    <strong>{candidate.type.replaceAll('_', ' ')}</strong>
                    <p>{candidate.content}</p>
                    <small>{candidate.sourceType} · {candidate.sourceDate} · {Math.round((candidate.confidence || 0) * 100)}% confidence</small>
                  </div>
                  <span>
                    <button type="button" onClick={() => reviewCandidate(candidate, 'reject')}>Dismiss</button>
                    <button type="button" onClick={() => reviewCandidate(candidate, 'approve')}>Remember</button>
                  </span>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      <div className="memory-sections">
        {columns.map((column) => {
          const isOpen = expanded.has(column.title);
          const coachManaged = COACH_MANAGED_SECTIONS.has(column.title);
          return (
            <section className={`memory-section ${isOpen ? 'is-open' : ''} ${coachManaged ? 'is-coach-managed' : ''}`} key={column.id}>
              <button type="button" className="memory-section-header" onClick={() => toggle(column.title)} aria-expanded={isOpen}>
                <span><i />{column.title}{coachManaged && <IconLock size={13} aria-label="Coach managed" />}</span>
                <small>{column.cards.length || '—'}</small>
                <IconChevronDown size={18} />
              </button>
              {isOpen && (
                <div className="memory-section-body">
                  {column.cards.map((card) => (
                    <article className="memory-card" key={card.id}>
                      {coachManaged ? (
                        <div className="coach-managed-memory">
                          <div><strong>{card.title}</strong>{card.content && <p>{card.content}</p>}</div>
                          <span><IconLock size={12} /> Coach only</span>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setEditing({ columnId: column.id, cardId: card.id, title: card.title, content: card.content })}
                          aria-label={`Edit ${card.title}`}
                        >
                          <div><strong>{card.title}</strong>{card.content && <p>{card.content}</p>}</div>
                          <IconPencil size={16} />
                        </button>
                      )}
                    </article>
                  ))}
                  {!column.cards.length && <p className="memory-empty">{coachManaged ? 'The coach has not recorded anything here yet.' : 'Nothing remembered here yet.'}</p>}
                  {coachManaged ? (
                    <p className="coach-managed-caption"><IconLock size={12} /> Learned and maintained through completed coaching sessions.</p>
                  ) : (
                    <button type="button" className="add-memory-button" onClick={() => openNew(column)}>
                      <IconPlus size={16} /> Add memory
                    </button>
                  )}
                </div>
              )}
            </section>
          );
        })}
      </div>

      {editing && (
        <div className="persona-modal-backdrop" role="presentation" onMouseDown={() => setEditing(null)}>
          <form className="memory-editor" onSubmit={saveMemory} onMouseDown={(event) => event.stopPropagation()} role="dialog" aria-modal="true">
            <header>
              <div><span className="eyebrow">Coach memory</span><h2>{editing.cardId ? 'Edit memory' : 'Add memory'}</h2></div>
              <button type="button" onClick={() => setEditing(null)} aria-label="Close"><IconX size={20} /></button>
            </header>
            <label><span>Memory</span><input value={editing.title} onChange={(event) => setEditing({ ...editing, title: event.target.value })} placeholder="A concise fact" autoFocus /></label>
            <label><span>Context</span><textarea value={editing.content} onChange={(event) => setEditing({ ...editing, content: event.target.value })} rows={7} placeholder="What should the coach understand about this?" /></label>
            <footer>
              {editing.cardId && <button type="button" className="delete-memory" onClick={deleteMemory}><IconTrash size={16} /> Delete</button>}
              <button type="submit" className="gold-button">Save memory <IconCheck size={17} /></button>
            </footer>
          </form>
        </div>
      )}
    </div>
  );
}
