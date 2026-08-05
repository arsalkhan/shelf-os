import { useEffect, useRef, useState } from 'react';
import { IconX } from '@tabler/icons-react';
import { useApp } from '../context/AppContext';
import { SHELF_AREAS } from '../lib/settings';
import { getCurrentEntry, relabel } from '../lib/toggl';

function formatElapsed(seconds) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  return [h, m, s].map((n) => String(n).padStart(2, '0')).join(':');
}

export default function TimerBar({ actions = null }) {
  const { settings } = useApp();
  const [entry, setEntry] = useState(null);
  const [elapsed, setElapsed] = useState(0);
  const [labelOpen, setLabelOpen] = useState(false);
  const [label, setLabel] = useState('');
  const [area, setArea] = useState('S');
  const [error, setError] = useState('');
  const tickRef = useRef();

  const configured = Boolean(settings.togglWorkspaceId);

  async function refresh() {
    if (!configured) return;
    try {
      const current = await getCurrentEntry();
      setEntry(current && current.id ? current : null);
      setError('');
    } catch {
      setError('Toggl not connected yet');
    }
  }

  useEffect(() => {
    refresh();
    const poll = setInterval(refresh, 30000);
    return () => clearInterval(poll);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [configured]);

  useEffect(() => {
    clearInterval(tickRef.current);
    if (!entry) { setElapsed(0); return; }
    const start = new Date(entry.start).getTime();
    const tick = () => setElapsed((Date.now() - start) / 1000);
    tick();
    tickRef.current = setInterval(tick, 1000);
    return () => clearInterval(tickRef.current);
  }, [entry]);

  const currentAreaCode = Object.entries(settings.togglProjectIds || {}).find(
    ([, pid]) => entry && pid && String(pid) === String(entry.project_id)
  )?.[0];
  const currentAreaMeta = SHELF_AREAS.find((a) => a.code === currentAreaCode);
  const barColor = currentAreaMeta?.color || 'var(--ink-line)';

  async function submitLabel(e) {
    e.preventDefault();
    if (!label.trim()) return;
    try {
      const projectId = settings.togglProjectIds?.[area] || null;
      await relabel(label.trim(), projectId);
      setLabel('');
      setLabelOpen(false);
      refresh();
    } catch {
      setError('Could not relabel — check Toggl settings');
    }
  }

  return (
    <div
      className="timer-bar"
      style={{ borderColor: 'var(--ink-line)', background: 'var(--ink-raised)' }}
    >
      <div className={`timer-bar-inner${actions ? ' has-actions' : ''}`}>
        <div className="timer-bar-main">
          <span
            className="timer-dot"
            style={{ background: barColor, boxShadow: entry ? `0 0 0 3px ${barColor}33` : 'none' }}
            aria-hidden
          />
          {!configured ? (
            <span className="timer-description" style={{ color: 'var(--paper-dim)' }}>
              Connect Toggl in Settings to start the running timer.
            </span>
          ) : (
            <>
              <span className="timer-clock">
                {formatElapsed(elapsed)}
              </span>
              <span className="timer-description" style={{ color: 'var(--paper-dim)' }}>
                {entry ? entry.description || '(unlabeled)' : error || 'Nothing running — label to start'}
              </span>
              {!labelOpen ? (
                <button
                  className="timer-label-trigger focus-ring"
                  style={{ background: 'var(--ink-line)', color: 'var(--paper)' }}
                  onClick={() => setLabelOpen(true)}
                >
                  Label
                </button>
              ) : (
                <form onSubmit={submitLabel} className="timer-label-form">
                  <select
                    value={area}
                    onChange={(e) => setArea(e.target.value)}
                    className="focus-ring"
                    style={{ background: 'var(--ink)', border: '1px solid var(--ink-line)', color: 'var(--paper)' }}
                  >
                    {SHELF_AREAS.map((a) => (
                      <option key={a.code} value={a.code}>{a.label}</option>
                    ))}
                  </select>
                  <input
                    autoFocus
                    value={label}
                    onChange={(e) => setLabel(e.target.value)}
                    placeholder="what are you doing?"
                    className="focus-ring"
                    style={{ background: 'var(--ink)', border: '1px solid var(--ink-line)', color: 'var(--paper)' }}
                  />
                  <button
                    type="submit"
                    className="timer-go focus-ring"
                    style={{ background: barColor, color: 'var(--ink)' }}
                  >
                    Go
                  </button>
                  <button
                    type="button"
                    className="timer-cancel focus-ring"
                    onClick={() => setLabelOpen(false)}
                    aria-label="Cancel labeling"
                  >
                    <IconX size={18} />
                  </button>
                </form>
              )}
            </>
          )}
        </div>
        {actions}
      </div>
    </div>
  );
}
