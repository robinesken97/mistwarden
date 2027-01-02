/**
 * 5e-style stat blocks read from Markdown, into the Creature Library's
 * stat block (the shape the SRD seed stores, creatureSeed.ts).
 *
 * A stat block is a `### Name` heading whose lines hold a bold
 * `**Armor Class**` field. Two ways of writing the fields are read:
 *
 *   **Armor Class** 15 (natural armor)        one field per paragraph
 *   - **Armor Class:** 15                     a list, the colon in the label
 *
 * then the six scores as a table (`| STR | DEX | ... |`, cells "16 (+3)"),
 * traits and actions as `**Name.** text` (or `***Name.***`), and sections as a
 * bold line or a `####` heading (`**Actions**`, `#### Reactions`). A plain
 * paragraph after an entry belongs to it: a list of spells, numbered options.
 * Dice written as LaTeX (`$2\text{d}6 + 3$`) are read as plain text; HTML
 * comments other than a page marker are left out, and a word a line wrap
 * split is put back together in the entries' text (markdownText.ts).
 *
 * A block ends at the next heading (a `####` that is no section), a page
 * marker `<!-- p. 12 -->`, a rule `---`, or a bold line that is no section; words
 * between that line and the next block are left out, and the block says so.
 * Lair Actions and Regional Effects are the creature's lair: kept as its
 * `lairActions` and `regionalEffects` (Mistwarden, 2026-12-18; they were left out
 * before), every paragraph to the block's end, since a lair's words are not
 * a stat block's to tell apart from description. Paragraphs after the last entry stay with it while they go on
 * with it (the items of a list it introduced, or rules: saves, damage, distances); from
 * the first that does not, they are the creature's `description`, and the
 * block's warnings say how many and where they start (Mistwarden, 2026-12-23;
 * they were left out before). A bold run-in paragraph ("**Name.** text") is always an
 * entry, never description.
 *
 * What stands outside the blocks is given to them too (Mistwarden, 2026-12-25,
 * assignLore below): the words under a `#`, `##` or `####` heading that names a
 * creature, a kind or a group, and the section "A <name>'s Lair" with its Lair
 * Actions and Regional Effects. A description's order is group, kind, the creature
 * itself, lair, then the optional rules under a heading "Variant: ...". What no creature is found for is left out, and a block says so.
 *
 * Added for Mistwarden on 2026-12-18: a Challenge line left unbolded
 * ("Challenge 1/2 (100 XP)") or labelled Challenge Rating or CR is read, a
 * block with none is said, each entry's text is cleaned and checked
 * (markdownText.ts: page comments, line-end hyphens and a paragraph printed
 * twice are fixed; a text that stops mid-sentence, a word split by a space or
 * stray characters are only said).
 *
 * Added for Mistwarden on 2026-12-25: a field that is a sentence where a number
 * belongs is kept as a trait and its number left empty (a leading number is
 * taken); a name may end in "?" or "!" or hold a comma; "Juggler Actions" are
 * ordinary actions; the options of a bonus action that stand under it as
 * entries stay in it; fields may share a line; lore above the size line is
 * description; and an object's fields may stand on one line without bold marks
 * ("Armor Class: 12 Hit Points: 40"), under a heading of any level.
 *
 * Nothing is dropped unsaid: every block comes back as a creature, as skipped
 * with the reason (a heading with no Armor Class, such as a template; a block
 * in an older one-line format with unbolded fields), or as refused with each
 * reason. What a creature's stat block has no place for is in its warnings.
 */

import { CreateCreatureSchema, type CreateCreatureInput } from '../validators/creatures';
import { normalizeSkillKey, proficiencyBonusForCR, MAX_PROFICIENCY_BONUS } from '../utils/rules/fifthEdition';
import { SIZE_MAP } from './creatureSeed';
import { cleanText, docWords, finishedTextWarnings, withoutComments, type DocWords } from './markdownText';
import { cutText } from '../utils/cutText';
import { GROWTH_TRAIT, readGrowthText } from '../utils/companionGrowth';
import { STAT_BLOCK_LIMITS } from '../validators/statBlockLimits';
import { MAX_STAT_BLOCK_LENGTH } from '../validators/statBlock';

/** A creature read from a block, checked as the Creature Library checks one it is given. */
export type ReadCreature = CreateCreatureInput & { size: { width: number; height: number } };

export type MarkdownBlockRow =
  | { status: 'creature'; line: number; name: string; creature: ReadCreature; warnings: string[] }
  | { status: 'skipped'; line: number; name: string; reason: string }
  | { status: 'error'; line: number; name: string; errors: string[]; warnings: string[] };

export interface MarkdownReadResult {
  rows: MarkdownBlockRow[];
  /** How many bold Armor Class lines, and unbolded ones of objects, the part read holds: each is one row, a creature or refused. */
  armorClassLines: number;
}

export interface MarkdownReadOptions {
  /** Read only the blocks under this heading (its text, with or without the #s), up to the next heading of its level. */
  onlyUnderHeading?: string;
}

/** The heading asked for is not in the file. */
export class HeadingNotFoundError extends Error {}

export const SKIPPED_NO_ARMOR_CLASS = 'No Armor Class: not a stat block (a template, a variant or another heading)';
export const SKIPPED_ONE_LINE_FORMAT = 'Older one-line format with unbolded fields: not read';
export const SKIPPED_OUTSIDE_BLOCK = 'Armor Class outside a ### heading: not read';

type ListKey = 'traits' | 'actions' | 'bonusActions' | 'reactions' | 'legendaryActions' | 'lairActions' | 'regionalEffects';

/** A field's label, lower case, and the stat block key its text goes to. */
const TEXT_FIELDS: Record<string, string> = {
  speed: 'speed',
  'damage vulnerabilities': 'damageVulnerabilities',
  'damage vulnerability': 'damageVulnerabilities',
  'damage resistances': 'damageResistances',
  'damage resistance': 'damageResistances',
  'damage immunities': 'damageImmunities',
  'damage immunity': 'damageImmunities',
  'condition immunities': 'conditionImmunities',
  'condition immunity': 'conditionImmunities',
  senses: 'senses',
  languages: 'languages',
};
const OTHER_FIELDS = new Set(['armor class', 'hit points', 'saving throws', 'skills', 'challenge', 'challenge rating', 'cr', 'proficiency bonus']);
/** A Challenge line a conversion left unbolded: "Challenge 1/2 (100 XP)" or "Challenge — (0 XP)", the XP making it one. Added for Mistwarden on 2026-12-18. */
const PLAIN_CHALLENGE = /^Challenge(?: Rating)?:?\s+((?:\d+(?:\/\d+)?|[-—–]+)\s*\(\s*[\d,]+\s*XP\s*\).*)$/i;

const SECTIONS: Record<string, ListKey> = {
  action: 'actions',
  actions: 'actions',
  'bonus action': 'bonusActions',
  'bonus actions': 'bonusActions',
  reaction: 'reactions',
  reactions: 'reactions',
  'legendary action': 'legendaryActions',
  'legendary actions': 'legendaryActions',
  'mythic action': 'legendaryActions',
  'mythic actions': 'legendaryActions',
};
/** The creature's lair, which follows its stat block. */
const LAIR_SECTIONS: Record<string, ListKey> = { 'lair action': 'lairActions', 'lair actions': 'lairActions', 'regional effect': 'regionalEffects', 'regional effects': 'regionalEffects' };
const LAIR_LISTS = ['lairActions', 'regionalEffects'] as const;
type LairList = (typeof LAIR_LISTS)[number];
const isLairList = (list: ListKey): boolean => (LAIR_LISTS as readonly ListKey[]).includes(list);
/** The lair section a heading or a bold line of its own names, whatever stands beside the words: "Lair Actions (On Initiative Count 20)". */
const lairSectionIn = (label: string): LairList | null => (/\blair actions?\b/i.test(label) ? 'lairActions' : /\bregional (?:effects?|actions?)\b/i.test(label) ? 'regionalEffects' : null);
/** The lair section a line alone names, as a heading's text or a bold line: "Lair Actions", "**Regional Effects**". */
const lairListOf = (line: string): LairList | null =>
  (LAIR_SECTIONS[line.replace(/[*:]/g, '').replace(/\([^()]*\)\s*$/, '').trim().toLowerCase()] as LairList | undefined) ?? (/^\*\*[^*]+\*\*:?$/.test(line) && !/[.!?]\*\*/.test(line) ? lairSectionIn(line) : null);

const ABILITY_ORDER = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const;

const HEADING = /^(#{1,6})\s+(\S.*)?$/;
/** A heading's line, its #s and its text, the #s that may close it taken off; written so that a long run of spaces costs no more than its length. */
function headingOf(line: string): [string, string, string] | null {
  const heading = HEADING.exec(line);
  if (!heading) return null;
  const text = (heading[2] ?? '').trimEnd();
  let end = text.length;
  while (end > 0 && text[end - 1] === '#') end--;
  return [line, heading[1], text.slice(0, end).trimEnd()];
}
/** A section heading with its condition, "Actions (While the Test Lantern Burns)": read at a block's own `###` too. */
const BRACKETED_SECTION = /^\**((?:bonus )?actions?|reactions?)\s*\(([^()]*)\)\**$/i;
/** "Legendary Actions (3/Turn)", "The Beast's Legendary Actions". */
const LEGENDARY = /\b(?:legendary|mythic) actions?\b/i;
const PAGE_MARKER = /^<!--\s*p\.\s*\d+\s*-->$/i;
const RULE = /^(?:-{3,}|\*{3,}|_{3,})$/;
/** Optional rules in a box of their own, never a section of the stat block: "Variant: Moulting Gloomwings", "Sidebar: Variant: ...". */
const SIDEBAR = /^Sidebar:\s*(?=Variants?:)/i;
const VARIANT_HEADING = /^\**(?:Sidebar:\s*)?\**Variants?:\**\s*(\S.*)$/i;
const PLAIN_ENTRY_NAME = /^([A-Z][A-Za-z' -]{0,60}\((?:[^)]*;\s*)?(?:Recharges? [^)]*|Costs? \d+ Actions?|\d+\/Day)\))\.\s+(\S.*)$/;
const SPELL_LIST_BULLET = /^[-*]\s+\*\*([^*]+?):?\*\*:?\s*(.+)$/;
const SPELL_LIST_LABEL = /\bat will\b|\/day\b|\bper day\b|\b\d+(?:st|nd|rd|th) level\b|\bcantrips?\b|\bslots?\b/i;
const BOLD_ARMOR_CLASS = /^(?:[-*]\s+)?\*\*Armor Class:?\*\*/i;
const PLAIN_ARMOR_CLASS = /^Armor Class:?\s+\d/i;
/** A bold run at the start of a line, and the rest: `**Label**`, `**Label:**`, `***Name.***`. */
const BOLD_START = /^\*{2,3}([^*]+?)\*{2,3}\s*(.*)$/;
/** A whole line in italics: the size, type and alignment. */
const ITALIC_LINE = /^[*_][^*_].*[*_]$/;
const SIZE_FIRST = new RegExp(`^[*_]?(?:${Object.keys(SIZE_MAP).join('|')})\\b`, 'i');
const CREATURE_TYPE = /\b(?:aberration|beast|celestial|construct|dragon|elemental|fey|fiend|giant|humanoid|monstrosity|ooze|plant|undead|swarm)\b/i;
/** The six scores on one line: "Str 14 (+2) Dex 12 (+1) ...". */
const SCORE_LINE = new RegExp(['Str(?:ength)?', 'Dex(?:terity)?', 'Con(?:stitution)?', 'Int(?:elligence)?', 'Wis(?:dom)?', 'Cha(?:risma)?'].map((a) => `${a}:? (\\d{1,2})(?: ?\\([^()]{1,6}\\))?`).join('[,;|]? '), 'i');
const FIELD_LABEL = '(?:Armor Class|Hit Points|Speed|Saving Throws|Skills|Damage (?:Threshold|Vulnerabilit(?:y|ies)|Resistances?|Immunit(?:y|ies))|Condition Immunit(?:y|ies)|Senses|Languages|Challenge(?: Rating)?|Proficiency Bonus)';
/** A second field in bold on a field's line: "**Challenge** 5 (1,800 XP) **Proficiency Bonus** +3". */
const NEXT_BOLD_FIELD = new RegExp(`\\*\\*(${FIELD_LABEL}):?\\*\\*:?\\s*`);
/** The fields of an object's line, unbolded: "Armor Class: 12 Hit Points: 40"; in the second with a colon or without. */
const COLON_FIELD = new RegExp(`\\b(${FIELD_LABEL}):\\s*`);
const BARE_FIELD = new RegExp(`\\b(${FIELD_LABEL}):?\\s+`);
/** A field's value without the comma, semicolon or bar that parts it from the next; a loop, so that a long run costs no more than its length. */
function withoutSeparator(text: string): string {
  let to = text.length;
  while (to > 0 && /[\s,;|]/.test(text[to - 1])) to--;
  return text.slice(0, to);
}
const OBJECT_FIELDS = /^Armor Class(:?)\s+\d+\b.*?\bHit Points\1\s+\d/;
const ATTACK = /^(?:Melee|Ranged)(?: or Ranged)? (?:Weapon |Spell )?Attack\b/i;
/** An attack whose name has no bold: "Bolt. Ranged Weapon Attack: ...". */
const PLAIN_ATTACK = /^([A-Z][^.:]{0,60})[.:]\s+((?:Melee|Ranged)(?: or Ranged)? (?:Weapon |Spell )?Attack\b.*)$/;
const COUNTS: Record<string, number> = { two: 2, three: 3, four: 4 };
/** The last sentence of a bonus action that has its options below it: "one of the following:", "picks one of two options." */
const offersOptions = (text: string): boolean => {
  const last = text.trim().split(/[.!?]\s+/).pop()!;
  return OFFERS_LIST.test(last) && CHOOSES.test(last) && (last.endsWith(':') || !ENDS_EFFECTS.test(last));
};
const CHOOSES = /\b(?:choos\w*|picks?|selects?|choice|either|one of|one or (?:both|more) of)\b|\bfollowing\b.*:$/i;
/** "ends one of these effects": what it says goes, none of it is a choice of what follows. */
const ENDS_EFFECTS = /\b(?:ends?|ending|removes?|suffers?|until)\b/i;
const OFFERS_LIST = /(?::|\b(?:one|either) of (?:the |these )?(?:following|options|two|three|four)\b[^.]*\.?|\b(?:following|these|two|three|four) (?:[a-z]+ )?(?:options|effects|ways)\b[^.]*\.?)\s*$/i;

/** LaTeX as a converter writes dice and sums: `$3\text{d}8 + 6$` → `3d8 + 6`. */
export function plainLatex(line: string): string {
  return line.replace(/\$([^$]+)\$/g, (_m, inner: string) =>
    inner
      .replace(/\\text\{([^}]*)\}/g, '$1')
      .replace(/\\times/g, '×')
      .replace(/\\[,;: ]/g, ' ')
      .replace(/\\([a-zA-Z]+)/g, '$1')
      .replace(/\s+/g, ' ')
      .trim());
}

/** Single-asterisk emphasis taken off (`*Melee Weapon Attack:*`); a lone asterisk, a footnote's, stays. */
function plainEmphasis(text: string): string {
  return text.replace(/(^|[\s(])\*([^*\s](?:[^*]*[^*\s])?)\*(?=[\s.,:;)]|$)/g, '$1$2');
}

const normaliseMinus = (text: string): string => text.replace(/[−–]/g, '-');

/** The name a creature is known by for matching: case, accents, spaces and punctuation aside. */
export function normaliseCreatureName(name: string): string {
  return name.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');
}

/** "Medium aberration (shapechanger); chaotic neutral" → type and alignment, split outside brackets. */
function splitTypeLine(text: string): { creatureType: string; alignment?: string } {
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '(') depth++;
    else if (c === ')') depth = Math.max(0, depth - 1);
    else if ((c === ',' || c === ';') && depth === 0) {
      const alignment = text.slice(i + 1).trim();
      return { creatureType: text.slice(0, i).trim(), ...(alignment && { alignment }) };
    }
  }
  return { creatureType: text.trim() };
}

/** "Int +8, Wis +7" → bonuses; the parts it cannot read are returned too. */
function readBonuses(text: string, keyOf: (label: string) => string | null): { values: Record<string, number>; unread: string[] } {
  const values: Record<string, number> = {};
  const unread: string[] = [];
  for (const part of text.split(/[,;]/).map((p) => p.trim()).filter(Boolean)) {
    // "Perception +5 (+7 in fog)": the bonus is kept, the condition said to be left out.
    const m = /^(.+?)\s*([+-]\s*\d+)\s*(\(.*\))?$/.exec(normaliseMinus(part));
    const key = m ? keyOf(m[1]) : null;
    if (m && key) values[key] = Number(m[2].replace(/\s/g, ''));
    if (!m || !key || m[3]) unread.push(m && key ? m[3] : part);
  }
  return { values, unread };
}

const saveKey = (label: string): string | null => {
  const key = label.trim().slice(0, 3).toLowerCase();
  return (ABILITY_ORDER as readonly string[]).includes(key) ? key : null;
};

interface Entry { name: string; parts: string[]; /** How many parts stood on the name's own line. */ own: number; /** A field's line kept as it stands: no sentence. */ isField?: boolean }

/** Whether a paragraph reads as one item of a list an entry introduced ("1. ...", "At will: ..."). */
const isListItem = (text: string): boolean => /^\d+(?:-\d+)?\.\s/.test(normaliseMinus(text)) || /^[^.:]{1,60}:\s*\S/.test(text);

/**
 * Whether a paragraph after the last entry goes on with its rules ("If the
 * target dies, ..."): it speaks of saves, damage, dice or distances, and is
 * neither the lair's nor a lone "Name. text" copied from the description.
 */
const continuesRules = (text: string): boolean =>
  /\bDC \d|\b\d+d\d+\b|saving throw|\bsaves?\b|hit points?\b|\bdamage\b|\bAC\b|\bfeet\b|\bft\.|\b(?:restrained|grappled|charmed|frightened|immune|disease)\b|\b(?:its|their) (?:next )?turn\b/i.test(text)
  && /^[A-Z0-9]/.test(text)
  && !/^[A-Z][\w' -]{0,40}(?: \([^)]*\))?\.\s/.test(text)
  && !/^(?:Armor Class|Hit Points|Speed|Senses|Languages|Challenge)\b/.test(text)
  && !/\b(?:its|the|a) lair\b|\bregion containing\b|\binitiative count 20\b/i.test(text);

/** One block as its lines were read, before what the rest of the file says of it is known. */
interface OpenBlock {
  /** The index of its heading. */
  line: number;
  name: string;
  /** The index its reading stopped at. */
  stop: number;
  /** Whether it is a stat block: it has a bold Armor Class, or is an object with its fields on one line. */
  isStatBlock: boolean;
  /** Its Armor Class stands without bold marks (an object's). */
  isObject: boolean;
  legendary: boolean;
  /** Its line of size, type and alignment. */
  typeLine: string | null;
  /** Its own lair sections, read after its stat block. */
  ownLair: Set<ListKey>;
  /** Its row, with the words and the lair the file gives it elsewhere; `assigned` holds the indexes of all lines given to a creature, `objects` those of the objects' headings. */
  finish: (lore: Lore | undefined, assigned: Set<number>, objects: Set<number>) => MarkdownBlockRow;
}

/** A description cleaned, and what to say of it; kept by its text, since a family's creatures often share one. */
interface CheckedText { text: string; warnings: string[] }

/** The lines under the heading at `at`, up to the next heading, page marker or rule. */
function ownLines(lines: string[], at: number): string[] {
  let to = at + 1;
  while (to < lines.length && !HEADING.test(lines[to].trim()) && !PAGE_MARKER.test(lines[to].trim()) && !RULE.test(lines[to].trim())) to++;
  return lines.slice(at + 1, to).map((l) => l.trim());
}

/**
 * Whether the heading at `at` is an object's, its fields on one line without bold marks ("Armor Class: 12 Hit Points:
 * 40"): with colons, or under a line that calls it an object. An older creature's line has neither, and its scores.
 */
function isObjectAt(lines: string[], at: number): boolean {
  const own = ownLines(lines, at);
  const first = own.findIndex((l) => PLAIN_ARMOR_CLASS.test(l));
  if (first < 0 || own.some((l) => BOLD_ARMOR_CLASS.test(l) || /\bSTR\b/.test(l) || /\bstr(?:ength)?\b[\s:|*]*\d/i.test(l))) return false;
  // A creature by its line of size and type ("Small beast, unaligned"), not an object that lost its scores.
  if (own.slice(0, first).some((l) => SIZE_FIRST.test(l) && CREATURE_TYPE.test(l) && !/\bobject\b/i.test(l))) return false;
  const fields = OBJECT_FIELDS.exec(own.slice(first, first + 4).join(' '));
  return !!fields && (fields[1] === ':' || own.slice(0, first).some((l) => SIZE_FIRST.test(l) && /\bobject\b/i.test(l)));
}

/** The index of a block's line of size and type: the first line in italics before its fields that starts with a size, else the first in italics; -1 for none. */
function typeLineAt(lines: string[], start: number, end: number): number {
  let first = -1;
  for (let n = start; n < end; n++) {
    const line = lines[n].trim();
    if (HEADING.test(line) || PAGE_MARKER.test(line) || RULE.test(line) || line.startsWith('|') || BOLD_ARMOR_CLASS.test(line) || PLAIN_ARMOR_CLASS.test(line)) break;
    if (!ITALIC_LINE.test(line)) continue;
    if (SIZE_FIRST.test(line)) return n;
    if (first < 0) first = n;
  }
  return first;
}

/** One block's lines, from the line after its heading. */
function readBlock(lines: string[], start: number, end: number, name: string, headingLine: number, doc: DocWords, checked: Map<string, CheckedText>, isObject: boolean): OpenBlock {
  const warnings: string[] = [];
  /** The paragraphs after the last entry that are the creature's description. */
  const described: string[] = [];
  const errors: string[] = [];
  const block: Record<string, unknown> = { gameSystem: 'FIFTH_EDITION' };
  const lists: Record<ListKey, Entry[]> = { traits: [], actions: [], bonusActions: [], reactions: [], legendaryActions: [], lairActions: [], regionalEffects: [] };
  /** Whether the block has a Hit Points line, one without a number included. */
  let hpLine = false;
  let section: Section = { list: 'traits', label: 'Traits', prefix: '' };
  /** The entry last written, and whether the section has one yet. */
  const at: { last: Entry | null; inSection: boolean } = { last: null, inSection: false };
  let typeLine: string | null = null;
  let armorClasses = 0;
  let plainArmorClass = false;
  let pb: number | null = null;
  /** Whether the block has a Challenge line, a dash's included. */
  let challengeLine = false;
  const typeAt = typeLineAt(lines, start, end);
  let i = start;

  /** A field's line that is no number, or more than one, stays in the creature's text. */
  const keepAsTrait = (label: string, text: string) => lists.traits.push({ name: label, parts: [text], own: 1, isField: true });
  /** Whether what follows a field's value says something: more than a full stop or a bracket. */
  const says = (text: string): boolean => /[\p{L}\p{N}]/u.test(text);
  const noNumber = (label: string, rest: string) => {
    if (says(rest)) keepAsTrait(label, rest);
    warnings.push(`${label}: no number in "${rest}"${says(rest) ? ', kept as a trait' : ''}`);
  };
  const readAs = (label: string, value: string, rest: string) => {
    keepAsTrait(label, rest);
    warnings.push(`${label}: read as ${value}, the whole line kept as a trait: "${rest}"`);
  };

  const readChallenge = (line: string) => {
    challengeLine = true;
    // The proficiency bonus may stand on the same line.
    const bonus = /\bProficiency Bonus:?\s*\+?(\d+)/i.exec(line);
    if (bonus) pb = Number(bonus[1]);
    const rest = bonus ? `${withoutSeparator(line.slice(0, bonus.index))}${line.slice(bonus.index + bonus[0].length)}`.trim() : line;
    // A dash means the book gives no rating (a sidekick, for one): the same as no Challenge line.
    if (/^[-—–]*$/.test(rest)) return;
    const cr = /^(\d+(?:\/\d+)?)\s*(?:\(\s*([\d,]+)\s*XP\s*\))?\s*(.*)$/i.exec(rest);
    const xp = cr?.[2] ?? /^[-—–]+\s*\(\s*([\d,]+)\s*XP\s*\)$/i.exec(rest)?.[1];
    if (xp) block.xp = Number(xp.replace(/,/g, ''));
    if (!cr) return noNumber('Challenge', rest);
    block.challengeRating = cr[1];
    if (says(cr[3])) readAs('Challenge', cr[1], rest);
  };

  const readHitPoints = (rest: string) => {
    hpLine = true;
    const hp = /^(\d+)\s*(?:\(([^)]*)\))?\s*(.*)$/.exec(rest);
    const most = hp ? Number(hp[1]) : 0;
    if (!hp || most < 1 || most > 99999) noNumber('Hit Points', rest);
    // "5 + five times your level": the first number alone is not the maximum, so the words are kept as they stand.
    else if (/^\d+\s*(?:\+|plus\b|times\b|×|or\b)/i.test(rest.replace(/\([^()]*\)/g, ''))) {
      keepAsTrait('Hit Points', rest);
      warnings.push(`Hit Points: a formula, kept as a trait without a maximum: "${rest}"`);
    } else {
      block.hpMax = most;
      const dice = hp[2]?.trim() ?? '';
      const fits = dice.length <= STAT_BLOCK_LIMITS.maxHitDiceLength;
      if (dice && fits) block.hitDice = dice;
      if (!fits || says(hp[3])) readAs('Hit Points', hp[1], rest);
    }
  };

  /** One field of the stat block, by its label in lower case. */
  const readField = (label: string, rest: string) => {
    const key = label.toLowerCase();
    if (key === 'armor class') {
      armorClasses++;
      const ac = /^(\d+)\s*(.*)$/.exec(rest);
      if (!ac) return noNumber('Armor Class', rest);
      block.ac = Number(ac[1]);
      const note = ac[2].replace(/^\((.*)\)$/, '$1').trim();
      if (note.length > STAT_BLOCK_LIMITS.maxDetailLength) readAs('Armor Class', ac[1], rest);
      else if (note) block.armorDescription = note;
      if (/^(?:\+|plus\b|times\b|×|or\b)/i.test(note)) warnings.push(`Armor Class: a formula, read as ${ac[1]}, the rest kept beside it: "${rest}"`);
    } else if (key === 'hit points') {
      readHitPoints(rest);
    } else if (key === 'saving throws' || key === 'skills') {
      const { values, unread } = readBonuses(rest, key === 'skills' ? (l) => normalizeSkillKey(l) : saveKey);
      if (Object.keys(values).length) block[key === 'skills' ? 'skills' : 'savingThrows'] = values;
      if (unread.length) {
        keepAsTrait(label, rest);
        warnings.push(`${label}: not read "${unread.join(', ')}", the whole line kept as a trait`);
      }
    } else if (key === 'challenge' || key === 'challenge rating' || key === 'cr') {
      readChallenge(rest);
    } else if (key === 'proficiency bonus') {
      const bonus = /^\+?(\d+)\s*(?:Challenge(?: Rating)?:?\s+(.*))?/i.exec(rest);
      if (!bonus) return noNumber(label, rest);
      pb = Number(bonus[1]);
      if (bonus[2]) readChallenge(bonus[2]);
    } else if (TEXT_FIELDS[key]) {
      const most = key === 'speed' ? STAT_BLOCK_LIMITS.maxSpeedLength : STAT_BLOCK_LIMITS.maxDetailLength;
      if (key === 'languages' && /^[-—–]*$/.test(rest)) block.languages = '—';
      else if (rest) block[TEXT_FIELDS[key]] = cutText(rest, most);
      if (rest.length > most) {
        keepAsTrait(label, rest);
        warnings.push(`${label}: longer than ${most} characters, cut there and kept whole as a trait`);
      }
    } else if (rest) {
      keepAsTrait(label, rest);
      warnings.push(`${label}: no field of a stat block, kept as a trait`);
    }
  };
  /** A line of several fields, each split off at the next label `next` finds. */
  const readFields = (label: string, text: string, next: RegExp) => {
    let [name, rest] = [label, text];
    for (;;) {
      const more = next.exec(rest);
      readField(name, plainEmphasis(more ? withoutSeparator(rest.slice(0, more.index)) : rest).trim());
      if (!more) return;
      [name, rest] = [more[1], rest.slice(more.index + more[0].length)];
    }
  };

  /** The bonus action whose options stand below it as entries: how many are its own, and their names. */
  interface Offer { entry: Entry; most: number; names: string[]; /** Its last option still has no words. */ open: boolean }
  const offers: Offer[] = [];
  let offer: Offer | null = null as Offer | null;
  const addOption = (entryName: string, text: string): boolean => {
    if (section.list !== 'bonusActions' || !at.last || !at.inSection) return false;
    if (!offer) {
      const words = at.last.parts.at(-1) ?? '';
      if (!offersOptions(words)) return false;
      const count = /\b(two|three|four)\b[^.]*$/i.exec(words.replace(/[.:\s]+$/, ''))?.[1].toLowerCase();
      // shortcut: where the text gives no number, nothing marks the last option: all entries to the section's end are taken, and said.
      offer = { entry: at.last, most: count ? COUNTS[count] : Infinity, names: [], open: false };
      offers.push(offer);
    }
    if (offer.names.length >= offer.most) return false;
    offer.names.push(entryName);
    offer.entry.parts.push(`${entryName}${/[?!]$/.test(entryName) ? '' : '.'}${text && ` ${text}`}`);
    offer.entry.own = offer.entry.parts.length;
    offer.open = !text;
    return true;
  };

  const addEntry = (given: string, words: string) => {
    if (addOption(given, words)) return;
    offer = null;
    const tooLong = given.length > STAT_BLOCK_LIMITS.maxEntryNameLength;
    const entryName = tooLong ? cutText(given, STAT_BLOCK_LIMITS.maxEntryNameLength) : given;
    const text = tooLong ? `${given} ${words}`.trim() : words;
    at.last = { name: entryName, parts: text ? [text] : [], own: text ? 1 : 0 };
    // An object's attacks stand below its fields, under no heading of their own.
    lists[isObject && section.list === 'traits' && ATTACK.test(text) ? 'actions' : section.list].push(at.last);
    at.inSection = true;
  };
  // Paragraphs after the last entry that do not continue it are the creature's description.
  const trimTail = () => {
    if (!at.last || isLairList(section.list)) return;
    // shortcut: a bold run-in paragraph of prose ("**Old Songs.** ...") is read as an entry, since no word tells it from
    // a feature for sure; to keep it apart, a file puts it under the family's heading.
    const entry = at.last;
    const tail = entry.parts.slice(entry.own);
    // An entry with no words of its own on its line has them in the next paragraph.
    let keep = entry.own === 0 && tail.length ? 1 : 0;
    let listing = /:\s*$/.test(entry.parts[entry.own + keep - 1] ?? '');
    while (keep < tail.length) {
      const listed = listing && (isListItem(tail[keep]) || isListItem(tail[keep + 1] ?? ''));
      if (!listed && !continuesRules(tail[keep])) break;
      listing = listed || /:\s*$/.test(tail[keep]);
      keep++;
    }
    const trailing = entry.parts.splice(entry.own + keep);
    const left = trailing.length;
    if (left > 0) {
      const first = trailing[0];
      described.push(...trailing);
      warnings.push(`Kept ${left} paragraph${left === 1 ? '' : 's'} after "${entry.name}" as the description, not stat block, from "${first.length > 40 ? `${first.slice(0, 40)}…` : first}"`);
    }
  };
  // The entry before keeps its anchor: a section that gets no entry of its
  // own leaves the paragraphs before it trailing, to be judged as such. The
  // lair is judged first: the stat block's last entry ends where it begins.
  const enterSection = (next: typeof section) => {
    if (isLairList(next.list) && !isLairList(section.list)) {
      trimTail();
      at.last = null;
    }
    section = next;
    at.inSection = false;
    offer = null;
  };

  /** Where in the warnings the one about text after the block belongs, if it ended at a line that may have some. */
  let endedAt: number | null = null;
  /** Say so where words given to no creature stand between the line the block ends at and the next block or chapter. */
  const textAfter = (assigned: Set<number>, objects: Set<number>): string[] => {
    let from = i;
    // Words past an object are that object's to tell of.
    for (let n = i; n < end && !objects.has(n) && headingLevel(lines[n]) > 3; n++) {
      const line = lines[n].trim();
      // Past words that were given to a creature, the first heading of those that were not.
      if (assigned.has(n)) from = -1;
      if (!line || assigned.has(n) || PAGE_MARKER.test(line) || RULE.test(line)) continue;
      if (from < 0) from = n;
      if (HEADING.test(line)) {
        if (from !== i) from = n;
        continue;
      }
      return [`Stopped reading at line ${from + 1}: the text after it is left out`];
    }
    return [];
  };

  for (; i < end; i++) {
    const raw = lines[i].trim();
    if (!raw) continue;
    const heading = headingOf(raw);
    if (heading) {
      const here = heading[1].length === 4 || (heading[1].length === 3 && BRACKETED_SECTION.test(heading[2]));
      const known = here && !VARIANT_HEADING.test(heading[2]) ? sectionOf(heading[2]) : null;
      if (!known) {
        endedAt = warnings.length;
        break;
      }
      enterSection(known);
      continue;
    }
    if (PAGE_MARKER.test(raw) || RULE.test(raw)) {
      endedAt = warnings.length;
      break;
    }
    if (raw.startsWith('|')) {
      if (!block.abilities && /\|\s*STR\s*\|/i.test(raw)) {
        let row = i + 1;
        while (row < end && (!lines[row].trim().startsWith('|') || /^\|[\s:|-]+\|$/.test(lines[row].trim()))) row++;
        const values = row < end ? lines[row].trim() : undefined;
        const cells = values?.split('|').slice(1, -1).map((c) => /^(\d+)/.exec(c.trim())?.[1]);
        if (cells && cells.length === 6 && cells.every(Boolean)) {
          block.abilities = Object.fromEntries(ABILITY_ORDER.map((k, n) => [k, Number(cells[n])]));
        } else {
          errors.push('The ability scores need six numbers in the row under STR to CHA');
        }
      }
      continue;
    }
    const scores = block.abilities ? null : SCORE_LINE.exec(raw.replace(/\*/g, '').replace(/\s+/g, ' '));
    if (scores && scores.index === 0) {
      block.abilities = Object.fromEntries(ABILITY_ORDER.map((k, n) => [k, Number(scores[n + 1])]));
      continue;
    }
    if (PLAIN_ARMOR_CLASS.test(raw)) plainArmorClass = true;
    const line = plainLatex(raw.replace(/^[-*]\s+(?=\*\*)/, ''));

    // Lore between the heading and the line of size and type.
    if (i < typeAt) {
      const goesOn = i > start && lines[i - 1].trim() !== '' && described.length > 0;
      const words = plainEmphasis(line);
      if (goesOn) described[described.length - 1] += `\n${words}`;
      else described.push(words);
      continue;
    }
    if (i === typeAt) {
      typeLine = line.slice(1, -1).trim();
      continue;
    }
    if (isObject && !typeLine && armorClasses === 0 && SIZE_FIRST.test(line) && /\bobject\b/i.test(line)) {
      typeLine = line;
      continue;
    }
    const objectField = isObject ? (/^[A-Z][A-Za-z ]+:/.test(line) ? COLON_FIELD : BARE_FIELD).exec(line) : null;
    if (objectField?.index === 0) {
      readFields(objectField[1], line.slice(objectField[0].length), line[objectField[0].trimEnd().length - 1] === ':' ? COLON_FIELD : BARE_FIELD);
      continue;
    }

    // A spell list set as bullets with a bold label ("- **3/day each:** a, b") goes on with the trait before it.
    const spellRow = at.last ? SPELL_LIST_BULLET.exec(raw) : null;
    if (spellRow && SPELL_LIST_LABEL.test(spellRow[1])) {
      at.last!.parts.push(plainEmphasis(`${spellRow[1].trim()}: ${spellRow[2].trim()}`));
      continue;
    }

    const bold = BOLD_START.exec(line);
    if (bold) {
      const inner = bold[1].trim();
      const written = bold[2].replace(/^:\s*/, '').trim();
      const rest = plainEmphasis(written);
      const named = inner.endsWith('.') ? inner.slice(0, -1).trim() : inner;
      // "Lost, Friend?" is a name too, and one in bold italics with a comma, whatever it ends in.
      if (/[.?!]$/.test(inner) || (line.startsWith('***') && inner.includes(','))) {
        addEntry(section.prefix + named, rest);
        continue;
      }
      const label = inner.replace(/:$/, '').trim();
      const key = label.toLowerCase();
      if (!rest && !TEXT_FIELDS[key] && !OTHER_FIELDS.has(key)) {
        const known = sectionOf(label);
        if (known) {
          enterSection(known);
          continue;
        }
        warnings.push(`Stopped reading at line ${i + 1}: "${label}" is not a stat block section`);
        break;
      }
      if ((key === 'hit' || key === 'hit or miss' || key === 'miss') && at.last?.parts.length) {
        // An attack's "Hit:" printed as a paragraph of its own goes on with the attack.
        at.last.parts[at.last.parts.length - 1] += ` ${label}: ${rest}`;
        continue;
      }
      if (TEXT_FIELDS[key] || OTHER_FIELDS.has(key)) readFields(label, written, NEXT_BOLD_FIELD);
      // A row of a roll table in bold, "**11-14:** One leg is lost.", goes on with the entry that asks for the roll.
      else if (at.last && at.inSection && /^\d/.test(label)) at.last.parts.push(`${label}: ${rest}`);
      // A name without its full stop: an entry of its section; before the scores, more likely a field of the book's own.
      else if (at.last || section.list !== 'traits') {
        addEntry(section.prefix + label, rest.replace(/^[.:]\s*/, ''));
        if (!label.includes(',')) warnings.push(`"${label}": a name without a full stop, read as an entry`);
      }
      else readField(label, rest);
      continue;
    }

    // A plain paragraph: part of the entry before it, or a section's own words.
    const text = plainEmphasis(line);
    // A conversion that dropped a dash: "Languages" alone on its line says none.
    if (!at.last && /^Languages$/i.test(text)) {
      block.languages = '—';
      continue;
    }
    const plainChallenge = !challengeLine ? PLAIN_CHALLENGE.exec(text) : null;
    if (plainChallenge) {
      readChallenge(plainChallenge[1].trim());
      continue;
    }
    const attack = isObject ? PLAIN_ATTACK.exec(text) : null;
    if (attack) {
      addEntry(section.prefix + attack[1].trim(), attack[2].trim());
      continue;
    }
    // A conversion that lost the bold of an entry's name: "Name (Recharges after a Short or Long Rest). Words".
    const unbolded = PLAIN_ENTRY_NAME.exec(text);
    if (unbolded && !lists[section.list].some((e) => e.name === section.prefix + unbolded[1].trim())) {
      addEntry(section.prefix + unbolded[1].trim(), unbolded[2].trim());
      continue;
    }
    // A group whose own words call its options legendary actions: "Rally Actions".
    if (section.isGroup && !at.inSection && /\blegendary actions?\b/i.test(text)) section = { list: 'legendaryActions', label: section.label, prefix: '' };
    if (offer?.open) {
      // The words of an option whose name stood alone on its line.
      offer.entry.parts[offer.entry.parts.length - 1] += ` ${text}`;
      offer.open = false;
    } else if (at.last && at.inSection) {
      at.last.parts.push(text);
    } else {
      addEntry(section.label, text);
    }
  }

  trimTail();

  const finish: OpenBlock['finish'] = (lore, assigned, objects) => {
    if (armorClasses === 0) {
      return { status: 'skipped', line: headingLine, name, reason: plainArmorClass ? SKIPPED_ONE_LINE_FORMAT : SKIPPED_NO_ARMOR_CLASS };
    }
    if (endedAt !== null) warnings.splice(endedAt, 0, ...textAfter(assigned, objects));
    warnings.unshift(...(lore?.warnings ?? []));
    // A lair section read after the block wins over one from elsewhere.
    const givenLair = LAIR_LISTS.filter((key) => !lists[key].length && lore?.lair[key]);
    for (const key of givenLair) lists[key].push(lore!.lair[key]!);
    if (armorClasses > 1) errors.push(`There are ${armorClasses} Armor Class lines under one heading, and each stat block needs its own heading`);
    for (const { entry, names } of offers) {
      warnings.push(`"${entry.name}": read with the ${names.length === 1 ? 'entry' : `${names.length} entries`} under it as its options: ${names.map((n) => `"${n}"`).join(', ')}`);
    }
    if (isObject || /\bobject\b/i.test(typeLine ?? '')) {
      // An object has neither; the stat block needs both.
      if (!block.abilities && !errors.length) {
        block.abilities = Object.fromEntries(ABILITY_ORDER.map((k) => [k, 10]));
        warnings.push('An object with no ability scores: stored with 10 in each, a modifier of 0');
      }
      block.speed ??= '0 ft.';
    } else {
      if (!challengeLine) warnings.push('No Challenge line: stored without a rating');
      if (!lists.actions.length) warnings.push('No actions: check the book');
    }
    if (!block.abilities) errors.push('The table of ability scores (STR to CHA) is missing');
    if (!hpLine) warnings.push('No Hit Points line: stored without a number');
    if (block.speed === undefined) errors.push('The Speed is missing');

    const type = typeLine ? splitTypeLine(typeLine) : null;
    if (!type) warnings.push('No size and type line');
    if (type) {
      block.creatureType = type.creatureType;
      if (type.alignment) block.alignment = type.alignment;
    }
    if (pb !== null && pb !== proficiencyBonusForCR(block.challengeRating as string | undefined) && pb <= MAX_PROFICIENCY_BONUS) {
      block.proficiencies = { bonusOverride: pb };
    }
    for (const key of Object.keys(lists) as ListKey[]) {
      if (!lists[key].length) continue;
      block[key] = lists[key].map((e) => {
        const clean = cleanText(e.parts.join('\n'), doc.words);
        warnings.push(...clean.warnings.map((w) => `"${e.name}": ${w}`), ...(e.isField ? [] : finishedTextWarnings(clean.text, doc, e.name)));
        return { name: e.name, description: clean.text };
      });
    }
    // A companion's numbers that grow with its owner (utils/companionGrowth.ts); the trait stays as the book has it.
    const grows = (block.traits as Array<{ name: string; description: string }> | undefined)?.find((t) => GROWTH_TRAIT.test(t.name));
    if (grows) {
      const read = readGrowthText(grows.description);
      if (read.growth) block.growth = read.growth;
      warnings.push(...read.warnings.map((w) => `"${grows.name}": ${w}`));
    }
    // The lair was left out before it was kept: one too long for an entry is cut, never the creature refused for it.
    for (const key of LAIR_LISTS) {
      for (const e of (block[key] as Array<{ name: string; description: string }> | undefined) ?? []) {
        if (e.description.length <= STAT_BLOCK_LIMITS.maxEntryDescriptionLength) continue;
        e.description = cutText(e.description, STAT_BLOCK_LIMITS.maxEntryDescriptionLength);
        warnings.push(`"${e.name}": cut to ${STAT_BLOCK_LIMITS.maxEntryDescriptionLength} characters`);
      }
    }

    // Nor for a lair the file gives it elsewhere.
    if (givenLair.length && JSON.stringify(block).length > MAX_STAT_BLOCK_LENGTH) {
      for (const key of givenLair) delete block[key];
      warnings.push('Left out the lair: with it the stat block is too large');
    }

    const paragraphs = withoutRepeats([...(lore?.before ?? []), described.join('\n\n'), ...(lore?.after ?? []), ...(lore?.lairWords ?? []), ...(lore?.variants ?? [])]);
    if (paragraphs.length) {
      const whole = paragraphs.join('\n\n');
      let clean = checked.get(whole);
      if (!clean) {
        const { text, warnings: said } = cleanText(whole, doc.words);
        clean = { text, warnings: [...said.map((w) => `Description: ${w}`), ...finishedTextWarnings(text, doc, 'Description')] };
        checked.set(whole, clean);
      }
      warnings.push(...clean.warnings);
      block.description = cutText(clean.text, STAT_BLOCK_LIMITS.maxCreatureDescriptionLength);
      if (clean.text.length > STAT_BLOCK_LIMITS.maxCreatureDescriptionLength) warnings.push(`Description: cut to ${STAT_BLOCK_LIMITS.maxCreatureDescriptionLength} characters`);
      // As with the lair: the creature is never refused for what was left out before.
      if (JSON.stringify(block).length > MAX_STAT_BLOCK_LENGTH) {
        delete block.description;
        warnings.push('Left out the description: with it the stat block is too large');
      }
    }

    const sizeWord = type?.creatureType.split(/\s+/)[0] ?? '';
    const sizeName = Object.keys(SIZE_MAP).find((s) => s.toLowerCase() === sizeWord.toLowerCase());
    if (type && !sizeName) warnings.push(`Size "${sizeWord}" not known: placed as one square`);

    if (errors.length) return { status: 'error', line: headingLine, name, errors, warnings };

    const parsed = CreateCreatureSchema.safeParse({
      name,
      gameSystem: 'FIFTH_EDITION',
      challengeRating: block.challengeRating ?? null,
      creatureType: block.creatureType ?? null,
      alignment: block.alignment ?? null,
      statBlock: block,
      size: sizeName ? SIZE_MAP[sizeName] : { width: 1, height: 1 },
    });
    if (!parsed.success) {
      const messages = parsed.error.issues.map((issue) => (issue.path.length ? `${issue.path.map(String).join('.')}: ${issue.message}` : issue.message));
      return { status: 'error', line: headingLine, name, errors: messages, warnings };
    }
    return { status: 'creature', line: headingLine, name, creature: parsed.data as ReadCreature, warnings };
  };

  return {
    line: headingLine - 1,
    name,
    stop: i,
    isStatBlock: armorClasses > 0,
    isObject,
    legendary: lists.legendaryActions.length > 0,
    typeLine,
    ownLair: new Set(LAIR_LISTS.filter((key) => lists[key].length)),
    finish,
  };
}

interface Section {
  list: ListKey;
  label: string;
  /** What goes before the name of each of its entries. */
  prefix: string;
  /** A group of actions with a name of its own, "Juggler Actions". */
  isGroup?: boolean;
}

/** A section a bold line or `####` heading names, or null. "Actions for X" and "X Actions" group actions under X. */
function sectionOf(label: string): Section | null {
  const text = label.replace(/^\*\*|\*\*$/g, '').replace(/:$/, '').trim();
  const key = text.toLowerCase();
  if (SECTIONS[key]) return { list: SECTIONS[key], label: text, prefix: '' };
  const lair = lairSectionIn(text);
  if (lair) return { list: lair, label: text, prefix: '' };
  // The condition in the bracket goes before each of the section's names.
  const bracketed = BRACKETED_SECTION.exec(text);
  if (bracketed) return { list: SECTIONS[bracketed[1].toLowerCase()], label: bracketed[1], prefix: `${bracketed[2].trim()}: ` };
  if (LEGENDARY.test(text)) return { list: 'legendaryActions', label: text, prefix: '' };
  // Any other "… Actions" is a group of ordinary ones, unless its own words say otherwise.
  const group = /^actions for (.+)$/i.exec(text) ?? /^(\S.*) actions(?:\s*\([^()]*\))?$/i.exec(text);
  return group ? { list: 'actions', label: text, prefix: `${group[1].trim()}: `, isGroup: true } : null;
}

const headingLevel = (line: string): number => headingOf(line.trim())?.[1].length ?? 99;

/** What the file says of one stat block outside it. */
interface Lore {
  /** Words that go before the block's own description: of its group, its kind, then the creature itself. */
  before: string[];
  /** Words on the creature itself that stand after its block. */
  after: string[];
  lairWords: string[];
  lair: Partial<Record<LairList, Entry>>;
  /** Optional rules, each under its title in bold. */
  variants: string[];
  /** What was left out near the block. */
  warnings: string[];
}

/** The texts' paragraphs, without those an earlier text already has. */
function withoutRepeats(texts: string[]): string[] {
  const seen = new Set<string>();
  return texts.flatMap((text) => {
    const paragraphs = text.split('\n\n').filter((p) => p && !seen.has(p.replace(/\s+/g, ' ')));
    for (const p of paragraphs) seen.add(p.replace(/\s+/g, ' '));
    return paragraphs;
  });
}

/** A word of a name, as itself and as what it may be the plural of, in -s, -es and -ies. */
type Word = string[];
const wordOf = (word: string): Word => [
  word,
  ...(/.{2}ies$/.test(word) ? [`${word.slice(0, -3)}y`] : []),
  ...(/.(?:s|x|z|ch|sh|o)es$/.test(word) ? [word.slice(0, -2)] : []),
  ...(/.{2}[^s]s$/.test(word) || /.es$/.test(word) ? [word.slice(0, -1)] : []),
];

/** A name's words for matching: case, accents, punctuation and an article before it aside. */
function nameWords(name: string): Word[] {
  const words = name.split(/\s+/).map(normaliseCreatureName).filter(Boolean);
  return (words.length > 1 && /^(?:an?|the)$/.test(words[0]) ? words.slice(1) : words).map(wordOf);
}
/** The words of what a heading names, a bracket at its end dropped. */
const kindOf = (title: string): Word[] => nameWords(title.trim().replace(/\([^()]*\)$/, ''));
const keyOf = (kind: Word[]): string => kind.map((w) => w[0]).join(' ');

const sameWord = (a: Word, b: Word): boolean => a.some((x) => b.includes(x));
/** Whether `word` ends in `end` ("emberwyrm" in "wyrm"); one or two letters are too few to say so. */
const endsIn = (word: Word, end: Word): boolean => word.some((w) => end.some((e) => e.length > 2 && w.endsWith(e)));
/** Whether a creature's name holds a kind's in whole words, or with `orEnd` from the end of a word on. */
const holds = (name: Word[], kind: Word[], orEnd: boolean): boolean =>
  kind.length > 0 && name.some((_, at) => at + kind.length <= name.length
    && kind.every((word, n) => sameWord(name[at + n], word) || (orEnd && n === 0 && endsIn(name[at], word))));
/** How much a kind's name says, singular or plural alike. */
const lengthOf = (kind: Word[]): number => kind.reduce((sum, w) => sum + Math.min(...w.map((x) => x.length)), 0);
const isNamed = (name: Word[], kind: Word[]): boolean => name.length === kind.length && kind.every((word, n) => sameWord(name[n], word));

/** A stat block to be matched, and how much was told of it so far. */
interface NamedBlock extends OpenBlock {
  words: Word[];
  title: string;
  /** The chapter (the line of its `#` or `##` heading, -1 before the first) its block stands in. */
  chapter: number;
  /** The chapters of the headings outside the blocks, a lair's too, that have just its name. */
  ownHeadings: Set<number>;
  /** The length of its words so far, and their paragraphs. */
  told: number;
  seen: Set<string>;
}

interface Holders {
  /** The creatures whose name holds a kind's, in the file's order; through the end of a word only those with no heading of their own. */
  (kind: Word[]): NamedBlock[];
  /** The same for a lair with headings in these chapters, which reaches also a creature with its block or its own heading in one of them. */
  ofLair: (kind: Word[], chapters: Set<number>) => NamedBlock[];
  /** The creatures of just that name. */
  named: (kind: Word[]) => NamedBlock[];
  /** The creatures with this word anywhere in their name. */
  withWord: (word: Word) => NamedBlock[];
  /** The most words a name has, of those looked for in a title. */
  longest: number;
}

/** Looks creatures up by the words of their names and the ends of those, and a kind once. */
function holdersIn(creatures: NamedBlock[]): Holders {
  const byEnd = new Map<string, Set<number>>();
  creatures.forEach((c, n) => {
    for (const form of c.words.flat()) {
      for (let from = 0; from === 0 || from <= form.length - 3; from++) {
        const end = form.slice(from);
        const known = byEnd.get(end);
        if (known) known.add(n);
        else byEnd.set(end, new Set([n]));
      }
    }
  });
  const candidates = (kind: Word[]): NamedBlock[] =>
    [...new Set((kind[0] ?? []).flatMap((w) => [...(byEnd.get(w) ?? [])]))].sort((a, b) => a - b).map((n) => creatures[n]);
  const found = new Map<string, NamedBlock[]>();
  const holders = (kind: Word[]): NamedBlock[] => {
    const key = keyOf(kind);
    const known = found.get(key) ?? candidates(kind).filter((c) => holds(c.words, kind, !c.ownHeadings.size));
    found.set(key, known);
    return known;
  };
  const ofLair = (kind: Word[], chapters: Set<number>): NamedBlock[] =>
    candidates(kind).filter((c) => holds(c.words, kind, !c.ownHeadings.size || chapters.has(c.chapter) || [...c.ownHeadings].some((at) => chapters.has(at))));
  const byName = new Map<string, NamedBlock[]>();
  const named = (kind: Word[]): NamedBlock[] => {
    const key = keyOf(kind);
    const known = byName.get(key) ?? candidates(kind).filter((c) => isNamed(c.words, kind));
    byName.set(key, known);
    return known;
  };
  const byWord = new Map<string, NamedBlock[]>();
  const withWord = (word: Word): NamedBlock[] => {
    const known = byWord.get(word[0]) ?? candidates([word]).filter((c) => c.words.some((w) => sameWord(w, word)));
    byWord.set(word[0], known);
    return known;
  };
  return Object.assign(holders, { ofLair, named, withWord, longest: Math.min(MOST_WORDS, creatures.reduce((most, c) => Math.max(most, c.words.length), 0)) });
}

/** The words of a title, and of a name, that are looked at to find the one in the other. */
const MOST_WORDS = 20;

/**
 * Whom of `among` a variant's title names, or null: by the whole title, by the longest full name of a creature in it (and
 * then all that hold that name), by its first word.
 */
function variantTargets(title: Word[], among: Set<NamedBlock>, holders: Holders): NamedBlock[] | null {
  const ofThem = (found: NamedBlock[]) => found.filter((c) => among.has(c));
  const whole = ofThem(holders(title));
  if (whole.length) return whole;
  let inTitle: NamedBlock[] = [];
  let length = 0;
  const looked = Math.min(title.length, MOST_WORDS);
  for (let from = 0; from < looked; from++) {
    for (let to = from + 1; to <= Math.min(looked, from + holders.longest); to++) {
      const name = title.slice(from, to);
      if (lengthOf(name) < length) continue;
      if (!ofThem(holders.named(name)).length) continue;
      const found = ofThem([...new Set([...holders(name), ...holders.named(name)])]);
      inTitle = lengthOf(name) > length ? found : [...new Set([...inTitle, ...found])];
      length = lengthOf(name);
    }
  }
  if (inTitle.length) return inTitle;
  const first = title.length ? ofThem(holders.withWord(title[0])) : [];
  return first.length ? first : null;
}

/** "A Gloomwing's Lair", "The Gloomwings' Lair". */
const LAIR_HEADING = /^(?:(?:an?|the)\s+)?(\S.*?)(?:['’]s|(?<=s)['’])\s+lair$/i;

/** A heading outside the stat blocks and the lines under it, up to the next heading of any level. */
interface LoreSection {
  line: number;
  level: number;
  title: string;
  /** What a lair heading names, and what a variant's says after "Variant:". */
  lair?: string;
  variant?: string;
  /** Its lines by their index: its own words first (`list` null), then each lair section a line in it names. */
  parts: Array<{ list: LairList | null; label: string; lines: number[] }>;
  /** Whether it holds an Armor Class: a stat block in a format that is not read, never words on a creature. */
  stats: boolean;
  /** Whether a ### heading stands between the section before and this one. */
  afterBlock: boolean;
}

/** One kind's lair: every lair heading of its name, with the sections under them. */
interface Lair { kind: Word[]; chapters: Set<number>; sections: LoreSection[] }

function loreSections(lines: string[], blocks: OpenBlock[]): LoreSection[] {
  // A ### variant is read as a section, any other ### heading's words stay out.
  const stops = new Map(blocks.filter((b) => b.isStatBlock || !VARIANT_HEADING.test(b.name)).map((b) => [b.line, b.stop]));
  const sections: LoreSection[] = [];
  let open: LoreSection | null = null;
  let afterBlock = false;
  for (let i = 0; i < lines.length; i++) {
    const stop = stops.get(i);
    if (stop !== undefined) {
      open = null;
      afterBlock = true;
      i = stop - 1;
      continue;
    }
    const line = lines[i].trim();
    const heading = headingOf(line);
    if (heading) {
      const title = heading[2].replace(/\*+/g, '').trim().replace(SIDEBAR, '');
      const level = heading[1].length;
      const list = level === 4 ? lairSectionIn(title) : null;
      const variant = level === 3 || level === 4 ? VARIANT_HEADING.exec(title)?.[1] : undefined;
      const lair = level === 2 || level === 4 ? LAIR_HEADING.exec(title)?.[1] : undefined;
      open = { line: i, level, title, lair, variant, parts: [{ list, label: title, lines: [] }], stats: false, afterBlock };
      afterBlock = false;
      sections.push(open);
    } else if (open && line) {
      const list = open.variant ? null : lairListOf(line);
      if (list) open.parts.push({ list, label: line.replace(/\*+/g, '').trim(), lines: [i] });
      else open.parts.at(-1)!.lines.push(i);
      if (PLAIN_ARMOR_CLASS.test(line) || BOLD_ARMOR_CLASS.test(line)) open.stats = true;
    }
  }
  return sections;
}

/** The lines from the first to the last of `at` as Markdown paragraphs, page markers and rules taken out. */
const proseOf = (lines: string[], at: number[]): string =>
  at.length === 0 ? '' : plainLatex(lines.slice(at[0], at.at(-1)! + 1).map((l) => l.trim()).filter((l) => !PAGE_MARKER.test(l) && !RULE.test(l)).join('\n'))
    .replace(/\n{3,}/g, '\n\n').trim();

/** A lair section's lines as readBlock keeps them, one per paragraph or bullet; a sentence a page marker broke is joined. */
const lairLines = (lines: string[], at: number[]): string[] =>
  at.length === 0 ? [] : withoutComments(lines.slice(at[0], at.at(-1)! + 1).map((l) => (RULE.test(l.trim()) ? '' : l)), false)
    .map((l) => l.trim())
    .filter((l) => l && !lairListOf(l))
    .map((l) => plainEmphasis(plainLatex(l.replace(/^[*+•]\s+/, '- ')).replace(/\*{2,3}([^*]+)\*{2,3}/g, '$1')));

/**
 * Which stat blocks the words outside them are about (Mistwarden, 2026-12-25).
 *
 * A lair ("A <name>'s Lair", a `##` or `####` heading, up to the next `##` or `###`) goes to the creatures whose name
 * holds <name> and which have legendary actions, or where none has, to those of just that name; of several lairs, a
 * creature takes the one with the longest name. A name is held in whole words, or from the end of one on ("Emberwyrm" and
 * a wyrm) by a creature that has no heading or lair of just its own name; for a lair in the same chapter also by one that
 * has. Its `####` sections that name a creature are words on that creature.
 *
 * Words under any other heading go to the creatures whose name holds the heading's (K); a `####` one reaches outside its
 * chapter only names that begin with it. Those under a `#` or `##` heading that is no creature's exact name go also to
 * the blocks that follow it, up to the next such heading or the first block outside K with a `#` or `##` heading of its
 * own name; K is then without the creatures before it. Where none of K follows in the chapter and one stands before it,
 * they go to K alone. A chapter without blocks ("Demons") goes also to the blocks after it, up to the next `#`, that
 * have its name as a tag of their type ("fiend (demon)").
 *
 * Optional rules ("Variant: ...", a `####` heading, or a `###` one with no Armor Class) go to the creatures the title names
 * (variantTargets), of those the `#` or `##` heading above them goes to, or of the whole file where that goes to nobody;
 * else, unless the title holds the name of that heading, to the creature whose own `####` heading stands nearest above;
 * else to all that heading goes to. `variants` are
 * the lines of the `###` ones whose words all went to a creature.
 */
function assignLore(lines: string[], blocks: OpenBlock[]): { lore: Map<number, Lore>; assigned: Set<number>; variants: Set<number> } {
  const lore = new Map<number, Lore>();
  const assigned = new Set<number>();
  const loreOf = (block: { line: number }): Lore => {
    const known = lore.get(block.line) ?? { before: [], after: [], lairWords: [], lair: {}, variants: [], warnings: [] };
    lore.set(block.line, known);
    return known;
  };
  const creatures: NamedBlock[] = blocks.filter((b) => b.isStatBlock).map((b) => ({
    ...b, words: nameWords(b.name), title: b.name.replace(/\*+/g, '').trim().toLowerCase(), chapter: -1, ownHeadings: new Set(), told: 0, seen: new Set(),
  }));
  const titles = new Set(creatures.map((c) => c.title));
  /** The place in `creatures` of the first one at or after a line. */
  const firstFrom = (line: number): number => {
    let [low, high] = [0, creatures.length];
    while (low < high) {
      const mid = (low + high) >> 1;
      if (creatures[mid].line < line) low = mid + 1;
      else high = mid;
    }
    return low;
  };
  const sections = loreSections(lines, blocks);
  const holders = holdersIn(creatures);
  const isChapter = (s: LoreSection): boolean => s.level <= 2 && !s.lair;
  const chapterLines = sections.filter(isChapter).map((s) => s.line);
  /** The chapter each section stands in, a chapter's heading in its own. */
  const chapterOf = new Map<LoreSection, number>();
  let open = -1;
  for (const s of sections) {
    if (isChapter(s)) open = s.line;
    chapterOf.set(s, open);
  }
  let at = -1;
  for (const c of creatures) {
    while (at + 1 < chapterLines.length && chapterLines[at + 1] < c.line) at++;
    c.chapter = at < 0 ? -1 : chapterLines[at];
  }
  /** Whom a `####` heading names: outside its own chapter only those whose name begins with its words. */
  const under4 = new Map<string, NamedBlock[]>();
  const namedBy = (s: LoreSection): NamedBlock[] => {
    const kind = kindOf(s.title);
    if (s.level !== 4) return holders(kind);
    const chapter = chapterOf.get(s)!;
    const key = `${chapter} ${keyOf(kind)}`;
    const known = under4.get(key) ?? holders(kind).filter((c) => c.chapter === chapter || kind.every((word, n) => n < c.words.length && sameWord(c.words[n], word)));
    under4.set(key, known);
    return known;
  };
  // Before any heading is matched: a creature with one of its own takes nothing through the end of a word.
  for (const s of sections) {
    if (s.level === 3 || s.level > 4 || s.variant || lairSectionIn(s.title)) continue;
    const kind = kindOf(s.lair ?? s.title);
    for (const c of holders.named(kind)) c.ownHeadings.add(chapterOf.get(s)!);
  }
  /** Add to a creature's words, unless they already fill a description twice over: what follows would be cut. */
  const room = STAT_BLOCK_LIMITS.maxCreatureDescriptionLength * 2;
  const isFull = (c: NamedBlock): boolean => c.told > room;
  const tell = (c: NamedBlock, list: 'before' | 'after' | 'lairWords' | 'variants', text: string) => {
    if (isFull(c)) return;
    const fresh = text.split('\n\n').filter((p) => !c.seen.has(p));
    if (!fresh.length) return;
    for (const p of fresh) {
      c.seen.add(p);
      c.told += p.length;
    }
    loreOf(c)[list].push(text);
  };
  const proseAt = (at: number[]): string => cutText(proseOf(lines, at), room + 1);
  /** The sections whose heading was matched to a creature. */
  const matched = new Map<LoreSection, NamedBlock[]>();

  // The lairs, each with the sections under its heading.
  const lairs: Lair[] = [];
  const lairsByWord = new Map<string, Lair[]>();
  const inSomeLair = new Set<LoreSection>();
  let inLair: Lair | null = null;
  for (const section of sections) {
    if (section.level <= 3 || section.afterBlock) inLair = null;
    if (section.lair) {
      const kind = kindOf(section.lair);
      inLair = kind[0]?.flatMap((w) => lairsByWord.get(w) ?? []).find((l) => isNamed(l.kind, kind)) ?? null;
      if (!inLair) {
        lairs.push(inLair = { kind, chapters: new Set(), sections: [] });
        for (const w of kind[0] ?? []) lairsByWord.set(w, [...(lairsByWord.get(w) ?? []), inLair]);
      }
    }
    if (section.lair) inLair?.chapters.add(chapterOf.get(section)!);
    if (!inLair || section.level > 4 || section.variant) continue;
    if (!section.lair && !section.parts[0].list && namedBy(section).length) continue;
    inSomeLair.add(section);
    inLair.sections.push(section);
  }
  const lairOf = new Map<NamedBlock, Lair>();
  for (const lair of lairs) {
    for (const c of holders.ofLair(lair.kind, lair.chapters)) {
      const other = lairOf.get(c);
      if (!other || lengthOf(lair.kind) > lengthOf(other.kind)) lairOf.set(c, lair);
    }
  }
  const dwellers = new Map<Lair, NamedBlock[]>();
  for (const [c, lair] of lairOf) {
    const all = dwellers.get(lair);
    if (all) all.push(c);
    else dwellers.set(lair, [c]);
  }
  /** Each lair's words for the descriptions, told after the lore. */
  const lairTexts: Array<{ to: NamedBlock[]; texts: string[] }> = [];
  for (const [lair, all] of dwellers) {
    const legendary = all.filter((c) => c.legendary);
    const targets = legendary.length ? legendary : all.filter((c) => isNamed(c.words, lair.kind));
    if (!targets.length) continue;
    const texts: string[] = [];
    // One entry for each of the two lists, also where the file has it in several pieces.
    const lists: Partial<Record<LairList, Entry & { length: number }>> = {};
    for (const section of lair.sections) {
      matched.set(section, targets);
      if (section.stats) continue;
      for (const part of section.parts) {
        const { list } = part;
        if (!list) {
          for (const n of part.lines) assigned.add(n);
          const text = proseAt(part.lines);
          if (text) texts.push(text);
          continue;
        }
        if (targets.every((c) => c.ownLair.has(list))) continue;
        for (const n of part.lines) assigned.add(n);
        if ((lists[list]?.length ?? 0) > STAT_BLOCK_LIMITS.maxEntryDescriptionLength * 2) continue;
        const entry = lairLines(lines, part.lines);
        if (!entry.length) continue;
        const known = lists[list] ??= { name: part.label.replace(/:$/, ''), parts: [], own: 0, length: 0 };
        for (const l of entry) {
          known.parts.push(l);
          known.length += l.length;
        }
      }
    }
    lairTexts.push({ to: targets, texts });
    for (const c of targets) for (const list of LAIR_LISTS) if (lists[list] && !c.ownLair.has(list)) loreOf(c).lair[list] = lists[list];
  }

  // The words on groups, kinds and single creatures.
  const chapterNames = new Set(sections.filter(isChapter).map((s) => s.title.toLowerCase()));
  /** For each section, the line of the next one that is a chapter. */
  const nextChapter: number[] = [];
  /** And of the next `#` heading. */
  const nextTop: number[] = [];
  for (let k = sections.length - 1, [next, top] = [lines.length, lines.length]; k >= 0; k--) {
    nextChapter[k] = next;
    nextTop[k] = top;
    if (isChapter(sections[k])) next = sections[k].line;
    if (sections[k].level === 1) top = sections[k].line;
  }
  /** The creatures by the tags in brackets of their type: "fiend (demon)". */
  const byTag = new Map<string, Array<{ tag: Word[]; creature: NamedBlock }>>();
  for (const creature of creatures) {
    for (const [, tags] of (creature.typeLine ?? '').matchAll(/\(([^()]*)\)/g)) {
      for (const tag of new Map(tags.split(',').map(nameWords).map((words) => [keyOf(words), words])).values()) {
        for (const form of tag[0] ?? []) {
          const known = byTag.get(form);
          if (known) known.push({ tag, creature });
          else byTag.set(form, [{ tag, creature }]);
        }
      }
    }
  }
  const taggedAs = (kind: Word[]): NamedBlock[] => [...new Set((kind[0] ?? []).flatMap((w) => byTag.get(w) ?? []).filter((t) => isNamed(t.tag, kind)).map((t) => t.creature))];
  const words: Array<{ line: number; sub: boolean; title: string; length: number; text: string; named: NamedBlock[]; group: NamedBlock[] }> = [];
  for (const [k, section] of sections.entries()) {
    const { level, line } = section;
    if (inSomeLair.has(section) || section.stats || level === 3 || level > 4 || section.variant || lairSectionIn(section.title) || (level === 4 && sectionOf(section.title))) continue;
    const kind = kindOf(section.title);
    const title = section.title.toLowerCase();
    let named = namedBy(section);
    /** The blocks that follow a group's heading and do not hold its name. */
    const group: NamedBlock[] = [];
    if (level <= 2 && !titles.has(title)) {
      const leads = named.some((c) => c.chapter === line);
      // A holder in an earlier chapter is another kind's where one follows here; where none does, the words come after their blocks.
      if (leads) named = named.filter((c) => c.line > line);
      if (leads || !named.length || named[0].line > line) {
        const holding = new Set(named);
        const first = firstFrom(line);
        for (let n = first; n < creatures.length && creatures[n].line < nextChapter[k]; n++) {
          if (holding.has(creatures[n])) continue;
          if (chapterNames.has(creatures[n].title)) break;
          group.push(creatures[n]);
        }
        // A family whose members have chapters of their own: known by the tag of their type.
        const none = first === creatures.length || creatures[first].line >= nextChapter[k];
        if (none) group.push(...taggedAs(kind).filter((c) => c.line > line && c.line < nextTop[k] && !holding.has(c)));
      }
    }
    if (!named.length && !group.length) continue;
    matched.set(section, group.length ? [...named, ...group] : named);
    for (const n of section.parts[0].lines) assigned.add(n);
    const text = proseAt(section.parts[0].lines);
    if (text) words.push({ line, sub: level > 2, title, length: lengthOf(kind), text, named, group });
  }
  // In a description's order: the group, then the more a heading says of a name, the closer it is to the creature itself.
  for (const w of words) for (const c of w.group) tell(c, 'before', w.text);
  words.sort((a, b) => a.length - b.length || Number(a.sub) - Number(b.sub) || a.line - b.line);
  for (const w of words) for (const c of w.named) if (!isFull(c) && c.title !== w.title) tell(c, 'before', w.text);
  const own = words.filter((w) => titles.has(w.title));
  for (const w of own) for (const c of w.named) if (c.title === w.title && w.line < c.line) tell(c, 'before', w.text);
  for (const w of own) for (const c of w.named) if (c.title === w.title && w.line > c.line) tell(c, 'after', w.text);
  for (const { to, texts } of lairTexts) {
    for (const c of to) {
      for (const text of texts) {
        if (isFull(c)) break;
        tell(c, 'lairWords', text);
      }
    }
  }

  // Optional rules, last in a description.
  const nobody: NamedBlock[] = [];
  /** For the creatures of each heading above one: whom a title is on. */
  const variantsOf = new Map<NamedBlock[], { among: Set<NamedBlock>; byTitle: Map<string, NamedBlock[] | null> }>();
  let chapter: LoreSection | undefined;
  /** The creatures whose own `####` heading stands nearest above, under the same heading. */
  let above = nobody;
  for (const section of sections) {
    if (section.level <= 2) {
      chapter = section;
      above = nobody;
    }
    if (section.level === 4 && !section.variant && !section.lair) {
      const own = holders.named(kindOf(section.title));
      if (own.length) above = own;
    }
    if (!section.variant || section.stats) continue;
    const at = section.parts[0].lines;
    const text = proseAt(at);
    if (!text) continue;
    const under = (chapter && matched.get(chapter)) ?? nobody;
    const known = variantsOf.get(under) ?? { among: new Set(under.length ? under : creatures), byTitle: new Map<string, NamedBlock[] | null>() };
    variantsOf.set(under, known);
    const kind = kindOf(section.variant);
    const key = keyOf(kind);
    if (!known.byTitle.has(key)) known.byTitle.set(key, variantTargets(kind, known.among, holders));
    // A title with the name of the heading above in it ("Rogue Modrons" under "Modrons") is on that whole group.
    const ofGroup = under.length > 0 && holds(kind.slice(0, MOST_WORDS), kindOf(chapter!.lair ?? chapter!.title), false);
    const targets = known.byTitle.get(key) ?? (above.length && !ofGroup ? above : under);
    if (!targets.length) continue;
    matched.set(section, targets);
    for (const n of at) assigned.add(n);
    for (const c of targets) if (!isFull(c)) tell(c, 'variants', `**${section.title}**\n\n${text}`);
  }

  // What stands before a family's blocks and went to nobody: the first of them says so.
  /** For each line, the next heading of level 2 or above after it, and of level 3 or above. */
  const nextOf2: number[] = [];
  const nextOf3: number[] = [];
  for (let n = lines.length - 1, [at2, at3] = [lines.length, lines.length]; n >= 0; n--) {
    nextOf2[n] = at2;
    nextOf3[n] = at3;
    const level = headingLevel(lines[n]);
    if (level <= 2) at2 = n;
    if (level <= 3) at3 = n;
  }
  const isText = (n: number): boolean => {
    const line = lines[n].trim();
    return line !== '' && !HEADING.test(line) && !PAGE_MARKER.test(line) && !RULE.test(line);
  };
  const variants = new Set<number>();
  for (const section of matched.keys()) {
    if (section.level !== 3) continue;
    let n = section.line + 1;
    while (n < nextOf3[section.line] && (assigned.has(n) || !isText(n))) n++;
    if (n === nextOf3[section.line]) variants.add(section.line);
  }
  /** For each lair heading of a chapter's level, the first heading after it that is no lair's: a ### one starts its blocks. */
  const pastLairs = new Map<number, number>();
  for (const s of [...sections].reverse()) if (s.level <= 2 && s.lair) pastLairs.set(s.line, pastLairs.get(nextOf3[s.line]) ?? nextOf3[s.line]);
  /** The chapters without blocks before a creature that went to nobody: told in one line. */
  const rulesBefore = new Map<NamedBlock, string[]>();
  for (const [k, section] of sections.entries()) {
    if (section.level > 2) continue;
    const stretch = nextOf3[section.line];
    const under = [section];
    for (let n = k + 1; n < sections.length && sections[n].line < stretch; n++) under.push(sections[n]);
    const isLeft = (s: LoreSection) => s.parts.some((p) => p.lines.some((n) => !assigned.has(n) && isText(n)));
    const left = under.filter(isLeft);
    if (!left.length || under.some((s) => s.stats)) continue;
    const first = pastLairs.get(stretch) ?? stretch;
    const end = first < lines.length && headingLevel(lines[first]) === 3 ? nextOf2[first] : first;
    const next = creatures[firstFrom(first)];
    // A lair after its blocks is told of by the one before it, a chapter without blocks by the next one under the same `#`.
    const following = creatures[firstFrom(section.line)];
    const isRules = !(next && next.line < end) && !left.some((s) => inSomeLair.has(s));
    const at = next && next.line < end ? next
      : left.some((s) => inSomeLair.has(s)) ? creatures[firstFrom(section.line) - 1]
        : isChapter(section) && !matched.has(section) && isLeft(section) && following?.line < nextTop[k] ? following : undefined;
    if (!at) continue;
    if (isRules) {
      const known = rulesBefore.get(at);
      if (known) known.push(section.title);
      else rulesBefore.set(at, [section.title]);
      continue;
    }
    loreOf(at).warnings.push(matched.has(section)
      ? `Left out the lair or other sections of the introduction under "${section.title}"`
      : `Left out the introduction under "${section.title}": the heading does not say which creatures it describes`);
  }
  for (const [at, titled] of rulesBefore) {
    loreOf(at).warnings.push(titled.length === 1
      ? `Left out the introduction under "${titled[0]}": the heading does not say which creatures it describes`
      : `Left out the introductions under ${titled.length} headings that do not say which creatures they describe: ${titled.slice(0, 3).map((t) => `"${t}"`).join(', ')}${titled.length > 3 ? ' and more' : ''}`);
  }
  return { lore, assigned, variants };
}

/** Every stat block in `markdown`, or under one heading of it. */
export function readStatBlockMarkdown(markdown: string, options: MarkdownReadOptions = {}): MarkdownReadResult {
  const lines = withoutComments(markdown.replace(/^\uFEFF/, '').split(/\r?\n/), true);
  const doc = docWords(markdown);
  let from = 0;
  let to = lines.length;
  if (options.onlyUnderHeading?.trim()) {
    const wanted = options.onlyUnderHeading.replace(/^#+\s*/, '').trim().toLowerCase();
    const at = lines.findIndex((l) => headingOf(l.trim())?.[2].toLowerCase() === wanted);
    if (at < 0) throw new HeadingNotFoundError(`The file has no heading "${options.onlyUnderHeading.trim()}"`);
    const level = headingOf(lines[at].trim())![1].length;
    from = at + 1;
    const next = lines.findIndex((l, n) => n > at && (headingOf(l.trim())?.[1].length ?? 99) <= level);
    if (next >= 0) to = next;
  }

  // The whole file's blocks, also where only a part's are asked for: the words on them may stand anywhere in it.
  const blocks = new Map<number, OpenBlock>();
  const checked = new Map<string, CheckedText>();
  for (let i = 0; i < lines.length; i++) {
    const heading = headingOf(lines[i].trim());
    if (!heading) continue;
    // An object's heading may be of any level.
    const isObject = isObjectAt(lines, i);
    if (heading[1].length !== 3 && !isObject) continue;
    const block = readBlock(lines, i + 1, i >= from && i < to ? to : lines.length, heading[2], i + 1, doc, checked, isObject);
    blocks.set(i, block);
    i = block.stop - 1;
  }
  const { lore, assigned, variants } = assignLore(lines, [...blocks.values()]);
  // Read as blocks of their own: not text left out after the block before them.
  const objects = new Set([...blocks.values()].flatMap((b) => (b.isObject ? [b.line] : [])));
  for (const at of objects) for (let n = at; n < blocks.get(at)!.stop; n++) assigned.add(n);
  const rows: MarkdownBlockRow[] = [];
  let armorClassLines = 0;
  for (let i = from; i < to; i++) {
    const raw = lines[i].trim();
    if (BOLD_ARMOR_CLASS.test(raw)) armorClassLines++;
    const heading = headingOf(raw);
    const block = blocks.get(i);
    if (block) {
      const { stop } = block;
      if (block.isObject) armorClassLines++;
      // A variant given to its creatures is no heading left out.
      if (!variants.has(i)) rows.push(block.finish(lore.get(i), assigned, objects));
      for (let n = i + 1; n < stop; n++) if (BOLD_ARMOR_CLASS.test(lines[n].trim())) armorClassLines++;
      i = stop - 1;
      continue;
    }
    if (heading && heading[1].length === 2) {
      // An older block: a ## heading, its fields unbolded on one line.
      let next = i + 1;
      while (next < to && !HEADING.test(lines[next].trim())) next++;
      const body = lines.slice(i + 1, next);
      if (body.some((l) => PLAIN_ARMOR_CLASS.test(l.trim()))) rows.push({ status: 'skipped', line: i + 1, name: heading[2], reason: SKIPPED_ONE_LINE_FORMAT });
      continue;
    }
    if (BOLD_ARMOR_CLASS.test(raw)) rows.push({ status: 'skipped', line: i + 1, name: `(line ${i + 1})`, reason: SKIPPED_OUTSIDE_BLOCK });
  }
  return { rows, armorClassLines };
}
