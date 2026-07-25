import { useEffect, useMemo, useState } from 'react';
import {
  IconChevronRight,
  IconFileText,
  IconLayoutKanban,
  IconPlus,
  IconTrash,
  IconX,
} from '@tabler/icons-react';
import { useApp } from '../context/AppContext';
import { getPersona, savePersona } from '../lib/data';

const DEFAULT_COLUMNS = ['Constants', 'Remember', 'Goals', 'Grateful for'];
const COLUMN_ACCENTS = ['var(--shelf-s)', 'var(--shelf-e)', 'var(--shelf-h)', 'var(--shelf-l)'];

function makeId(prefix) {
  return `${prefix}-${crypto.randomUUID?.() || `${Date.now()}-${Math.random()}`}`;
}

function emptyBoard() {
  return DEFAULT_COLUMNS.map((title) => ({ id: makeId('column'), title, cards: [] }));
}

function normalizePersona(persona) {
  const storedColumns = persona?.board?.columns;
  if (Array.isArray(storedColumns)) {
    return storedColumns.map((column, columnIndex) => ({
      id: column.id || makeId('column'),
      title: column.title || `Section ${columnIndex + 1}`,
      cards: Array.isArray(column.cards)
        ? column.cards.map((card) => ({
          ...card,
          id: card.id || makeId('card'),
          title: card.title || 'Untitled',
          content: card.content || '',
        }))
        : [],
    }));
  }

  const legacyEntries = Object.entries(persona || {}).filter(([key]) => !key.startsWith('_'));
  if (!legacyEntries.length) return emptyBoard();

  const columns = emptyBoard();
  columns[0].cards = legacyEntries.map(([title, content]) => ({
    id: makeId('card'),
    title,
    content: typeof content === 'string' ? content : JSON.stringify(content, null, 2),
  }));
  return columns;
}

export default function Persona() {
  const { uid } = useApp();
  const [columns, setColumns] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saveState, setSaveState] = useState('');
  const [addingTo, setAddingTo] = useState(null);
  const [newCardTitle, setNewCardTitle] = useState('');
  const [newColumnTitle, setNewColumnTitle] = useState('');
  const [showColumnForm, setShowColumnForm] = useState(false);
  const [editing, setEditing] = useState(null);

  useEffect(() => {
    if (!uid) return;
    let active = true;
    (async () => {
      try {
        const persona = await getPersona(uid);
        if (active) setColumns(normalizePersona(persona));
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
      await savePersona(uid, { version: 2, board: { columns: next } });
      setSaveState('saved');
      window.setTimeout(() => setSaveState(''), 1400);
    } catch {
      setSaveState('error');
    }
  }

  function addCard(event, columnId) {
    event.preventDefault();
    const title = newCardTitle.trim();
    if (!title) return;
    const next = columns.map((column) => (
      column.id === columnId
        ? { ...column, cards: [...column.cards, { id: makeId('card'), title, content: '' }] }
        : column
    ));
    persist(next);
    setNewCardTitle('');
    setAddingTo(null);
  }

  function addColumn(event) {
    event.preventDefault();
    const title = newColumnTitle.trim();
    if (!title) return;
    persist([...columns, { id: makeId('column'), title, cards: [] }]);
    setNewColumnTitle('');
    setShowColumnForm(false);
  }

  function removeColumn(columnId) {
    const column = columns.find((item) => item.id === columnId);
    if (column?.cards.length && !window.confirm(`Remove “${column.title}” and all of its cards?`)) return;
    persist(columns.filter((item) => item.id !== columnId));
  }

  function removeCard(columnId, cardId) {
    persist(columns.map((column) => (
      column.id === columnId
        ? { ...column, cards: column.cards.filter((card) => card.id !== cardId) }
        : column
    )));
    setEditing(null);
  }

  function saveCard(event) {
    event.preventDefault();
    const title = editing.title.trim();
    if (!title) return;
    const next = columns.map((column) => (
      column.id === editing.columnId
        ? {
          ...column,
          cards: column.cards.map((card) => (
            card.id === editing.cardId ? { ...card, title, content: editing.content.trim() } : card
          )),
        }
        : column
    ));
    persist(next);
    setEditing(null);
  }

  const cardCount = useMemo(
    () => columns.reduce((total, column) => total + column.cards.length, 0),
    [columns]
  );

  if (loading) {
    return (
      <div className="persona-loading">
        <IconLayoutKanban size={26} stroke={1.6} />
        <span>Opening your board…</span>
      </div>
    );
  }

  return (
    <div className="persona-page">
      <header className="persona-header">
        <div>
          <p className="persona-kicker"><IconLayoutKanban size={14} /> Identity system</p>
          <h1>Persona board</h1>
          <p>Your constants, reminders, goals, and gratitude—kept in the same structure as Notion.</p>
        </div>
        <div className={`persona-save-state ${saveState}`} aria-live="polite">
          {saveState === 'saving' && 'Saving…'}
          {saveState === 'saved' && 'Saved'}
          {saveState === 'error' && 'Could not save'}
        </div>
      </header>

      <div className="persona-board-meta">
        <span>{columns.length} sections</span>
        <span>{cardCount} cards</span>
        <span className="persona-swipe-hint">Swipe board <IconChevronRight size={14} /></span>
      </div>

      <section className="persona-board-track" aria-label="Persona board">
        {columns.map((column, index) => (
          <article
            className="persona-column"
            key={column.id}
            style={{ '--column-accent': COLUMN_ACCENTS[index % COLUMN_ACCENTS.length] }}
          >
            <header className="persona-column-header">
              <div>
                <span className="persona-column-dot" />
                <h2>{column.title}</h2>
                <span className="persona-column-count">{column.cards.length}</span>
              </div>
              <button
                type="button"
                className="persona-icon-button"
                onClick={() => removeColumn(column.id)}
                aria-label={`Remove ${column.title}`}
              >
                <IconTrash size={16} />
              </button>
            </header>

            <div className="persona-card-list">
              {column.cards.map((card) => (
                <button
                  type="button"
                  className="persona-card"
                  key={card.id}
                  onClick={() => setEditing({
                    columnId: column.id,
                    cardId: card.id,
                    title: card.title,
                    content: card.content,
                  })}
                >
                  <span className="persona-card-icon"><IconFileText size={17} stroke={1.7} /></span>
                  <span className="persona-card-copy">
                    <strong>{card.title}</strong>
                    {card.content && <span>{card.content}</span>}
                  </span>
                </button>
              ))}

              {addingTo === column.id ? (
                <form className="persona-inline-form" onSubmit={(event) => addCard(event, column.id)}>
                  <input
                    value={newCardTitle}
                    onChange={(event) => setNewCardTitle(event.target.value)}
                    placeholder="Card title"
                    autoFocus
                  />
                  <div>
                    <button type="submit">Add card</button>
                    <button type="button" onClick={() => { setAddingTo(null); setNewCardTitle(''); }}>
                      Cancel
                    </button>
                  </div>
                </form>
              ) : (
                <button
                  type="button"
                  className="persona-add-card"
                  onClick={() => { setAddingTo(column.id); setNewCardTitle(''); }}
                >
                  <IconPlus size={17} /> New card
                </button>
              )}
            </div>
          </article>
        ))}

        <article className="persona-column persona-new-column">
          {showColumnForm ? (
            <form className="persona-inline-form" onSubmit={addColumn}>
              <input
                value={newColumnTitle}
                onChange={(event) => setNewColumnTitle(event.target.value)}
                placeholder="Section name"
                autoFocus
              />
              <div>
                <button type="submit">Add section</button>
                <button type="button" onClick={() => setShowColumnForm(false)}>Cancel</button>
              </div>
            </form>
          ) : (
            <button type="button" onClick={() => setShowColumnForm(true)}>
              <IconPlus size={20} /> Add section
            </button>
          )}
        </article>
      </section>

      {editing && (
        <div className="persona-modal-backdrop" role="presentation" onMouseDown={() => setEditing(null)}>
          <form
            className="persona-modal"
            onSubmit={saveCard}
            onMouseDown={(event) => event.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="Edit persona card"
          >
            <header>
              <div className="persona-modal-mark"><IconFileText size={20} /></div>
              <button type="button" className="persona-icon-button" onClick={() => setEditing(null)}>
                <IconX size={20} />
              </button>
            </header>
            <label>
              <span>Card title</span>
              <input
                value={editing.title}
                onChange={(event) => setEditing({ ...editing, title: event.target.value })}
                autoFocus
              />
            </label>
            <label>
              <span>What should your coach remember?</span>
              <textarea
                value={editing.content}
                onChange={(event) => setEditing({ ...editing, content: event.target.value })}
                rows={9}
                placeholder="Write the full note here…"
              />
            </label>
            <footer>
              <button
                type="button"
                className="persona-delete-card"
                onClick={() => removeCard(editing.columnId, editing.cardId)}
              >
                <IconTrash size={17} /> Delete
              </button>
              <button type="submit" className="persona-save-card">Save card</button>
            </footer>
          </form>
        </div>
      )}
    </div>
  );
}
