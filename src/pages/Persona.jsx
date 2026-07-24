import { useEffect, useState } from 'react';
import { useApp } from '../context/AppContext';
import { getPersona, savePersona } from '../lib/data';

const SUGGESTED_FIELDS = [
  'Mission', 'Vision', 'Core values', 'Age', 'Weight / health baseline',
  'Key habits', 'Interests', 'Current problems', 'Top goals (this year)', 'Top goals (this quarter)',
];

export default function Persona() {
  const { uid } = useApp();
  const [entries, setEntries] = useState([]);
  const [newKey, setNewKey] = useState('');
  const [newValue, setNewValue] = useState('');
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!uid) return;
    (async () => {
      const persona = await getPersona(uid);
      setEntries(Object.entries(persona));
    })();
  }, [uid]);

  async function persist(next) {
    setEntries(next);
    await savePersona(uid, Object.fromEntries(next));
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
  }

  function addEntry(key, value) {
    if (!key.trim() || !value.trim()) return;
    persist([...entries.filter(([k]) => k !== key), [key.trim(), value.trim()]]);
    setNewKey(''); setNewValue('');
  }

  function updateValue(key, value) {
    setEntries((prev) => prev.map(([k, v]) => (k === key ? [k, value] : [k, v])));
  }

  function removeEntry(key) {
    persist(entries.filter(([k]) => k !== key));
  }

  const knownKeys = new Set(entries.map(([k]) => k));
  const missingSuggestions = SUGGESTED_FIELDS.filter((f) => !knownKeys.has(f));

  return (
    <div className="max-w-2xl mx-auto px-4 py-8 space-y-8">
      <header>
        <h1 className="font-display text-3xl">Persona</h1>
        <p className="text-sm mt-1" style={{ color: 'var(--paper-dim)' }}>
          What your coach knows about you. Edit anything, anytime.
        </p>
      </header>

      <section className="space-y-3">
        {entries.map(([key, value]) => (
          <div key={key} className="rounded-md px-4 py-3" style={{ background: 'var(--ink-raised)' }}>
            <div className="flex items-center justify-between mb-1.5">
              <span className="font-display text-sm" style={{ color: 'var(--shelf-h)' }}>{key}</span>
              <button
                onClick={() => removeEntry(key)}
                className="focus-ring text-xs opacity-50 hover:opacity-100"
              >
                Remove
              </button>
            </div>
            <textarea
              value={value}
              onChange={(e) => updateValue(key, e.target.value)}
              onBlur={() => persist(entries)}
              rows={2}
              className="focus-ring w-full text-sm rounded-md px-2 py-1.5"
              style={{ background: 'var(--ink)', border: '1px solid var(--ink-line)' }}
            />
          </div>
        ))}
        {entries.length === 0 && (
          <p className="text-sm" style={{ color: 'var(--paper-dim)' }}>
            Nothing yet — add your mission, values, and goals below so your coach has real context.
          </p>
        )}
        {saved && <p className="text-xs" style={{ color: 'var(--shelf-h)' }}>Saved ✓</p>}
      </section>

      <section>
        <h2 className="font-display text-sm uppercase tracking-wide mb-3" style={{ color: 'var(--paper-dim)' }}>
          Add something
        </h2>
        <div className="flex flex-col gap-2">
          <input
            value={newKey}
            onChange={(e) => setNewKey(e.target.value)}
            placeholder="Field (e.g. Mission)"
            className="focus-ring text-sm rounded-md px-3 py-2"
            style={{ background: 'var(--ink-raised)', border: '1px solid var(--ink-line)' }}
          />
          <textarea
            value={newValue}
            onChange={(e) => setNewValue(e.target.value)}
            placeholder="What should the coach know?"
            rows={2}
            className="focus-ring text-sm rounded-md px-3 py-2"
            style={{ background: 'var(--ink-raised)', border: '1px solid var(--ink-line)' }}
          />
          <button
            onClick={() => addEntry(newKey, newValue)}
            className="focus-ring self-start text-sm px-4 py-2 rounded-md font-display"
            style={{ background: 'var(--shelf-h)', color: 'white' }}
          >
            Add to persona
          </button>
        </div>
        {missingSuggestions.length > 0 && (
          <div className="mt-4 flex flex-wrap gap-2">
            {missingSuggestions.map((s) => (
              <button
                key={s}
                onClick={() => setNewKey(s)}
                className="focus-ring text-xs px-2.5 py-1 rounded-full opacity-70 hover:opacity-100"
                style={{ border: '1px solid var(--ink-line)' }}
              >
                + {s}
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
