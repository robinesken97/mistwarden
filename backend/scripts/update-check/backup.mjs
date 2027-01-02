// Added for Mistwarden on 2027-01-02.
/**
 * Makes a backup as the filled instance's administrator, or restores one on an empty server, set up first as its owner would,
 * for the update check (run.sh).
 *
 *   node scripts/update-check/backup.mjs <base url> make
 *   node scripts/update-check/backup.mjs <base url> restore <backup.zip>
 */

import fs from 'node:fs';

const [base, what, file] = process.argv.slice(2);
const password = 'Throw-Away-Pass1!';
let cookie = '';
async function call(url, body) {
  const form = body instanceof FormData;
  const res = await fetch(`${base}/api${url}`, { method: 'POST', headers: { cookie, ...(!form && { 'content-type': 'application/json' }) }, body: form ? body : JSON.stringify(body ?? {}) });
  const set = res.headers.getSetCookie().map((c) => c.split(';')[0]);
  if (set.length) cookie = set.join('; ');
  const text = await res.text();
  if (!res.ok) { console.error(`${url}: ${res.status} ${text}`); process.exit(1); }
  return JSON.parse(text);
}

if (what === 'make') {
  await call('/auth/login', { email: 'admin@test.invalid', password });
  console.log((await call('/admin/backups')).filename);
} else {
  await call('/setup/init', { setupToken: 'throwaway-token', email: 'owner@test.invalid', password, displayName: 'Owner' });
  const form = new FormData();
  form.append('backup', new Blob([fs.readFileSync(file)]), 'backup.zip');
  console.log((await call('/admin/backups/restore', form)).message);
}
