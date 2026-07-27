// All personal API keys/tokens live only in the browser's localStorage on
// your own device — never committed to the repo, never sent anywhere except
// directly to the API they belong to (Todoist -> Todoist, Toggl -> Toggl, etc).
// This is safe for a single-user personal app but do NOT reuse this pattern
// for anything with more than one user.

const KEY = 'shelf-os-settings-v1';

const defaults = {
  todoistToken: '',
  togglApiToken: '',
  togglWorkspaceId: '1734470',
  togglProjectIds: {
    S: '197410609',
    H: '196895297',
    E: '197394522',
    L: '202061966',
    F: '206215746',
  },
  geminiApiKey: '',
  googleClientId: '', // OAuth client ID for Google Calendar (see SETUP.md)
  googleCalendarId: 'primary',
  agentAutonomyEnabled: false,
};

export function getSettings() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...defaults };
    return { ...defaults, ...JSON.parse(raw) };
  } catch {
    return { ...defaults };
  }
}

export function saveSettings(partial) {
  const current = getSettings();
  const next = { ...current, ...partial };
  localStorage.setItem(KEY, JSON.stringify(next));
  return next;
}

export function isConfigured(settings, keys) {
  return keys.every((k) => Boolean(settings[k]));
}

export const SHELF_AREAS = [
  { code: 'S', label: 'Spiritual', color: 'var(--shelf-s)' },
  { code: 'H', label: 'Health', color: 'var(--shelf-h)' },
  { code: 'E', label: 'Entertainment', color: 'var(--shelf-e)' },
  { code: 'L', label: 'Love', color: 'var(--shelf-l)' },
  { code: 'F', label: 'Finance', color: 'var(--shelf-f)' },
];
