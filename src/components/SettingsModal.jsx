import { useState } from 'react';
import { useApp } from '../context/AppContext';
import { SHELF_AREAS } from '../lib/settings';
import { requestAccess } from '../lib/calendar';

export default function SettingsModal({ onClose, footer }) {
  const { settings, updateSettings } = useApp();
  const [form, setForm] = useState(settings);
  const [calStatus, setCalStatus] = useState('');

  function set(key, value) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  function setProjectId(area, value) {
    setForm((f) => ({ ...f, togglProjectIds: { ...f.togglProjectIds, [area]: value } }));
  }

  function save() {
    updateSettings(form);
    onClose();
  }

  async function connectCalendar() {
    if (!form.googleClientId) { setCalStatus('Enter a Google Client ID first'); return; }
    updateSettings({ googleClientId: form.googleClientId, googleCalendarId: form.googleCalendarId });
    try {
      await requestAccess(form.googleClientId);
      setCalStatus('Connected ✓ (lasts this browser session)');
    } catch {
      setCalStatus('Could not connect — check the Client ID and authorized origin');
    }
  }

  return (
    <div
      className="settings-backdrop"
      style={{ background: '#00000099' }}
      role="dialog"
      aria-modal="true"
      aria-label="Settings"
    >
      <div
        className="settings-panel"
        style={{ background: 'var(--ink-raised)', border: '1px solid var(--ink-line)' }}
      >
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-display text-lg">Settings</h2>
          <button onClick={onClose} className="focus-ring text-sm opacity-60 hover:opacity-100">Close</button>
        </div>

        <p className="text-xs mb-6" style={{ color: 'var(--paper-dim)' }}>
          API tokens for Todoist, Toggl, and Gemini are set as environment variables in your
          Netlify dashboard, not here — see SETUP.md. What's below is safe to store in this browser.
        </p>

        <section className="mb-6">
          <h3 className="font-display text-sm mb-2">Toggl</h3>
          <label className="text-xs block mb-1" style={{ color: 'var(--paper-dim)' }}>Workspace ID</label>
          <input
            value={form.togglWorkspaceId}
            onChange={(e) => set('togglWorkspaceId', e.target.value)}
            className="focus-ring w-full text-sm rounded-md px-2 py-1.5 mb-3"
            style={{ background: 'var(--ink)', border: '1px solid var(--ink-line)' }}
          />
          <label className="text-xs block mb-1" style={{ color: 'var(--paper-dim)' }}>
            One Toggl project ID per SHELF area
          </label>
          <div className="settings-project-grid">
            {SHELF_AREAS.map((a) => (
              <div key={a.code} className="flex items-center gap-2">
                <span className="text-xs w-20 shrink-0" style={{ color: a.color }}>{a.label}</span>
                <input
                  value={form.togglProjectIds?.[a.code] || ''}
                  onChange={(e) => setProjectId(a.code, e.target.value)}
                  className="focus-ring w-full text-sm rounded-md px-2 py-1"
                  style={{ background: 'var(--ink)', border: '1px solid var(--ink-line)' }}
                />
              </div>
            ))}
          </div>
        </section>

        <section className="mb-6">
          <h3 className="font-display text-sm mb-2">Google Calendar</h3>
          <label className="text-xs block mb-1" style={{ color: 'var(--paper-dim)' }}>OAuth Client ID</label>
          <input
            value={form.googleClientId}
            onChange={(e) => set('googleClientId', e.target.value)}
            className="focus-ring w-full text-sm rounded-md px-2 py-1.5 mb-3"
            style={{ background: 'var(--ink)', border: '1px solid var(--ink-line)' }}
          />
          <label className="text-xs block mb-1" style={{ color: 'var(--paper-dim)' }}>Calendar ID</label>
          <input
            value={form.googleCalendarId}
            onChange={(e) => set('googleCalendarId', e.target.value)}
            placeholder="primary"
            className="focus-ring w-full text-sm rounded-md px-2 py-1.5 mb-3"
            style={{ background: 'var(--ink)', border: '1px solid var(--ink-line)' }}
          />
          <button
            onClick={connectCalendar}
            className="focus-ring text-sm px-3 py-1.5 rounded-md"
            style={{ background: 'var(--shelf-s)', color: 'white' }}
          >
            Connect Google Calendar
          </button>
          {calStatus && <p className="text-xs mt-2" style={{ color: 'var(--paper-dim)' }}>{calStatus}</p>}
        </section>

        <button
          onClick={save}
          className="focus-ring w-full text-sm px-3 py-2 rounded-md font-display"
          style={{ background: 'var(--shelf-h)', color: 'white' }}
        >
          Save settings
        </button>
        {footer}
      </div>
    </div>
  );
}
