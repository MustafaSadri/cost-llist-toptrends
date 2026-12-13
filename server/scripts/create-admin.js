// Creates (or resets) an administrator account from the command line.
// Usage: npm run create-admin            (asks questions)
//        npm run create-admin -- email@example.com "Full Name"
import readline from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { runMigrations } from '../db/migrate.js';
import { pool, query } from '../db/pool.js';
import { hashPassword, validatePasswordStrength } from '../auth/auth.js';

const rl = readline.createInterface({ input: stdin, output: stdout });
try {
  await runMigrations();
  const email = (process.argv[2] || (await rl.question('Admin email: '))).trim().toLowerCase();
  const name = (process.argv[3] || (await rl.question('Full name: '))).trim() || 'Administrator';
  const password = process.env.NEW_ADMIN_PASSWORD || (await rl.question('Password (min 8 chars, letters + numbers): '));
  const problem = validatePasswordStrength(password);
  if (!email.includes('@')) throw new Error('Please enter a valid email.');
  if (problem) throw new Error(problem);
  const hash = await hashPassword(password);
  const { rows } = await query(
    `INSERT INTO users (email, name, role, password_hash) VALUES ($1, $2, 'admin', $3)
     ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name, role = 'admin', is_active = TRUE,
       password_hash = EXCLUDED.password_hash, token_version = users.token_version + 1, updated_at = now()
     RETURNING (xmax = 0) AS inserted`,
    [email, name, hash],
  );
  console.log(rows[0].inserted ? `Administrator ${email} created.` : `Existing user ${email} is now an administrator with the new password.`);
} catch (err) {
  console.error('Error:', err.message);
  process.exitCode = 1;
} finally {
  rl.close();
  await pool.end();
}
