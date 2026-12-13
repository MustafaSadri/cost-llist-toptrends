# Cost Intelligence

A fast web app for the **Cost List TopTrend24** Google Sheet.
Employees keep updating Google Sheets as usual; the app copies the **CARGO** and **CONTAINER** tabs into its own database every 3 minutes and serves search, price history, analytics, a cost calculator and Excel export.

**➡ Setup and deployment: [docs/SETUP_GUIDE.md](docs/SETUP_GUIDE.md)**

## Architecture at a glance

```
Google Sheet (CARGO, CONTAINER)  ──read-only, every 3 min──►  Node.js server  ──►  PostgreSQL
                                                              │  (Express API + sync worker)
Browser (React app)  ◄──────── HTTPS ─────────────────────────┘
```

| Part | Technology | Why |
|---|---|---|
| Web server and API | Node.js 20 + Express | One small service; easy to host and maintain |
| Database | PostgreSQL (`pg_trgm` for typo-tolerant search) | Reliable; keeps full price history; fast search |
| Sync | Built into the server, Google Sheets API, read-only service account | No Apps Script; the sheet can never be changed by the app |
| Front end | React + Vite + Tailwind CSS, Recharts | Fast, modern, works on desktop and mobile |
| Hosting | Render: one Web Service + one PostgreSQL | About US$13–14/month in total, no servers to manage |

## Key rules the code enforces

- CARGO and CONTAINER are stored with a `category` column, and the unique key is `(category, item name)`. An item with the same name in both tabs is **two separate records** and is never merged or overwritten.
- Each tab is synced in its **own transaction**: an error in one tab never affects the other.
- Removed rows are **soft-deleted** (history is kept) and restored automatically if they come back.
- If a large share of a tab disappears at once (for example the tab was cleared by mistake), removals are **held back** and an admin must confirm them.
- A database lock guarantees that only one sync runs at a time.
- Blank rows, `DATE: 7.9.2026` separator rows, heading rows and repeated header rows are handled. Columns are found **by header name**, so reordering columns does not break anything.

## Common commands

| Command | What it does |
|---|---|
| `npm install` | Install everything (first time) |
| `npm run db:local` | Start a private PostgreSQL on your computer (keep the window open) |
| `npm run dev` | Run the app for development at http://localhost:5173 |
| `npm run build` then `npm run start:local` | Run the production build locally at http://localhost:3000 |
| `npm test` | Run all automated tests (35 tests) |
| `npm run check-sheet` | Test the Google Sheets connection without touching the database |
| `npm run sync` | Run one sync now from the command line |
| `npm run create-admin` | Create or reset an administrator account |

## Project layout

```
server/            Back end (Express API, sync engine, database)
  sheets/          Google Sheets reader and row parser
  sync/            Sync engine and 3-minute scheduler
  routes/          API endpoints
  db/migrations/   Database schema (applied automatically on start)
client/            Front end (React)
tests/             Automated tests (test-only sample rows live here)
tools/local-db/    Local PostgreSQL for development only
render.yaml        One-click Render deployment (Blueprint)
```
