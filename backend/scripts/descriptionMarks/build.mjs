// Added for Mistwarden on 2026-12-18 (R9, hand-checked element marks).
// ============================================
// Builds backend/src/data/descriptionMarks/srdSpells.json from
//   1. the SRD 5.1 spell texts as the seed stores them (spellSeed.ts transformSpell: desc, then "**At Higher Levels.** ..."), read from a folder of
//      Open5e pages (`p1.json` ...: https://api.open5e.com/v1/spells/?format=json&limit=50&document__slug=wotc-srd, followed through `next`),
//   2. the candidates propose.mjs finds, and
//   3. decisions.txt: what a person decided after reading the sentence.
// A `safe` candidate becomes a mark unless a decision says otherwise. A `review` candidate becomes a mark only through a decision; one with no
// decision stops the build (a `spell` candidate with none is a plain word). Nothing is ever marked by the regex alone.
//
//   node build.mjs <open5e-folder> [--check]     (--check: build in memory and fail when the JSON on disk differs)
//
// decisions.txt, one decision a line (blank lines and lines starting with # are notes):
//   Spell | text just before the word | word | mark | kind:ref | note        mark a `review` candidate (kind:ref optional: the proposal's own)
//   Spell | text just before the word | word | skip | note                   leave a candidate unmarked on purpose
//   Spell | text just before the word | word | uncertain | kind:ref | note    leave it unmarked and list it for the owner
//   Spell | text just before the word | phrase | add | kind:ref | note        mark exactly this phrase (replaces candidates inside it)
//   @skip-kind kind | note                                                   every undecided `review` candidate of the kind is left unmarked
// "text just before" is the end of the text before the word with spaces trimmed, or * for every occurrence of the word in the spell.
// ============================================

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { propose } from './propose.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = path.resolve(here, '../../src/data/descriptionMarks');
export const OUT_FILE = path.join(DATA_DIR, 'srdSpells.json');
const DECISIONS_FILE = path.join(here, 'decisions.txt');
export const VERSION = 1;

/** The description a spell is stored with (spellSeed.ts transformSpell). */
export const storedDescription = (s) => [s.desc ?? '', s.higher_level ? `**At Higher Levels.** ${s.higher_level}` : ''].filter((part) => part.trim() !== '').join('\n\n');
export const sha256 = (text) => crypto.createHash('sha256').update(text, 'utf8').digest('hex');

function readSpells(folder) {
  const pages = fs.readdirSync(folder).filter((f) => /^p\d+\.json$/.test(f)).sort((a, b) => parseInt(a.slice(1), 10) - parseInt(b.slice(1), 10));
  const seen = new Map(); // the seed keeps the first spell of a name
  for (const f of pages) for (const s of JSON.parse(fs.readFileSync(path.join(folder, f), 'utf8')).results) if (!seen.has(s.name)) seen.set(s.name, s);
  return [...seen.values()];
}

function readDecisions() {
  const lines = fs.readFileSync(DECISIONS_FILE, 'utf8').split('\n');
  const rules = []; const skipKinds = new Map();
  lines.forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith('#')) return;
    if (line.startsWith('@skip-kind')) { const [k, note] = line.slice('@skip-kind'.length).split('|').map((x) => x.trim()); skipKinds.set(k, note); return; }
    const parts = line.split('|').map((x) => x.trim());
    const [spell, before, word, verdict, a, b] = parts;
    if (!['mark', 'skip', 'uncertain', 'add'].includes(verdict)) throw new Error(`decisions.txt:${i + 1}: unknown verdict "${verdict}"`);
    const hasKind = verdict !== 'skip';
    rules.push({ spell, before, word, verdict, kindRef: hasKind ? a : undefined, note: (hasKind ? b : a) ?? '', line: i + 1, used: 0 });
  });
  return { rules, skipKinds };
}

const matches = (rule, text, c) => rule.word.toLowerCase() === c.word.toLowerCase()
  && (rule.before === '*' || (rule.before === '^' && c.start === 0) || (rule.before !== '^' && text.slice(0, c.start).replace(/\s+/g, ' ').trimEnd().endsWith(rule.before)));

export function build(folder) {
  const spells = readSpells(folder);
  const names = spells.map((s) => s.name);
  const { rules, skipKinds } = readDecisions();
  const entries = []; const uncertain = []; const problems = []; const skippedNotes = {};

  for (const s of spells) {
    const text = storedDescription(s);
    const mine = rules.filter((r) => r.spell === s.name);
    let marks = [];
    // 1. explicit phrases
    const adds = [];
    for (const r of mine.filter((x) => x.verdict === 'add')) {
      const re = new RegExp(r.word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g');
      const hit = [...text.matchAll(re)].find((m) => r.before === '*' || text.slice(0, m.index).replace(/\s+/g, ' ').trimEnd().endsWith(r.before));
      if (!hit) { problems.push(`${s.name}: add "${r.word}" not found (decisions.txt:${r.line})`); continue; }
      r.used++;
      const [kind, ref] = r.kindRef.split(':');
      adds.push({ start: hit.index, end: hit.index + r.word.length, kind, ref, word: r.word });
    }
    // 2. candidates
    for (const c of propose(text, names, s.name)) {
      if (adds.some((a) => c.start < a.end && c.end > a.start)) continue; // inside a phrase decided by hand
      const rule = mine.filter((r) => r.verdict !== 'add').find((r) => matches(r, text, c));
      const ctx = () => `${text.slice(Math.max(0, c.start - 60), c.start)}[${c.word}]${text.slice(c.end, c.end + 40)}`.replace(/\s+/g, ' ');
      if (rule) {
        rule.used++;
        if (rule.verdict === 'skip') { skippedNotes[rule.note || 'skipped'] = (skippedNotes[rule.note || 'skipped'] ?? 0) + 1; continue; }
        const [kind, ref] = rule.kindRef ? rule.kindRef.split(':') : [c.kind, c.ref];
        if (rule.verdict === 'uncertain') { uncertain.push({ spell: s.name, sentence: sentenceAround(text, c.start, c.end), word: c.word, proposed: `${kind}:${ref}`, note: rule.note }); continue; }
        marks.push({ start: c.start, end: c.end, kind, ref, word: c.word });
        continue;
      }
      if (c.conf === 'safe') { marks.push({ start: c.start, end: c.end, kind: c.kind, ref: c.ref, word: c.word }); continue; }
      if (c.kind === 'spell') continue; // a spell name that is also plain words, with no decision: a plain word
      if (skipKinds.has(c.kind)) { const n = skipKinds.get(c.kind); skippedNotes[n] = (skippedNotes[n] ?? 0) + 1; continue; }
      problems.push(`${s.name}: no decision for ${c.kind} "${c.word}" (${c.why}) ... ${ctx()}`);
    }
    marks = [...marks, ...adds].sort((a, b) => a.start - b.start);
    for (let i = 1; i < marks.length; i++) if (marks[i].start < marks[i - 1].end) problems.push(`${s.name}: overlapping marks "${marks[i - 1].word}" and "${marks[i].word}"`);
    entries.push({ name: s.name, hash: sha256(text), text, marks });
  }
  for (const r of rules) if (r.used === 0) problems.push(`decisions.txt:${r.line}: matches nothing (${r.spell} | ${r.before} | ${r.word})`);
  if (process.env.AUDIT) for (const r of rules) if (r.used > 1 && r.before !== '*') console.error(`rule used ${r.used}x: ${r.spell} | ${r.before} | ${r.word} | ${r.verdict}`);
  entries.sort((a, b) => a.name.localeCompare(b.name));
  uncertain.sort((a, b) => a.spell.localeCompare(b.spell));
  return { problems, skippedNotes, data: {
    version: VERSION,
    source: 'srd-spells',
    about: 'Hand-checked element marks for the SRD 5.1 spell descriptions (see backend/src/data/descriptionMarks/README in the header of build.mjs). '
      + 'A mark set applies to a description ONLY when sha256(description) equals the entry\'s hash; a changed text drops its marks. '
      + 'Marks are [start, end) offsets in UTF-16 code units of `text`; `word` is text.slice(start, end). '
      + 'SRD 5.1 text, licensed CC BY 4.0, from the Open5e v1 API (document__slug=wotc-srd), stored as spellSeed.ts writes it; see GAME_CONTENT_NOTICES.md.',
    hashOf: 'sha256 (hex) of the description string, UTF-8',
    count: entries.length,
    skipped: skippedNotes,
    uncertain,
    entries,
  } };
}

/** The JSON with one entry (and one uncertain case) a line, so a change shows in a diff. */
export function format(data) {
  const { entries, uncertain, ...head } = data;
  const lines = (list) => `[\n${list.map((x) => `    ${JSON.stringify(x)}`).join(',\n')}\n  ]`;
  const headText = Object.entries(head).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n');
  return `{\n${headText},\n  "uncertain": ${lines(uncertain)},\n  "entries": ${lines(entries)}\n}\n`;
}

function sentenceAround(text, start, end) {
  const before = text.slice(0, start); const after = text.slice(end);
  const a = Math.max(before.lastIndexOf('. '), before.lastIndexOf('\n'), -1) + 1;
  const bEnd = after.search(/[.!?](\s|$)|\n/);
  const b = end + (bEnd === -1 ? after.length : bEnd + 1);
  return text.slice(a, b).trim().replace(/\s+/g, ' ');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [folder, flag] = process.argv.slice(2);
  if (!folder) { console.error('usage: node build.mjs <open5e-folder> [--check]'); process.exit(2); }
  const { problems, data } = build(folder);
  if (problems.length) { console.error(problems.join('\n')); console.error(`${problems.length} problem(s)`); process.exit(1); }
  const json = format(data);
  if (flag === '--check') {
    if (fs.readFileSync(OUT_FILE, 'utf8') !== json) { console.error('srdSpells.json is not what decisions.txt and propose.mjs build'); process.exit(1); }
    console.log('srdSpells.json is up to date');
  } else {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(OUT_FILE, json);
    console.log(`wrote ${path.relative(process.cwd(), OUT_FILE)}: ${data.count} spells, ${data.entries.reduce((n, e) => n + e.marks.length, 0)} marks, ${data.uncertain.length} uncertain`);
  }
}
