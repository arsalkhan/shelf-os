# SHELF OS

A personal accountability dashboard: Home (today's tasks + calendar + a
never-stopping, relabel-only time timer), Journal (daily, dynamic questions),
Coach (chat backed by your persona and live data), Persona (editable facts
the coach uses), and Tasks (Todoist-synced + local).

Built with React + Vite + Tailwind v4, Firebase (Firestore + anonymous auth),
and Netlify Functions proxying Todoist, Toggl Track, and Gemini.

**Start here → [SETUP.md](./SETUP.md)** for the full account setup and
deploy walkthrough (Firebase, Todoist, Toggl, Gemini, optional Google
Calendar, then Netlify).

## Local development

```bash
npm install
cp .env.example .env.local   # fill in VITE_FIREBASE_* values
npm run dev
```

Note: `netlify/functions/*` (Todoist/Toggl/Gemini proxies) only run when
served through Netlify. For local dev with functions, use the Netlify CLI
instead of plain `vite dev`:

```bash
npm install -g netlify-cli
netlify dev
```
