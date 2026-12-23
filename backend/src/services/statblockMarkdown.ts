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
 * they were left out before). So is a bold run-in paragraph after the last action
 * that is surely prose (isProse). The introduction of a family ("## Black Dragon",
 * its words, then "### Young Black Dragon" and so on) goes first into the
 * description of each, where every stat block under the heading carries its
 * name; else it is left out and the first of them says so. It ends at the first
 * `####` or lair section.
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
const isLairList = (list: ListKey): boolean => list === 'lairActions' || list === 'regionalEffects';

const ABILITY_ORDER = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const;

const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const PAGE_MARKER = /^<!--\s*p\.\s*\d+\s*-->$/i;
const RULE = /^(?:-{3,}|\*{3,}|_{3,})$/;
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

/** A word that only rules use, or any number. */
const RULES_WORDS = /\b(?:attacks?|hits?|DC|checks?|saves?|saving|actions?|reactions?|turns?|rounds?|targets?|creatures?|magic\w*|spells?|speed|moves?|regains?|recharges?|feet|ft|damage|AC|advantage|disadvantage|day|rest|dash|disengage|dodge|hide)\b|\d/i;

/**
 * Whether a "Name. text" after the actions is surely a bold run-in paragraph of the description: no word of the
 * rules, and not begun as a rule is ("The drake ...", "It ...").
 * shortcut: prose that uses such a word or begins so stays an entry, which the creature's controller sees; to keep
 * it apart, a file puts it under the family's heading.
 */
const isProse = ({ name, parts }: Entry): boolean => parts.length > 0 && !/[()]/.test(name)
  && !/^(?:The|It|Each|One|As|If|When|While)\b/.test(parts[0]) && !RULES_WORDS.test(parts.join(' '));

/** One block's lines, from the line after its heading. Returns the row and the index it stopped at. */
function readBlock(lines: string[], start: number, end: number, name: string, headingLine: number, doc: DocWords, family?: Family): { row: MarkdownBlockRow; stop: number } {
  const warnings: string[] = [];
  if (family?.warning) warnings.push(family.warning);
  /** The paragraphs of the creature's description, the family's introduction first. */
  const described: string[] = family?.text ? [family.text] : [];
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
    // Bold run-in prose after the last action ("**Lonely Hunters.** ...") is description too, never a trait.
    const prose: string[] = [];
    let count = 0;
    const list = lists[section.list];
    while (section.list !== 'traits' && at.inSection && list.length > 1 && isProse(list[list.length - 1])) {
      const { name: title, parts } = list.pop()!;
      prose.unshift(`**${title}.** ${parts.join('\n\n')}`);
      count += parts.length;
      at.last = list[list.length - 1];
    }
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
    const trailing = [...entry.parts.splice(entry.own + keep), ...prose];
    const left = tail.length - keep + count;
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

  /** Say so where words stand between the line the block ends at and the next block or chapter. */
  const warnOfTextAfter = () => {
    for (let n = i; n < end && headingLevel(lines[n]) > 3; n++) {
      const line = lines[n].trim();
      if (!line || PAGE_MARKER.test(line) || RULE.test(line) || HEADING.test(line)) continue;
      warnings.push(`Stopped reading at line ${i + 1}: the text after it is left out`);
      return;
    }
  };

  for (; i < end; i++) {
    const raw = lines[i].trim();
    if (!raw) continue;
    const heading = HEADING.exec(raw);
    if (heading) {
      const known = heading[1].length === 4 ? sectionOf(heading[2]) : null;
      if (!known) {
        warnOfTextAfter();
        break;
      }
      enterSection(known);
      continue;
    }
    if (PAGE_MARKER.test(raw) || RULE.test(raw)) {
      warnOfTextAfter();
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

  if (boldArmorClass === 0) {
    return { row: { status: 'skipped', line: headingLine, name, reason: plainArmorClass ? SKIPPED_ONE_LINE_FORMAT : SKIPPED_NO_ARMOR_CLASS }, stop: i };
  }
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
  for (const key of ['lairActions', 'regionalEffects'] as const) {
    for (const e of (block[key] as Array<{ name: string; description: string }> | undefined) ?? []) {
      if (e.description.length <= STAT_BLOCK_LIMITS.maxEntryDescriptionLength) continue;
      e.description = cutText(e.description, STAT_BLOCK_LIMITS.maxEntryDescriptionLength);
      warnings.push(`"${e.name}": cut to ${STAT_BLOCK_LIMITS.maxEntryDescriptionLength} characters`);
    }
  }

  if (described.length) {
    const clean = cleanText(described.join('\n\n'), doc.words);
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

  if (errors.length) return { row: { status: 'error', line: headingLine, name, errors, warnings }, stop: i };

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
    return { row: { status: 'error', line: headingLine, name, errors: messages, warnings }, stop: i };
  }
  return { row: { status: 'creature', line: headingLine, name, creature: parsed.data as ReadCreature, warnings }, stop: i };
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

/** A family's introduction for one of its stat blocks, and what to tell of it. */
interface Family { text?: string; warning?: string }

const headingLevel = (line: string): number => HEADING.exec(line.trim())?.[1].length ?? 99;
/** A name's words between spaces, to look for one name in another. */
const wordsOf = (name: string): string => ` ${name.split(/\s+/).map(normaliseCreatureName).filter(Boolean).join(' ')} `;

/**
 * The introductions families share, by the line of each stat block's heading: the words under a `#` or `##` heading
 * that come before its `###` blocks. Each block gets them where every stat block under the heading carries the
 * heading's name; else only the first is told they were left out. They end at the first `####` or lair section: a
 * lair's words never go to the members, and the first of them is told of them.
 */
function familyIntroductions(lines: string[]): Map<number, Family> {
  const found = new Map<number, Family>();
  const nextAtMost = (from: number, level: number): number => {
    const at = lines.findIndex((l, n) => n > from && headingLevel(l) <= level);
    return at < 0 ? lines.length : at;
  };
  for (let i = 0; i < lines.length; i++) {
    const heading = HEADING.exec(lines[i].trim());
    if (!heading || heading[1].length > 2) continue;
    const first = nextAtMost(i, 3);
    if (first === lines.length || headingLevel(lines[first]) !== 3) continue;
    const under = lines.slice(i + 1, first).map((l) => l.trim()).filter((l) => !PAGE_MARKER.test(l) && !RULE.test(l));
    const cut = under.findIndex((l) => headingLevel(l) === 4 || LAIR_SECTIONS[l.replace(/[*:]/g, '').trim().toLowerCase()]);
    const intro = cut < 0 ? under : under.slice(0, cut);
    const text = plainLatex(intro.join('\n')).replace(/\n{3,}/g, '\n\n').trim();
    // A block of the older format under the heading is no introduction.
    if ((!text && cut < 0) || under.some((l) => PLAIN_ARMOR_CLASS.test(l) || BOLD_ARMOR_CLASS.test(l))) continue;
    const end = nextAtMost(first, 2);
    const blocks: number[] = [];
    for (let n = first; n < end; n++) {
      if (headingLevel(lines[n]) === 3 && lines.slice(n + 1, Math.min(nextAtMost(n, 3), end)).some((l) => BOLD_ARMOR_CLASS.test(l.trim()))) blocks.push(n);
    }
    if (!blocks.length) continue;
    const family = wordsOf(heading[2]);
    if (blocks.every((n) => wordsOf(HEADING.exec(lines[n].trim())![2]).includes(family))) {
      for (const n of blocks) found.set(n, { text });
      if (cut >= 0) found.set(blocks[0], { text, warning: `Left out the lair or other sections of the introduction under "${heading[2]}"` });
    } else found.set(blocks[0], { warning: `Left out the introduction under "${heading[2]}": the heading does not say which creatures it describes` });
  }
  return found;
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

  const families = familyIntroductions(lines);
  const rows: MarkdownBlockRow[] = [];
  let armorClassLines = 0;
  for (let i = from; i < to; i++) {
    const raw = lines[i].trim();
    if (BOLD_ARMOR_CLASS.test(raw)) armorClassLines++;
    const heading = HEADING.exec(raw);
    if (heading && heading[1].length === 3) {
      const { row, stop } = readBlock(lines, i + 1, to, heading[2], i + 1, doc, families.get(i));
      rows.push(row);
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
