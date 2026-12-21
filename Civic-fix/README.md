# CivicFix

A civic issue reporting platform: citizens report potholes, garbage, water
leaks, and streetlight failures with a photo + location; the system
auto-categorizes and priority-scores each report; municipal staff triage
everything from a map-based dashboard.

## Quick start

```bash
cd server
npm install
node server.js
```

Server runs on **http://localhost:4000** and also serves the frontend
(the `public/` folder), so you only need to run one process.

- Citizen view: http://localhost:4000/index.html
- Admin dashboard: http://localhost:4000/admin.html (default code: `civicfix-admin`)

No database setup, API keys, or `.env` file needed to run it locally —
everything works out of the box with sensible fallbacks (see below).

## How it works

### Auto-categorization (`server/services/categorize.js`)
Every report is classified into `Pothole`, `Garbage`, `Water Leak`,
`Streetlight Failure`, or `Other`.

- **Default path:** keyword matching against the description. Zero
  dependencies, instant, always available.
- **Optional upgrade:** if you set an `ANTHROPIC_API_KEY` environment
  variable, the server will also send the uploaded *photo* to a
  vision-capable Claude model and classify from the image itself — far more
  reliable, since citizens often leave the description blank. If the key
  isn't set (or the call fails for any reason), it silently falls back to
  keyword matching, so the app never breaks.

```bash
export ANTHROPIC_API_KEY=sk-ant-...
node server.js
```

### Priority scoring (`server/services/priority.js`)
Each report gets a transparent, tunable score (Low / Medium / High /
Critical) from four named factors — no black box:

| Factor | What it captures |
|---|---|
| Category base severity | Water Leak > Pothole > Streetlight > Garbage (edit `CATEGORY_SEVERITY`) |
| Upvotes / duplicates | More citizens reporting the same issue = more urgent |
| Sensitive zones | Bonus if near a school/hospital/main road (add real coordinates to `SENSITIVE_ZONES`) |
| Report age | Unresolved reports escalate the longer they sit |

### Duplicate detection
When a citizen submits a report, the server checks for an unresolved report
of the *same category* within 50 meters (`server/server.js`,
`findNearbyDuplicate`). If found, the citizen is offered "upvote the
existing report" instead of creating a duplicate — or can force a new one.

### Data storage
Reports are stored in `server/data/reports.json`, a flat file — no database
server to install for local dev/demo. Swap this out for MongoDB Atlas /
Postgres by replacing the functions in `server/db.js`; every route already
calls through that one module, so it's a contained change.

### Auth
Admin access is a single shared code (`ADMIN_CODE` env var, defaults to
`civicfix-admin`) checked via an `x-admin-token` header — enough to
demonstrate role separation for a course project or demo. For production,
swap in Firebase Auth or real JWTs with per-user accounts, as noted in the
original spec.

## Project structure

```
civicfix/
  server/
    server.js              Express app + all routes
    db.js                  JSON file-backed data store
    services/
      categorize.js        Auto-categorization (keyword + optional vision)
      priority.js           Priority scoring
    data/reports.json       Report data (gitignored contents, file kept)
    uploads/                 Uploaded photos (gitignored contents)
  public/
    index.html               Citizen: submit + track reports
    admin.html                Admin: map + queue + status + analytics
    css/style.css             Shared design system
    js/
      api.js                 Fetch wrapper + small UI helpers
      app.js                 Citizen page logic
      admin.js                Admin dashboard logic
```

## Notes on scope

This is a working end-to-end scaffold sized for a course project / demo,
not a production deployment:
- Photos are stored on local disk, not cloud storage — fine for a demo,
  swap for Cloudinary/S3 for real deployment.
- Maps use Leaflet + OpenStreetMap (free, no API key).
- The "my reports" list is tracked per-browser via `localStorage`, since
  there's no full citizen account system — swap in real auth for
  production.
