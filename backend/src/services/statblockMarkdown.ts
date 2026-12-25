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
  /** How many bold Armor Class lines the part read holds: each is one row, a creature or refused. */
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
/** A Challenge line a conversion left unbolded: "Challenge 1/2 (100 XP)", the XP making it one. Added for Mistwarden on 2026-12-18. */
const PLAIN_CHALLENGE = /^Challenge(?: Rating)?:?\s+(\d+(?:\/\d+)?\s*\(\s*[\d,]+\s*XP\s*\).*)$/i;

const SECTIONS: Record<string, ListKey> = {
  actions: 'actions',
  'bonus actions': 'bonusActions',
  reactions: 'reactions',
  'legendary actions': 'legendaryActions',
};
/** The creature's lair, which follows its stat block. */
const LAIR_SECTIONS: Record<string, ListKey> = { 'lair actions': 'lairActions', 'regional effects': 'regionalEffects' };
const LAIR_LISTS = ['lairActions', 'regionalEffects'] as const;
type LairList = (typeof LAIR_LISTS)[number];
const isLairList = (list: ListKey): boolean => (LAIR_LISTS as readonly ListKey[]).includes(list);
/** The lair section a line alone names, as a heading's text or a bold line: "Lair Actions", "**Regional Effects**". */
const lairListOf = (line: string): LairList | null => (LAIR_SECTIONS[line.replace(/[*:]/g, '').trim().toLowerCase()] as LairList | undefined) ?? null;

const ABILITY_ORDER = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const;

const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const PAGE_MARKER = /^<!--\s*p\.\s*\d+\s*-->$/i;
const RULE = /^(?:-{3,}|\*{3,}|_{3,})$/;
/** Optional rules in a box of their own, never a section of the stat block: "Variant: Moulting Gloomwings". */
const VARIANT_HEADING = /^\**Variant:\**\s*(\S.*)$/i;
const PLAIN_ENTRY_NAME = /^([A-Z][A-Za-z' -]{0,60}\((?:[^)]*;\s*)?(?:Recharges? [^)]*|Costs? \d+ Actions?|\d+\/Day)\))\.\s+(\S.*)$/;
const SPELL_LIST_BULLET = /^[-*]\s+\*\*([^*]+?):?\*\*:?\s*(.+)$/;
const SPELL_LIST_LABEL = /\bat will\b|\/day\b|\bper day\b|\b\d+(?:st|nd|rd|th) level\b|\bcantrips?\b|\bslots?\b/i;
const BOLD_ARMOR_CLASS = /^(?:[-*]\s+)?\*\*Armor Class:?\*\*/i;
const PLAIN_ARMOR_CLASS = /^Armor Class:?\s+\d/i;
/** A bold run at the start of a line, and the rest: `**Label**`, `**Label:**`, `***Name.***`. */
const BOLD_START = /^\*{2,3}([^*]+?)\*{2,3}\s*(.*)$/;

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

interface Entry { name: string; parts: string[]; /** How many parts stood on the name's own line. */ own: number }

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
  /** Whether it is a stat block: it has a bold Armor Class. */
  isStatBlock: boolean;
  legendary: boolean;
  /** Its own lair sections, read after its stat block. */
  ownLair: Set<ListKey>;
  /** Its row, with the words and the lair the file gives it elsewhere; `assigned` holds the indexes of all lines given to a creature. */
  finish: (lore: Lore | undefined, assigned: Set<number>) => MarkdownBlockRow;
}

/** One block's lines, from the line after its heading. */
function readBlock(lines: string[], start: number, end: number, name: string, headingLine: number, doc: DocWords): OpenBlock {
  const warnings: string[] = [];
  /** The paragraphs after the last entry that are the creature's description. */
  const described: string[] = [];
  const errors: string[] = [];
  const block: Record<string, unknown> = { gameSystem: 'FIFTH_EDITION' };
  const lists: Record<ListKey, Entry[]> = { traits: [], actions: [], bonusActions: [], reactions: [], legendaryActions: [], lairActions: [], regionalEffects: [] };
  let section: { list: ListKey; label: string; prefix: string } = { list: 'traits', label: 'Traits', prefix: '' };
  /** The entry last written, and whether the section has one yet. */
  const at: { last: Entry | null; inSection: boolean } = { last: null, inSection: false };
  let typeLine: string | null = null;
  let boldArmorClass = 0;
  let plainArmorClass = false;
  let pb: number | null = null;
  /** Whether the block has a Challenge line, a dash's included. */
  let challengeLine = false;
  let i = start;

  const readChallenge = (rest: string) => {
    challengeLine = true;
    // A dash means the book gives no rating (a sidekick, for one): the same as no Challenge line.
    if (/^[-—–]*$/.test(rest)) return;
    const cr = /^(\d+(?:\/\d+)?)\s*(?:\(\s*([\d,]+)\s*XP\s*\))?\s*(.*)$/i.exec(rest);
    if (!cr) errors.push(`Challenge: no rating in "${rest}"`);
    else {
      block.challengeRating = cr[1];
      if (cr[2]) block.xp = Number(cr[2].replace(/,/g, ''));
      if (cr[3]) warnings.push(`Challenge: kept "${cr[1]}${cr[2] ? ` (${cr[2]} XP)` : ''}", left out "${cr[3]}"`);
    }
  };

  const addEntry = (entryName: string, text: string) => {
    at.last = { name: entryName, parts: text ? [text] : [], own: text ? 1 : 0 };
    lists[section.list].push(at.last);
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
  };

  /** Where in the warnings the one about text after the block belongs, if it ended at a line that may have some. */
  let endedAt: number | null = null;
  /** Say so where words given to no creature stand between the line the block ends at and the next block or chapter. */
  const textAfter = (assigned: Set<number>): string[] => {
    let from = i;
    for (let n = i; n < end && headingLevel(lines[n]) > 3; n++) {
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
    const heading = HEADING.exec(raw);
    if (heading) {
      const known = heading[1].length === 4 && !VARIANT_HEADING.test(heading[2]) ? sectionOf(heading[2]) : null;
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
        const values = lines.slice(i + 1, end).map((l) => l.trim()).find((l) => l.startsWith('|') && !/^\|[\s:|-]+\|$/.test(l));
        const cells = values?.split('|').slice(1, -1).map((c) => /^(\d+)/.exec(c.trim())?.[1]);
        if (cells && cells.length === 6 && cells.every(Boolean)) {
          block.abilities = Object.fromEntries(ABILITY_ORDER.map((k, n) => [k, Number(cells[n])]));
        } else {
          errors.push('Ability scores: the row under STR … CHA does not hold six scores');
        }
      }
      continue;
    }
    if (PLAIN_ARMOR_CLASS.test(raw)) plainArmorClass = true;
    const line = plainLatex(raw.replace(/^[-*]\s+(?=\*\*)/, ''));

    if (!typeLine && boldArmorClass === 0 && /^[*_][^*_].*[*_]$/.test(line)) {
      typeLine = line.slice(1, -1).trim();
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
      const rest = plainEmphasis(bold[2].replace(/^:\s*/, '').trim());
      if (inner.endsWith('.')) {
        addEntry(section.prefix + inner.slice(0, -1).trim(), rest);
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
      if (key === 'armor class') {
        boldArmorClass++;
        const ac = /^(\d+)\s*(.*)$/.exec(rest);
        if (!ac) errors.push(`Armor Class: no number in "${rest}"`);
        else {
          block.ac = Number(ac[1]);
          const note = ac[2].replace(/^\((.*)\)$/, '$1').trim();
          if (note) block.armorDescription = note;
        }
      } else if (key === 'hit points') {
        const hp = /^(\d+)\s*(?:\(([^)]*)\))?/.exec(rest);
        if (!hp) errors.push(`Hit Points: no number in "${rest}"`);
        else {
          block.hpMax = Number(hp[1]);
          if (hp[2]?.trim()) block.hitDice = hp[2].trim();
        }
      } else if (key === 'saving throws') {
        const { values, unread } = readBonuses(rest, saveKey);
        if (Object.keys(values).length) block.savingThrows = values;
        if (unread.length) warnings.push(`Saving Throws: left out "${unread.join(', ')}"`);
      } else if (key === 'skills') {
        const { values, unread } = readBonuses(rest, (l) => normalizeSkillKey(l));
        if (Object.keys(values).length) block.skills = values;
        if (unread.length) warnings.push(`Skills: left out "${unread.join(', ')}"`);
      } else if (key === 'challenge' || key === 'challenge rating' || key === 'cr') {
        readChallenge(rest);
      } else if (key === 'proficiency bonus') {
        const m = /^\+?(\d+)/.exec(rest);
        if (m) pb = Number(m[1]);
      } else if (TEXT_FIELDS[key]) {
        if (key === 'languages' && /^[-—–]*$/.test(rest)) block.languages = '—';
        else if (rest) block[TEXT_FIELDS[key]] = rest;
      } else if (!OTHER_FIELDS.has(key)) {
        warnings.push(`Left out the field "${label}"`);
      }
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
    // A conversion that lost the bold of an entry's name: "Name (Recharges after a Short or Long Rest). Words".
    const unbolded = PLAIN_ENTRY_NAME.exec(text);
    if (unbolded && !lists[section.list].some((e) => e.name === section.prefix + unbolded[1].trim())) {
      addEntry(section.prefix + unbolded[1].trim(), unbolded[2].trim());
      continue;
    }
    if (at.last && at.inSection) {
      at.last.parts.push(text);
    } else {
      addEntry(section.label, text);
    }
  }

  trimTail();

  const finish: OpenBlock['finish'] = (lore, assigned) => {
    if (boldArmorClass === 0) {
      return { status: 'skipped', line: headingLine, name, reason: plainArmorClass ? SKIPPED_ONE_LINE_FORMAT : SKIPPED_NO_ARMOR_CLASS };
    }
    if (endedAt !== null) warnings.splice(endedAt, 0, ...textAfter(assigned));
    warnings.unshift(...(lore?.warnings ?? []));
    // A lair section read after the block wins over one from elsewhere.
    const givenLair = LAIR_LISTS.filter((key) => !lists[key].length && lore?.lair[key]);
    for (const key of givenLair) lists[key].push(lore!.lair[key]!);
    if (boldArmorClass > 1) errors.push(`${boldArmorClass} Armor Class lines under one heading: one stat block each`);
    if (!block.abilities) errors.push('Ability scores: no STR … CHA table');
    if (block.hpMax === undefined) errors.push('Hit Points: missing');
    if (block.speed === undefined) errors.push('Speed: missing');
    if (!challengeLine) warnings.push('No Challenge line: stored without a rating');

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
        warnings.push(...clean.warnings.map((w) => `"${e.name}": ${w}`), ...finishedTextWarnings(clean.text, doc, e.name));
        return { name: e.name, description: clean.text };
      });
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
      const clean = cleanText(paragraphs.join('\n\n'), doc.words);
      warnings.push(...clean.warnings.map((w) => `Description: ${w}`), ...finishedTextWarnings(clean.text, doc, 'Description'));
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
    isStatBlock: boldArmorClass > 0,
    legendary: lists.legendaryActions.length > 0,
    ownLair: new Set(LAIR_LISTS.filter((key) => lists[key].length)),
    finish,
  };
}

/** A section a bold line or `####` heading names, or null. "Actions for X" groups actions under X. */
function sectionOf(label: string): { list: ListKey; label: string; prefix: string } | null {
  const text = label.replace(/^\*\*|\*\*$/g, '').trim();
  const key = text.toLowerCase();
  if (SECTIONS[key]) return { list: SECTIONS[key], label: text, prefix: '' };
  if (LAIR_SECTIONS[key]) return { list: LAIR_SECTIONS[key], label: text, prefix: '' };
  const group = /^actions for (.+)$/i.exec(text);
  if (group) return { list: 'actions', label: text, prefix: `${group[1].trim()}: ` };
  // Any other "… Actions" but the lair's is taken in place of legendary actions.
  if (/^\S.* actions$/i.test(text)) return { list: 'legendaryActions', label: text, prefix: '' };
  return null;
}

const headingLevel = (line: string): number => HEADING.exec(line.trim())?.[1].length ?? 99;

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

/** A name's words for matching: case, accents, punctuation and an article before it aside. */
function nameWords(name: string): string[] {
  const words = name.split(/\s+/).map(normaliseCreatureName).filter(Boolean);
  return words.length > 1 && /^(?:an?|the)$/.test(words[0]) ? words.slice(1) : words;
}

/** A word and what it may be the plural of, in -s, -es and -ies. */
function singulars(word: string): string[] {
  return [
    word,
    ...(/.{2}ies$/.test(word) ? [`${word.slice(0, -3)}y`] : []),
    ...(/.(?:s|x|z|ch|sh|o)es$/.test(word) ? [word.slice(0, -2)] : []),
    ...(/.{2}[^s]s$/.test(word) || /.es$/.test(word) ? [word.slice(0, -1)] : []),
  ];
}
const sameWord = (a: string, b: string): boolean => singulars(a).some((x) => singulars(b).includes(x));
/** Whether `word` ends in `end` ("emberwyrm" in "wyrm"); one or two letters are too few to say so. */
const endsIn = (word: string, end: string): boolean => singulars(word).some((w) => singulars(end).some((e) => e.length > 2 && w.endsWith(e)));
/** Whether a creature's name holds a kind's, whole words or from the end of one on. */
const holds = (name: string[], kind: string[]): boolean =>
  kind.length > 0 && name.some((_, at) => at + kind.length <= name.length
    && kind.every((word, n) => sameWord(name[at + n], word) || (n === 0 && endsIn(name[at], word))));
/** How much a kind's name says, singular or plural alike. */
const lengthOf = (kind: string[]): number => kind.map((w) => Math.min(...singulars(w).map((x) => x.length))).reduce((a, b) => a + b, 0);
const isNamed = (name: string[], kind: string[]): boolean => name.length === kind.length && kind.every((word, n) => sameWord(name[n], word));

/** "A Gloomwing's Lair", "The Gloomwings' Lair". */
const LAIR_HEADING = /^(?:(?:an?|the)\s+)?(\S.*?)(?:['’]s|(?<=s)['’])\s+lair$/i;

/** A heading outside the stat blocks and the lines under it, up to the next heading of any level. */
interface LoreSection {
  line: number;
  level: number;
  title: string;
  /** Its lines by their index: its own words first (`list` null), then each lair section a line in it names. */
  parts: Array<{ list: LairList | null; label: string; lines: number[] }>;
  /** Whether it holds an Armor Class: a stat block in a format that is not read, never words on a creature. */
  stats: boolean;
  /** Whether a ### heading stands between the section before and this one. */
  afterBlock: boolean;
}

/** One kind's lair: every lair heading of its name, with the parts under them. */
interface Lair { kind: string[]; parts: LoreSection['parts'] }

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
    const heading = HEADING.exec(line);
    if (heading) {
      const title = heading[2].replace(/\*+/g, '').trim();
      const list = heading[1].length === 4 ? lairListOf(title) : null;
      open = { line: i, level: heading[1].length, title, parts: [{ list, label: title, lines: [] }], stats: false, afterBlock };
      afterBlock = false;
      sections.push(open);
    } else if (open && line) {
      const list = VARIANT_HEADING.test(open.title) ? null : lairListOf(line);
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
 * creature takes the one with the longest name. Its `####` sections that name a creature are words on that creature.
 *
 * Words under any other heading go to the creatures whose name holds the heading's (K). Those under a `#` or `##`
 * heading that is no creature's exact name and stands before all of K go also to the blocks that follow it, up to the
 * next such heading or the first block outside K with a `#` or `##` heading of its own name.
 *
 * Optional rules ("Variant: ...", a `####` heading, or a `###` one with no Armor Class) go to the creatures the `#` or
 * `##` heading above them goes to; of those, only to the ones whose name holds the variant's or, where none does, begins
 * with its first word. Where that heading goes to nobody, the names of the whole file are looked through. `variants` are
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
  const creatures = blocks.filter((b) => b.isStatBlock).map((b) => ({ ...b, words: nameWords(b.name), title: b.name.replace(/\*+/g, '').trim().toLowerCase() }));
  const sections = loreSections(lines, blocks);
  const kindOf = (title: string): string[] => nameWords(title.replace(/\s*\([^()]*\)$/, ''));
  const holders = (title: string) => creatures.filter((c) => holds(c.words, kindOf(title)));
  const lairName = (s: LoreSection): string | undefined => (s.level === 2 || s.level === 4 ? LAIR_HEADING.exec(s.title)?.[1] : undefined);
  /** The sections whose heading was matched to a creature. */
  const matched = new Map<LoreSection, typeof creatures>();
  const isVariant = (s: LoreSection): boolean => (s.level === 3 || s.level === 4) && VARIANT_HEADING.test(s.title);

  // The lairs, each with the sections under its heading.
  const lairs: Lair[] = [];
  const lairOfSection = new Map<LoreSection, Lair>();
  let inLair: Lair | null = null;
  for (const section of sections) {
    if (section.level <= 3 || section.afterBlock) inLair = null;
    const name = lairName(section);
    if (name) {
      const kind = kindOf(name);
      inLair = lairs.find((l) => isNamed(l.kind, kind)) ?? null;
      if (!inLair) lairs.push(inLair = { kind, parts: [] });
    }
    if (!inLair || section.level > 4 || isVariant(section)) continue;
    if (!name && !section.parts[0].list && holders(section.title).length) continue;
    lairOfSection.set(section, inLair);
    if (!section.stats) inLair.parts.push(...section.parts);
  }
  const dwellers = new Map<Lair, typeof creatures>();
  for (const c of creatures) {
    const own = lairs.filter((l) => holds(c.words, l.kind)).sort((a, b) => lengthOf(b.kind) - lengthOf(a.kind))[0];
    if (own) dwellers.set(own, [...(dwellers.get(own) ?? []), c]);
  }
  for (const [lair, all] of dwellers) {
    const legendary = all.filter((c) => c.legendary);
    const targets = legendary.length ? legendary : all.filter((c) => isNamed(c.words, lair.kind));
    if (!targets.length) continue;
    for (const [section, its] of lairOfSection) if (its === lair) matched.set(section, targets);
    for (const part of lair.parts) {
      const takers = targets.filter((c) => !part.list || !c.ownLair.has(part.list));
      if (takers.length) for (const n of part.lines) assigned.add(n);
      const text = part.list ? '' : proseOf(lines, part.lines);
      const entry = part.list ? lairLines(lines, part.lines) : [];
      for (const c of takers) {
        const given = loreOf(c);
        if (text) given.lairWords.push(text);
        if (!part.list || !entry.length) continue;
        // One entry for each of the two, also where the file has it in two pieces.
        const known = given.lair[part.list] ??= { name: part.label.replace(/:$/, ''), parts: [], own: 0 };
        known.parts.push(...entry);
      }
    }
  }

  // The words on groups, kinds and single creatures.
  const isChapter = (s: LoreSection): boolean => s.level <= 2 && !lairName(s);
  const chapterNames = new Set(sections.filter(isChapter).map((s) => s.title.toLowerCase()));
  /** For each section, the line of the next one that is a chapter. */
  const nextChapter: number[] = [];
  for (let k = sections.length - 1, next = lines.length; k >= 0; k--) {
    nextChapter[k] = next;
    if (isChapter(sections[k])) next = sections[k].line;
  }
  const given: Array<{ to: (typeof creatures)[number]; line: number; rank: number; level: number; text: string }> = [];
  for (const [k, section] of sections.entries()) {
    const { level, line, title } = section;
    if (lairOfSection.has(section) || section.stats || level === 3 || level > 4 || isVariant(section) || lairListOf(title) || (level === 4 && sectionOf(title))) continue;
    const kind = kindOf(title);
    const named = holders(title);
    let targets = named;
    if (level <= 2 && !creatures.some((c) => c.title === title.toLowerCase()) && !named.some((c) => c.line < line)) {
      const following = creatures.filter((c) => c.line > line && c.line < nextChapter[k]);
      const other = following.findIndex((c) => !named.includes(c) && chapterNames.has(c.title));
      const group = other < 0 ? following : following.slice(0, other);
      targets = creatures.filter((c) => named.includes(c) || group.includes(c));
    }
    if (!targets.length) continue;
    matched.set(section, targets);
    for (const n of section.parts[0].lines) assigned.add(n);
    const text = proseOf(lines, section.parts[0].lines);
    if (!text) continue;
    // The more a heading says of a name, the closer it is to the creature: group, kind, the creature itself.
    for (const to of targets) given.push({ to, line, level, text, rank: to.title === title.toLowerCase() ? Infinity : named.includes(to) ? lengthOf(kind) : 0 });
  }
  given.sort((a, b) => (a.rank !== b.rank ? a.rank - b.rank : Number(a.level > 2) - Number(b.level > 2) || a.line - b.line));
  for (const { to, line, rank, text } of given) loreOf(to)[rank === Infinity && line > to.line ? 'after' : 'before'].push(text);

  // Optional rules, last in a description.
  let chapter: LoreSection | undefined;
  for (const section of sections) {
    if (section.level <= 2) chapter = section;
    if (!isVariant(section) || section.stats) continue;
    const words = nameWords(VARIANT_HEADING.exec(section.title)![1].replace(/\s*\([^()]*\)$/, ''));
    const under = (chapter && matched.get(chapter)) ?? [];
    const among = under.length ? under : creatures;
    const named = among.filter((c) => holds(c.words, words));
    const narrowed = named.length ? named : among.filter((c) => words.length > 0 && c.words.length > 0 && sameWord(c.words[0], words[0]));
    const targets = narrowed.length ? narrowed : under;
    const at = section.parts[0].lines;
    const text = proseOf(lines, at);
    if (!targets.length || !text) continue;
    matched.set(section, targets);
    for (const n of at) assigned.add(n);
    for (const c of targets) loreOf(c).variants.push(`**${section.title}**\n\n${text}`);
  }

  // What stands before a family's blocks and went to nobody: the first of them says so.
  /** For each line, the next heading of `level` or above after it. */
  const nextAtMost = (level: number): number[] => {
    const next: number[] = [];
    for (let n = lines.length - 1, at = lines.length; n >= 0; n--) {
      next[n] = at;
      if (headingLevel(lines[n]) <= level) at = n;
    }
    return next;
  };
  const [nextOf2, nextOf3] = [nextAtMost(2), nextAtMost(3)];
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
  const sectionAt = new Map(sections.map((s) => [s.line, s]));
  for (const [k, section] of sections.entries()) {
    if (section.level > 2) continue;
    const stretch = nextOf3[section.line];
    const under = [section];
    for (let n = k + 1; n < sections.length && sections[n].line < stretch; n++) under.push(sections[n]);
    const isLeft = (s: LoreSection) => s.parts.some((p) => p.lines.some((n) => !assigned.has(n) && isText(n)));
    const left = under.filter(isLeft);
    if (!left.length || under.some((s) => s.stats)) continue;
    // The first heading after it that is no lair's: a ### one starts its blocks.
    let first = stretch;
    for (let s = sectionAt.get(first); s && lairName(s); s = sectionAt.get(first)) first = nextOf3[first];
    const end = first < lines.length && headingLevel(lines[first]) === 3 ? nextOf2[first] : first;
    // A lair after its blocks is told of by the one before it.
    const at = creatures.find((c) => c.line >= first && c.line < end) ?? (left.some((s) => lairOfSection.has(s)) ? creatures.filter((c) => c.line < section.line).at(-1) : undefined);
    if (!at) continue;
    loreOf(at).warnings.push(matched.has(section)
      ? `Left out the lair or other sections of the introduction under "${section.title}"`
      : `Left out the introduction under "${section.title}": the heading does not say which creatures it describes`);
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
    const at = lines.findIndex((l) => HEADING.exec(l.trim())?.[2].toLowerCase() === wanted);
    if (at < 0) throw new HeadingNotFoundError(`The file has no heading "${options.onlyUnderHeading.trim()}"`);
    const level = HEADING.exec(lines[at].trim())![1].length;
    from = at + 1;
    const next = lines.findIndex((l, n) => n > at && (HEADING.exec(l.trim())?.[1].length ?? 99) <= level);
    if (next >= 0) to = next;
  }

  // The whole file's blocks, also where only a part's are asked for: the words on them may stand anywhere in it.
  const blocks = new Map<number, OpenBlock>();
  for (let i = 0; i < lines.length; i++) {
    const heading = HEADING.exec(lines[i].trim());
    if (heading?.[1].length !== 3) continue;
    const block = readBlock(lines, i + 1, i >= from && i < to ? to : lines.length, heading[2], i + 1, doc);
    blocks.set(i, block);
    i = block.stop - 1;
  }
  const { lore, assigned, variants } = assignLore(lines, [...blocks.values()]);
  const rows: MarkdownBlockRow[] = [];
  let armorClassLines = 0;
  for (let i = from; i < to; i++) {
    const raw = lines[i].trim();
    if (BOLD_ARMOR_CLASS.test(raw)) armorClassLines++;
    const heading = HEADING.exec(raw);
    const block = blocks.get(i);
    if (block) {
      const { stop } = block;
      // A variant given to its creatures is no heading left out.
      if (!variants.has(i)) rows.push(block.finish(lore.get(i), assigned));
      for (let n = i + 1; n < stop; n++) if (BOLD_ARMOR_CLASS.test(lines[n].trim())) armorClassLines++;
      i = stop - 1;
      continue;
    }
    if (heading && heading[1].length === 2) {
      // An older block: a ## heading, its fields unbolded on one line.
      const next = lines.findIndex((l, n) => n > i && HEADING.test(l.trim()));
      const body = lines.slice(i + 1, next < 0 || next > to ? to : next);
      if (body.some((l) => PLAIN_ARMOR_CLASS.test(l.trim()))) rows.push({ status: 'skipped', line: i + 1, name: heading[2], reason: SKIPPED_ONE_LINE_FORMAT });
      continue;
    }
    if (BOLD_ARMOR_CLASS.test(raw)) rows.push({ status: 'skipped', line: i + 1, name: `(line ${i + 1})`, reason: SKIPPED_OUTSIDE_BLOCK });
  }
  return { rows, armorClassLines };
}
