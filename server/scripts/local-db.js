// Starts a private PostgreSQL database on this computer for local development
// (no installation or Docker needed). Data is stored in ./.local-db-data.
// Keep this window open while you work; press Ctrl+C to stop the database.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const toolDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'tools', 'local-db');
if (!fs.existsSync(path.join(toolDir, 'node_modules', 'embedded-postgres'))) {
  console.log('Installing the local database engine (first time only, about 1–3 minutes)…');
  execSync('npm install --no-audit --no-fund', { cwd: toolDir, stdio: 'inherit' });
}
await import(new URL('file:///' + path.join(toolDir, 'start.js').replace(/\\/g, '/')).href);
