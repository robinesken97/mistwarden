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
 *
 * Added for Mistwarden on 2026-12-25: choices stay choices (languages, a list
 * of skills, tools), background fields are read unbolded too, and so are
 * penalties, a document's own "Ability Score Increases" rule, and subraces or
 * variants that stand on their own, which join their species by its name; a
 * species' traits may be a list under its own heading, its heading a plural or
 * a pair, its size a height; and a line `**Feat: Name**` marks a feat. What
 * has no place is a warning. A paragraph "**In short:** …" at the start of a
 * trait's or feat's text stays in it: the import stores it apart (shortLine.ts).
 *
 * Added for Mistwarden on 2027-01-01: a "… Variants" box is read as subraces
 * that take the place of a trait, a species relying on a document's rules gets
 * its languages too, an "Extra Language" trait's named language is granted,
 * and "You gain the … feat" in a background's feature gives that feat.
 */

import { ZodError } from 'zod';
import { issueMessages } from '../validators/issueMessages';
import { transformBackground, speciesNumbers, LANGUAGES } from './characterOptionSeed';
import { skillsNamed } from './classSeed';
import { CLASS_LIMITS } from '../validators/classes';
import { MAX_SHORT_NAME, MAX_SUBSPECIES, MAX_TRADED_TRAITS, SPECIES_ICONS } from '../validators/characterOptions';
import { originWords, type OriginWords } from '../utils/originWords';
import { cutText } from '../utils/cutText';
import { IN_SHORT } from './shortLine';
import { HeadingNotFoundError, plainLatex } from './statblockMarkdown';
import { cleanText, docWords, finishedTextWarnings, withoutComments, type DocWords } from './markdownText';

export type OptionKind = 'species' | 'background' | 'feat';

export type OptionBlockRow =
  | { status: 'entry'; line: number; name: string; entry: unknown; warnings: string[]; /** In a file that marks its feats: whether this is one of those, a heading with a sign of a feat, or one with none. */ sign?: 'marked' | 'signed' | 'none' }
  | { status: 'skipped'; line: number; name: string; reason: string }
  | { status: 'error'; line: number; name: string; errors: string[]; warnings: string[] };

export const SKIPPED_NOT_BACKGROUND = 'No Skill Proficiencies field: not a background';
export const skippedNotSpecies = (words: OriginWords) => `No "… Traits" heading below it: not a ${words.one}`;
export const SKIPPED_NO_TEXT = 'No text';
export const SKIPPED_FEAT_LIST = 'A list of feats: read one per item';
export const SKIPPED_BESIDE_FEAT = 'Not a feat: the file marks its feats with a line "Feat: Name"';
/** A species' name that stands for none: a rule's heading, not a people. */
const NO_ONE = /^(?:(?:choosing|choose|playing|creating) .*|(?:the )?(?:races?|species|peoples?|lineages?|ancestr(?:y|ies)|characters?|traits|racial|common)(?: (?:options|rules|traits))?)$/i;
const noSpecies = (name: string, words: OriginWords) => `${words.SubOne} of "${name}", which has no traits in this file and is not in the SRD: not imported. Put both in one file`;
const noTraits = (words: OriginWords) => `No traits, size or speed: an empty ${words.one} is not imported`;

const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const NOISE = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/;
/** `**Label:** value`, `**Label**: value`, either as a list item. */
const FIELD = /^\s*(?:[-*+]\s+)?\*\*([^*]+?)(?::\*\*|\*\*:)\s*(.*)$/;
/** A background's field a conversion left unbolded: `Skill Proficiencies: History, Insight`. */
const PLAIN_FIELD = /^\s*(?:[-*+]\s+)?(Skill Proficienc(?:y|ies)|Tool Proficienc(?:y|ies)|Languages?|Equipment):\s+(.*)$/;
const fieldOf = (line: string) => FIELD.exec(line) ?? PLAIN_FIELD.exec(line);
/** `**Name.** text`, `***Name.*** text`, `**_Name._** text`, `- **Name:** text`; a name may end in "?" or "!" instead, which stays. */
const TRAIT = /^\s*(?:[-*+]\s+)?\*{2,3}_?([^*_\n]+?(?:[?!]|(?=[.:])))[.:]?_?\*{2,3}[ \t]*(.*)$/;
/** `**Name**: text`, and in bold italics a name with a comma, whatever it ends in: `***Come, Sit*** text`. Read by hand: an expression would go over a long line again for each of its commas. */
function looseTrait(line: string): { name: string; text: string } | null {
  const start = /^\s*(?:[-*+]\s+)?(\*{2,3})(?=[^*\s])/.exec(line);
  if (!start) return null;
  const [marks, stars] = start;
  const from = marks.length;
  const to = line.indexOf('*', from);
  if (to < 0 || !line.startsWith(stars, to)) return null;
  const name = line.slice(from, to);
  const after = line.slice(to + stars.length);
  const words = after.replace(/^:/, '');
  if (name.includes('_') || !/^[ \t]+\S/.test(words) || !(after !== words || (stars.length === 3 && name.includes(',')))) return null;
  return { name: name.trim(), text: words.trimStart() };
}
function traitLine(line: string): { name: string; text: string } | null {
  const m = TRAIT.exec(line);
  if (m) return { name: m[1].trim(), text: m[2] };
  return looseTrait(line);
}
/** A feat marked by a line in bold, `**Feat: Lantern Keeper**`, whatever headings stand around it. */
const FEAT_LINE = /^\s*\*{2,3}Feat:\s*([^*]+?)\*{2,3}\s*(.*)$/i;
/** A scan's unbolded trait, a paragraph of its own: `Darkvision. text`, `Warm Hands. text`. */
const PLAIN_TRAIT = /^([A-Z][A-Za-z'’-]*(?: (?:[A-Z][A-Za-z'’-]*|of|the|and|from|to|a|an|in|on|or|for|with|at|by)){0,5}(?: \([^)]{1,60}\))?)\.\s+(\S.*)$/;
/** `- **Name:** text`, `- **Name** *(Prerequisite: …)*: text`, `- **Name.** text`. */
const LIST_FEAT = /^\s*[-*+]\s+\*\*([^*]+?)[.:]?\*\*\s*(?:\*\(?Prerequisites?:\s*(.+?)\)?\*)?\s*:?\s*(.*)$/i;
const ABILITIES = ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'] as const;
const COUNTS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4 };

interface Heading { at: number; level: number; text: string; /** Its place among the headings read. */ index: number }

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
export function readOptionMarkdown(kind: OptionKind, markdown: string, options: { onlyUnderHeading?: string; /** The book's: what its warnings call a species. */ edition?: string } = {}): OptionBlockRow[] {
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
      // A book may put them beside it instead, in sections named "… Feats".
      const next = lines.findIndex((l, n) => {
        const h = HEADING.exec(l.trim());
        return n > at && !!h && h[1].length <= level && !/\bfeats$/i.test(plainName(h[2]));
      });
      const end = next >= 0 ? next : lines.length;
      // Only where the entries stand under it; a lone title above them says nothing.
      if (lines.slice(at + 1, end).some((l) => HEADING.test(l.trim()) || LIST_FEAT.test(l))) [from, to] = [at, end];
    }
  }
  const headings: Heading[] = [];
  for (let i = from; i < to; i++) {
    const m = HEADING.exec(lines[i].trim());
    if (m) headings.push({ at: i, level: m[1].length, text: plainName(m[2]), index: headings.length });
  }
  // Looked up, not searched for: a file may hold tens of thousands of headings.
  const ends = new Map<Heading, number>();
  const later: Heading[] = [];
  for (const h of [...headings].reverse()) {
    while (later.length && later[later.length - 1].level > h.level) later.pop();
    ends.set(h, later[later.length - 1]?.at ?? to);
    later.push(h);
  }
  /** Where a heading's section ends: the next heading at its level or above. */
  const end = (h: Heading) => ends.get(h)!;
  /** Where a heading's own text ends: the next heading of any level. */
  const ownEnd = (h: Heading) => headings[h.index + 1]?.at ?? to;
  const read = kind === 'feat' ? readFeats : kind === 'background' ? readBackgrounds : readSpecies;
  return read(lines, headings, end, ownEnd, docWords(markdown), [from, to], originWords(options.edition));
}

/** `range`: the first line read, and the one after the last. */
type Reader = (lines: string[], headings: Heading[], end: (h: Heading) => number, ownEnd: (h: Heading) => number, doc: DocWords, range: [number, number], words: OriginWords) => OptionBlockRow[];

/** Every heading not inside an entry (up to its `stop`), as skipped; entries in line order. */
function withSkipped(headings: Heading[], entries: Array<{ h: Heading; stop: number; row: OptionBlockRow | null }>, reason: string, reasons?: Map<Heading, string>): OptionBlockRow[] {
  const rows: OptionBlockRow[] = [];
  const at = new Map<Heading, typeof entries>();
  for (const e of entries) at.set(e.h, [...(at.get(e.h) ?? []), e]);
  /** The furthest end of the entries so far. */
  let covered = -1;
  for (const h of headings) {
    const own = at.get(h);
    if (own) rows.push(...own.flatMap((e) => (e.row ? [e.row] : [])));
    else if (h.at >= covered) rows.push({ status: 'skipped', line: h.at + 1, name: h.text, reason: reasons?.get(h) ?? reason });
    for (const e of own ?? []) covered = Math.max(covered, e.stop);
  }
  return rows;
}

// ---------- languages ----------

/** "any two", "choose one", "two of your choice", "one extra language", "your choice of". */
const LANGUAGE_CHOICE = /\b(?:(?:any|choose)\s+(?:(one|two|three|four)|either)|(one|two|three|four)(?:(?:\s+(?:extra|other|additional|exotic))?(?:\s+languages?)?\s+of your (?:choice|choosing)|\s+(?:extra|other|additional)\s+languages?)|your choice of(?:\s+(one|two|three|four))?)\b/i;
const languagesIn = (text: string) => LANGUAGES.filter((l) => new RegExp(`\\b${l}\\b`).test(text));

/**
 * The languages a text lets the player pick: how many, those it gives anyway, and whether it names a list or a
 * restriction to pick from (which is not stored). Null for "X or one other of your choice", which is neither.
 */
function languageOffer(text: string): { count: number; fixed: string[]; list: boolean } | null | undefined {
  const m = LANGUAGE_CHOICE.exec(text);
  if (!m) return undefined;
  const before = text.slice(0, m.index);
  if (/\bor\s*$/i.test(before)) return null;
  const rest = text.slice(m.index + m[0].length).split('.')[0]
    .replace(/^(?:\s+(?:extra|other|additional|exotic|standard))?(?:\s+languages?)?(?:\s+of your (?:choice|choosing))?/i, '');
  // "…, and Orc" after the choice is given anyway, not part of a list.
  const added = /^\s*,?\s*(?:and|plus)\b/i.test(rest);
  const named = languagesIn(rest);
  const word = (m[1] ?? m[2] ?? m[3])?.toLowerCase();
  return {
    count: word ? COUNTS[word] : 1,
    fixed: [...languagesIn(before.split('.')[0]), ...(added ? named : [])],
    list: !added && (!word || named.length > 0 || /^\W*(?:from|of|among|one of which)\b/i.test(rest)),
  };
}

// ---------- backgrounds ----------

const readBackgrounds: Reader = (lines, headings, end, ownEnd, doc) => {
  const isField = (line: string, label: RegExp) => label.test(fieldOf(line)?.[1].trim() ?? '');
  const entries = headings
    .filter((h) => lines.slice(h.at + 1, ownEnd(h)).some((l) => isField(l, /^skill proficienc/i)))
    .map((h) => ({ h, stop: end(h), row: background(lines, h, headings, end, doc) }));
  return withSkipped(headings, entries, SKIPPED_NOT_BACKGROUND);
};

const FEAT_NAME = String.raw`[A-Z][\w'’-]*(?: (?:(?:of|the) )*[A-Z][\w'’-]*)*`;
/** "… or the Testing Adept feat", "… or a feat of your choice". */
const SECOND_FEAT = new RegExp(`(?:,|\\b(?:or|and)) (?:(?:the|an?|one|another) )?(?:${FEAT_NAME} )?feat\\b`);
/** Words that leave something to the player. A short or long rest is none. */
const OFFERS = /\b(?:either|choos\w+|choices?|picks?|select|options?|alternatively|(?:one|two|three|any) of|(?<!\bshort )or)\b/i;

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
    const field = fieldOf(lines[i]);
    if (!field) { description.push(lines[i]); continue; }
    // A field runs on to the end of its paragraph, and on into a paragraph of
    // its own that a scan's line wrap made: one that starts in lower case after a value that stops mid-sentence.
    const value = [field[2]];
    for (;;) {
      const next = lines[i + 1]?.trim() ?? '';
      if (i + 1 < stop && next && !fieldOf(lines[i + 1]) && !HEADING.test(next)) { value.push(lines[++i].trim()); continue; }
      if (i + 2 < stop && !next && /^[a-z]/.test(lines[i + 2].trim()) && !/[.!?:)]\**$/.test(value.join(' ').trim())) { i += 2; value.push(lines[i].trim()); continue; }
      // A list a page break cut after a comma or an "and" ("Insight," … "Religion"), or one set as a paragraph of its
      // own after "from among": the next paragraph is its rest (Mistwarden, 2026-12-18).
      const after = lines[i + 2]?.trim() ?? '';
      if (i + 2 < stop && !next && after && !fieldOf(after) && !HEADING.test(after) && /(?:,|\band|\bor|\bfrom|\bamong|\bamong:|\bfrom:)\**$/.test(value.join(' ').trim())) { i += 2; value.push(after); continue; }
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
      // "one Wisdom skill of your choice": any skill is offered, so the restriction is said.
      if (!from.length && new RegExp(`\\b(?:${ABILITIES.join('|')})\\b[^.]*\\bskills?\\b`, 'i').test(choose[2])) {
        warnings.push(`Skill Proficiencies: the restriction of the choice is not stored: "${skills}"`);
      }
    }
    const tools = fields['tool proficiencies'] ?? '';
    const bare = tools.replace(/\([^)]*\)/g, '');
    if (/\b(?:or|choose|choice|from)\b/i.test(bare)) {
      warnings.push(`Tool Proficiencies: a choice, kept as text: "${tools}"`);
      // Split at its commas, the parts of a choice would each be a tool of their own.
      if (/^\W*(?:choose|your choice)\b|\bfrom among\b|,\s*or\b/i.test(bare)) entry.data.tools = [tools];
    }
    // "You gain the Testing Initiate feat …" in the feature: the background gives that feat.
    const said = featureText.join(' ').replace(/[*_]/g, '').replace(/\s+/g, ' ');
    // "… and must pick a pond within it" is a pick inside the feat, and "If you already have it, …" none for the others.
    const gains = (said.match(/[^.]+/g) ?? []).map((s) => s.trim().slice(0, 400))
      .filter((s) => /\b(?:gain|instead)\b/.test(s) && !/^If you (?:already )?have\b/.test(s));
    const given = new RegExp(`\\bYou gain the (${FEAT_NAME}) feat\\b`).exec(said)?.[1];
    const several = gains.find((s) => SECOND_FEAT.test(s) || (new RegExp(`${FEAT_NAME} feat\\b`).test(s) && (OFFERS.test(s.replace(/ and must (?:choose|pick)\b.*/, '')) || /\binstead\b/.test(s))));
    if (several) warnings.push(`Feat: more than one is named, none is stored: "${several}"`);
    else if (given) entry.data.feat = given;
    const offered = languageOffer(fields.languages ?? '');
    if (offered === null) warnings.push(`Languages: not read as a choice: "${fields.languages}"`);
    else if (offered) {
      entry.data.languages = offered.fixed;
      entry.data.languageChoices = offered.count;
      if (offered.list) warnings.push(`Languages: the list to choose from is not stored: "${fields.languages}"`);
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

/** The trait that starts at a line. */
function traitAt(lines: string[], i: number): { name: string; text: string } | null {
  const line = lines[i];
  // "**In short:** …" is the first paragraph of the trait above it, not a trait.
  if (IN_SHORT.test(line)) return null;
  const plain = () => (i === 0 || !lines[i - 1].trim() ? PLAIN_TRAIT.exec(line.trim()) : null);
  return traitLine(line) ?? (([, name, text]) => (name ? { name: name.trim(), text } : null))(plain() ?? []);
}

/** The traits in lines: each trait runs on to the next one; text before the first is returned apart. `asText`: lines that start none. */
function traitsIn(lines: string[], doc: DocWords, notes: string[], asText?: ReadonlySet<number>): { before: string[]; traits: Array<[string, string]> } {
  const before: string[] = [];
  const traits: Array<[string, string[]]> = [];
  for (const [i, line] of lines.entries()) {
    const m = asText?.has(i) ? null : traitAt(lines, i);
    if (m) traits.push([m.name, [m.text]]);
    else if (traits.length) traits[traits.length - 1][1].push(line);
    else before.push(line);
  }
  return { before, traits: traits.map(([n, t]) => [n, textOf(t, doc, notes)]) };
}

/** "+2 to one score and +1 to another, or +1 to three": all placed by the player. */
const FLEXIBLE_ABILITIES = /\bby 2\b[^.]*\bor\b[^.]*\bthree\b[^.]*\bby 1\b/i;
/** Nothing but ability names: "Dexterity", "Strength and Constitution". */
const ONLY_ABILITIES = new RegExp(`^(?:(?:${ABILITIES.join('|')})[, ]*(?:and )?)+$`, 'i');

/** Open5e's ability bonuses from an "Ability Score Increase" text; "Other" for each the player places. */
function abilityBonuses(text: string | undefined): Array<{ attributes: string[]; value: number }> {
  if (!text) return [];
  if (/ability scores each increase by 1/i.test(text)) return ABILITIES.map((a) => ({ attributes: [a], value: 1 }));
  const out: Array<{ attributes: string[]; value: number }> = [];
  for (const m of text.matchAll(/Your ([A-Za-z, ]+?)( scores?)? (?:each |both )?(increases?|decreases?|is reduced|is decreased) by (\d)/gi)) {
    // Without the word "score" only abilities may stand there: "Your Dexterity increases by 1".
    if (!m[2] && !ONLY_ABILITIES.test(m[1])) continue;
    const named = ABILITIES.filter((a) => new RegExp(`\\b${a}\\b`, 'i').test(m[1]));
    out.push(...named.map((a) => ({ attributes: [a], value: (/^increase/i.test(m[3]) ? 1 : -1) * Number(m[4]) })));
  }
  // Written short, as a table or a scan gives it: "+2 Dexterity, +1 Wisdom" or "Dexterity +2" (Mistwarden, 2026-12-18).
  if (!out.some((b) => b.value > 0)) {
    const name = ABILITIES.join('|');
    for (const m of text.matchAll(new RegExp(`\\+(\\d)\\s+(${name})\\b|\\b(${name})\\s+\\+(\\d)`, 'gi'))) {
      out.push({ attributes: [(m[2] ?? m[3]).toLowerCase()], value: Number(m[1] ?? m[4]) });
    }
  }
  const choice = /(\w+) (?:other |different )?ability scores? of your choice (?:each )?increases? by 1/i.exec(text);
  if (choice && COUNTS[choice[1].toLowerCase()]) out.push(...Array.from({ length: COUNTS[choice[1].toLowerCase()] }, () => ({ attributes: ['Other'], value: 1 })));
  return out;
}

/** "…: Testfolk Traits" and "Testfolk Traits" are about "Testfolk". */
const bare = (text: string) => text.replace(/^.*:\s*/, '').replace(/\s+Traits$/i, '');
/** What two headings are compared by: "Testfolk Characters" and "Testfolks" are "testfolk". */
const core = (text: string) => bare(text).replace(/\s+Characters$/i, '').replace(/s$/i, '').toLowerCase();
/** "one of the following skills of your choice: Arcana or Nature.": a choice from a list. */
const LISTED_SKILLS = /(?:proficiency|proficient) (?:in|with) (?:your choice of )?(one|two|three|four) (?:of the following skills|skills? (?:of your choice )?from the following list)(?: of your choice)?:\s*([^.]+)\./gi;
/** "You are proficient in the Stealth skill.", "You have proficiency in Athletics.": a sentence that names skills and nothing else. */
const NAMED_SKILLS = /(?:^|[.!?]\s+|\n[ \t]*)You (?:are proficient|are trained|have proficiency|gain proficiency) in (?:the )?([\w ,]+?)(?: skills?)?(?=\.)/g;
const PROFICIENT_WITH = /(?:^|[.!?]\s+|\n[ \t]*)You are proficient with (?:the )?(?!(?:it|them|your|this|that|these|those)\b)([^.]+)\./g;
/** A subrace's words that it replaces its species' increase; the lookbehind turns down "does not replace". */
const REPLACES_INCREASE = /\breplaces?(?<!(?:\bnot|n['’]t)\s+replaces?) (?:your |this |the (?:[\w-]+['’]s )?)?(?:Ability Score Increase|racial traits)/i;
/** …and more than the increase, which has no place. */
const REPLACES_MORE = /\breplaces? [^.]*?(?:Ability Score Increase and |racial traits)/i;

/** `above`: the words over a section folded into its species' entry, which stand for this subrace too. */
type Subrace = { name: string; intro: string; traits: Array<[string, string]>; above?: string; /** A variant's trades, none whole where empty: the builder never preselects a subrace that carries the field. */ replaces?: string[]; /** Its words offer a pick, so they give no numbers. */ byHand?: boolean };

const get = (list: Array<[string, string]>, ...names: string[]) => list.find(([n]) => names.includes(n.toLowerCase()))?.[1];
const increases = (list: Array<[string, string]>) => get(list, 'ability score increase') !== undefined;
/** Subraces and no numbers of its own: it adds to a species and is none itself. */
const onlySubraces = (s: Species) =>
  s.container && s.subspecies.length > 0 && !get(s.traits, 'size') && !get(s.traits, 'speed') && !increases(s.traits);
/** The skills a list names, or undefined where one of its items is something else. */
function skillItems(text: string, between: RegExp): string[] | undefined {
  const items = text.split(between).map((item) => skillsNamed(item).find((s) => s.toLowerCase() === item.trim().toLowerCase()));
  return items.every((item) => item !== undefined) ? (items as string[]) : undefined;
}

/** A document's own rule for every species after it: where its section of that title stands and says so. */
function generalRuleAt(lines: string[], title: string, says: RegExp): number {
  const at = lines.findIndex((line, i) => {
    const m = HEADING.exec(line.trim());
    if (!m || plainName(m[2]).toLowerCase() !== title) return false;
    const next = lines.findIndex((l, n) => n > i && (HEADING.exec(l.trim())?.[1].length ?? 99) <= m[1].length);
    return says.test(lines.slice(i + 1, next < 0 ? undefined : next).join(' '));
  });
  return at < 0 ? Infinity : at;
}

/**
 * A subrace that stands on its own: "Variant Half-Elf: Mark of the Test", "Halfling Subrace: …", or "Testkin Subrace
 * Traits" that "has the gnome traits". It needs an ability score increase of its own.
 */
function loneSubrace(lines: string[], h: Heading, ownEnd: (h: Heading) => number, doc: DocWords, notes: string[]): { of: string[]; sub: Subrace } | undefined {
  // "Example Subrace: …" shows how one is written.
  const named = /^(?:Variant (.+?)|(?!Example\b)(.+?) Subrace): +(.+)$/i.exec(h.text);
  const alone = /^(.+) Subrace Traits$/i.exec(h.text);
  if (!named && !alone) return undefined;
  const read = traitsIn(lines.slice(h.at + 1, ownEnd(h)), doc, notes);
  if (!increases(read.traits)) return undefined;
  const intro = textOf(read.before, doc, notes);
  const host = /\bhas the (\w+) traits\b/i.exec(intro)?.[1];
  const of = named ? (named[1] ?? named[2]).split(/ or /i) : host ? [host.charAt(0).toUpperCase() + host.slice(1)] : [];
  return of.length ? { of, sub: { name: named ? named[3] : alone![1], intro, traits: read.traits } } : undefined;
}

/** "Wisp Subraces". */
const SUBRACES_OF = /^(.+?)\s+Subraces$/i;
/** "Traits", "Racial Traits" below a species' heading: its traits, under no name. */
const NAMELESS_TRAITS = /^(?:(?:Racial|Species|Common|Subrace)\s+)?Traits$/i;
/** A box beside the text: a subrace's only with an ability score increase of its own. */
const SIDEBAR = /^Sidebar:\s*/i;
/** Headings whose text is no people's: rules for a kind of creature. */
const NO_ENTRY = /^Example:|^(?:Running|Choosing)\s|\sTemplate$/i;
/** The headings between two lines, from the first one's line on. */
function within(headings: Heading[], from: number, to: number): Heading[] {
  let [low, high] = [0, headings.length];
  while (low < high) {
    const mid = (low + high) >> 1;
    if (headings[mid].at < from) low = mid + 1;
    else high = mid;
  }
  const out: Heading[] = [];
  for (let i = low; i < headings.length && headings[i].at < to; i++) out.push(headings[i]);
  return out;
}
/** "You have the wisp traits plus the traits below." */
const INHERITS = /\b(?:have|has) (?:all (?:of )?)?the ([A-Za-z][\w'’-]*(?: [A-Za-z][\w'’-]*){0,2}) traits\b[^.]*\b(?:below|following|plus|in addition|as well as)\b/i;
const NO_SPECIES = /^(?:following|same|these|those|above|usual|other|subrace|racial|species|common)$/i;

/** "### Sidebar: Testkin Variants": trades for a species' traits. */
const VARIANTS_OF = /^(?:Sidebar:\s*)?(.+?)\s+Variants$/i;
/**
 * The whole traits a variant's words take the place of: one, or a list that ends in "and". "Replaces" needs "… trait";
 * "forgo" and "in place of" may end at the name. A part of one ("Testing's rebuke", "the Testing trait's spell", "X of
 * the Testing trait") is none.
 */
const TRAIT_NAME = String.raw`[A-Z][\w'’-]*(?: [A-Z][\w'’-]*){0,7}`;
const TRAIT_WORD = String.raw` traits?(?![\w'’])`;
const TRADED = `(?:the |your )?${TRAIT_NAME}(?:${TRAIT_WORD})?`;
const REPLACES_TRAITS = new RegExp(String.raw`\b(?:[Rr]eplaces (?=(?:both )?(?:the |your )?[A-Z][^.]{0,300}?${TRAIT_WORD})|[Ff]orgo |[Ii]n place of )(?:both )?(${TRADED}(?:, ${TRADED}){0,8}(?:,? and ${TRADED})?)(?=${TRAIT_WORD}|\s*(?:[.,;:)]|$)|\s+(?:and|to|for|instead|in favou?r)\b)`, 'g');
/** After a trade that was read: one more, which was not ("… and Testing's rebuke"). */
const TRADES_MORE = new RegExp(`^(?:${TRAIT_WORD})?(?=,| and),?( and)? (?:the |your )?[A-Z]`);
/** …or one in its place ("… or Testing"): which of them is given up is the player's. */
const TRADES_EITHER = new RegExp(`^(?:${TRAIT_WORD})?(?:, ${TRADED}){0,8},? or (?:the |your )?[A-Z]`);
function tradedTraits(text: string, name: string, notes: string[]): string[] {
  const read = [...text.matchAll(REPLACES_TRAITS)].map((m) => ({ m, after: text.slice(m.index + m[0].length) })).filter(({ after }) => !TRADES_EITHER.test(after));
  const all = [...new Set(read.flatMap(({ m }) => m[1].split(/,? and |, /)).map((t) => t.replace(/^(?:the |your )| traits?$/g, '')))];
  const stored = all.filter((t) => t.length <= CLASS_LIMITS.maxFeatureNameLength).slice(0, MAX_TRADED_TRAITS);
  // "In place of Testing, Testkin …": the comma ends the clause there, and lists nothing.
  const more = ({ m, after }: (typeof read)[number]) => { const next = TRADES_MORE.exec(after); return !!next && (!!next[1] || !m[0].startsWith('In ')); };
  if (stored.length < all.length || read.some(more)) notes.push(`${name}: gives up more than is stored (${stored.join(', ')}): the rest stays on the sheet`);
  return stored;
}
/** Words of a trade, whole or not. */
const TRADES = /\b(?:replaces|forgo|in place of)\b/i;
/** Said of a trade that takes no whole trait. */
const PARTIAL = 'no whole trait read as given up: both are on the sheet';
const BULLET = /^\s*[-*+]\s/;
const NUMBERED = /^\s*(?:\d{1,2}|[a-z])[.)]\s/;
const isItem = (line: string) => BULLET.test(line) || NUMBERED.test(line);
const isTableRow = (line: string) => line.trimStart().startsWith('|');
/** …and more of them in a variant; in a background's feature they stand beside its one feat. */
const VARIANT_OFFERS = /\b(?:whichever|prefer\w*|decides?|four of|\d{1,2} of (?:these|those|the following))\b/i;
/** "You may gain a feat instead", but not "Instead, you can …" after a trade, nor "half damage instead of full damage". */
function offersInstead(said: string): boolean {
  const [before, ...after] = said.split(/\binstead\b(?! of (?!(?:this|that|these|it)\b))/i);
  return after.length > 0 && !TRADES.test(said) && (/\bmay\b/i.test(said) || /\bcan\b/i.test(before));
}
/** Whether a variant leaves a pick to the player. A skill or ability score "of your choice" is stored as one. */
const isPick = (text: string) => text.replace(/\b(?:ability scores?|skills?) of your choice\b/gi, '').split(/[.\n]/)
  .some((said) => OFFERS.test(said) || VARIANT_OFFERS.test(said) || offersInstead(said));
/** Words on a score and what it is raised by. */
const ON_SCORES = new RegExp(`\\b(?:increas\\w+|by \\d|${ABILITIES.join('|')})\\b|\\+\\d`, 'i');
/** Whether the increase a variant gives is a pick: an "or" beside it ("in dim light or darkness") leaves it as read, unless it opens a clause ("; or you gain a feat"). */
const isIncreasePick = (text: string) => text.split(/[.;\n]|, and /).some((said) => isPick(ON_SCORES.test(said) ? said : said.replace(/(?<!^\W*)\bor\b(?! your?\b)/gi, '')));
/** "one of these", "2 of the following". */
const OF_THESE = String.raw`\b(?:one|two|three|four|any|either|\d{1,2}) of (?:these|the following)\b`;
/** Whether a trade's words lead to options below them: they end in a colon, or say "one of these" and list nothing themselves. */
const asksBelow = (words: string) => /:\**$/.test(words.trimEnd().slice(-4)) || new RegExp(OF_THESE, 'i').test(words.slice(words.lastIndexOf(':') + 1));
/** The words of a pick that say what is given up: no list item, and nothing after "choose one of these." where a trade stands before it. */
function overPick(text: string): string {
  const words = text.split('\n').filter((line) => !isItem(line)).join('\n');
  const asked = new RegExp(`${OF_THESE}[^.:\\n]{0,200}[.:]`, 'i').exec(words);
  const over = asked ? words.slice(0, asked.index + asked[0].length) : words;
  return TRADES.test(over) ? over : words;
}

/** The bold lines that are options of the trade above them ("Forgo X and take one of these:", "- **Swim.** …"): part of its text. */
function optionLines(lines: string[]): ReadonlySet<number> {
  const options = new Set<number>();
  const starts = lines.map((_, i) => traitAt(lines, i));
  /** How far in each line stands: a paragraph, then a list item by its indent. */
  const depths = lines.map((line) => (isItem(line) ? line.search(/\S/) : -1));
  const trades = lines.map((line) => TRADES.test(line));
  const lastTrade = trades.lastIndexOf(true);
  // "Either is in place of X." below the options is said of them as a lead is.
  const firstTrade = lines[trades.indexOf(true)] ?? '';
  let lead = /^(?:Either|Any|Each|Both)\b/.test(firstTrade) ? firstTrade : '';
  /** How far in the lead stands; the box's own words stand over all. */
  let over = -2;
  let gives: 'whole' | 'part' | 'nothing' | undefined;
  /** Whether the lines at the lead's own depth are its options, up to the next trade. */
  let beside = false;
  /** Of the list below the lead: whether each of its bold items makes a trade, and whether any does. */
  let [all, any] = [false, false];
  for (const [i, line] of lines.entries()) {
    const [start, depth] = [starts[i], depths[i]];
    if (!start && depth < 0) {
      if (!gives) lead += `\n${line}`;
      continue;
    }
    if (!gives) {
      gives = !TRADES.test(lead) ? 'nothing' : tradedTraits(overPick(lead), '', []).length ? 'whole' : 'part';
      beside = !!start && depth === Math.max(over, -1) && asksBelow(lead);
      if (depth > over && depth >= 0) {
        [all, any] = [true, false];
        for (let k = i; k < lines.length && !(starts[k] && depths[k] < depth); k++) {
          // An indent of one more is the same list, unevenly set; two more are an item's own.
          if (starts[k] && depths[k] <= depth + 1) [all, any] = [all && trades[k], any || trades[k]];
        }
      }
    }
    if (!start) continue;
    // Items that each make a trade are variants of their own.
    const isBelow = depth > over && (depth < 0 ? gives === 'whole' && i > lastTrade : (gives === 'whole' && !all) || (gives === 'part' && !any));
    const isBeside = beside && !trades[i] && (gives === 'whole' || (gives === 'part' && over > -2));
    if (isBelow || isBeside) options.add(i);
    else [lead, over, gives, beside] = [start.text, depth, undefined, false];
  }
  return options;
}

/**
 * A variants box, each trade a subrace: "**Winged.** … replaces the Testing trait." is "Winged Testkin", and a box
 * of prose that gives up one trait for a pick of others is "Variant Testkin". A pick is left to the player.
 * shortcut: a character takes one subrace, so a second variant a book allows beside it is added by hand; add a
 * multi-pick when a character needs it.
 */
function variantsOf(lines: string[], h: Heading, ownEnd: (h: Heading) => number, doc: DocWords): OwnSubrace | undefined {
  const of = VARIANTS_OF.exec(h.text)?.[1];
  if (!of) return undefined;
  /** Each paragraph in the parts it was put together from: one long string would be gone over again for each. */
  const paragraphsOf: string[][] = [];
  /** Inside text carried over a page, which ends at the box's next trade or list item. */
  let aside = false;
  const carried: string[][] = [];
  const ended = (words: string) => /[.!?:]\**$/.test(words);
  for (const part of lines.slice(h.at + 1, ownEnd(h)).join('\n').split(/\n\s*\n/)) {
    const joined: string[][] = [];
    for (const raw of part.split('\n')) {
      if (!raw.trim()) continue;
      const line = raw.replace(/^(\s*)•\s*/, '$1- ');
      const before = joined[joined.length - 1];
      // A wrapped sentence may go on with "1. This trait …".
      const isOwn = !before || BULLET.test(line) || isTableRow(line) || isTableRow(before[0]) || (NUMBERED.test(line) && (isItem(before[0]) || /[.:;!?]\**$/.test(before[before.length - 1])));
      if (isOwn) joined.push([isItem(line) ? line.trimEnd() : line.trim()]);
      else before.push(line.trim());
    }
    if (!joined.length) continue;
    const p = joined.map((words) => words.join(' ')).join('\n');
    const last = paragraphsOf[paragraphsOf.length - 1];
    const end = last?.[last.length - 1];
    const isOver = !!end && ended(end);
    // In lower case after a finished sentence: the text around the box, carried over a page.
    const lead = p.startsWith('**') || BULLET.test(p) || (NUMBERED.test(p) && (isOver || isItem(last?.[0] ?? '')));
    const wasAside = aside;
    aside = !lead && (aside || (isOver && /^[a-z]/.test(p)));
    if (aside) {
      if (wasAside) carried[carried.length - 1].push(p);
      else carried.push([p]);
    } else if (end && !isOver && !lead && !isTableRow(p) && !isTableRow(end.slice(end.lastIndexOf('\n') + 1))) last.push(p);
    else paragraphsOf.push([p]);
  }
  const notes = carried.map((words) => `Beside the ${of} variants, not stored: "${cutText(words.join(' '), 200)}"`);
  const text = paragraphsOf.flatMap((words) => [...words.join(' ').split('\n'), '']);
  const options = optionLines(text);
  const [option] = options;
  const read = traitsIn(text, doc, notes, options);
  const subs: Subrace[] = [];
  const opening = read.before.join(' ').trim();
  // Prose alone, or prose with options of its own over the box's other trades.
  if (!read.traits.length || option < text.findIndex((_, i) => !options.has(i) && traitAt(text, i))) {
    const said = textOf(read.before, doc, notes);
    const replaces = tradedTraits(overPick(said), `Variant ${of}`, notes);
    // Without a whole trade, only a species' box: "Resting Variants" may say "in place of" too.
    const isVariant = replaces.length || (TRADES.test(said) && SRD_SPECIES.has(core(of)));
    if (isVariant) subs.push({ name: `Variant ${of}`, intro: '', traits: [[`${of} Variant`, said]], replaces, byHand: true });
    if (isVariant && !replaces.length) notes.push(`Variant ${of}: ${PARTIAL}`);
  }
  if (opening && !subs.length) notes.push(`Above the ${of} variants, not stored: "${cutText(opening, 200)}"`);
  for (const [name, text] of read.traits) {
    const byHand = isPick(text);
    const sub = { name: `${name} ${of}`, intro: '', byHand };
    const replaces = tradedTraits(byHand ? overPick(text) : text, sub.name, notes);
    if (REPLACES_INCREASE.test(text) && abilityBonuses(text).length) subs.push({ ...sub, byHand: isIncreasePick(text), intro: text, traits: [['Ability Score Increase', text]], replaces: [] });
    else if (replaces.length) subs.push({ ...sub, traits: [[name, text]], replaces });
    else if (TRADES.test(text)) {
      // None whole, but still a trade.
      subs.push({ ...sub, traits: [[name, text]], replaces });
      notes.push(`${sub.name}: ${PARTIAL}`);
    } else notes.push(`"${name}" of the ${of} variants replaces no trait: not stored`);
  }
  // A name over the limit would have the whole species refused.
  for (const s of subs) {
    if (s.name.length > MAX_SHORT_NAME) {
      const full = s.name;
      s.name = cutText(full, MAX_SHORT_NAME).trim();
      notes.push(`"${cutText(full, 200)}" is over the limit of ${MAX_SHORT_NAME} characters for a name: stored as "${s.name}"`);
    }
    s.traits = s.traits.map(([n, t]) => [cutText(n, CLASS_LIMITS.maxFeatureNameLength).trim(), t]);
  }
  return subs.length ? { of: [of], subs, notes, from: h.at, stop: ownEnd(h) } : undefined;
}

/** A subrace with a section of its own that takes its species' size, speed and traits. */
interface OwnSubrace { of: string[]; subs: Subrace[]; notes: string[]; from: number; stop: number; /** The "… Subraces" heading above it. */ under?: Heading; /** A variants box of another species than the one it stands below. */ astray?: boolean }

/**
 * Subraces with sections of their own (Mistwarden, 2026-12-25): "### Mistfolk Traits", or "### Mistfolk" over a list of
 * traits, under "## Wisp Subraces"; or anywhere, where the words say "have the wisp traits plus the traits below". By
 * their first heading, the "### Mistfolk" above its traits included.
 */
function ownSubraces(lines: string[], headings: Heading[], end: (h: Heading) => number, ownEnd: (h: Heading) => number, doc: DocWords): Map<Heading, OwnSubrace> {
  const found = new Map<Heading, OwnSubrace>();
  const byItself = new Map<Heading, boolean>();
  const isTitled = (h: Heading) => /\sTraits$/i.test(h.text);
  const titledFor = new Set(headings.filter(isTitled).map((h) => core(h.text)));
  /** The headings the one at hand stands under, the nearest last. */
  const over: Heading[] = [];
  for (const [i, h] of headings.entries()) {
    while (over.length && over[over.length - 1].level >= h.level) over.pop();
    const under = [...over].reverse().find((o) => SUBRACES_OF.test(o.text));
    over.push(h);
    const variants = variantsOf(lines, h, ownEnd, doc);
    if (variants) {
      const [of] = variants.of;
      variants.astray = (SRD_SPECIES.has(core(of)) || titledFor.has(core(of))) && !over.some((o) => core(o.text) === core(of) || isPlural(o.text, of));
      found.set(h, variants);
      continue;
    }
    if (NAMELESS_TRAITS.test(h.text) || SUBRACES_OF.test(h.text) || NO_ENTRY.test(h.text)) continue;
    const titled = isTitled(h);
    // A section with "Subrace Traits" is read by its species' own path, its subraces below that heading.
    if (under && !byItself.has(under)) byItself.set(under, within(headings, under.at, end(under)).some((o) => /^Subrace Traits$/i.test(o.text)));
    if (under && byItself.get(under)) continue;
    // The nearest heading of its name above it, with no other species' traits between them.
    let lead: Heading | undefined;
    for (let k = i - 1; titled && !lead && k >= 0 && headings[k].at > (under?.at ?? -1) && !isTitled(headings[k]); k--) {
      if (headings[k].level <= h.level && core(headings[k].text) === core(h.text)) lead = headings[k];
    }
    const notes: string[] = [];
    const stop = titled ? end(h) : ownEnd(h);
    const text = (from: number, to: number) => lines.slice(from, to).map((l) => HEADING.exec(l.trim())?.[2] ?? l);
    // Only a section that may be a subrace's is read: under such a heading, or one that speaks of traits.
    if (!under && !lines.slice((lead ?? h).at + 1, stop).some((l) => /\btraits\b/i.test(l))) continue;
    const read = traitsIn(text(h.at + 1, stop), doc, notes);
    if (!read.traits.length || (SIDEBAR.test(h.text) && !increases(read.traits))) continue;
    const above = lead ? [...text(lead.at + 1, h.at), ''] : [];
    const intro = textOf([...above, ...read.before], doc, notes);
    const said = INHERITS.exec(intro.replace(/[*_]/g, '').replace(/\s+/g, ' '))?.[1];
    const host = said && !NO_SPECIES.test(said) ? said.replace(/(^|[ -])([a-z])/g, (_m, b: string, c: string) => b + c.toUpperCase()) : under && SUBRACES_OF.exec(under.text)![1];
    if (!host || core(host) === core(h.text)) continue;
    const first = lead ?? h;
    found.set(first, { of: [host], subs: [{ name: titled ? bare(h.text) : h.text.replace(SIDEBAR, ''), intro, traits: read.traits }], notes, from: first.at, stop, under });
  }
  return found;
}

/** Whether `many` is the plural of `one`: "Glimmers", "Wolves", "Bogeymen". */
function isPlural(many: string, one: string): boolean {
  const [m, o] = [many.toLowerCase(), one.toLowerCase()];
  return [`${o}s`, `${o}es`, o.replace(/y$/, 'ies'), o.replace(/fe?$/, 'ves'), o.replace(/man$/, 'men')].some((p) => p !== o && p === m);
}
const PAIR = /\s*(?:,|&|\/|\band\b)\s*/i;
/** The name a traits heading gives a species whose own heading is a plural or names several ("Moths and Half-Moths"); undefined for any other. */
function singularName(heading: string, traits: string): string | undefined {
  const one = bare(traits);
  if (isPlural(heading, one)) return one;
  const parts = heading.split(PAIR).filter(Boolean);
  return parts.length > 1 && parts.some((p) => p.toLowerCase() === one.toLowerCase() || isPlural(p, one)) ? one : undefined;
}

const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const FEET = new RegExp(`\\b(\\d+|${NUMBER_WORDS.join('|')})(?:\\s*(?:feet|foot|ft\\.?))?(?:\\s*(?:to|and|or|[-–—])\\s*(\\d+|${NUMBER_WORDS.join('|')}))?[\\s-]*(?:feet|foot|ft)\\b`, 'gi');
/** A size from a height in feet, where the words name none: Small from 2 to 4 feet, Medium from 4 to 8, by the middle of the two numbers. */
function sizeFromHeight(text: string): { size: string; said: string } | undefined {
  /** The words of the clause before a number, and those right after it: "you stand 3 feet tall". */
  const heights = [...text.matchAll(FEET)].slice(0, 20).map((m) => ({ m, before: text.slice(0, m.index).split(/[.,;:]|\b(?:and|but|while|with) (?=(?:you|your|a|an|the|its?)\b)/i).pop()!, after: text.slice(m.index + m[0].length) }))
    .filter(({ before, after }) => !/\b(?:wing\w*|tails?|long|length|wide|width|speed|arms?|jump|leap)\b/i.test(before) && !/^\s*(?:long|wide|across|in length)\b/i.test(after));
  const m = (heights.find(({ after }) => /^\s*(?:tall|high|in height)\b/i.test(after)) ?? heights.find(({ before }) => /\b(?:stands?|standing|height|tall(?:er)?|grow|reach|average)\b/i.test(before)))?.m;
  if (!m) return undefined;
  const feet = [m[1], m[2] ?? m[1]].map((n) => (/\d/.test(n) ? Number(n) : NUMBER_WORDS.indexOf(n.toLowerCase())));
  const middle = (feet[0] + feet[1]) / 2;
  const size = middle >= 4 && middle <= 8 ? 'Medium' : middle >= 2 && middle < 4 ? 'Small' : undefined;
  return size && { size, said: m[0] };
}

const readSpecies: Reader = (lines, headings, end, ownEnd, doc, _range, words) => {
  const rule = generalRuleAt(lines, 'ability score increases', FLEXIBLE_ABILITIES);
  const tongues = generalRuleAt(lines, 'languages', /\bCommon and one other language\b/i);
  const own = ownSubraces(lines, headings, end, ownEnd, doc);
  const lone = new Map<Heading, OwnSubrace>(own);
  for (const h of headings) {
    const notes: string[] = [];
    const found = loneSubrace(lines, h, ownEnd, doc, notes);
    if (!found) continue;
    own.delete(h);
    lone.set(h, { of: found.of, subs: [found.sub], notes, from: h.at, stop: ownEnd(h) });
  }
  // Looked up once: a file may hold thousands of headings.
  const inOwn = new Set<Heading>();
  for (const s of own.values()) for (const h of within(headings, s.from, s.stop)) inOwn.add(h);
  const isLone = (h: Heading) => lone.has(h) || inOwn.has(h);
  // "Dwarf Traits" below "Dwarf", or after it at its level ("### Goblin", lore, "### Goblin Traits"), before
  // the section above it ends; the traits heading names the species ("Common Traits" below "Choosing a People" does not).
  const titled = headings.filter((o) => /\sTraits$/i.test(o.text) && !isLone(o)).map((o) => ({ o, name: o.text.replace(/\s+Traits$/i, '').toLowerCase() }));
  /** Where the section above each heading ends. */
  const parentEnds = new Map<Heading, number>();
  const shallower: Heading[] = [];
  for (const h of [...headings].reverse()) {
    while (shallower.length && shallower[shallower.length - 1].level >= h.level) shallower.pop();
    parentEnds.set(h, shallower[shallower.length - 1]?.at ?? lines.length);
    shallower.push(h);
  }
  const allTraitsOf = (h: Heading, most = Infinity): Heading[] => {
    const name = h.text.toLowerCase();
    const parentEnd = parentEnds.get(h)!;
    let [low, high] = [0, titled.length];
    while (low < high) {
      const mid = (low + high) >> 1;
      if (titled[mid].o.at <= h.at) low = mid + 1;
      else high = mid;
    }
    const out: Heading[] = [];
    for (let i = low; i < titled.length && titled[i].o.at < parentEnd && out.length < most; i++) {
      const { o, name: a } = titled[i];
      if (o.level >= h.level && o.level <= h.level + 1 && (a.includes(name) || name.includes(a) || singularName(h.text, o.text) !== undefined)) out.push(o);
    }
    return out;
  };
  const traitsOf = (h: Heading): Heading | undefined => allTraitsOf(h, 1)[0];
  const found: Array<{ h: Heading; t?: Heading; stop: number; parts: Species }> = [];
  /** The end of the last species found. */
  let read = -1;
  /** The headings inside a species found, and those that lead one. */
  const taken = new Set<Heading>();
  const take = (h: Heading, stop: number) => { for (const o of within(headings, h.at, stop)) taken.add(o); };
  for (const first of headings) {
    if (isLone(first) || first.at < read) continue;
    const t = traitsOf(first);
    if (!t) continue;
    // Several headings can lead to one traits heading ("Deep Testkin", "Testkin"): the one with its name wins, else the first.
    const h = within(headings, first.at, t.at).find((o) => !isLone(o) && core(o.text) === core(t.text) && traitsOf(o) === t) ?? first;
    // A heading that names several species ("Moths and Half-Moths") has the traits of each below it.
    const several = h.text.split(PAIR).length > 1 ? allTraitsOf(h).filter((o, n, all) => singularName(h.text, o.text) && all.findIndex((x) => core(x.text) === core(o.text)) === n) : [];
    const all = several.length > 1 ? several : [t];
    const stop = Math.max(end(h), ...all.map(end));
    for (const one of all) found.push({ h, t: one, stop, parts: speciesParts(lines, h, one, stop, headings, end, ownEnd, doc, all, own) });
    read = stop;
    take(h, stop);
  }
  // A species whose traits stand as a list under its own heading, or under one that says only "Traits".
  const reasons = new Map<Heading, string>();
  const over: Heading[] = [];
  for (const t of headings) {
    while (over.length && over[over.length - 1].level >= t.level) over.pop();
    const above = over[over.length - 1];
    over.push(t);
    if (isLone(t) || SUBRACES_OF.test(t.text) || taken.has(t) || SIDEBAR.test(t.text) || NO_ENTRY.test(t.text)) continue;
    const nameless = NAMELESS_TRAITS.test(t.text);
    const h = nameless ? above : t;
    if (!h || (nameless && (/^Subrace/i.test(t.text) || taken.has(h) || SIDEBAR.test(h.text) || NO_ENTRY.test(h.text))) || NO_ONE.test(h.text)) continue;
    const text = lines.slice(t.at + 1, ownEnd(t));
    if (!text.some((l) => /\b(?:size|speed|increase)\b/i.test(l)) || text.some((l) => /\b(?:Armor Class|Hit Points|Skill Proficienc(?:y|ies))[.:*]/i.test(l))) continue;
    const missing = missingOf(traitsIn(text, doc, []).traits);
    if (!missing) continue;
    if (missing.length) {
      reasons.set(t, `A list of traits without ${missing.join(' and ')}: not read as a ${words.one}`);
      continue;
    }
    const stop = Math.max(end(h), end(t));
    found.push({ h, t, stop, parts: speciesParts(lines, h, t, stop, headings, end, ownEnd, doc, [t], own) });
    take(h, stop);
  }
  // A lone subrace joins the species of its name in this file, else one entry holds all of that species' subraces.
  /** The "… Subraces" headings whose subraces joined a species. */
  const joined = new Set<Heading>();
  /** The headings below a traits heading. */
  const inTraits = new Set(found.flatMap((e) => (e.t ? within(headings, e.t.at + 1, end(e.t)) : [])));
  const byName = new Map<string, (typeof found)[number]>();
  const byCore = new Map<string, (typeof found)[number]>();
  const know = (e: (typeof found)[number]) => {
    const [name, short] = [e.parts.name.toLowerCase(), core(e.parts.name)];
    if (!byName.has(name)) byName.set(name, e);
    if (!byCore.has(short)) byCore.set(short, e);
  };
  found.forEach(know);
  /** Subraces whose species has nothing to give them. */
  const orphans: Array<{ h: Heading; stop: number; row: OptionBlockRow }> = [];
  for (const [h, { of, subs, notes, stop, under, astray }] of lone) {
    // One below a traits heading is read there.
    if (inTraits.has(h) && !astray) continue;
    for (const name of of) {
      let entry = byName.get(name.toLowerCase()) ?? (own.has(h) ? byCore.get(core(name)) : undefined);
      // The builder joins the row of an SRD species to the SRD's own; any other would be a species of nothing.
      if (own.has(h) && !(entry && (hasNumbers(entry.parts) || entry.parts.container)) && !SRD_SPECIES.has(core(name))) {
        orphans.push({ h, stop, row: { status: 'error', line: h.at + 1, name: subs[0].name, errors: [noSpecies(name, words)], warnings: [noSpecies(name, words)] } });
        continue;
      }
      if (!entry) {
        entry = { h: under ?? h, stop: under ? ownEnd(under) : stop, parts: { name, description: [], pre: 0, traits: [], intro: '', subspecies: [], container: true, warnings: [] } };
        found.push(entry);
        know(entry);
      }
      // The words over the subraces, once, unless they stand in the species' own section.
      if (under && !joined.has(under)) {
        joined.add(under);
        if (!(entry.t && under.at > entry.h.at && under.at < entry.stop)) entry.parts.description.push('', ...lines.slice(under.at + 1, ownEnd(under)));
      }
      entry.parts.subspecies.push(...subs);
      entry.parts.warnings.push(...notes);
    }
  }
  // A species and its "… Subraces" section are one entry: the import drops a second of the same name.
  const folded: typeof found = [];
  for (const e of [...found]) {
    if (!onlySubraces(e.parts)) continue;
    const named = found.filter((o) => o !== e && o.parts.name.toLowerCase() === e.parts.name.toLowerCase());
    const host = (named.find((o) => !onlySubraces(o.parts)) ?? named[0])?.parts;
    if (!host) continue;
    host.description.push('', ...e.parts.description);
    for (const [name, text] of e.parts.traits) {
      if (host.traits.some(([n]) => n === name)) host.warnings.push(`"${name}" of the ${words.subOne} section is not stored`);
      else host.traits.push([name, text]);
    }
    host.subspecies.push(...e.parts.subspecies.map((s) => ({ ...s, above: e.parts.intro })));
    host.warnings.push(...e.parts.warnings);
    folded.push(...found.splice(found.indexOf(e), 1));
  }
  const entries: Array<{ h: Heading; stop: number; row: OptionBlockRow | null }> = [
    ...found.map((e) => ({ h: e.h, stop: e.stop, row: speciesRow(e.parts, e.h.at, e.h.at > rule, e.h.at > tongues, doc, words) })),
    ...folded.map((e) => ({ h: e.h, stop: e.stop, row: null })),
    ...orphans,
  ];
  const listed = new Set(entries.map((e) => e.h));
  // A heading that names two species ("… Or …") has one row each; one that joined another has none.
  for (const [h, { stop }] of lone) if (!listed.has(h)) entries.push({ h, stop, row: null });
  for (const h of joined) if (!listed.has(h)) entries.push({ h, stop: ownEnd(h), row: null });
  return withSkipped(headings, entries, skippedNotSpecies(words), reasons);
};

/** The sizes a text names, each once, in its order. */
const sizesIn = (text: string): string[] => [...new Set((text.match(/\b(?:Tiny|Small|Medium|Large|Huge|Gargantuan)\b/gi) ?? []).map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase()))];
const SIZE_SAID = /\bsize is (tiny|small|medium|large)\b/i;
/** Several sizes to choose from: "You are Small or Medium (your choice)." */
const isSizeChoice = (text: string): boolean => sizesIn(text).length > 1 && !SIZE_SAID.test(text) && /\bchoice\b|\bchoos\w*|\bchosen\b/i.test(text);
/** "30" alone, a speed whose unit is left out. */
const BARE_NUMBER = /^\s*(\d+)\s*(?:\.\s*)?$/;

/**
 * What a list of traits lacks to be a species': a size (one word, a choice of several, or a height that gives it) and a
 * speed in feet. Rules on what a size or a speed is name neither. A size that cannot be read is no lack where the list
 * has an ability score increase and a speed. Undefined where the list has nothing of a species.
 */
function missingOf(traits: Array<[string, string]>): string[] | undefined {
  if (!['size', 'speed', 'ability score increase'].some((n) => get(traits, n) !== undefined)) return undefined;
  const [size, speed] = [get(traits, 'size') ?? '', get(traits, 'speed') ?? ''];
  const sizes = sizesIn(size).length;
  const hasSize = sizes === 1 || SIZE_SAID.test(size) || isSizeChoice(size) || (sizes === 0 && !!sizeFromHeight(size));
  const hasSpeed = /\d+\s*-?(?:feet|foot|ft)\b/i.test(speed) || BARE_NUMBER.test(speed);
  const isComplete = hasSpeed && size !== '' && sizes === 0 && abilityBonuses(get(traits, 'ability score increase')).length > 0;
  return [...(hasSize || isComplete ? [] : ['a size']), ...(hasSpeed ? [] : ['a speed in feet'])];
}
/** The SRD's species, by core. */
const SRD_SPECIES: ReadonlySet<string> = new Set(SPECIES_ICONS);
/** Whether a species has anything of its own to give a subrace. */
const hasNumbers = (s: Species): boolean => s.traits.length > 0;

interface Species {
  name: string;
  description: string[];
  /** How many of the description's lines stand before the traits. */
  pre: number;
  intro: string;
  traits: Array<[string, string]>;
  subspecies: Subrace[];
  /** Holds subraces and no numbers of its own. */
  container: boolean;
  warnings: string[];
}

function speciesParts(lines: string[], h: Heading, t: Heading, stop: number, headings: Heading[], end: (h: Heading) => number, ownEnd: (h: Heading) => number, doc: DocWords, all: Heading[], apart: Map<Heading, OwnSubrace>): Species {
  const warnings: string[] = [];
  // Every line of its section but the traits, of each species where the heading names several, and the subraces read apart.
  const elsewhere = new Set<number>();
  for (const [from, to] of [...all.map((o) => [o.at, end(o)]), ...within(headings, h.at, stop).flatMap((o) => { const s = apart.get(o); return s ? [[s.from, s.stop]] : []; })]) {
    for (let at = from; at < to; at++) elsewhere.add(at);
  }
  const numbered = lines.slice(h.at + 1, stop).map((line, i) => ({ line, at: h.at + 1 + i })).filter((l) => !elsewhere.has(l.at));
  const description = numbered.map((l) => l.line);
  const own = traitsIn(lines.slice(t.at + 1, ownEnd(t)), doc, warnings);
  description.push(...own.before);
  const traits = [...own.traits];
  const subspecies: Subrace[] = [];
  /** The trades of a variants box below the traits: no subraces that make the species a container. */
  const variants: Subrace[] = [];
  for (const sub of within(headings, t.at + 1, end(t))) {
    const box = VARIANTS_OF.test(sub.text) && apart.get(sub);
    if (box && box.astray) continue;
    if (box) {
      variants.push(...box.subs);
      warnings.push(...box.notes);
      continue;
    }
    // "### Wisp Names" below a list of traits under the species' own heading is on the species, not on its last trait.
    const isLore = h === t && !lines.slice(sub.at + 1, ownEnd(sub)).some((l) => l.trim().startsWith('|'));
    const read = traitsIn(lines.slice(sub.at + 1, ownEnd(sub)), doc, warnings);
    // A table below the traits (a lineage or ancestry table) is the trait before it's; traits after it are the species'.
    const table = read.before.some((l) => l.trim().startsWith('|'));
    if ((SIDEBAR.test(sub.text) || VARIANTS_OF.test(sub.text)) && read.traits.length && !increases(read.traits)) {
      description.push('', sub.text, '', ...lines.slice(sub.at + 1, ownEnd(sub)));
      continue;
    }
    if (read.traits.length && !table) {
      subspecies.push({ name: sub.text.replace(/\s+Traits$/i, '').replace(SIDEBAR, ''), intro: textOf(read.before, doc, warnings), traits: read.traits });
      continue;
    }
    if (traits.length && !isLore) traits[traits.length - 1][1] += `\n\n${sub.text}\n\n${textOf(read.before, doc, warnings)}`;
    else description.push(sub.text, ...read.before);
    traits.push(...read.traits);
  }
  for (const box of within(headings, h.at, stop)) {
    if (VARIANTS_OF.test(box.text) && !apart.has(box)) warnings.push(`"${box.text}": no variant read, add them by hand: "${cutText(lines.slice(box.at + 1, end(box)).filter((l) => l.trim()).join(' '), 200)}"`);
  }
  let name = /\sTraits$/i.test(h.text) ? bare(h.text) : h.text;
  if (subspecies.length) name = name.replace(/\s+Subraces$/i, '');
  // "Testfolk Characters" above "Testfolk Traits" is "Testfolk", where it has its own numbers or subraces.
  const plain = name.replace(/\s+Characters$/i, '');
  if (plain.toLowerCase() === bare(t.text).toLowerCase() && (subspecies.length || get(traits, 'size') || get(traits, 'speed'))) name = plain;
  // "Glimmers" and "Moths and Half-Moths" are named by the traits heading.
  if (h !== t) name = singularName(name, t.text) ?? name;
  return {
    name,
    description,
    pre: numbered.filter((l) => l.at < t.at).length,
    intro: own.before.join(' '),
    traits,
    subspecies: [...subspecies, ...variants],
    container: /\sSubraces$/i.test(h.text) || subspecies.some((s) => increases(s.traits)),
    warnings,
  };
}

/** The SRD species' traits that give a proficiency, for a file that holds only their variants. */
const SRD_PROFICIENT: ReadonlySet<string> = new Set(['keen senses', 'menacing', 'dwarven combat training', 'tool proficiency']);
const OWN_TO_SPECIES = ['size', 'speed', 'age', 'alignment', 'creature type'];

/**
 * A species' description: its lore, then what its traits say of age, alignment and size. One over the limit is cut, never
 * the species refused for it: the paragraphs right above the traits stay, back to the limit, then those after them.
 */
function speciesDescription(species: Species, doc: DocWords): string {
  const facts = ['age', 'alignment', 'size'].flatMap((n) => get(species.traits, n) || []);
  const whole = [textOf(species.description, doc, species.warnings), ...facts].filter(Boolean).join('\n\n');
  const most = CLASS_LIMITS.maxDescriptionLength;
  if (whole.length <= most) return whole;
  let room = most - facts.reduce((sum, f) => sum + f.length + 2, 0);
  const paragraphs = (lines: string[]) => textOf(lines, doc).split(/\n\s*\n/).filter(Boolean);
  const take = (from: string[]): string[] => {
    const taken: string[] = [];
    for (const p of from) {
      // The first paragraph is cut where it alone is too long; a later one is left out whole.
      const fits = p.length <= room ? p : room > 0 && !kept.length && !taken.length ? cutText(p, room) : null;
      if (fits === null) break;
      taken.push(fits);
      room -= fits.length + 2;
      if (fits !== p) break;
    }
    return taken;
  };
  let kept: string[] = [];
  kept = take(paragraphs(species.description.slice(0, species.pre)).reverse()).reverse();
  kept = [...kept, ...take(paragraphs(species.description.slice(species.pre)))];
  species.warnings.push(`Description: ${whole.length.toLocaleString('en-US')} characters, over the limit of ${most.toLocaleString('en-US')}: only the text next to the traits is kept, from "${cutText(kept[0] ?? '', 40)}"`);
  return cutText([...kept, ...facts].join('\n\n'), most);
}

/** Subspecies with each variant under a name of its own, by which the builder finds it. */
function namedApart(subs: Subrace[], warnings: string[]): Subrace[] {
  const taken = new Set(subs.filter((s) => !s.replaces).map((s) => s.name.toLowerCase()));
  return subs.map((s) => {
    if (!s.replaces) return s;
    let { name } = s;
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${cutText(s.name, MAX_SHORT_NAME - ` ${n}`.length).trim()} ${n}`;
    taken.add(name.toLowerCase());
    if (name !== s.name) warnings.push(`"${s.name}" is the name of more than one subspecies: one is stored as "${name}"`);
    return { ...s, name };
  });
}

function speciesRow(species: Species, at: number, ruled: boolean, spoken: boolean, doc: DocWords, words: OriginWords): OptionBlockRow {
  const { name, traits, warnings } = species;
  const subspecies = namedApart(species.subspecies.slice(0, MAX_SUBSPECIES), warnings);
  if (species.subspecies.length > MAX_SUBSPECIES) warnings.push(`${species.subspecies.length} ${words.subMany}, over the limit of ${MAX_SUBSPECIES}: not stored: ${species.subspecies.slice(MAX_SUBSPECIES).map((s) => s.name).join(', ')}`);
  if (!traits.length && !subspecies.length) return { status: 'error', line: at + 1, name, errors: [noTraits(words)], warnings: [noTraits(words)] };
  const kept = (list: Array<[string, string]>) => list.filter(([n]) => !NUMBER_TRAITS.includes(n.toLowerCase()));
  // The texts are stored by name: a variant's trait named as another's, or as the one it trades, goes under the variant's.
  const keys = new Set([...kept(traits), ...subspecies.flatMap((s) => (s.replaces ? [] : kept(s.traits)))].map(([n]) => n.toLowerCase()));
  const renamed = new Set<Subrace>();
  for (const s of subspecies) {
    for (const [n, text] of s.replaces ? kept(s.traits) : []) {
      if (keys.has(n.toLowerCase()) || text.slice(text.search(TRADES)).includes(n)) renamed.add(s);
      keys.add(n.toLowerCase());
    }
  }
  const keyOf = (s: Subrace, n: string) => (renamed.has(s) ? cutText(`${s.name}: ${n}`, CLASS_LIMITS.maxFeatureNameLength).trim() : n);
  const flexible = (list: Array<[string, string]>) => FLEXIBLE_ABILITIES.test(get(list, 'ability score increase') ?? '') || undefined;
  const numbers = (list: Array<[string, string]>) => {
    const listed: Array<{ count: number; from: string[] }> = [];
    // The listed choice is taken out first, so the shared reading takes it neither as a free choice nor as a proficiency.
    const rest = kept(list).map(([n, text]) => [n, text.replace(LISTED_SKILLS, (_, count: string, from: string) => {
      listed.push({ count: COUNTS[count.toLowerCase()], from: skillItems(from, /,\s*(?:(?:and|or)\s+)?|\s+(?:and|or)\s+/) ? skillsNamed(from) : [] });
      return '';
    })] as [string, string]);
    const languageText = get(list, 'languages', 'language') ?? '';
    const read = speciesNumbers(abilityBonuses(get(list, 'ability score increase')), rest, languageText);
    const all = rest.map(([, text]) => text).join('\n');
    // Two skills in one sentence ("proficiency in the Perception and Stealth skills"), and one of the player's choice (Mistwarden, 2026-12-18).
    const more = [...all.matchAll(/proficiency in the ([\w ,]+?) skills\b/gi)].flatMap((m) => skillsNamed(m[1]));
    // Not split at "or": "Athletics or Acrobatics" grants neither.
    const named = [...all.matchAll(NAMED_SKILLS)].flatMap((m) => skillItems(m[1], /,\s*(?:and\s+)?|\s+and\s+/) ?? []);
    const proficient = [...all.matchAll(PROFICIENT_WITH)].map((m) => m[1].charAt(0).toUpperCase() + m[1].slice(1));
    const choice = /proficiency in (one|two|three|four) (?:other )?skills? of your choice/i.exec(all);
    const free = read.skillChoices ?? (choice ? COUNTS[choice[1].toLowerCase()] : undefined);
    const from = listed.length === 1 && !free && listed[0].from.length ? listed[0].from : undefined;
    if (listed.length && !from) warnings.push('Skill choices: the list to choose from is not stored');
    const offered = languageOffer(languageText.replace(/^\*\*_?[^*]+\*\*\s*/, ''));
    if (offered === null) warnings.push(`Languages: not read as a choice: "${languageText}"`);
    if (offered?.list) warnings.push(`Languages: the list to choose from is not stored: "${languageText}"`);
    // "**Extra Language.** You can speak, read, and write Undercommon.": named outright, so the character has it.
    // The first sentence names them; the rest is about them.
    const extra = (get(list, 'extra language') ?? '').replace(/\.[^]*$/, '');
    const granted = /\b(?:choice|choose|or)\b/i.test(extra) ? [] : languagesIn(extra);
    return {
      ...read,
      ...(offered ? { languageChoices: offered.count } : {}),
      languages: [...new Set([...(offered ? offered.fixed : read.languages), ...granted])],
      skills: [...new Set([...read.skills, ...more, ...named])],
      skillChoices: listed.length ? listed.reduce((sum, l) => sum + l.count, free ?? 0) : free,
      ...(from ? { skillsFrom: from } : {}),
      proficiencies: [...new Set([...read.proficiencies, ...proficient])],
      flexibleAbilities: flexible(list),
    };
  };
  const feet = (text: string | undefined) => Number(/(\d+)\s*(?:feet|ft)/i.exec(text ?? '')?.[1]) || undefined;
  if (increases(traits) && abilityBonuses(get(traits, 'ability score increase')).length === 0 && !flexible(traits)) {
    warnings.push('Ability Score Increase not read: the bonuses are left for the sheet');
  }
  const sizeText = get(traits, 'size');
  const printed = SIZE_SAID.exec(sizeText ?? '')?.[1] ?? /\b(Tiny|Small|Medium|Large)\b/.exec(sizeText ?? '')?.[1];
  if (sizeText && isSizeChoice(sizeText)) warnings.push(`Size: a choice, stored as ${printed}: "${sizeText}"`);
  const height = printed || !sizeText ? undefined : sizeFromHeight(sizeText);
  const size = printed ? printed[0].toUpperCase() + printed.slice(1).toLowerCase() : height?.size;
  if (height) warnings.push(`Size: none named, worked out as ${height.size} from "${height.said}"`);
  else if (sizeText && !size) warnings.push(`Size: none read in "${sizeText}"`);
  const bareSpeed = BARE_NUMBER.exec(get(traits, 'speed') ?? '')?.[1];
  const speed = feet(get(traits, 'speed')) ?? (Number(bareSpeed) || undefined);
  if (bareSpeed) warnings.push(`Speed: "${bareSpeed}" has no unit, read as feet`);
  if (!species.container) {
    if (!['ability score increase', 'size', 'speed', 'age'].some((n) => get(traits, n) !== undefined)) {
      warnings.push(`This does not look like a ${words.one}: no ability score increase, size, speed or age was read`);
    } else if (!size && !speed) warnings.push(`Neither size nor speed: this looks like a ${words.subOne} of another ${words.one}`);
  }
  if (onlySubraces(species)) warnings.push(`Holds only ${words.subMany}: import it under a source tag of its own.`);
  const own = numbers(traits);
  const subs = subspecies.map((s) => {
    const read = numbers(s.byHand ? s.traits.map(([n]) => [n, '']) : s.traits);
    if (s.byHand) warnings.push(`${s.name}: what is picked from its text is added to the sheet by hand`);
    for (const t of s.replaces ?? []) {
      // The builder takes off the sight and the half-elf's picks itself.
      if (t.toLowerCase() !== 'skill versatility' && (/proficien/i.test(get(traits, t.toLowerCase()) ?? '') || SRD_PROFICIENT.has(t.toLowerCase()))) warnings.push(`${s.name}: gives up "${t}", but the proficiency it gives stays: take it off the sheet by hand`);
    }
    // Said by the subrace, or once for all of them above, where the species gives no increase itself.
    const said = [s.intro, ...s.traits.map(([, text]) => text), s.above ?? (increases(traits) ? '' : species.intro)].join('\n');
    const replacing = REPLACES_INCREASE.test(said);
    // Replacing with nothing read would take every increase away.
    const replaces = replacing && !!(read.abilityBonuses.length || read.abilityChoices || read.flexibleAbilities);
    if (replacing && !replaces) warnings.push(`${s.name}: says it replaces the ability score increase, but none was read: nothing is replaced`);
    if (replaces && REPLACES_MORE.test(said)) warnings.push(`${s.name}: replaces more than the ability score increase, which is not stored`);
    return { name: s.name, ...read, traits: read.traits.map((n) => keyOf(s, n)), ...(replaces ? { replacesAbilityBonuses: true } : {}), ...(s.replaces ? { replacesTraits: s.replaces } : {}) };
  });
  // A subrace has no size, speed, age or alignment of its own in the library: its words on them stay in its text.
  const introOf = (s: Subrace): string => {
    const numbersOfItsOwn = s.traits.filter(([n]) => OWN_TO_SPECIES.includes(n.toLowerCase()));
    for (const [n] of numbersOfItsOwn) if (/^(?:size|speed)$/i.test(n)) warnings.push(`${s.name}: its own ${n} is kept as text, the number is the ${words.one === 'race' ? "race's" : "species'"}`);
    return [s.intro, ...numbersOfItsOwn.map(([n, text]) => `**${n}.** ${text}`)].filter(Boolean).join('\n\n');
  };
  const byRule = ruled && (size || speed) && !increases(traits) && !subspecies.some((s) => increases(s.traits));
  // A species that leans on the document's rules and names no language (a lineage) gets the rule's.
  const silent = (list: Array<[string, string]>) => get(list, 'languages', 'language', 'extra language') === undefined;
  const byTongue = byRule && spoken && silent(traits) && subspecies.every((s) => silent(s.traits));
  const entry = {
    name,
    gameSystem: 'FIFTH_EDITION',
    description: speciesDescription(species, doc),
    data: {
      size,
      speed,
      ...own,
      ...(byRule ? { flexibleAbilities: true } : {}),
      ...(byTongue ? { languages: ['Common'], languageChoices: 1 } : {}),
      subspecies: subs,
    },
    featureTexts: Object.fromEntries([
      ...kept(traits),
      ...subspecies.flatMap((s) => {
        const [intro, traits] = [introOf(s), kept(s.traits).map(([n, text]) => [keyOf(s, n), text] as [string, string])];
        // A variant whose words all stand in its trait has no text of its own.
        return intro || !traits.length || !s.replaces ? [[s.name, intro] as [string, string], ...traits] : traits;
      }),
    ]),
  };
  warnings.push(...entryTextWarnings(entry, doc, false));
  return { status: 'entry', line: at + 1, name, entry, warnings };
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
  const filled = (from: number) => body.findIndex((l, i) => i >= from && l.trim() && !NOISE.test(l));
  let first = filled(0);
  // The prerequisite may stand below the feat's "In short" paragraph.
  if (first >= 0 && IN_SHORT.test(body[first])) {
    const after = body.findIndex((l, i) => i > first && !l.trim());
    const next = after < 0 ? -1 : filled(after);
    if (next >= 0 && prerequisiteLine(body[next]) !== undefined) first = next;
  }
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

/** The lines that mark a feat each, where one of them has a prerequisite below it: else the words may be anything's. */
function featLines(lines: string[], [from, to]: [number, number]): Array<{ at: number; name: string; rest: string }> {
  const marks: Array<{ at: number; name: string; rest: string; sure: boolean }> = [];
  for (let i = from; i < to; i++) {
    const m = FEAT_LINE.exec(lines[i]);
    if (!m) continue;
    let next = i + 1;
    while (next < to && !lines[next].trim()) next++;
    const below = m[2].trim() || (next < to ? lines[next] : '');
    marks.push({ at: i, name: plainName(m[1]), rest: m[2], sure: typeof prerequisiteLine(below) === 'string' });
  }
  return marks.some((m) => m.sure) ? marks : [];
}

/** Whether every feat read from a file is certain: marked by a line of its own ("**Feat: Lantern Keeper**"), or a heading with a sign of a feat. */
export const marksItsFeats = (rows: OptionBlockRow[]): boolean =>
  rows.some((r) => r.status === 'entry' && r.sign === 'marked') && !rows.some((r) => r.status === 'entry' && r.sign === 'none');

/**
 * The feats of a file that marks some: each up to the next one, or the next heading that is not below the one it stands
 * under. The other headings are read as in any file of feats where one of them has a sign of a feat (a prerequisite, an
 * ability increase, "Feat:" in its name) or stands under a heading "Feats"; in a file of something else none is a feat.
 */
function markedFeats(lines: string[], headings: Heading[], end: (h: Heading) => number, doc: DocWords, marks: ReturnType<typeof featLines>, to: number): OptionBlockRow[] {
  const rows: OptionBlockRow[] = [];
  /** The headings inside a marked feat's text, and those a marked feat stands under. */
  const inside = new Set<Heading>();
  const above = new Set<Heading>();
  let k = 0;
  const over: Heading[] = [];
  marks.forEach((mark, i) => {
    for (; k < headings.length && headings[k].at < mark.at; k++) {
      while (over.length && over[over.length - 1].level >= headings[k].level) over.pop();
      over.push(headings[k]);
    }
    const nearest = headings[k - 1];
    const limit = marks[i + 1]?.at ?? to;
    let next = k;
    while (next < headings.length && headings[next].at < limit && nearest && nearest.level > 1 && headings[next].level > nearest.level) inside.add(headings[next++]);
    const stop = Math.min(headings[next]?.at ?? to, limit);
    for (const h of over) if (!inside.has(h)) above.add(h);
    const body = [mark.rest, ...lines.slice(mark.at + 1, stop)];
    const row: OptionBlockRow = body.some((l) => l.trim() && !NOISE.test(l)) ? feat(mark.name, body, mark.at + 1, doc, undefined, []) : { status: 'skipped', line: mark.at + 1, name: mark.name, reason: SKIPPED_NO_TEXT };
    rows.push(row.status === 'entry' ? { ...row, sign: 'marked' } : row);
  });
  const bare: OptionBlockRow[] = [];
  let m = 0;
  const others = headings.filter((h) => !inside.has(h));
  const read = headingFeats(lines, others, (h) => {
    while (m < marks.length && marks[m].at <= h.at) m++;
    return Math.min(end(h), marks[m]?.at ?? to);
  }, doc, bare);
  const unsigned = new Set(bare);
  /** Every heading under "Feats" or "Lantern Feats". */
  const underFeats = new Set<Heading>();
  let until = -1;
  for (const h of headings) {
    if (h.at < until) underFeats.add(h);
    else if (/\bfeats$|^feat descriptions$/i.test(h.text)) until = end(h);
  }
  const hasSign = (h: Heading, row: OptionBlockRow) => /^Feat:/i.test(h.text) || !unsigned.has(row);
  const isFeatFile = read.some(({ h, row }) => row.status === 'entry' && hasSign(h, row));
  const byHeading = new Map<Heading, OptionBlockRow[]>();
  for (const { h, row } of read) byHeading.set(h, [...(byHeading.get(h) ?? []), row]);
  const left: string[] = [];
  for (const h of others) {
    const own = byHeading.get(h);
    const signed = own?.some((row) => row.status === 'entry' && hasSign(h, row));
    // A heading over a marked feat is that feat's, unless it is plainly one itself.
    if (own && (signed || ((isFeatFile || underFeats.has(h)) && !above.has(h)))) {
      rows.push(...own.map((row): OptionBlockRow => (row.status === 'entry' ? { ...row, sign: hasSign(h, row) || underFeats.has(h) ? 'signed' : 'none' } : row)));
      continue;
    }
    rows.push({ status: 'skipped', line: h.at + 1, name: h.text, reason: SKIPPED_BESIDE_FEAT });
    if (own?.some((row) => row.status === 'entry')) left.push(h.text);
  }
  rows.sort((a, b) => a.line - b.line);
  const first = rows.find((row) => row.status === 'entry');
  if (first?.status === 'entry' && left.length) {
    first.warnings.push(`The file marks its feats: ${left.length === 1 ? 'the heading' : `${left.length} headings`} not read as feats: ${left.slice(0, 5).map((n) => `"${n}"`).join(', ')}${left.length > 5 ? ' and more' : ''}`);
  }
  return rows;
}

/** The headings at the level most of them have, each as a feat; `stopOf`: where its text ends. */
function headingFeats(lines: string[], headings: Heading[], stopOf: (h: Heading) => number, doc: DocWords, bare: OptionBlockRow[]): Array<{ h: Heading; row: OptionBlockRow }> {
  if (headings.length === 0) return [];
  const byLevel = new Map<number, number>();
  for (const h of headings) byLevel.set(h.level, (byLevel.get(h.level) ?? 0) + 1);
  // The most headings' level; of two as many, the deeper one.
  const level = [...byLevel].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0];
  const rows: Array<{ h: Heading; row: OptionBlockRow }> = [];
  for (const h of headings) {
    if (h.level !== level) continue;
    const add = (row: OptionBlockRow) => rows.push({ h, row });
    const body = lines.slice(h.at + 1, stopOf(h));
    const content = body.filter((l) => l.trim() && !NOISE.test(l));
    if (content.length === 0) { add({ status: 'skipped', line: h.at + 1, name: h.text, reason: SKIPPED_NO_TEXT }); continue; }
    if (content.length > 1 && content.every((l) => LIST_FEAT.test(l))) {
      add({ status: 'skipped', line: h.at + 1, name: h.text, reason: SKIPPED_FEAT_LIST });
      body.forEach((l, i) => {
        const m = LIST_FEAT.exec(l);
        if (m) add(feat(plainName(m[1]), [m[3]], h.at + 2 + i, doc, m[2]?.trim(), bare));
      });
      continue;
    }
    const heading = /^(.*?)\s*\((?:Prerequisites?:\s*)(.+)\)$/i.exec(h.text);
    add(feat((heading?.[1] ?? h.text).replace(/^Feat:\s*/i, ''), body, h.at + 1, doc, heading?.[2], bare));
  }
  return rows;
}

const readFeats: Reader = (lines, headings, end, _ownEnd, doc, range) => {
  const marks = featLines(lines, range);
  if (marks.length) return markedFeats(lines, headings, end, doc, marks, range[1]);
  const bare: OptionBlockRow[] = [];
  const rows = headingFeats(lines, headings, end, doc, bare).map(({ row }) => row);
  // A file of something else reads as feats all the same: said once, nothing refused. Real feat files have many with neither mark.
  const entries = rows.filter((r) => r.status === 'entry');
  if (entries.length >= 3 && bare.length * 3 > entries.length * 2) {
    entries[0].warnings.unshift(`${bare.length} of ${entries.length} entries have neither a prerequisite nor an ability increase: check that this file holds feats`);
  }
  return rows;
};
