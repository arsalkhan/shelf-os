# SHELF OS

A personal coaching operating system with a once-per-day guided session,
an editable Daily Coaching Workbook, a calendar-style Progress trajectory,
Todoist commitments, Toggl time evidence, health check-ins, and a midnight
multi-agent preparation pipeline.

Built with React + Vite + Tailwind v4, Firebase (Firestore + anonymous auth),
and Netlify Functions proxying Todoist, Toggl Track, Google Calendar, Gemini,
and the scheduled coaching agents.

**Start here → [SETUP.md](./SETUP.md)** for the full account setup and
deploy walkthrough (Firebase, Todoist, Toggl, Gemini, optional Google
Calendar, then Netlify).

## Local development

```bash
npm install
cp .env.example .env.local   # fill in VITE_FIREBASE_* values
npm run dev
```

Note: `netlify/functions/*` (integrations and agents) only run when
served through Netlify. For local dev with functions, use the Netlify CLI
instead of plain `vite dev`:

```bash
npm install -g netlify-cli
netlify dev
```

Open `http://localhost:8888`, not Vite's direct port.

## Daily lifecycle

- At midnight Asia/Karachi, the previous workbook and session are closed.
- A scheduled trigger dispatches the resumable background orchestrator.
- Evidence is normalized into Firestore and specialist results are recorded.
- The new Session opens with prepared insights, not a blank chat.
- The guided conversation generates today's Todoist plan and Daily Coaching Workbook.
- Progress shows goal start, current position, and evidence-eligible finish forecasts.
