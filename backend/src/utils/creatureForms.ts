// Added for Mistwarden on 2026-12-25.
/**
 * The forms a stat block's Shapechanger trait names (SRD 5.1: the Vampire's bat and mist, a lycanthrope's hybrid and animal,
 * the Imp's and the Quasit's beasts), read from its text: each form's name and size, what the creature can do in it, and
 * what changes. The creature keeps its stat block: the form is a state of its token (creatureState.ts `form`).
 *
 * Pure, and never a guess: a trait whose choices are open ("a Small or Medium humanoid it has seen", "an object") names no
 * form, and neither does one with a single choice this cannot read. Armor Class and speed are only named (`changes`).
 *
 * All of it is the DM's alone: whoever makes a defense or a reason of it for the table names neither the form nor the trait.
 */

import { baseEntryName, entriesOf, ENTRY_LISTS, type EntryList } from './creatureActions';
import { ABILITY_KEYS, type RollModeReason } from './rules/fifthEdition';
import { DAMAGE_TYPES, type AbilityKey, type Effect } from './rules/effects/model';
import type { CreatureSize } from './rules/targetContext';

export interface CreatureForm {
  /** As the trait names it, in lower case: "bat", "mist", "hybrid", "giant rat". */
  name: string;
  /** Null where the trait gives none: the creature keeps its own. */
  size: CreatureSize | null;
  /** What the trait says differs in the form. */
  changes: Array<'size' | 'speed' | 'AC'>;
  /** "It reverts to its true form if it dies", said of this form. */
  revertsAtDeath: boolean;
  /** "Can't take any actions". */
  noActions: boolean;
  /** The saving throws it has advantage on. */
  saves: AbilityKey[];
  /** "Immune to all nonmagical damage"; damage from sunlight is the caller's to let through where the trait does. */
  nonmagicalImmune: { exceptSunlight: boolean } | null;
  /** What an entry's note may call it: "Bat Form Only", "Beast Form Only". */
  words: string[];
}

const plain = (text: string): string => text.replace(/[’‘]/g, "'").replace(/[*_]/g, '').replace(/\s+/g, ' ').trim();
export const traitNamed = (statBlock: unknown, name: string): string | null => {
  const found = entriesOf(statBlock, 'traits').find((t) => baseEntryName(t.name).toLowerCase() === name);
  return found ? plain(found.description) : null;
};

const SIZES: readonly CreatureSize[] = ['Tiny', 'Small', 'Medium', 'Large', 'Huge', 'Gargantuan'];
/** Words that leave the shape to whoever changes: no form of its own. */
const OPEN = /\b(?:humanoid|beast|creature|object|animal|any|that|seen|its|size)\b/i;

/** One choice of the trait ("a Large bear-humanoid hybrid"), or null where it is not one shape. */
function choiceOf(raw: string): { name: string; size: CreatureSize | null } | null {
  const text = raw.replace(/\s*\([^)]*\)/g, '').trim();
  const found = new RegExp(`^an? (?:(${SIZES.join('|')}) )?(.+)$`, 'i').exec(text);
  if (!found) return null;
  const size = SIZES.find((s) => s.toLowerCase() === found[1]?.toLowerCase()) ?? null;
  const what = found[2].toLowerCase();
  if (/^[a-z]+-humanoid hybrid$/.test(what)) return { name: 'hybrid', size };
  const name = /^cloud of ([a-z]+)$/.exec(what)?.[1] ?? what;
  return /^[a-z]+(?: [a-z]+){0,2}$/.test(name) && !OPEN.test(name) && !SIZES.some((s) => s.toLowerCase() === name) ? { name, size } : null;
}

const ABILITY_WORDS: Record<string, AbilityKey> = { strength: 'str', dexterity: 'dex', constitution: 'con', intelligence: 'int', wisdom: 'wis', charisma: 'cha' };

/** What the text says of a form: its own passage where it has one, else what is said of all. */
function rulesOf(text: string): Omit<CreatureForm, 'name' | 'size' | 'words'> {
  const differs = /\b(?:other than|except for) (?:its|the) ([^.]*)/i.exec(text)?.[1] ?? '';
  const saves = /\badvantage on ([^.]*?) saving throws/i.exec(text)?.[1].toLowerCase() ?? '';
  const immune = /\bimmune to all nonmagical damage(, except the damage it takes from sunlight)?/i.exec(text);
  return {
    changes: ([['size', /\bsize\b/], ['speed', /\bspeed\b/], ['AC', /\bAC\b/]] as const).filter(([, word]) => word.test(differs)).map(([what]) => what),
    revertsAtDeath: /\breverts to its true form if it dies\b/i.test(text),
    noActions: /\bcan't take any actions\b/i.test(text),
    saves: ABILITY_KEYS.filter((key) => Object.entries(ABILITY_WORDS).some(([word, of]) => of === key && saves.includes(word))),
    nonmagicalImmune: immune ? { exceptSunlight: !!immune[1] } : null,
  };
}

/** The forms of the stat block's Shapechanger trait besides the true one, in its order; none where it has no such trait or leaves the shape open. */
export function creatureForms(statBlock: unknown): CreatureForm[] {
  const text = traitNamed(statBlock, 'shapechanger');
  const found = text && /\baction to polymorph into (.+?),? or back into its true\b([^.]*\.)(.*)$/i.exec(text);
  if (!found) return [];
  // "a beast form that resembles a rat (speed 20 ft.), a raven (...), or a spider (...)": the list, and the word for all of it.
  const kind = /^an? ([a-z]+) form that resembles (.+)$/i.exec(found[1]);
  const listed = (kind ? kind[2] : found[1]).replace(/\([^)]*\)/g, '').split(/\s*,\s*(?:or\s+)?(?:into\s+)?|\s+or\s+(?:into\s+)?/).map((c) => c.trim()).filter(Boolean);
  const choices = listed.map(choiceOf);
  if (!choices.length || choices.some((c) => !c) || new Set(choices.map((c) => c!.name)).size < choices.length) return [];
  const passages = found[3].split(/(?=\bWhile in [a-z ]+ form\b)/i);
  return choices.map((c) => {
    const { name, size } = c!;
    const last = name.split(' ').pop()!;
    const own = passages.filter((p) => new RegExp(`^While in (?:${name}|${last}) form\\b`, 'i').test(p));
    const shared = passages.filter((p) => !/^While in /i.test(p));
    return { name, size, words: [...new Set([name, last, ...(kind ? [kind[1].toLowerCase()] : [])])], ...rulesOf([...shared, ...own].join(' ')) };
  });
}

/** The form of that name in the stat block, whatever its case; null for the true form or a name the trait lacks. */
export const formNamed = (statBlock: unknown, name: string | null | undefined): CreatureForm | null =>
  (name ? creatureForms(statBlock).find((f) => f.name === name.trim().toLowerCase()) ?? null : null);

/** The forms an entry's note keeps it to ("(Bat or Vampire Form Only)": bat, vampire), or null where it has none. */
function formsOfNote(name: string): string[] | null {
  const note = /\(([^)]*?)\s+Forms?\s+Only\b[^)]*\)/i.exec(name)?.[1];
  return note ? note.toLowerCase().split(/\s*,\s*(?:or\s+|and\s+)?|\s+or\s+|\s+and\s+/).filter(Boolean) : null;
}

/** The entries the creature cannot use in `form` (null: its true one). None for a stat block without forms. */
export function entriesOfOtherForms(statBlock: unknown, form: CreatureForm | null): Array<{ list: EntryList; name: string }> {
  const forms = creatureForms(statBlock);
  if (!forms.length) return [];
  const called = (f: CreatureForm, word: string) => f.words.includes(word);
  // A word no form goes by ("vampire", "humanoid") is the true form's.
  const holds = (words: string[]) => words.some((w) => (form ? called(form, w) : !forms.some((f) => called(f, w))));
  const actions = entriesOf(statBlock, 'actions');
  return ENTRY_LISTS.flatMap((list) => entriesOf(statBlock, list).filter(({ name }) => {
    // "Can't take any actions": nor bonus actions, nor legendary ones (SRD 5.1: not while "otherwise unable to take actions").
    if (form?.noActions && (list === 'actions' || list === 'bonusActions' || list === 'legendaryActions')) return true;
    // A legendary action that makes an attack of the block is kept to that attack's forms.
    const base = baseEntryName(name).toLowerCase();
    const words = formsOfNote(name) ?? (list === 'legendaryActions' ? actions.flatMap((a) => (baseEntryName(a.name).toLowerCase() === base ? [formsOfNote(a.name)] : []))[0] : null);
    return !!words && !holds(words);
  }).map(({ name }) => ({ list, name })));
}

/**
 * The form's defenses as an effect on the creature, for defendedNpcHit. Named after the stat block, as its printed defenses are
 * (rules/effects/res.ts): a player shown what stopped the damage reads no form.
 */
export function formDefenses(form: CreatureForm | null): Effect[] {
  if (!form?.nonmagicalImmune) return [];
  return [{ name: 'Stat block', source: { kind: 'feature', name: 'Stat block' }, modifiers: [{ kind: 'resist', damage: [...DAMAGE_TYPES], level: 'immunity', nonmagical: true }] }];
}

/** The form's advantage on this save. Its label is a trait's name, the GMs' alone. */
export const formSaveReasons = (form: CreatureForm | null, ability: AbilityKey): RollModeReason[] =>
  (form?.saves.includes(ability) ? [{ label: `Shapechanger (${form.name} form)`, effect: 'adv' }] : []);

/**
 * What the DM is told as a creature with Misty Escape drops to 0 hit points, or null where it lacks the trait: its rules are
 * theirs to judge, and choosing mist on the card is the act. `inMist`: it is mist already.
 */
export function mistyEscapePrompt(statBlock: unknown, inMist: boolean): string | null {
  if (!traitNamed(statBlock, 'misty escape')) return null;
  const turns = inMist
    ? 'it is mist already and does not fall unconscious.'
    : `outside its resting place, and not in sunlight or running water, it turns into mist instead of falling unconscious${formNamed(statBlock, 'mist') ? ': choose Mist on its card' : ''}. If it can't, it is destroyed.`;
  return `Misty Escape: ${turns} At 0 hit points it can't revert, and it must reach its resting place within 2 hours or be destroyed. There it reverts, paralyzed until it has a hit point again, and regains 1 after an hour.`;
}
