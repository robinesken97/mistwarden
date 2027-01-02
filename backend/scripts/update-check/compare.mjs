// Added for Mistwarden on 2027-01-02.
/**
 * Compares two databases row by row, for the update check (run.sh): every table, row and column of the first has to be in the
 * second as it was. Prints what differs by table and column, and ends with 1 where a difference is not in expected.json.
 *
 *   node scripts/update-check/compare.mjs <database url before> <database url after> [section of expected.json]
 */

import fs from 'node:fs';
import { createRequire } from 'node:module';

const { Client } = createRequire(import.meta.url)('pg');
const [before, after, section] = process.argv.slice(2);
const expected = section ? JSON.parse(fs.readFileSync(new URL('./expected.json', import.meta.url), 'utf8'))[section] : { changed: {}, added: {} };

async function open(url) { const db = new Client({ connectionString: url }); await db.connect(); return db; }
const [a, b] = await Promise.all([open(before), open(after)]);

async function shape(db) {
  const { rows } = await db.query(`
    SELECT c.table_name AS t, array_agg(c.column_name::text) AS columns,
      (SELECT array_agg(k.column_name::text ORDER BY k.ordinal_position) FROM information_schema.table_constraints p
        JOIN information_schema.key_column_usage k USING (constraint_schema, constraint_name)
        WHERE p.table_schema = 'public' AND p.table_name = c.table_name AND p.constraint_type = 'PRIMARY KEY') AS key
    FROM information_schema.columns c WHERE c.table_schema = 'public' GROUP BY 1 ORDER BY 1`);
  return new Map(rows.map((r) => [r.t, r]));
}
const [was, is] = await Promise.all([shape(a), shape(b)]);
/** Each column as PostgreSQL writes it, so nothing is lost on the way through JavaScript. */
async function read(db, { t, key }, columns) {
  const { rows } = await db.query(`SELECT ${columns.map((c) => `"${c}"::text AS "${c}"`).join(', ')} FROM "${t}"`);
  return new Map(rows.map((r) => [key.map((k) => r[k]).join('|'), r]));
}

let wrong = 0;
const say = (known, line) => { if (!known) wrong++; console.log(`${known ? '  expected' : '! UNEXPECTED'}  ${line}`); };
const empty = [];
let total = 0;
for (const [t, table] of was) {
  const now = is.get(t);
  if (!now) { say(false, `${t}: the table is gone`); continue; }
  const gone = table.columns.filter((c) => !now.columns.includes(c));
  if (gone.length) say(false, `${t}: columns gone: ${gone.join(', ')}`);
  const columns = table.columns.filter((c) => now.columns.includes(c));
  const [old, fresh] = await Promise.all([read(a, table, columns), read(b, table, columns)]);
  total += old.size;
  if (!old.size) empty.push(t);
  const lost = [...old.keys()].filter((k) => !fresh.has(k)), made = [...fresh.keys()].filter((k) => !old.has(k));
  if (lost.length) say(t in (expected.gone ?? {}), `${t}: ${lost.length} of ${old.size} rows gone, such as ${lost[0]}. ${expected.gone?.[t] ?? ''}`);
  if (made.length) say(t in expected.added, `${t}: ${made.length} rows more. ${expected.added[t] ?? ''}`);
  const changed = new Map();
  for (const [k, row] of old) for (const c of columns) if (fresh.has(k) && row[c] !== fresh.get(k)[c]) changed.set(c, [...(changed.get(c) ?? []), [k, row[c], fresh.get(k)[c]]]);
  for (const [c, list] of changed) {
    const why = expected.changed[`${t}.${c}`];
    say(why !== undefined, `${t}.${c}: ${list.length} of ${old.size} rows. ${why ?? `Such as ${list[0][0]}: ${String(list[0][1]).slice(0, 300)} -> ${String(list[0][2]).slice(0, 300)}`}`);
  }
}
for (const [t, { columns }] of is) {
  const fresh = columns.filter((c) => !was.get(t)?.columns.includes(c));
  if (fresh.length) console.log(`  new        ${t}${was.has(t) ? `: ${fresh.join(', ')}` : ' (table)'}`);
}
console.log(`${total} rows in ${was.size} tables compared. Empty before: ${empty.join(', ') || 'none'}. ${wrong ? `${wrong} UNEXPECTED differences` : 'No unexpected difference'}.`);
await Promise.all([a.end(), b.end()]);
process.exit(wrong ? 1 : 0);
