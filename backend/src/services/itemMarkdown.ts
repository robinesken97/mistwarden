/**
 * Items read from Markdown, into the Item Library's fields
 * (validators/items.ts), as itemImport.ts stores them. Two shapes:
 *
 * Tables, an equipment list: a header with a name column (Name, Armor, Item
 * or Goods) and a Cost column, and any of Damage, Weight, Properties, Armor
 * Class, Strength, Stealth. Tables printed side by side (`Item | Cost |
 * Weight | Item | Cost | Weight`) are read as one per half. The kind comes
 * from the nearest heading above (an "Armor" heading: armor), and a row with
 * a name alone, or one in bold or italics (`**Light Armor**`), names the
 * subtype of the rows below it:
 *
 *   ### Gnomish Kit Table
 *   | Item | Cost | Weight |
 *   | **Tinkering** | | |
 *   | Brass cog (10) | 3 sp | 1/2 lb. |
 *
 * Entries, a magic item: a heading (any level), then a type line, plain or
 * in italics or itself a heading, or on the heading's own line after a name
 * in capitals (`## NECKLACE OF EMBERS Wondrous item, rare`). Text after the
 * type line on its own line (`Wondrous item, rare This lamp…`) is the first
 * paragraph of the description:
 *
 *   ## LANTERN OF THE MOSS-KING
 *   *Wondrous item, uncommon (requires attunement by a druid)*
 *   Text up to the next entry: headings and tables in between are its own.
 *
 * A type line is "<Kind>[ (<detail>)], <rarity>[ (requires attunement[ by
 * …])]", where the rarity may be several ("uncommon (+1), rare (+2)") or
 * "rarity varies", both stored as varies, the subtype keeping the book's
 * words ("Weapon (any sword), uncommon (+1), rare (+2)"). A heading
 * followed by a line of that shape whose kind is none of the library's is
 * refused, and ends the
 * entry before it. An entry also ends at a heading shallower than its own,
 * at one of its own level or shallower with no text below it (a heading
 * printed twice), and at one named in `stopAtHeadings`: a book whose headings
 * are all of one level gives no other sign where its list of items ends and a
 * section of rules begins.
 *
 * HTML comments (`<!-- p. 12 -->`) are left out, and a word a line wrap split
 * is put back together (markdownText.ts).
 *
 * Added for Mistwarden on 2026-12-18: an entry also ends at a heading of its
 * own level with text of its own and no table below it (reported as skipped),
 * a paragraph printed twice is dropped, a magic weapon's damage and an
 * armor's Armor Class are read from its text where it names exactly one, and
 * the warnings say what only looks wrong in the text (markdownText.ts).
 */

import { CreateItemSchema, type CreateItem, type ItemKind } from '../validators/items';
import { readInjuryPoison } from '../utils/poisonText';
import { withItemFields } from '../utils/rules/effects/itemFields';
import { magicNameBonus } from '../utils/rules/effects/attacks';
import { issueMessages } from '../validators/issueMessages';
import { plainLatex } from './statblockMarkdown';
import { titleCase } from './spellMarkdown';
import { readNaturalOne } from './featureMarks';
import { cleanText, docWords, finishedTextWarnings, withoutComments, type DocWords } from './markdownText';

export type ItemBlockRow =
  | { status: 'item'; line: number; name: string; item: CreateItem; warnings: string[] }
  | { status: 'skipped'; line: number; name: string; reason: string }
  | { status: 'error'; line: number; name: string; errors: string[]; warnings: string[] };

export const SKIPPED_TABLE_NO_KIND = 'Table under a heading that names no kind of item: not read';
export const SKIPPED_SERVICE = 'A service priced per day, night or the like, with no weight: not an item';
/** A heading at an item's level after it that starts no item: it ends the item, and its text is no item's. Added for Mistwarden on 2026-12-18. */
export const SKIPPED_AFTER_ITEM = 'A heading at the level of the item above it, with no type line: ends that item, its own text not read';

const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const RULE = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/;
const TABLE_RULE = /^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/;
const RARITY_WORD = /\b(very rare|uncommon|common|rare|legendary|artifact)\b/gi;
const RARITY = String.raw`(?:very rare|uncommon|common|rare|legendary|artifact)\b(?:\s*\([^)]*\))?`;
/** The rarity part of a type line: one rarity or several ("uncommon (+1), rare (+2), or very rare (+3)"), then attunement. */
const RARITY_PART = new RegExp(String.raw`^(?:rarity varies|varies|${RARITY}(?:(?:\s*,\s*(?:or\s+)?|\s+or\s+)${RARITY})*)(?:\s*\(requires attunement[^)]*\))?`, 'i');

const NAME_COLUMNS = new Set(['name', 'armor', 'item', 'goods']);
const COIN_CP: Record<string, number> = { cp: 1, sp: 10, ep: 50, gp: 100, pp: 1000 };

/** Type-line kinds, by the words a book uses. */
const ENTRY_KINDS: Record<string, ItemKind> = {
  armor: 'armor', weapon: 'weapon', 'wondrous item': 'wondrous', potion: 'potion', ring: 'ring',
  rod: 'rod', scroll: 'scroll', staff: 'staff', wand: 'wand', shield: 'shield',
};

/** A table's kind, from the heading above it; null for one that lists no items (food, lodging, services). */
function tableKind(heading: string | undefined): ItemKind | null {
  const h = (heading ?? '').toLowerCase();
  if (/\barmou?r\b/.test(h)) return 'armor';
  if (/\bweapons?\b/.test(h)) return 'weapon';
  if (/\bmounts?\b/.test(h)) return 'mount';
  if (/\b(vehicles?|tack|harness)\b/.test(h)) return 'vehicle';
  if (/\btools?\b/.test(h)) return 'tool';
  if (/\btrade goods\b/.test(h)) return 'trade';
  if (/\b(adventuring )?gear\b|\bequipment\b/.test(h)) return 'gear';
  return null;
}

const plain = (text: string) => plainLatex(text).replace(/[*_]/g, '').replace(/\s+/g, ' ').trim();
const isEmphasised = (cell: string) => /^(\*\*?|__?).+\1$/.test(cell.trim());
const isDash = (text: string) => /^[—–-]*$/.test(text);

/** "1,500 gp" → 150000 copper; null for none; undefined for text that is no price. */
export function readCost(text: string): number | null | undefined {
  const t = plain(text);
  if (isDash(t)) return null;
  const m = /^([\d,]+(?:\.\d+)?)\s*(cp|sp|ep|gp|pp)\.?$/i.exec(t);
  return m ? Math.round(Number(m[1].replace(/,/g, '')) * COIN_CP[m[2].toLowerCase()]) : undefined;
}

/** "1 1/2 lb.", "5 lb. (full)" → 1.5, 5; null for none; undefined for text that is no weight. */
function readWeight(text: string): number | null | undefined {
  const t = plain(text);
  if (isDash(t)) return null;
  const m = /^(?:([\d,]+(?:\.\d+)?)\s*)?(?:(\d+)\/(\d+)\s*)?lbs?\.?(?:\s*\([^)]*\))?$/i.exec(t);
  if (!m || (m[1] === undefined && m[2] === undefined)) return undefined;
  return Number((m[1] ?? '0').replace(/,/g, '')) + (m[2] ? Number(m[2]) / Number(m[3]) : 0);
}

/** "Finesse, light, thrown (range 20/60)" → three, split outside brackets. */
function splitList(text: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (const c of text) {
    if (c === '(') depth++;
    if (c === ')') depth = Math.max(0, depth - 1);
    if (c === ',' && depth === 0) {
      out.push(cur);
      cur = '';
    } else cur += c;
  }
  out.push(cur);
  return out.map((s) => s.trim()).filter((s) => s && !isDash(s));
}

const cells = (line: string) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());

function checked(line: number, name: string, fields: Record<string, unknown>, warnings: string[]): ItemBlockRow {
  // A "+1" in the name is the item's bonus ("+1 Longsword", "Shield, +2"); a family ("Weapon, +1, +2, or +3") has none.
  const result = CreateItemSchema.safeParse({ name, gameSystem: 'FIFTH_EDITION', bonus: magicNameBonus(name) || null, ...fields });
  if (!result.success) return { status: 'error', line, name, errors: [issueMessages(result.error)], warnings };
  // The editor's structured fields, read from the table's text (Martial Melee Weapons, 1d8 slashing, Versatile (1d10)).
  const item = withItemFields(null, result.data);
  if (typeof item === 'string') return { status: 'error', line, name, errors: [item], warnings };
  return { status: 'item', line, name: result.data.name, item, warnings };
}

const sortsBefore = (a: string, b: string) => a.localeCompare(b, 'en', { sensitivity: 'base' }) < 0;

/** The items of one table, from its header line on; its rows are lines[start + 2 …]. */
function readTable(lines: string[], start: number, heading: string | undefined): { rows: ItemBlockRow[]; end: number } {
  const header = cells(lines[start]).map((c) => plain(c).toLowerCase());
  let end = start + 2;
  while (end < lines.length && lines[end].trim().startsWith('|')) end++;
  const nameCount = header.filter((h) => NAME_COLUMNS.has(h)).length;
  const width = header.length / nameCount;
  const kind = tableKind(heading);
  if (!kind) return { rows: [{ status: 'skipped', line: start + 1, name: heading ?? '(table)', reason: SKIPPED_TABLE_NO_KIND }], end };

  const groups = Array.from({ length: nameCount }, (_, g) => header.slice(g * width, (g + 1) * width));
  const subtypes: Array<string | null> = groups.map(() => null);
  const previous: Array<string | null> = groups.map(() => null);
  // shortcut: Markdown loses the indent that ends a group in an alphabetical
  // list (gear, tools), so a name sorting before the one above ends it there,
  // unless the row below sorts after the one above again (a book's slip of
  // order inside the group); armor and weapon groups run in their own order
  // and end at the next group row.
  const alphabetical = kind !== 'armor' && kind !== 'weapon';
  const rows: ItemBlockRow[] = [];
  for (let i = start + 2; i < end; i++) {
    const all = cells(lines[i]);
    groups.forEach((cols, g) => {
      const raw = all.slice(g * width, (g + 1) * width);
      const at = (col: string) => {
        const k = cols.findIndex((c) => c === col || c.startsWith(`${col} `));
        return k >= 0 ? raw[k] ?? '' : '';
      };
      const nameCell = raw[cols.findIndex((c) => NAME_COLUMNS.has(c))] ?? '';
      const name = plain(nameCell);
      if (!name) return;
      const rest = raw.filter((c) => c !== nameCell);
      if (isEmphasised(nameCell) || rest.every((c) => plain(c) === '')) {
        subtypes[g] = name;
        previous[g] = null;
        return;
      }
      // Stabling (per day) is bought as a service, not carried; Feed (per day) weighs something and is an item.
      if (/\bper (day|night|week|month|mile)\b/i.test(name) && !readWeight(at('weight'))) {
        rows.push({ status: 'skipped', line: i + 1, name, reason: SKIPPED_SERVICE });
        return;
      }
      const warnings: string[] = [];
      const cost = readCost(at('cost'));
      if (cost === undefined) warnings.push(`Cost "${plain(at('cost'))}" is no price: stored without one`);
      const weight = readWeight(at('weight'));
      if (weight === undefined) warnings.push(`Weight "${plain(at('weight'))}" is no weight: stored without one`);
      const strength = /(\d+)/.exec(plain(at('strength')));
      const outOfOrder = alphabetical && previous[g] !== null && sortsBefore(name, previous[g]!);
      const below = outOfOrder && i + 1 < end ? cells(lines[i + 1]).slice(g * width, (g + 1) * width) : [];
      const belowName = below.length ? plain(below[cols.findIndex((c) => NAME_COLUMNS.has(c))] ?? '') : '';
      const groupGoesOn = belowName !== '' && !sortsBefore(belowName, previous[g]!)
        && !below.some((c) => isEmphasised(c)) && below.some((c) => plain(c) !== '' && plain(c) !== belowName);
      if (outOfOrder && !groupGoesOn) subtypes[g] = null;
      if (!outOfOrder || !groupGoesOn) previous[g] = name;
      const subtype = subtypes[g];
      rows.push(checked(i + 1, name, {
        kind: kind === 'armor' && (/^shield$/i.test(name) || /shield/i.test(subtype ?? '')) ? 'shield' : kind,
        subtype,
        costCp: cost ?? null,
        weightLb: weight ?? null,
        damage: isDash(plain(at('damage'))) ? null : plain(at('damage')),
        properties: splitList(plain(at('properties'))),
        armorClass: isDash(plain(at('armor class'))) ? null : plain(at('armor class')),
        strengthReq: strength ? Number(strength[1]) : null,
        stealthDisadvantage: /disadvantage/i.test(at('stealth')),
        description: '',
      }, warnings));
    });
  }
  return { rows, end };
}

interface TypeLine { kindWord: string; detail: string | null; rest: string; tail: string | null }

/**
 * "Wondrous item (cloak), rare (requires attunement)" split into its parts;
 * null when the line is not of that shape. A sentence after the rarity on the
 * same line ("…, rare This lamp…") is its `tail`, not part of the type line.
 */
function typeLineShape(text: string): TypeLine | null {
  const t = plain(text);
  // A full stop for the comma is a scan's misreading ("Rod. legendary").
  const m = /^([A-Za-z][A-Za-z' ]{0,39}?)\s*(?:\(([^)]*)\))?\s*[,.]\s*(.+)$/.exec(t);
  if (!m || !/^(very rare|uncommon|common|rare|legendary|artifact|rarity|varies)\b/i.test(m[3])) return null;
  const head = RARITY_PART.exec(m[3])?.[0] ?? '';
  const tail = /^\s+["“‘']?[A-Z]/.test(m[3].slice(head.length)) ? m[3].slice(head.length).trim() : null;
  return { kindWord: m[1].trim(), detail: m[2]?.trim() ?? null, rest: tail ? head : m[3], tail };
}

/** The tail of a type line as the book wrote it, its emphasis kept: the end of `raw` that reads as `tail`. */
function rawTail(raw: string, tail: string): string {
  for (let k = raw.indexOf(tail[0]); k >= 0; k = raw.indexOf(tail[0], k + 1)) {
    if (plain(raw.slice(k)) === tail) return raw.slice(k).trim();
  }
  return tail;
}

function readTypeLine(type: TypeLine) {
  const attune = /\(requires attunement(?:\s+([^)]*))?\)/i.exec(type.rest);
  const rarityText = type.rest.replace(/\(requires attunement[^)]*\)/i, '');
  const found = new Set([...rarityText.matchAll(RARITY_WORD)].map((m) => m[1].toLowerCase()));
  const rarity = /\bvaries\b/i.test(rarityText) || found.size !== 1 ? 'varies' : [...found][0];
  const kindWord = type.kindWord.toLowerCase();
  const kind: ItemKind | undefined = kindWord === 'armor' && /^shield$/i.test(type.detail ?? '') ? 'shield' : ENTRY_KINDS[kindWord];
  const subtype = type.detail ? `${type.kindWord} (${type.detail})` : type.kindWord;
  return {
    kind,
    // varies says less than the book: the subtype keeps the book's rarities.
    subtype: rarity === 'varies' ? `${subtype}, ${rarityText.replace(/\s+/g, ' ').trim()}` : subtype,
    rarity,
    requiresAttunement: attune !== null,
    attunementNote: attune?.[1]?.trim() || null,
  };
}

/** The description's lines as text: LaTeX made plain, rules out, blank runs one paragraph break, cleaned (markdownText.ts). */
function readDescription(lines: string[], words: Set<string>): { text: string; warnings: string[] } {
  const kept: string[] = [];
  for (const raw of lines) {
    if (RULE.test(raw)) continue;
    const line = plainLatex(raw).trimEnd();
    if (line.trim() === '' && (kept.length === 0 || kept[kept.length - 1] === '')) continue;
    kept.push(line.trim() === '' ? '' : line);
  }
  while (kept.length && kept[kept.length - 1] === '') kept.pop();
  return cleanText(kept.join('\n'), words);
}

/** Dice and a weapon's damage type as a stat line writes them: "1d8 slashing", "Damage: 2d6 piercing"; not "takes 1d6 slashing damage", an effect's. */
const STAT_DAMAGE = /(?<![\w+])(?:(?<label>Damage:?\s+))?(?<dice>\d+d\d+|\d+) (?<type>bludgeoning|piercing|slashing)\b(?<after>\s+damage\b)?/gi;
/** An Armor Class as a stat line writes it: "AC 14 + Dex modifier (max 2)", "Armor Class: 18". */
const STAT_AC = /\b(?:AC|Armor Class)(?: \(AC\))?:? (\d{1,2}(?: \+ Dex(?:terity)? modifier(?: \(max(?:imum)? 2\))?)?)(?![\d+])/g;
const VERSATILE = /\bversatile \((\d+d\d+)\)/gi;

const distinct = (values: string[]) => [...new Set(values)];

/**
 * A magic weapon's or armor's numbers its type line does not give, read from
 * its text where the text names exactly one (Added for Mistwarden on
 * 2026-12-18): a weapon's damage as a stat line writes it ("1d8 slashing"),
 * its versatile die ("versatile (1d10)"), an armor's Armor Class ("AC 14 +
 * Dex modifier (max 2)"). Each value read is said, and so is one not read:
 * none in the text, or several.
 */
function fieldsFromText(kind: ItemKind, text: string): { fields: Record<string, unknown>; warnings: string[] } {
  const fields: Record<string, unknown> = {};
  const warnings: string[] = [];
  if (kind === 'weapon') {
    const damage = distinct([...text.matchAll(STAT_DAMAGE)]
      .filter((m) => m.groups!.label || !m.groups!.after)
      .map((m) => `${m.groups!.dice} ${m.groups!.type.toLowerCase()}`));
    if (damage.length === 1) {
      fields.damage = damage[0];
      warnings.push(`Damage read from its text: "${damage[0]}"`);
    } else {
      warnings.push(damage.length ? `No damage field: its text names several (${damage.map((d) => `"${d}"`).join(', ')}), none taken` : 'No damage field: its text names none as a stat line ("1d8 slashing")');
    }
    const versatile = distinct([...text.matchAll(VERSATILE)].map((m) => m[1]));
    if (versatile.length === 1) {
      fields.properties = [`Versatile (${versatile[0]})`];
      warnings.push(`Property read from its text: "Versatile (${versatile[0]})"`);
    } else if (versatile.length > 1) {
      warnings.push(`Versatile not read: its text names several dice (${versatile.join(', ')})`);
    }
  }
  if (kind === 'armor') {
    const ac = distinct([...text.matchAll(STAT_AC)].map((m) => m[1]));
    if (ac.length === 1) {
      fields.armorClass = ac[0];
      warnings.push(`Armor Class read from its text: "${ac[0]}"`);
    } else {
      warnings.push(ac.length ? `No Armor Class field: its text names several (${ac.map((a) => `"${a}"`).join(', ')}), none taken` : 'No Armor Class field: its text names none ("AC 14 + Dex modifier")');
    }
  }
  return { fields, warnings };
}

function readName(text: string): string {
  const name = text.replace(/[*_]/g, '').replace(/\s+/g, ' ').trim();
  return !/[a-z]/.test(name) && /[A-Z]/.test(name) ? titleCase(name) : name;
}

interface Entry { line: number; level: number; name: string; type: TypeLine; bodyFrom: number; firstParagraph: string | null }

/** "NECKLACE OF EMBERS Wondrous item, rare": a name in capitals, then a type line. */
function nameAndTypeLine(text: string): { name: string; type: TypeLine } | null {
  const m = /^([^a-z]*[A-Z][^a-z]*?)\s+([A-Z][a-z].*)$/.exec(plain(text));
  const type = m ? typeLineShape(m[2]) : null;
  return m && type ? { name: m[1], type } : null;
}

const headingKey = (text: string) => plain(text).toLowerCase();

/** Every table and entry in the file, as an item, skipped or refused, in file order. */
export function readItemMarkdown(markdown: string, options: { stopAtHeadings?: string[] } = {}): ItemBlockRow[] {
  const lines = withoutComments(markdown.replace(/^\uFEFF/, '').split(/\r?\n/), false);
  const doc: DocWords = docWords(markdown);
  const headings: Array<{ index: number; level: number; text: string }> = [];
  lines.forEach((l, index) => {
    const h = HEADING.exec(l);
    if (h) headings.push({ index, level: h[1].length, text: h[2] });
  });

  // Entries: a heading whose next line that is not blank is a type line, or a heading that is one.
  const entries: Entry[] = [];
  for (const h of headings) {
    const oneLine = nameAndTypeLine(h.text);
    if (oneLine) {
      const firstParagraph = oneLine.type.tail && rawTail(h.text, oneLine.type.tail);
      entries.push({ line: h.index + 1, level: h.level, name: readName(oneLine.name), type: oneLine.type, bodyFrom: h.index + 1, firstParagraph });
      continue;
    }
    let n = h.index + 1;
    while (n < lines.length && lines[n].trim() === '') n++;
    if (n >= lines.length) continue;
    const next = HEADING.exec(lines[n]);
    if (next && nameAndTypeLine(next[2])) continue;
    const source = next ? next[2] : lines[n];
    const type = typeLineShape(source);
    if (type && !typeLineShape(h.text)) {
      entries.push({ line: h.index + 1, level: h.level, name: readName(h.text), type, bodyFrom: n + 1, firstParagraph: type.tail && rawTail(source, type.tail) });
    }
  }

  const stops = new Set((options.stopAtHeadings ?? []).map(headingKey));
  /** A heading with no text below it: the next line that is not blank is a heading, or there is none. */
  const empty = (index: number) => {
    const n = lines.findIndex((l, k) => k > index && l.trim() !== '');
    return n < 0 || HEADING.test(lines[n]);
  };
  /** A heading over a table ("Lantern Colours", then its rows): the item's own, at any level. */
  const overTable = (index: number) => lines.find((l, k) => k > index && l.trim() !== '')?.trim().startsWith('|') ?? false;
  const rows: Array<ItemBlockRow & { order: number }> = [];
  entries.forEach((e, k) => {
    const nextEntry = entries[k + 1] ? entries[k + 1].line - 1 : lines.length;
    // A heading at the item's level with text of its own and no table is the next entry's, or a section after the
    // items (Mistwarden, 2026-12-18: the text of one item ran on into the next heading); deeper ones are the item's.
    const atLevel = (h: { index: number; level: number }) => h.level === e.level && !empty(h.index) && !overTable(h.index);
    const ender = headings.find((h) => h.index >= e.bodyFrom && h.index < nextEntry && (h.level < e.level || (h.level === e.level && empty(h.index)) || atLevel(h) || stops.has(headingKey(h.text))));
    const end = ender ? ender.index : nextEntry;
    if (ender && atLevel(ender) && !stops.has(headingKey(ender.text))) {
      rows.push({ order: ender.index + 1, status: 'skipped', line: ender.index + 1, name: readName(ender.text), reason: SKIPPED_AFTER_ITEM });
    }
    const absorbed = headings.filter((h) => h.index >= e.bodyFrom && h.index < end).length;
    const warnings = absorbed ? [`Its text runs over ${absorbed} heading(s), read as part of the item: check where it ends`] : [];
    const t = readTypeLine(e.type);
    if (!t.kind) {
      rows.push({ order: e.line, status: 'error', line: e.line, name: e.name, errors: [`Type line names no kind of item the library has ("${e.type.kindWord}")`], warnings });
      return;
    }
    const { kind, ...rest } = t;
    const description = readDescription([...(e.firstParagraph ? [e.firstParagraph] : []), ...lines.slice(e.bodyFrom, end)], doc.words);
    const filled = fieldsFromText(kind, description.text);
    warnings.push(...description.warnings, ...finishedTextWarnings(description.text, doc), ...filled.warnings);
    // What the weapon does to its holder on a natural 1 (services/featureMarks.ts); the paragraph stays in the text.
    const drawback = kind === 'weapon' ? readNaturalOne(e.name, description.text) : null;
    const poison = kind === 'weapon' ? null : readInjuryPoison(e.name, description.text);
    if (poison) warnings.push('Read as a poison for a weapon: check its DC, damage and condition under Effects');
    if (drawback) warnings.push(`"On a Natural 1" read as a rule of the item${'prompt' in drawback[0].trigger!.action ? ': its words are said, nothing is rolled' : ''}`);
    rows.push({ order: e.line, ...checked(e.line, e.name, { kind, ...rest, ...filled.fields, description: description.text, ...(drawback && { effects: drawback }), ...(poison && { effects: [poison] }) }, warnings) });
  });

  // Tables: a header line with a name and a Cost column, then its rule.
  for (let i = 0; i + 1 < lines.length; i++) {
    if (!lines[i].trim().startsWith('|') || !TABLE_RULE.test(lines[i + 1].trim())) continue;
    const header = cells(lines[i]).map((c) => plain(c).toLowerCase());
    const names = header.filter((h) => NAME_COLUMNS.has(h)).length;
    if (!names || !header.includes('cost') || header.length % names !== 0) continue;
    const heading = [...headings].reverse().find((h) => h.index < i)?.text;
    const read = readTable(lines, i, heading);
    rows.push(...read.rows.map((r) => ({ ...r, order: r.line })));
    i = read.end - 1;
  }

  return rows.sort((a, b) => a.order - b.order).map(({ order: _o, ...r }) => r as ItemBlockRow);
}
