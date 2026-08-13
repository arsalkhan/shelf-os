# SHELF OS — Setup & Deploy Guide

This gets your personal accountability dashboard live on Netlify. Budget about
45–60 minutes the first time, mostly account/API setup rather than code.

## 0. What you're deploying

- **Home** — today's Todoist tasks, today's Google Calendar blocks, a live SHELF
  time breakdown from Toggl, and read-only history.
- **Journal** — today is writable, questions generated daily by Gemini based on
  your recent entries; past days are read-only.
- **Coach** — a chat that's given your persona, today's tasks, today's SHELF
  minutes, and your last journal entry as context every time you open it.
- **Persona** — freeform key/value facts the coach uses, fully editable.
- **Tasks** — Todoist-synced tasks plus your own local side-tasks.
- A **persistent running timer** at the top of every page. "Stopping" it isn't
  possible by design — you only ever relabel it, which stops the old Toggl
  entry and starts a new one in the same instant.

Secrets are split two ways on purpose:
- **Todoist token, Toggl token, Gemini key** → Netlify environment variables,
  used only inside `netlify/functions/*.js` (server-side, never shipped to
  the browser).
- **Firebase web config, Toggl workspace/project IDs, Google Calendar Client
  ID** → not secret, stored in the browser (Firebase's own web config is
  meant to be public; security comes from Firestore rules below).

---

## 1. Firebase (free Spark plan)

1. Go to https://console.firebase.google.com → **Add project** → give it any
   name → you can disable Google Analytics, you don't need it.
2. In the project: **Build → Firestore Database → Create database** → start
   in **production mode** → pick any region.
3. **Build → Authentication → Get started → Sign-in method → Anonymous →
   Enable.** (This just gives your browser a stable ID for Firestore rules —
   there's no login screen or password.)
4. **Project settings (gear icon) → General → Your apps → Web (`</>`)** →
   register an app (any nickname) → copy the `firebaseConfig` values. You'll
   paste these into Netlify as `VITE_FIREBASE_...` vars in step 6.
5. **Firestore → Rules** → paste the contents of `firestore.rules` from this
   project → Publish. This locks your data to only your own signed-in browser.

## 2. Todoist

1. Todoist web app → **Settings → Integrations → Developer** → copy your
   **API token**.
2. You'll set this as `TODOIST_TOKEN` in Netlify (step 6) — not in any file.

## 3. Toggl Track

1. Toggl web app → **Profile → API Token** (bottom of the page) → copy it.
2. Note your **Workspace ID**: Toggl → your workspace → the URL contains it,
   or check **Organization settings**.
3. Create 5 Toggl **projects**, one per SHELF area: `Spiritual`, `Health`,
   `Entertainment`, `Love`, `Finances`. Open each project and copy its numeric
   project ID from the URL — you'll enter these in the app's Settings modal
   once it's live (client-side, not secret).
4. Set `TOGGL_API_TOKEN` and `TOGGL_WORKSPACE_ID` in Netlify (step 6).

## 4. Gemini (free-tier LLM for the Coach + daily journal questions)

1. Go to https://aistudio.google.com/apikey → **Create API key**.
2. Set it as `GEMINI_API_KEY` in Netlify (step 6). Free tier is generous
   enough for one person's daily coaching chat and journal prompts.

## 5. Google Calendar (server-side OAuth, optional at first)

You can skip this at first and add it later; everything else works without it.

1. https://console.cloud.google.com → new project → **APIs & Services →
   Library** → enable **Google Calendar API**.
2. **APIs & Services → OAuth consent screen** → External → fill the required
   fields (app name, your email) → **Publishing status: Testing** is fine
   since only you will use it → add your own Google account under **Test
   users**.
3. **APIs & Services → Credentials → Create credentials → OAuth client ID**
   → Application type: **Web application**.
4. Add this authorized redirect URI exactly:
   `https://YOUR-SITE.netlify.app/.netlify/functions/google-oauth-callback`.
5. Save the Client ID and Client Secret as `GOOGLE_CLIENT_ID` and
   `GOOGLE_CLIENT_SECRET` in Netlify. The app requests offline Calendar event
   access so the midnight agents can work while the browser is closed.

## 5a. Firebase Admin for background agents

1. Firebase Console → Project settings → Service accounts → Generate new private key.
2. Minify the downloaded JSON to one line and save it in Netlify as
   `FIREBASE_SERVICE_ACCOUNT_JSON`.
3. Generate two unrelated random values of at least 32 bytes:
   - `SHELF_INTERNAL_SECRET` authenticates the scheduled dispatcher.
   - `CREDENTIALS_ENCRYPTION_KEY` encrypts the Google refresh token before Firestore storage.
4. Never prefix these values with `VITE_`.

## 6. Deploy to Netlify

Easiest path — connect a GitHub repo:

```bash
cd shelf-os
git init
git add .
git commit -m "SHELF OS MVP"
```

Push this to a **private** GitHub repo, then in Netlify:
1. **Add new site → Import an existing project → GitHub** → pick the repo.
2. Build command: `npm run build` — Publish directory: `dist` (already set
   in `netlify.toml`, Netlify should auto-detect it).
3. Before the first deploy (or right after, then redeploy), go to
   **Site settings → Environment variables** and add:
   - `VITE_FIREBASE_API_KEY`
   - `VITE_FIREBASE_AUTH_DOMAIN`
   - `VITE_FIREBASE_PROJECT_ID`
   - `VITE_FIREBASE_STORAGE_BUCKET`
   - `VITE_FIREBASE_MESSAGING_SENDER_ID`
   - `VITE_FIREBASE_APP_ID`
   - `TODOIST_TOKEN`
   - `TOGGL_API_TOKEN`
   - `TOGGL_WORKSPACE_ID`
   - `GEMINI_API_KEY`
   - `ALLOWED_USER_UID`
   - `FIREBASE_SERVICE_ACCOUNT_JSON`
   - `SHELF_INTERNAL_SECRET`
   - `GOOGLE_CLIENT_ID`
   - `GOOGLE_CLIENT_SECRET`
   - `CREDENTIALS_ENCRYPTION_KEY`
   - `HEALTH_SHORTCUT_TOKEN_SHA256` (only when using the Shortcut import)
4. Deploy. Netlify will build the frontend and auto-detect the functions in
   `netlify/functions/`.
5. Deploy `firestore.rules` with the Firebase CLI. The new rules keep closed
   workbooks immutable and make agent-produced evidence read-only to browsers.
6. Confirm the `midnight` function appears with a Scheduled badge. Its
   `0 19 * * *` UTC schedule is midnight in Asia/Karachi.

The current-day journal, workbook, dream log, weekly focus, and memory review
flows use authenticated Netlify Functions. They require
`FIREBASE_SERVICE_ACCOUNT_JSON` locally and in production; direct browser
writes to those protected Firestore collections are intentionally denied.

No GitHub? Drag-and-drop works too: run `npm run build` locally, then drag
the `dist` folder into Netlify's "Deploys" tab — but note Netlify Functions
need the CLI (`netlify deploy`) or a repo-based deploy to pick up
`netlify/functions/`; drag-and-drop alone won't include them.

## 7. First run

1. Open your Netlify URL. You should see the 5-tab layout.
2. Open **Settings** (bottom of the sidebar) and fill in:
   - Toggl Workspace ID + the 5 project IDs from step 3.
   - Calendar ID (`primary` is fine), then click **Connect for background
     coaching** and approve access.
3. Go to **Persona** and add at least your mission, values, and current top
   goals — the Coach is only as good as what's here.
4. Go to **Home** — label the running timer once to start it.
5. Open **Session** and begin the prepared guided coaching experience.

## Known MVP limitations (by design, to keep this shippable)

- Google Calendar must be reconnected if Google revokes or expires the stored
  offline grant.
- No offline support — needs an internet connection like any web app.

## Health imports and iPhone Shortcut

- Download `/health-import-template.csv` from the deployed site and import it
  from Settings. Rows merge by date.
- For an iPhone Shortcut, send a POST request to
  `https://YOUR-SITE.netlify.app/.netlify/functions/health-ingest`.
- Set the `X-SHELF-Health-Token` header to a long random token. Store only its
  SHA-256 hex digest in Netlify as `HEALTH_SHORTCUT_TOKEN_SHA256`.
- The JSON body uses the same field names as the CSV header.

Health signals support behavioral coaching only; SHELF does not diagnose or
recommend medical treatment.

## Verification

Run before deployment:

```bash
npm run lint
npm test
npm run test:rules
npm run build
```

Then smoke-test the real integrations: complete one Session, confirm backlog
reschedules occur before new Todoist tasks, edit the generated Workbook, review
a memory candidate in Persona, override the weekly focus in Progress, and check
that the previous day's Session and Workbook reject writes after Karachi
midnight. A mocked test does not replace this real-integration check.
