// Added for Mistwarden on 2026-12-11.
/**
 * Species, backgrounds and feats read from a book's Markdown, into the shapes
 * the character-option library stores (validators/characterOptions.ts), as
 * services/optionImport.ts stores them. Each kind is found by a marker, in
 * the layouts the books' Markdown uses:
 *
 *   Background: a heading whose own text holds a bold `**Skill Proficiencies:**`
 *   field. Its other fields (`**Tool Proficiencies:**`, `**Languages:**`,
 *   `**Equipment:**`), each on its own line or as a list item, give the
 *   numbers; the feature is a `**Feature: Name:**` field or a `Feature: Name`
 *   heading below it. Fields with no place (`**Ability Scores:**`, `**Feat:**`)
 *   are warnings. A "Background: " before the name is taken off.
 *
 *   Species: a heading with a `<Name> Traits` heading directly below it. The
 *   traits are `**Name.** text` paragraphs or list items (`***Name.***`,
 *   `- **Name:** text`, a scan's unbolded `Name. text` paragraph alike) under that heading; Ability Score Increase,
 *   Size, Speed, Darkvision and Languages give the numbers, Age, Alignment and
 *   Size go to the description, as the SRD seed has them. A heading under the
 *   traits with traits of its own is a subspecies; one without (a table) is
 *   text of the species.
 *
 *   Feat: each heading at the level most headings in the file (or under
 *   `onlyUnderHeading`) have, with its text up to the next one. A first line
 *   `*Prerequisite: …*`, `**Prerequisite:** …` or `*General Feat (Prerequisite:
 *   …)*` gives the prerequisite; "Increase your … score by 1" the ability
 *   bonus. A heading whose text is only `- **Name:** text` items is a list
 *   of feats, one per item.
 *
 * HTML comments (`<!-- p. 12 -->`) and rules (`---`) are left out of every
 * text, LaTeX is read as plain text, and a word a line wrap split is put back
 * together (markdownText.ts). A heading the reader cannot use comes back
 * as skipped, with the reason.
 *
 * Added for Mistwarden on 2026-12-18: every text is cleaned and checked as
 * the other readers' are (markdownText.ts), and a few more shapes are read
 * into their fields: ability bonuses written short ("+2 Dexterity") or as
 * "both increase", two skills in one sentence, a skill of the player's
 * choice, a background's skill field printed twice, and a field's list a page
 * break cut after a comma.
 */

import { ZodError } from 'zod';
import { issueMessages } from '../validators/issueMessages';
import { transformBackground, speciesNumbers } from './characterOptionSeed';
import { skillsNamed } from './classSeed';
import { HeadingNotFoundError, plainLatex } from './statblockMarkdown';
import { cleanText, docWords, finishedTextWarnings, withoutComments, type DocWords } from './markdownText';

export type OptionKind = 'species' | 'background' | 'feat';

export type OptionBlockRow =
  | { status: 'entry'; line: number; name: string; entry: unknown; warnings: string[] }
  | { status: 'skipped'; line: number; name: string; reason: string }
  | { status: 'error'; line: number; name: string; errors: string[]; warnings: string[] };

export const SKIPPED_NOT_BACKGROUND = 'No Skill Proficiencies field: not a background';
export const SKIPPED_NOT_SPECIES = 'No "… Traits" heading below it: not a species';
export const SKIPPED_NO_TEXT = 'No text';
export const SKIPPED_FEAT_LIST = 'A list of feats: read one per item';

const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const NOISE = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/;
/** `**Label:** value`, `**Label**: value`, either as a list item. */
const FIELD = /^\s*(?:[-*+]\s+)?\*\*([^*]+?)(?::\*\*|\*\*:)\s*(.*)$/;
/** `**Name.** text`, `***Name.*** text`, `**_Name._** text`, `- **Name:** text`. */
const TRAIT = /^\s*(?:[-*+]\s+)?\*{2,3}_?([^*_\n]+?)[.:]_?\*{2,3}[ \t]*(.*)$/;
/** A scan's unbolded trait, a paragraph of its own: `Darkvision. text`, `Warm Hands. text`. */
const PLAIN_TRAIT = /^([A-Z][A-Za-z'’-]*(?: (?:[A-Z][A-Za-z'’-]*|of|the|and|from|to|a|an|in|on|or|for|with|at|by)){0,5}(?: \([^)]{1,60}\))?)\.\s+(\S.*)$/;
/** `- **Name:** text`, `- **Name** *(Prerequisite: …)*: text`, `- **Name.** text`. */
const LIST_FEAT = /^\s*[-*+]\s+\*\*([^*]+?)[.:]?\*\*\s*(?:\*\(?Prerequisites?:\s*(.+?)\)?\*)?\s*:?\s*(.*)$/i;
const ABILITIES = ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'] as const;
const COUNTS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4 };

interface Heading { at: number; level: number; text: string }

const plainName = (text: string) => text.replace(/[*_]/g, '').replace(/\s+/g, ' ').trim();
/** Lines as text: rules out, LaTeX plain, runs of blank lines one, cleaned (markdownText.ts); what the cleaning changed goes to `notes`. */
const textOf = (lines: string[], doc: DocWords, notes: string[] = []) => {
  const clean = cleanText(lines.filter((l) => !NOISE.test(l)).map(plainLatex).join('\n').replace(/\n{3,}/g, '\n\n').trim(), doc.words);
  notes.push(...clean.warnings);
  return clean.text;
};

/** The dry run's warnings for an entry's texts: its description, and each text in featureTexts by its name (markdownText.ts). Added for Mistwarden on 2026-12-18. */
function entryTextWarnings(entry: { description?: string; featureTexts?: Record<string, string> }, doc: DocWords, descriptionRequired: boolean): string[] {
  return [
    ...(entry.description?.trim() || descriptionRequired ? finishedTextWarnings(entry.description ?? '', doc) : []),
    ...Object.entries(entry.featureTexts ?? {}).flatMap(([name, text]) => finishedTextWarnings(text, doc, name)),
  ];
}

/** Read a file's entries of one kind. Throws HeadingNotFoundError when onlyUnderHeading names no heading. */
export function readOptionMarkdown(kind: OptionKind, markdown: string, options: { onlyUnderHeading?: string } = {}): OptionBlockRow[] {
  const lines = withoutComments(markdown.replace(/^\uFEFF/, '').split(/\r?\n/), false);
  let from = 0;
  let to = lines.length;
  if (options.onlyUnderHeading?.trim()) {
    const wanted = options.onlyUnderHeading.replace(/^#+\s*/, '').trim().toLowerCase();
    const at = lines.findIndex((l) => plainName(HEADING.exec(l.trim())?.[2] ?? '').toLowerCase() === wanted);
    if (at < 0) throw new HeadingNotFoundError(`The file has no heading "${options.onlyUnderHeading.trim()}"`);
    const level = HEADING.exec(lines[at].trim())![1].length;
    from = at + 1;
    const next = lines.findIndex((l, n) => n > at && (HEADING.exec(l.trim())?.[1].length ?? 99) <= level);
    if (next >= 0) to = next;
  } else if (kind === 'feat') {
    // A book says itself where its feats are: beside "Feat Descriptions" the headings are tables and rules.
    const at = lines.findIndex((l) => plainName(HEADING.exec(l.trim())?.[2] ?? '').toLowerCase() === 'feat descriptions');
    if (at >= 0) {
      const level = HEADING.exec(lines[at].trim())![1].length;
      const next = lines.findIndex((l, n) => n > at && (HEADING.exec(l.trim())?.[1].length ?? 99) <= level);
      const end = next >= 0 ? next : lines.length;
      // Only where the entries stand under it; a lone title above them says nothing.
      if (lines.slice(at + 1, end).some((l) => HEADING.test(l.trim()) || LIST_FEAT.test(l))) [from, to] = [at, end];
    }
  }
  const headings: Heading[] = [];
  for (let i = from; i < to; i++) {
    const m = HEADING.exec(lines[i].trim());
    if (m) headings.push({ at: i, level: m[1].length, text: plainName(m[2]) });
  }
  /** Where a heading's section ends: the next heading at its level or above. */
  const end = (h: Heading) => headings.find((o) => o.at > h.at && o.level <= h.level)?.at ?? to;
  /** Where a heading's own text ends: the next heading of any level. */
  const ownEnd = (h: Heading) => headings.find((o) => o.at > h.at)?.at ?? to;
  const read = kind === 'feat' ? readFeats : kind === 'background' ? readBackgrounds : readSpecies;
  return read(lines, headings, end, ownEnd, docWords(markdown));
}

type Reader = (lines: string[], headings: Heading[], end: (h: Heading) => number, ownEnd: (h: Heading) => number, doc: DocWords) => OptionBlockRow[];

/** Every heading not inside an entry (up to its `stop`), as skipped; entries in line order. */
function withSkipped(headings: Heading[], entries: Array<{ h: Heading; stop: number; row: OptionBlockRow }>, reason: string): OptionBlockRow[] {
  const rows: OptionBlockRow[] = [];
  for (const h of headings) {
    const entry = entries.find((e) => e.h === h);
    if (entry) rows.push(entry.row);
    else if (!entries.some((e) => h.at > e.h.at && h.at < e.stop)) rows.push({ status: 'skipped', line: h.at + 1, name: h.text, reason });
  }
  return rows;
}

// ---------- backgrounds ----------

const readBackgrounds: Reader = (lines, headings, end, ownEnd, doc) => {
  const isField = (line: string, label: RegExp) => label.test(FIELD.exec(line)?.[1].trim() ?? '');
  const entries = headings
    .filter((h) => lines.slice(h.at + 1, ownEnd(h)).some((l) => isField(l, /^skill proficienc/i)))
    .map((h) => ({ h, stop: end(h), row: background(lines, h, headings, end, doc) }));
  return withSkipped(headings, entries, SKIPPED_NOT_BACKGROUND);
};

function background(lines: string[], h: Heading, headings: Heading[], end: (h: Heading) => number, doc: DocWords): OptionBlockRow {
  const name = h.text.replace(/^Background:\s*/i, '');
  const warnings: string[] = [];
  const fields: Record<string, string> = {};
  let feature: string | undefined;
  let featureText: string[] = [];
  const description: string[] = [];
  const stop = end(h);
  const featureHeading = headings.find((o) => o.at > h.at && o.at < stop && /^Feature:\s*/i.test(o.text));
  const featureEnd = featureHeading ? end(featureHeading) : -1;
  for (let i = h.at + 1; i < stop; i++) {
    if (featureHeading && i === featureHeading.at) {
      feature = featureHeading.text.replace(/^Feature:\s*/i, '');
      featureText = lines.slice(i + 1, featureEnd);
      i = featureEnd - 1;
      continue;
    }
    const field = FIELD.exec(lines[i]);
    if (!field) { description.push(lines[i]); continue; }
    // A field runs on to the end of its paragraph, and on into a paragraph of
    // its own that a scan's line wrap made: one that starts in lower case after a value that stops mid-sentence.
    const value = [field[2]];
    for (;;) {
      const next = lines[i + 1]?.trim() ?? '';
      if (i + 1 < stop && next && !FIELD.test(lines[i + 1]) && !HEADING.test(next)) { value.push(lines[++i].trim()); continue; }
      if (i + 2 < stop && !next && /^[a-z]/.test(lines[i + 2].trim()) && !/[.!?:)]\**$/.test(value.join(' ').trim())) { i += 2; value.push(lines[i].trim()); continue; }
      // A list a page break cut after a comma or an "and" ("Insight," … "Religion"): the next paragraph is its rest (Mistwarden, 2026-12-18).
      const after = lines[i + 2]?.trim() ?? '';
      if (i + 2 < stop && !next && after && !FIELD.test(after) && !HEADING.test(after) && /(?:,|\band|\bor)\**$/.test(value.join(' ').trim())) { i += 2; value.push(after); continue; }
      break;
    }
    const label = field[1].trim();
    const text = plainLatex(value.join(' ').replace(/\*/g, '')).trim();
    const featureField = /^Feature:\s*(.+)$/i.exec(label);
    if (featureField) { feature = featureField[1].trim(); featureText = [text]; continue; }
    const key = label.toLowerCase().replace(/^(skill|tool) proficiency$/, '$1 proficiencies').replace(/^language$/, 'languages');
    // A field printed twice ("**Skill Proficiency:** Insight", then "**Skill Proficiency:** Religion") gives both (Mistwarden, 2026-12-18).
    if (['skill proficiencies', 'tool proficiencies', 'languages', 'equipment'].includes(key)) fields[key] = fields[key] ? `${fields[key]}, ${text}` : text;
    else warnings.push(`Field "${label}" has no place in a background: not stored`);
  }
  try {
    const entry = transformBackground({
      name,
      desc: textOf(description, doc, warnings),
      skill_proficiencies: fields['skill proficiencies'],
      tool_proficiencies: fields['tool proficiencies'],
      languages: fields.languages,
      equipment: fields.equipment,
      feature,
      feature_desc: textOf(featureText, doc, warnings),
    });
    // Skills to choose ("Insight and one of your choice", "Choose two from …"): those named before
    // the count are the background's, those after it the ones to choose from.
    const skills = fields['skill proficiencies'] ?? '';
    const choose = /\b(one|two|three|four)\b(.*)$/i.exec(skills);
    if (choose && /choice|choose|from|among/i.test(choose[2] + skills.slice(0, choose.index))) {
      const from = skillsNamed(choose[2]);
      entry.data.skills = skillsNamed(skills.slice(0, choose.index));
      entry.data.skillChoices = { count: COUNTS[choose[1].toLowerCase()], ...(from.length ? { from } : {}) };
    }
    warnings.push(...entryTextWarnings(entry, doc, false));
    return { status: 'entry', line: h.at + 1, name, entry, warnings };
  } catch (error) {
    if (!(error instanceof ZodError)) throw error;
    return { status: 'error', line: h.at + 1, name, errors: issueMessages(error).split('; '), warnings };
  }
}

// ---------- species ----------

const NUMBER_TRAITS = ['ability score increase', 'age', 'alignment', 'size', 'speed', 'languages', 'language', 'subrace', 'subraces', 'creature type'];

/** The traits in lines: each trait runs on to the next one; text before the first is returned apart. */
function traitsIn(lines: string[], doc: DocWords, notes: string[]): { before: string[]; traits: Array<[string, string]> } {
  const before: string[] = [];
  const traits: Array<[string, string[]]> = [];
  for (const [i, line] of lines.entries()) {
    const m = TRAIT.exec(line) ?? (i === 0 || !lines[i - 1].trim() ? PLAIN_TRAIT.exec(line.trim()) : null);
    if (m) traits.push([m[1].trim(), [m[2]]]);
    else if (traits.length) traits[traits.length - 1][1].push(line);
    else before.push(line);
  }
  return { before, traits: traits.map(([n, t]) => [n, textOf(t, doc, notes)]) };
}

/** "+2 to one score and +1 to another, or +1 to three": all placed by the player. */
const FLEXIBLE_ABILITIES = /\bby 2\b[^.]*\bor\b[^.]*\bthree\b[^.]*\bby 1\b/i;

/** Open5e's ability bonuses from an "Ability Score Increase" text; "Other" for each the player places. */
function abilityBonuses(text: string | undefined): Array<{ attributes: string[]; value: number }> {
  if (!text) return [];
  if (/ability scores each increase by 1/i.test(text)) return ABILITIES.map((a) => ({ attributes: [a], value: 1 }));
  const out: Array<{ attributes: string[]; value: number }> = [];
  for (const m of text.matchAll(/Your ([A-Za-z, ]+?) scores? (?:each |both )?increases? by (\d)/gi)) {
    const named = ABILITIES.filter((a) => new RegExp(`\\b${a}\\b`, 'i').test(m[1]));
    out.push(...named.map((a) => ({ attributes: [a], value: Number(m[2]) })));
  }
  // Written short, as a table or a scan gives it: "+2 Dexterity, +1 Wisdom" or "Dexterity +2" (Mistwarden, 2026-12-18).
  if (out.length === 0) {
    const name = ABILITIES.join('|');
    for (const m of text.matchAll(new RegExp(`\\+(\\d)\\s+(${name})\\b|\\b(${name})\\s+\\+(\\d)`, 'gi'))) {
      out.push({ attributes: [(m[2] ?? m[3]).toLowerCase()], value: Number(m[1] ?? m[4]) });
    }
  }
  const choice = /(\w+) (?:other |different )?ability scores? of your choice (?:each )?increases? by 1/i.exec(text);
  if (choice && COUNTS[choice[1].toLowerCase()]) out.push(...Array.from({ length: COUNTS[choice[1].toLowerCase()] }, () => ({ attributes: ['Other'], value: 1 })));
  return out;
}

const readSpecies: Reader = (lines, headings, end, ownEnd, doc) => {
  const entries: Array<{ h: Heading; stop: number; row: OptionBlockRow }> = [];
  for (const [i, h] of headings.entries()) {
    if (entries.some((e) => h.at < e.stop)) continue;
    // "Dwarf Traits" below "Dwarf", or after it at its level ("### Goblin", lore, "### Goblin Traits"), before
    // the section above it ends; the traits heading names the species ("Common Traits" below "Choosing a People" does not).
    const names = (o: Heading) => {
      const [a, b] = [o.text.replace(/\s+Traits$/i, '').toLowerCase(), h.text.toLowerCase()];
      return /\sTraits$/i.test(o.text) && (a.includes(b) || b.includes(a));
    };
    const parentEnds = headings.findIndex((o, n) => n > i && o.level < h.level);
    const t = headings.slice(i + 1, parentEnds < 0 ? undefined : parentEnds)
      .find((o) => o.level >= h.level && o.level <= h.level + 1 && names(o));
    if (!t) continue;
    const stop = Math.max(end(h), end(t));
    entries.push({ h, stop, row: species(lines, h, t, stop, headings, end, ownEnd, doc) });
  }
  return withSkipped(headings, entries, SKIPPED_NOT_SPECIES);
};

function species(lines: string[], h: Heading, t: Heading, stop: number, headings: Heading[], end: (h: Heading) => number, ownEnd: (h: Heading) => number, doc: DocWords): OptionBlockRow {
  const warnings: string[] = [];
  const description = [...lines.slice(h.at + 1, t.at), ...lines.slice(end(t), stop)];
  const own = traitsIn(lines.slice(t.at + 1, ownEnd(t)), doc, warnings);
  description.push(...own.before);
  const traits = [...own.traits];
  const subspecies: Array<{ name: string; intro: string; traits: Array<[string, string]> }> = [];
  for (const sub of headings.filter((o) => o.at > t.at && o.at < end(t))) {
    const read = traitsIn(lines.slice(sub.at + 1, ownEnd(sub)), doc, warnings);
    // A table below the traits (a lineage or ancestry table) is the trait before it's; traits after it are the species'.
    const table = read.before.some((l) => l.trim().startsWith('|'));
    if (read.traits.length && !table) {
      subspecies.push({ name: sub.text.replace(/\s+Traits$/i, ''), intro: textOf(read.before, doc, warnings), traits: read.traits });
      continue;
    }
    if (traits.length) traits[traits.length - 1][1] += `\n\n${sub.text}\n\n${textOf(read.before, doc, warnings)}`;
    else description.push(sub.text, ...read.before);
    traits.push(...read.traits);
  }
  const get = (list: Array<[string, string]>, ...names: string[]) => list.find(([n]) => names.includes(n.toLowerCase()))?.[1];
  const kept = (list: Array<[string, string]>) => list.filter(([n]) => !NUMBER_TRAITS.includes(n.toLowerCase()));
  const flexible = (list: Array<[string, string]>) => FLEXIBLE_ABILITIES.test(get(list, 'ability score increase') ?? '') || undefined;
  const numbers = (list: Array<[string, string]>) => {
    const read = speciesNumbers(abilityBonuses(get(list, 'ability score increase')), kept(list), get(list, 'languages', 'language') ?? '');
    const all = kept(list).map(([, text]) => text).join('\n');
    // Two skills in one sentence ("proficiency in the Perception and Stealth skills"), and one of the player's choice (Mistwarden, 2026-12-18).
    const more = [...all.matchAll(/proficiency in the ([\w ,]+?) skills\b/gi)].flatMap((m) => skillsNamed(m[1]));
    const choice = /proficiency in (one|two|three|four) (?:other )?skills? of your choice/i.exec(all);
    return {
      ...read,
      skills: [...new Set([...read.skills, ...more])],
      skillChoices: read.skillChoices ?? (choice ? COUNTS[choice[1].toLowerCase()] : undefined),
      flexibleAbilities: flexible(list),
    };
  };
  const feet = (text: string | undefined) => Number(/(\d+)\s*(?:feet|ft)/i.exec(text ?? '')?.[1]) || undefined;
  if (get(traits, 'ability score increase') && abilityBonuses(get(traits, 'ability score increase')).length === 0 && !flexible(traits)) {
    warnings.push('Ability Score Increase not read: the bonuses are left for the sheet');
  }
  const entry = {
    name: h.text,
    gameSystem: 'FIFTH_EDITION',
    description: [textOf(description, doc, warnings), get(traits, 'age'), get(traits, 'alignment'), get(traits, 'size')].filter(Boolean).join('\n\n'),
    data: {
      size: /\b(Tiny|Small|Medium|Large)\b/.exec(get(traits, 'size') ?? '')?.[1],
      speed: feet(get(traits, 'speed')),
      ...numbers(traits),
      subspecies: subspecies.map((s) => ({ name: s.name, ...numbers(s.traits) })),
    },
    featureTexts: Object.fromEntries([
      ...kept(traits),
      ...subspecies.flatMap((s) => [[s.name, s.intro] as [string, string], ...kept(s.traits)]),
    ]),
  };
  warnings.push(...entryTextWarnings(entry, doc, false));
  return { status: 'entry', line: h.at + 1, name: h.text, entry, warnings };
}

// ---------- feats ----------

/** The abilities a feat raises, from its "Increase your … score by 1" sentence. */
function featBonus(text: string): { value: number; from: string[] } | undefined {
  for (const m of text.matchAll(/\bIncrease (?:your |the )?([^.\n]+?)(?: scores?)? by 1\b/gi)) {
    const what = m[1].toLowerCase();
    // "Choose Strength or Dexterity. Increase the chosen score by 1": the two are named a sentence before.
    const before = /^chosen(?: ability)?$/.test(what) ? /\bchoose (?:either )?([^.]+?)\.[^.]*$/i.exec(text.slice(0, m.index))?.[1] : undefined;
    const words = (before?.toLowerCase() ?? what).split(/,\s*(?:or )?|\s+or\s+/).filter(Boolean);
    if (words.length && words.every((w) => (ABILITIES as readonly string[]).includes(w))) return { value: 1, from: ABILITIES.filter((a) => words.includes(a)) };
    if (/^(?:(?:one|an?) )?(?:chosen )?ability(?: score)?(?: of your choice| you (?:chose|choose))?$/.test(what)) return { value: 1, from: [...ABILITIES] };
  }
  return undefined;
}

/** A prerequisite line ("*Prerequisite: …*", "**Prerequisite:** …", "*General Feat (Prerequisite: …)*"): the prerequisite, or null for a category line without one. */
function prerequisiteLine(line: string): string | null | undefined {
  const plain = line.trim();
  const m = /^\*{0,2}(\()?Prerequisites?:\*{0,2}\s*(.+?)\*{0,2}$/i.exec(plain);
  if (m) {
    const words = m[2].replace(/\*+$/, '').trim();
    // The closing bracket is the line's only where the line opened one; else it is the prerequisite's own.
    return m[1] ? words.replace(/\)$/, '') : words;
  }
  const category = /^\*[^*]*\bFeat\b(?:\s*\(Prerequisites?:\s*(.+?)\))?\*$/i.exec(plain);
  if (category) return category[1]?.trim() ?? null;
  return undefined;
}

function feat(name: string, body: string[], line: number, doc: DocWords, heldPrerequisite: string | undefined, bare: OptionBlockRow[]): OptionBlockRow {
  const first = body.findIndex((l) => l.trim() && !NOISE.test(l));
  const read = first >= 0 ? prerequisiteLine(body[first]) : undefined;
  const warnings: string[] = [];
  const text = textOf(read === undefined ? body : body.filter((_l, i) => i !== first), doc, warnings);
  const prerequisite = heldPrerequisite ?? (read || undefined);
  const abilityBonus = featBonus(text);
  const entry = {
    name,
    gameSystem: 'FIFTH_EDITION',
    description: text,
    data: { ...(prerequisite ? { prerequisite } : {}), ...(abilityBonus ? { abilityBonus } : {}) },
    featureTexts: {},
  };
  warnings.push(...entryTextWarnings(entry, doc, true));
  const row: OptionBlockRow = { status: 'entry', line, name, entry, warnings };
  // Nothing marks it as a feat: no prerequisite, no ability increase, no category line.
  if (!prerequisite && !abilityBonus && read === undefined) bare.push(row);
  return row;
}

const readFeats: Reader = (lines, headings, end, _ownEnd, doc) => {
  if (headings.length === 0) return [];
  const byLevel = new Map<number, number>();
  for (const h of headings) byLevel.set(h.level, (byLevel.get(h.level) ?? 0) + 1);
  // The most headings' level; of two as many, the deeper one.
  const level = [...byLevel].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0];
  const rows: OptionBlockRow[] = [];
  const bare: OptionBlockRow[] = [];
  for (const h of headings) {
    if (h.level !== level) continue;
    const body = lines.slice(h.at + 1, end(h));
    const content = body.filter((l) => l.trim() && !NOISE.test(l));
    if (content.length === 0) { rows.push({ status: 'skipped', line: h.at + 1, name: h.text, reason: SKIPPED_NO_TEXT }); continue; }
    if (content.length > 1 && content.every((l) => LIST_FEAT.test(l))) {
      rows.push({ status: 'skipped', line: h.at + 1, name: h.text, reason: SKIPPED_FEAT_LIST });
      body.forEach((l, i) => {
        const m = LIST_FEAT.exec(l);
        if (m) rows.push(feat(plainName(m[1]), [m[3]], h.at + 2 + i, doc, m[2]?.trim(), bare));
      });
      continue;
    }
    const heading = /^(.*?)\s*\((?:Prerequisites?:\s*)(.+)\)$/i.exec(h.text);
    rows.push(feat((heading?.[1] ?? h.text).replace(/^Feat:\s*/i, ''), body, h.at + 1, doc, heading?.[2], bare));
  }
  // A file of something else reads as feats all the same: said once, nothing refused. Real feat files have many with neither mark.
  const entries = rows.filter((r) => r.status === 'entry');
  if (entries.length >= 3 && bare.length * 3 > entries.length * 2) {
    entries[0].warnings.unshift(`${bare.length} of ${entries.length} entries have neither a prerequisite nor an ability increase: check that this file holds feats`);
  }
  return rows;
};
