# Cost Intelligence: Complete Setup and Deployment Guide

This guide takes you from the project folder on your computer to a live website that syncs with your Google Sheet every 3 minutes. Follow the parts in order. Each step says exactly where to click and what to type.

> **Golden rules**
> - Never put passwords, the Google key file or `.env` on GitHub. The project's `.gitignore` already blocks them, so don't override it.
> - The app only **reads** your Google Sheet. It cannot change it.
> - Keep tab names `CARGO` and `CONTAINER` (or change the `SHEET_TAB_*` settings, see Part 4).

---

## Contents

1. [Accounts you need](#part-1--accounts-you-need)
2. [Connect Google Sheets (service account)](#part-2--connect-google-sheets)
3. [The database](#part-3--the-database)
4. [Environment variables (settings)](#part-4--environment-variables)
5. [Run the app on your computer](#part-5--run-the-app-on-your-computer)
6. [Upload the project to GitHub](#part-6--upload-the-project-to-github)
7. [Deploy on Render](#part-7--deploy-on-render)
8. [Check that automatic sync works](#part-8--check-that-automatic-sync-works)
9. [Create user accounts](#part-9--create-user-accounts)
10. [Maintain and update the app](#part-10--maintain-and-update-the-app)
11. [Troubleshooting](#troubleshooting)

---

## Part 1 — Accounts you need

| Account | Cost | Used for |
|---|---|---|
| **Google account** that can open the *Cost List TopTrend24* sheet | Free | Creating the read-only "robot" account for the sync |
| **Google Cloud** (same Google login, https://console.cloud.google.com) | Free (the Sheets API has no charge at this usage) | Turning on the Sheets API |
| **GitHub** (https://github.com) | Free | Storing the code; Render deploys from it |
| **Render** (https://render.com) | About US$7/month (web service "Starter") + about US$6/month (PostgreSQL "Basic-256mb"). Check Render's pricing page for current prices | Hosting the app and database |

**Software on your computer** (already installed on this machine: Node.js 20 and Git):
- Node.js 20 or newer: https://nodejs.org (choose "LTS").
- Git: https://git-scm.com/download/win
- VS Code (optional, recommended).

> **Why the paid Render plan?** On Render's free plan the app "falls asleep" after 15 minutes with no visitors, and while asleep the automatic sync stops. The Starter plan keeps it awake 24/7. Render's free database is also deleted after 30 days, so use the paid Basic database to keep your price history safe.

---

## Part 2 — Connect Google Sheets

The app uses a **service account**, a robot Google user that you give *Viewer* access to the sheet. No personal password is ever stored.

### 2.1 Create a Google Cloud project
1. Open https://console.cloud.google.com and sign in.
2. At the top of the page, click the **project selector** (next to the "Google Cloud" logo) → **New Project**.
3. Project name: `cost-intelligence` → click **Create**. Wait a few seconds, then select this project in the project selector.

### 2.2 Turn on the Google Sheets API
1. In the search bar at the top, type **Google Sheets API** and click it.
2. Click the blue **Enable** button.

### 2.3 Create the service account
1. Menu ☰ → **IAM & Admin** → **Service Accounts**.
2. Click **+ Create service account**.
3. Name: `cost-sync` → **Create and continue**.
4. "Grant this service account access": **skip it** (no role is needed) → **Continue** → **Done**.
5. You now see an email like `cost-sync@cost-intelligence-123456.iam.gserviceaccount.com`. **Copy this email.**

### 2.4 Create the key (JSON file)
1. Click the service account's email → open the **Keys** tab.
2. **Add key** → **Create new key** → choose **JSON** → **Create**.
3. A `.json` file downloads. **This file is a secret.** Move it to a safe folder **outside** the project, for example `C:\keys\cost-intelligence-key.json`.
   - Never email it, never put it in the project folder, never upload it to GitHub.

> If Google shows "Service account key creation is disabled" (an organisation policy), a Google Workspace admin must allow key creation for this project, or use a personal Google account.

### 2.5 Share the sheet with the service account
1. Open **Cost List TopTrend24** in Google Sheets.
2. Click **Share** (top right).
3. Paste the service-account email from step 2.3.
4. Set permission to **Viewer**. Untick "Notify people". Click **Share**.

### 2.6 Find the spreadsheet ID
Look at the sheet's address bar:

```
https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz1234567890/edit#gid=0
                                       └──────────── this part is the ID ───────────┘
```

You can use either the ID or the full URL in `GOOGLE_SHEET_ID`.

---

## Part 3 — The database

The app uses **PostgreSQL**. You never create tables by hand: the app builds and upgrades its tables by itself every time it starts.

- **On your computer:** `npm run db:local` starts a private PostgreSQL inside the project. No installation or Docker needed (Part 5).
- **On Render:** the Blueprint in Part 7 creates the database and connects it automatically.

What is stored:

| Table | Contents |
|---|---|
| `products` | Current values of every item, with `category` = CARGO or CONTAINER |
| `price_history` | Every price/date ever seen for each item |
| `change_log` | What each sync added, modified, removed or restored |
| `sync_runs` | Every sync: time, status, counts, warnings, errors |
| `users` | Logins (passwords are stored only as secure hashes) |
| `app_settings` | Calculator defaults (exchange rates, etc.) |

---

## Part 4 — Environment variables

"Environment variables" are the app's settings and secrets. They live **outside** the code: in a `.env` file on your computer, and in the **Environment** tab on Render.

| Name | Required | What to put |
|---|---|---|
| `DATABASE_URL` | Yes | Database address. Local: `postgres://postgres:localdev@localhost:5433/cost_intelligence`. Render fills this in automatically. |
| `LOGIN_REQUIRED` | No | `false` = no login page, anyone with the link has full access. `true` (default) = everyone must sign in. **Use `true` on Render unless you accept that anyone with the link can see your costs.** |
| `JWT_SECRET` | Yes | A long random secret (see the command below). Render generates it automatically. |
| `ADMIN_EMAIL` | First start | Email of the first administrator |
| `ADMIN_PASSWORD` | First start | Their password: at least 8 characters, with letters **and** numbers |
| `ADMIN_NAME` | No | Display name (default "Administrator") |
| `GOOGLE_SHEET_ID` | Yes | Spreadsheet ID or full URL (Part 2.6) |
| `GOOGLE_SERVICE_ACCOUNT_JSON` | Yes on Render | The **whole contents** of the JSON key file |
| `GOOGLE_APPLICATION_CREDENTIALS` | Local alternative | The *path* to the key file, e.g. `C:/keys/cost-intelligence-key.json` |
| `SHEET_TAB_CARGO` / `SHEET_TAB_CONTAINER` | No | Tab names, if not exactly `CARGO` / `CONTAINER` |
| `SYNC_INTERVAL_MINUTES` | No | Default `3` (allowed 1–60) |
| `DATE_ORDER` | No | `DMY` (default: `7.9.2026` = 7 September) or `MDY` (= July 9) |
| `SYNC_MAX_DELETE_RATIO` | No | Default `0.5`: if more than half of a tab vanishes at once, removals wait for admin approval |
| `SYNC_ENABLED` | No | `false` turns off automatic sync |

**To create a random secret**, run this in a terminal:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

`ADMIN_EMAIL` / `ADMIN_PASSWORD` are used **only once**, when the database has no users. After that, change your password inside the app and you can delete these two variables.

---

## Part 5 — Run the app on your computer

Open the project folder in a terminal. In VS Code: **Terminal → New Terminal**. Or in File Explorer, right-click the folder → **Open in Terminal**.

### 5.1 Install (first time only)
```bash
npm install
```

### 5.2 Create your `.env` file
```bash
copy .env.example .env
```
(In Git Bash use `cp .env.example .env`.)

Open `.env` in VS Code or Notepad and fill in:
```ini
DATABASE_URL=postgres://postgres:localdev@localhost:5433/cost_intelligence
JWT_SECRET=<paste the random secret from Part 4>
ADMIN_EMAIL=you@yourcompany.com
ADMIN_PASSWORD=<choose a password with letters and numbers>
GOOGLE_SHEET_ID=<your sheet ID or URL>
GOOGLE_APPLICATION_CREDENTIALS=C:/keys/cost-intelligence-key.json
```
Use forward slashes `/` in the key path. Save the file.

### 5.3 Start the local database (terminal window 1)
```bash
npm run db:local
```
The first run downloads the database engine (1–3 minutes). Wait for **"Local PostgreSQL is running."** and **leave this window open**.

### 5.4 Test the Google connection (terminal window 2)
Open a second terminal (VS Code: the **+** button in the terminal panel) and run:
```bash
npm run check-sheet
```
You should see your spreadsheet title, the list of tabs, and for CARGO and CONTAINER a summary such as `validRows`, `blankRows`, `separatorRows`, plus the first 5 rows **as the app understands them**. Check that names, prices and dates look right.
- If dates look wrong (day and month swapped), set `DATE_ORDER=MDY` in `.env`.
- This command only reads; it changes nothing.

### 5.5 Start the app
```bash
npm run build
npm run start:local
```
Open **http://localhost:3000** and sign in with `ADMIN_EMAIL` / `ADMIN_PASSWORD`. The first sync starts 5 seconds after start-up. Open **Sync status** in the left menu to watch it.

For **development** with instant reload, use `npm run dev` instead and open **http://localhost:5173**.

### 5.6 Run the automated tests (optional)
```bash
npm test
```
Expected: `# pass 35`, `# fail 0`. The tests use their own temporary database and never touch your data or your Google Sheet.

To stop everything: press **Ctrl + C** in each terminal window.

---

## Part 6 — Upload the project to GitHub

### 6.1 Create an empty repository
1. Sign in at https://github.com → click **+** (top right) → **New repository**.
2. Name: `cost-intelligence`. Choose **Private**.
3. **Do not** tick "Add a README", ".gitignore" or "license". Click **Create repository**.
4. Keep the page open: it shows your repository URL, e.g. `https://github.com/YOUR-NAME/cost-intelligence.git`.

### 6.2 Upload the code
In a terminal inside the project folder:

```bash
git init
git branch -M main
git add .
git status
```

**Check the `git status` list carefully.** It must **not** contain `.env`, any `.json` key file, `node_modules` or `.local-db-data`. If it does, stop and check `.gitignore`.

```bash
git commit -m "Cost Intelligence: first version"
git remote add origin https://github.com/YOUR-NAME/cost-intelligence.git
git push -u origin main
```

The first time, Git opens a GitHub sign-in window. Sign in and allow access.

If Git asks "Please tell me who you are", run these two lines once, then run the commit again:
```bash
git config --global user.name "Your Name"
git config --global user.email "you@example.com"
```

Refresh the GitHub page: your files are there.

---

## Part 7 — Deploy on Render

The project includes `render.yaml` (a **Blueprint**). Render reads it and creates the web app **and** the database together, already connected.

### 7.1 Connect GitHub
1. Sign up / sign in at https://dashboard.render.com (choosing "Sign in with GitHub" is easiest).
2. If asked, allow Render to access the `cost-intelligence` repository.

### 7.2 Create the Blueprint
1. Click **New +** (top right) → **Blueprint**.
2. Select the `cost-intelligence` repository → **Connect**.
3. Blueprint name: `cost-intelligence`.
4. Render lists what it will create: a **web service** `cost-intelligence` and a **database** `cost-intelligence-db`.
5. Render asks for the values marked "sync: false". Fill them in:
   - `ADMIN_EMAIL`: your email
   - `ADMIN_PASSWORD`: a strong password (letters + numbers, 8+ characters)
   - `GOOGLE_SHEET_ID`: your sheet ID or URL
   - `GOOGLE_SERVICE_ACCOUNT_JSON`: open your key `.json` file in Notepad, press **Ctrl + A**, **Ctrl + C**, then paste **everything** (from the first `{` to the last `}`) into this field.
6. Click **Apply** (or **Deploy Blueprint**).

> **Region:** `render.yaml` uses `singapore`. To change it, edit the two `region:` lines **before** step 7.2 (options include `oregon`, `ohio`, `virginia`, `frankfurt`, `singapore`). Pick the one closest to your team. The web service and database must be in the same region.

### 7.3 Wait for the first deploy
1. Click the **cost-intelligence** web service → **Logs** (or **Events**).
2. The build takes about 2–5 minutes. Success looks like:
   ```
   Applying migration 001_init.sql
   Created first administrator account: you@...
   Cost Intelligence listening on port 10000
   Automatic sync every 3 minute(s).
   Sync #1 success in 1234 ms — CARGO: +350 ~0 -0 (... rows) | CONTAINER: +410 ~0 -0 (... rows)
   ```
3. Your address is shown at the top of the service page, e.g. `https://cost-intelligence.onrender.com`. Open it and sign in.

### 7.4 (Optional) Your own domain
Web service → **Settings** → **Custom Domains** → **Add Custom Domain** → follow Render's DNS instructions. HTTPS is set up automatically.

### Alternative: set up without the Blueprint
1. **New + → PostgreSQL** → Name `cost-intelligence-db`, plan **Basic-256mb**, same region → **Create Database**. Copy the **Internal Database URL**.
2. **New + → Web Service** → choose the repository →
   - Runtime: **Node**
   - Build Command: `npm ci --include=dev && npm run build`
   - Start Command: `npm start`
   - Instance Type: **Starter**
3. In **Environment**, add `NODE_ENV=production`, `DATABASE_URL` (the internal URL), `JWT_SECRET` (random), `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `GOOGLE_SHEET_ID`, `GOOGLE_SERVICE_ACCOUNT_JSON`.
4. **Settings → Health Check Path:** `/healthz`. Then deploy.

---

## Part 8 — Check that automatic sync works

1. Sign in as admin → left menu **Sync status**.
2. Check the top cards:
   - **Latest sync: Success** (green).
   - **Automatic schedule: Every 3 min**, with the next run time.
   - **Source**: your tabs `CARGO, CONTAINER`.
3. Click **Test connection**. You should see *"Connected to 'Cost List TopTrend24'"* with the tab list.
4. Expand the latest run in **Sync history**. For each tab you see rows read, added, modified, removed, blank rows skipped, date separators, and so on.
5. **Live test:**
   1. In Google Sheets, change the RATE of one CARGO item (note the old value).
   2. Wait up to 3 minutes, or click **Sync now**.
   3. The new run shows `Modified: 1` for CARGO and **0 for CONTAINER**.
   4. Search the item: the new price shows, and opening it shows **Price history** with the old and new price, plus the change % pill.
   5. Change the value back in Google Sheets if this was just a test (the history keeps both entries).
6. The coloured dot in the top bar shows sync health for everyone: green = OK, amber = warnings, red = last sync failed.

**What the warnings mean:**
- *"... DATE UPDATED value that could not be read"*: some date cells contain text the app couldn't read; the original text is shown instead.
- *"Deletions were NOT applied as a safety measure"*: more than half of a tab disappeared at once. If that was a mistake (someone cleared the tab), restore it in Google Sheets (**File → Version history**) and nothing is lost. If it was intended, click **Confirm removals in CARGO/CONTAINER** on the Sync page.

**How rows are read:**
- The header row is found automatically (ITEM NAME, RATE, DOLLAR, RMB, DATE UPDATED) by name, so column order doesn't matter.
- Blank rows are skipped.
- `DATE: 7.9.2026` rows set the date for the rows below them when those rows have no DATE UPDATED of their own.
- Rows with only a name and no price/date (section headings) are skipped.
- If the same item name appears several times **in the same tab**, the newest dated row is the current price and the others are kept as price history. CARGO and CONTAINER are **never** combined.
- When a row disappears from the sheet, the item is marked "Removed from sheet" (not erased). If it comes back, it is restored with its history.

---

## Part 9 — Create user accounts

1. Sign in as admin → **Users & roles** → **Add user**.
2. Enter email, full name, role, and a temporary password → **Save**.
3. Send the person the website address, their email and the temporary password **privately** (in person or by phone; not in a group chat).
4. They sign in and change it: avatar (top right) → **Change password**.

| Role | Can do |
|---|---|
| **Viewer** | Search, product details, price history, cost calculator |
| **Manager** | Everything a Viewer can, plus Analytics, Excel export, seeing removed items, viewing sync status |
| **Admin** | Everything, plus users, settings and Sync now |

- **Forgotten password:** Users & roles → pencil icon → type a new password → Save.
- **Someone leaves:** click **Deactivate**. They are signed out immediately.
- The app does not let you remove or demote the last administrator.
- **Locked out of every admin account?** On Render: web service → **Shell** tab → run `npm run create-admin` and answer the questions.

Also set the calculator defaults: **Settings** → currency label (e.g. PKR), USD and RMB exchange rates, default duty % and markup % → **Save settings**.

---

## Part 10 — Maintain and update the app

### Day to day
Nothing to do. Employees edit Google Sheets as before; the app updates itself every 3 minutes.

**Rules for employees** (so the sync keeps working):
- Do not rename the tabs `CARGO` / `CONTAINER` or the header names (ITEM NAME, RATE, DOLLAR, RMB, DATE UPDATED).
- New columns, blank rows and `DATE: ...` rows are fine.
- Spelling changes to an item name are treated as "old item removed + new item added". The old item's history stays under the old name.

### Weekly check (1 minute)
Open **Sync status** and confirm the latest run is green.

### Changing the code later
1. Make changes on your computer (or ask a developer / Claude).
2. Test locally: `npm test`, then `npm run build` and `npm run start:local`.
3. Upload:
   ```bash
   git add .
   git commit -m "Describe what changed"
   git push
   ```
4. Render automatically builds and deploys the new version in a few minutes. Database changes (new files in `server/db/migrations/`) are applied automatically on start-up.

### Changing a setting
Render → web service → **Environment** → edit the value → **Save Changes**. Render restarts the app automatically.

### Backups
- Render's paid PostgreSQL plans include automatic daily backups: open the database → **Recovery / Backups**. Check what your plan offers.
- Your Google Sheet stays the master copy. If the database were ever lost, a fresh sync rebuilds all current prices. Only the history collected by the app would be missing.
- Extra safety: export to Excel monthly from the Search page.

### Rolling back a bad update
Render → web service → **Events** → find the last good deploy → **Rollback**.

### Security housekeeping
- If the Google key file is ever exposed: Google Cloud → Service Accounts → **Keys** → delete the old key → create a new one → update `GOOGLE_SERVICE_ACCOUNT_JSON` on Render.
- If `JWT_SECRET` is changed, everyone is signed out (harmless).
- Remove `ADMIN_PASSWORD` from Render after the first admin exists.
- Every few months, run `npm outdated` and update packages with a developer's help.

---

## Troubleshooting

| Symptom | Cause and fix |
|---|---|
| Sync status: *Google denied access (403)* | The sheet isn't shared with the service-account email (Part 2.5), or the Sheets API is not enabled (Part 2.2). |
| *Spreadsheet not found (404)* | `GOOGLE_SHEET_ID` is wrong. Copy it again from the address bar. |
| *A tab was not found* | The tab name differs (extra space, lower case). Rename the tab or set `SHEET_TAB_CARGO` / `SHEET_TAB_CONTAINER`. |
| *could not find the header row* | The header must be within the first 25 rows and include ITEM NAME plus at least one of RATE / DOLLAR / RMB. |
| *GOOGLE_SERVICE_ACCOUNT_JSON is not a valid service-account key* | Only part of the file was pasted. Paste the whole file from `{` to `}`. |
| Dates show the wrong month | Set `DATE_ORDER=MDY` (or `DMY`) and restart. The next sync corrects them. |
| Can't sign in on Render, "No users exist yet" in logs | `ADMIN_EMAIL` / `ADMIN_PASSWORD` were missing or the password was too weak (see logs). Set them and restart, or use the Shell: `npm run create-admin`. |
| Render build fails | Open **Logs**; the first red line says why. Most often `npm ci` fails because `package-lock.json` was not committed: run `git add package-lock.json`, commit, push. |
| Sync runs only when someone opens the site | The web service is on the Free plan (it sleeps). Change it to **Starter**: Settings → Instance Type. |
| Local: `npm run db:local` says the port is in use | Another copy is already running. Close it, or set `LOCAL_DB_PORT=5434` and update `DATABASE_URL`. |
