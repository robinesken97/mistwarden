/**
 * What a 5E stat block's Spellcasting and Innate Spellcasting traits say, as
 * data: ability, save DC, attack bonus, caster level, the slots of each spell
 * level, and the spells at will and per day. Pure; what is spent lives on the
 * token (utils/creatureState.ts).
 *
 * The wording read is the SRD 5.1's (Monsters: Special Traits, and the
 * creature entries), with or without Markdown marks, line breaks and bullets.
 * A trait is read whole or not at all: any part that is not one of the known
 * sentences or lists leaves the trait out and is returned in `unread`, so no
 * count is shown that was guessed. A number the text does not give (a DC, an
 * attack bonus) is null, never worked out.
 */

import { dailyEntries, entriesOf } from './creatureActions';

export type CastingAbility = 'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha';

/** One spell of a list. `note`: its parenthetical restriction ("self only"). */
export interface CasterSpell { name: string; note?: string; /** Marked as cast on itself before combat. */ beforeCombat?: true }

/** The spells of one level of a Spellcasting trait. Level 0 is cantrips, which take no slot (`slots` null). */
export interface SpellLevel { level: number; slots: number | null; spells: CasterSpell[] }

export interface Spellcasting {
  /** The trait's name as the stat block has it. */
  trait: string;
  innate: boolean;
  ability: CastingAbility;
  saveDc: number | null;
  attackBonus: number | null;
  casterLevel: number | null;
  atWill: CasterSpell[];
  levels: SpellLevel[];
  /** Spells with uses a day, each counted on its own ("3/day each"). */
  perDay: Array<{ uses: number; spells: CasterSpell[] }>;
  /**
   * Set where the trait's name counts its uses ("Innate Spellcasting (1/Day)"):
   * the key those uses are kept under with the other "X/Day" entries, so they
   * are counted once.
   */
  dailyKey?: string;
}

const TRAIT = /^(?:(?:Innate|Shared)\s+)?Spellcasting\b/i;

const ABILITIES: Record<string, CastingAbility> = { strength: 'str', dexterity: 'dex', constitution: 'con', intelligence: 'int', wisdom: 'wis', charisma: 'cha' };

/** The heading of a spell list; a spell list runs from one to the next. */
const HEADING = /\bCantrips\s*\(\s*at will\s*\)\s*:|\b([1-9])(?:st|nd|rd|th)[\s-]+level\s*\(\s*(\d{1,2})\s+slots?\s*\)\s*:|\bAt will\s*:|\b(\d{1,2})\s*\/\s*day(?:\s+each)?\s*:/gi;

const BEFORE_COMBAT = /(?:\*\s*)?\bThe [a-z' -]+? casts these spells on (?:itself|himself|herself) before combat\.?/i;

/** The text on one line, without bold, underscores, headings and bullets. A `*` on a spell is left (spellsOf). */
function plain(text: string): string {
  return text
    .replace(/’/g, "'")
    .replace(/[‐-―−]/g, '-')
    .replace(/_+/g, '')
    .replace(/\*\*(?=\S)([^*\n]*[^*\s])\*\*/g, '$1')
    .replace(/(^|\s)(?:[*•·+-]|#{1,6})(?=\s)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Split at the commas that stand outside parentheses. */
const listed = (text: string): string[] => text.split(/,(?![^()]*\))/).map((p) => p.trim()).filter(Boolean);

const SPELL = /^([a-z][a-z' /-]*?)\s*(?:\(([^()]+)\))?$/i;

/** A list's spells, or the first item that is no spell name. */
function spellsOf(text: string, marked: boolean): CasterSpell[] | { bad: string } {
  const spells: CasterSpell[] = [];
  for (const item of listed(text.replace(/\.\s*$/, ''))) {
    // Asterisks in pairs are italics; one more at the end is the footnote's mark.
    const lead = /^\**/.exec(item)![0].length;
    const tail = /\**$/.exec(item)![0].length;
    const match = SPELL.exec(item.replace(/^\*+|\*+$/g, '').replace(/\*+(?=\s*\()/, '').trim());
    if (!match || match[1].split(/\s+/).length > 6) return { bad: item };
    spells.push({ name: match[1].toLowerCase(), ...(match[2] && { note: match[2].trim() }), ...(marked && tail > lead && { beforeCombat: true as const }) });
  }
  return spells.length ? spells : { bad: text.trim() };
}

interface Lead { ability?: CastingAbility; saveDc?: number; attackBonus?: number; casterLevel?: number; atWill: CasterSpell[]; cast: CasterSpell[] }

/** The sentences before the lists, each taken off the text where it is one of the SRD's; what is left was not read. */
function readLead(text: string): Lead & { rest: string } {
  const lead: Lead = { atWill: [], cast: [] };
  let rest = text.replace(/[*]/g, '');
  const take = (pattern: RegExp, keep: (m: RegExpExecArray) => boolean | void = () => undefined): void => {
    const match = pattern.exec(rest);
    if (match && keep(match) !== false) rest = `${rest.slice(0, match.index)} ${rest.slice(match.index + match[0].length)}`;
  };
  // A sentence's subject: "The acolyte", "The drow", "It", "She".
  const who = "(?:The [a-z' -]+?|It|She|He)";
  take(new RegExp(`\\b${who} is an? (\\d{1,2})(?:st|nd|rd|th)-level spellcaster\\.`, 'i'), (m) => { lead.casterLevel = Number(m[1]); });
  take(/\b(?:Its|His|Her|The [a-z' -]+?'s) (?:innate )?spell ?casting ability is (Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma)(?: \(spell save DC (\d{1,2})(?:, \+(\d{1,2}) to hit with spell attacks)?\))?(?:, and (?:it|she|he) needs only verbal components to cast its spells)?\./i, (m) => {
    lead.ability = ABILITIES[m[1].toLowerCase()];
    if (m[2]) lead.saveDc = Number(m[2]);
    if (m[3]) lead.attackBonus = Number(m[3]);
  });
  take(new RegExp(`\\b${who} requires no material components to cast its spells\\.`, 'i'));
  take(new RegExp(`\\b${who} can innately cast the following spells, requiring (?:no material components|only verbal components|no components)[:.]`, 'i'));
  // "The archmage can cast disguise self and invisibility at will and has the following wizard spells prepared:"
  take(new RegExp(`\\b${who} can cast ([a-z' /,-]+?) at will(?: and (?=has )|\\.)`, 'i'), (m) => {
    const spells = spellsOf(m[1].replace(/,? and /g, ', '), false);
    if ('bad' in spells) return false;
    lead.atWill.push(...spells);
    return true;
  });
  take(new RegExp(`(?:\\b${who} )?\\bhas (?:the )?following [a-z]+ spells prepared:`, 'i'));
  // A trait counted by its name: "The mephit can innately cast sleep (spell save DC 10), requiring no material components."
  take(new RegExp(`\\b${who} can innately cast ([a-z' /-]+?)(?: \\(spell save DC (\\d{1,2})\\))?, requiring no material components\\.`, 'i'), (m) => {
    const spells = spellsOf(m[1], false);
    if ('bad' in spells) return false;
    lead.cast.push(...spells);
    if (m[2]) lead.saveDc = Number(m[2]);
    return true;
  });
  return { ...lead, rest: rest.replace(/\s+/g, ' ').trim() };
}

/** One trait read, or the part of it that was not. `daily`: the count its name gives, where it has one. */
function readTrait(name: string, description: string, daily: { key: string; max: number } | undefined): Spellcasting | { unread: string } {
  if (/^Shared\b/i.test(name)) return { unread: name };
  if (!/^(?:Innate\s+)?Spellcasting(?:\s*\([^)]*\))*$/i.test(name)) return { unread: name };
  let text = plain(description);
  const marked = BEFORE_COMBAT.test(text);
  text = text.replace(BEFORE_COMBAT, ' ').trim();

  const headings = [...text.matchAll(HEADING)];
  // Italic or bold asterisks before the first heading are its own, not the lead's.
  const lead = readLead(text.slice(0, headings[0]?.index ?? text.length));
  if (lead.rest) return { unread: lead.rest };
  if (!lead.ability) return { unread: description.trim() || name };

  const levels: SpellLevel[] = [];
  const atWill = [...lead.atWill];
  const perDay: Spellcasting['perDay'] = [];
  for (const [index, heading] of headings.entries()) {
    const body = text.slice(heading.index + heading[0].length, headings[index + 1]?.index ?? text.length).replace(/\s\*+\s*$/, '').trim();
    const spells = spellsOf(body, marked);
    if ('bad' in spells) return { unread: `${heading[0]} ${spells.bad}`.trim() };
    const [, level, slots, uses] = heading;
    if (level) {
      if (!Number(slots) || levels.some((l) => l.level === Number(level))) return { unread: heading[0] };
      levels.push({ level: Number(level), slots: Number(slots), spells });
    } else if (uses) {
      if (!Number(uses)) return { unread: heading[0] };
      perDay.push({ uses: Number(uses), spells });
    } else if (/^Cantrips/i.test(heading[0])) levels.push({ level: 0, slots: null, spells });
    else atWill.push(...spells);
  }
  // A count in the name goes with the one spell sentence, and that sentence with it: else it would be counted twice, or not at all.
  if (!daily !== !lead.cast.length) return { unread: description.trim() || name };
  if (daily) perDay.push({ uses: daily.max, spells: lead.cast });
  if (!levels.length && !atWill.length && !perDay.length) return { unread: description.trim() || name };

  return {
    trait: name,
    innate: /^Innate\b/i.test(name),
    ability: lead.ability,
    saveDc: lead.saveDc ?? null,
    attackBonus: lead.attackBonus ?? null,
    casterLevel: lead.casterLevel ?? null,
    atWill,
    levels,
    perDay,
    ...(daily && { dailyKey: daily.key }),
  };
}

/**
 * Every spellcasting trait of a stat block. `casting` holds the traits read
 * whole; `unread` says for each other one which part was not understood, as
 * "Trait name: part".
 */
export function spellcastingOf(statBlock: unknown): { casting: Spellcasting[]; unread: string[] } {
  const casting: Spellcasting[] = [];
  const unread: string[] = [];
  const counted = dailyEntries(statBlock).filter((e) => e.list === 'traits');
  for (const { name: raw, description } of entriesOf(statBlock, 'traits')) {
    const name = raw.trim();
    if (!TRAIT.test(name)) continue;
    const read = readTrait(name, description, counted.find((e) => e.name === raw));
    if ('unread' in read) unread.push(read.unread === name ? name : `${name}: ${read.unread}`);
    else casting.push(read);
  }
  return { casting, unread };
}

/**
 * The save DC of a creature's spell: that of the trait that lists the spell,
 * null where that trait gives none (it is then compared by hand), else that
 * of the first trait with a DC.
 */
export function spellDcOf(statBlock: unknown, spellName: string | null | undefined): number | null {
  const { casting } = spellcastingOf(statBlock);
  const name = spellName?.trim().toLowerCase();
  const lists = casting.find((t) => [t.atWill, ...t.levels.map((l) => l.spells), ...t.perDay.map((d) => d.spells)].flat().some((s) => s.name.toLowerCase() === name));
  return lists ? lists.saveDc : casting.find((t) => t.saveDc !== null)?.saveDc ?? null;
}
