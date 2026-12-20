// Added for Mistwarden on 2026-12-18 (R9). Prints the marks per kind (and per ref), the words left unmarked on purpose, and the `uncertain` list. node coverage.mjs [file]
import fs from 'node:fs';
import { OUT_FILE } from './build.mjs';

const data = JSON.parse(fs.readFileSync(process.argv[2] ?? OUT_FILE, 'utf8'));
const kinds = {};
let total = 0;
for (const e of data.entries) for (const m of e.marks) { (kinds[m.kind] ??= { n: 0, refs: {} }).n++; kinds[m.kind].refs[m.ref] = (kinds[m.kind].refs[m.ref] ?? 0) + 1; total++; }
console.log(`${data.source} v${data.version}: ${data.count} descriptions, ${total} marks, ${data.entries.filter((e) => e.marks.length === 0).length} without a mark\n`);
for (const [kind, { n, refs }] of Object.entries(kinds).sort((a, b) => b[1].n - a[1].n)) {
  const top = Object.entries(refs).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([r, c]) => `${r} ${c}`).join(', ');
  console.log(`${kind.padEnd(13)} ${String(n).padStart(5)}   ${top}${Object.keys(refs).length > 8 ? ', ...' : ''}`);
}
console.log('\nLeft unmarked on purpose (decisions.txt):');
for (const [note, n] of Object.entries(data.skipped).sort((a, b) => b[1] - a[1])) console.log(`  ${String(n).padStart(4)}  ${note}`);
console.log(`\nUncertain (${data.uncertain.length}, not marked):`);
for (const u of data.uncertain) console.log(`  ${u.spell}: "${u.word}" (${u.proposed}) ${u.note}\n      ${u.sentence}`);
