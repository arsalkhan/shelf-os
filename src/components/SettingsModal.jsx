import { useState } from 'react';
import { useApp } from '../context/AppContext';
import { SHELF_AREAS } from '../lib/settings';
import { startServerCalendarConnection } from '../lib/agents';
import { importHealthDays, saveAgentConfig } from '../lib/data';
import { parseHealthCsv } from '../lib/health';

export default function SettingsModal({ onClose, footer }) {
  const { uid, settings, updateSettings } = useApp();
  const [form, setForm] = useState(settings);
  const [calStatus, setCalStatus] = useState('');
  const [healthStatus, setHealthStatus] = useState('');

  function set(key, value) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  function setProjectId(area, value) {
    setForm((f) => ({ ...f, togglProjectIds: { ...f.togglProjectIds, [area]: value } }));
  }

  async function save() {
    updateSettings(form);
    if (uid) {
      await saveAgentConfig(uid, {
        autonomyEnabled: Boolean(form.agentAutonomyEnabled),
        googleCalendarId: form.googleCalendarId || 'primary',
      });
    }
    onClose();
  }

  async function connectCalendar() {
    updateSettings({ googleCalendarId: form.googleCalendarId });
    try {
      setCalStatus('Opening Google…');
      await startServerCalendarConnection();
    } catch (error) {
      setCalStatus(error.message || 'Could not connect Google Calendar');
    }
  }

  async function importHealth(event) {
    const file = event.target.files?.[0];
    if (!file || !uid) return;
    setHealthStatus('Validating…');
    try {
      const rows = parseHealthCsv(await file.text());
      await importHealthDays(uid, rows);
      setHealthStatus(`Imported ${rows.length} health ${rows.length === 1 ? 'day' : 'days'} ✓`);
    } catch (error) {
      setHealthStatus(error.message || 'Could not import this CSV');
    } finally {
      event.target.value = '';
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
            Connect for background coaching
          </button>
          {calStatus && <p className="text-xs mt-2" style={{ color: 'var(--paper-dim)' }}>{calStatus}</p>}
        </section>

        <section className="mb-6 settings-agent-section">
          <h3 className="font-display text-sm mb-2">Agent autonomy</h3>
          <label className="settings-toggle-row">
            <span>
              <strong>Autonomous actions</strong>
              <small>Allow the Coach to apply its audited Todoist and Calendar actions.</small>
            </span>
            <input
              type="checkbox"
              checked={Boolean(form.agentAutonomyEnabled)}
              onChange={(event) => set('agentAutonomyEnabled', event.target.checked)}
            />
          </label>
        </section>

        <section className="mb-6">
          <h3 className="font-display text-sm mb-2">Health history</h3>
          <p className="text-xs mb-3" style={{ color: 'var(--paper-dim)' }}>
            Import the SHELF health CSV format. Existing dates are safely merged.
          </p>
          <label className="settings-file-button focus-ring">
            Import CSV
            <input type="file" accept=".csv,text/csv" onChange={importHealth} />
          </label>
          {healthStatus && <p className="text-xs mt-2" style={{ color: 'var(--paper-dim)' }}>{healthStatus}</p>}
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
