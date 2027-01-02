// Added for Mistwarden on 2026-12-25.
/**
 * What a stat block's traits do to its rolls (SRD 5.1, Monsters): a table from the trait's name to modifiers of the
 * effect engine (effects/model.ts), and what no modifier kind says: `undeadFortitude`, `turning` and `harms`. Then the traits
 * read from their text, whatever a book calls them (TEXT_TRAITS): Blood Frenzy, Ambusher, Assassinate, Grappler, Sure-Footed,
 * Reckless, Relentless and the swarm's. A trait neither knows does nothing.
 *
 * A trait's name is the DM's alone, as the stat block is (utils/tokenMask.ts): whoever makes a reason of it keeps the
 * name out of what a player is sent.
 *
 * What hangs on sunlight waits on the tag `inSunlight`, which no roll sets: the DM says when it holds, and services/turnUndead.ts
 * puts it on the creature (weaknessOf).
 *
 * Left out, as nothing here can tell when it holds: the part of Two Heads against being knocked unconscious.
 *
 * ---------------------------------------------------------------------------
 * DUPLICATED FILE — it exists in
 *   backend/src/utils/rules/creatureTraits.ts
 *   frontend/src/utils/rules/creatureTraits.ts
 * byte for byte. backend/src/__tests__/keepInStep.test.ts compares the two.
 * It imports only files that are duplicated the same way.
 * ---------------------------------------------------------------------------
 */

import { rollReasons, type SourcedModifier } from './effects/evaluate';
import { MAGICAL_SLEEP, type AbilityKey, type ContextTag, type DamageType, type Modifier, type RollSelector } from './effects/model';
import type { RollModeReason } from './fifthEdition';

/** What the DM can say befalls a creature that a trait makes it suffer from. */
export const WEAKNESSES = ['sunlight', 'runningWater', 'stake'] as const;
export type Weakness = (typeof WEAKNESSES)[number];
/** What one weakness does: damage each time it is met, modifiers while it lasts, or its end. */
export interface Harm {
  damage?: { amount: number; type: DamageType };
  modifiers?: Modifier[];
  /** Destroyed outright. */
  destroys?: true;
}

export interface CreatureTrait {
  /** As the SRD writes it. */
  name: string;
  modifiers: Modifier[];
  /** Damage that takes it to 0 hit points asks a Constitution save, and a success leaves it 1 (fortitudeDc). */
  undeadFortitude?: true;
  /** Advantage on saves against effects that turn undead: its own, and with `kin` that of every creature of that name within `feet`. */
  turning?: { kin?: { name: string; feet: number } };
  /** What a weakness does beside the modifiers that wait on `inSunlight`. */
  harms?: Partial<Record<Weakness, Harm>>;
  /** On its turn it may take advantage on its melee weapon attacks, and attacks on it have advantage until its next turn. */
  reckless?: true;
  /** Damage of at most `upTo` that would take it to 0 hit points leaves it 1; `entry` is the trait's name with its note of when it comes back. */
  relentless?: { upTo: number; entry: string };
  /** It cannot regain hit points, or gain temporary ones. */
  noHealing?: true;
  noTempHp?: true;
}

/** Advantage on saves against any one of these: a modifier each, since all tags of one `when` must hold. */
const savesAgainst = (name: string, tags: readonly ContextTag[], abilities: ReadonlyArray<AbilityKey | undefined> = [undefined]): CreatureTrait => ({
  name,
  modifiers: abilities.flatMap((ability) => tags.map((tag): Modifier => ({ kind: 'roll', on: { kind: 'save', ...(ability && { ability }) }, mode: 'adv', when: [tag] }))),
});
/** What two heads are awake to; "knocked unconscious" has no tag. */
const HEADS: readonly ContextTag[] = ['vsBlinded', 'vsCharmed', 'vsDeafened', 'vsFrightened', 'vsStunned'];
/** Disadvantage in sunlight on these rolls. */
const dimmedBySun = (...on: RollSelector[]): Modifier[] => on.map((sel) => ({ kind: 'roll', on: sel, mode: 'dis', when: ['inSunlight'] }));

export const CREATURE_TRAITS: readonly CreatureTrait[] = [
  savesAgainst('Brave', ['vsFrightened']),
  savesAgainst('Dark Devotion', ['vsCharmed', 'vsFrightened']),
  // Illusions have no tag: a spell's illusion counts as the spell it is.
  savesAgainst('Duergar Resilience', ['vsPoison', 'vsSpell', 'vsCharmed', 'vsParalyzed']),
  savesAgainst('Dwarven Resilience', ['vsPoison']),
  // Magic cannot put it to sleep either (sheetConditions.ts effectImmunities).
  { name: 'Fey Ancestry', modifiers: [...savesAgainst('Fey Ancestry', ['vsCharmed']).modifiers, { kind: 'conditionImmunity', conditions: [MAGICAL_SLEEP] }] },
  savesAgainst('Gnome Cunning', ['vsMagic'], ['int', 'wis', 'cha']),
  // The Rakshasa's: the spells it cannot be affected by at all stay the DM's.
  savesAgainst('Limited Magic Immunity', ['vsMagic']),
  savesAgainst('Magic Resistance', ['vsMagic']),
  // The Hydra's, "while it has more than one head": its heads are not counted.
  savesAgainst('Multiple Heads', HEADS),
  { name: 'Pack Tactics', modifiers: [{ kind: 'roll', on: { kind: 'attack' }, mode: 'adv', when: ['allyNearTarget'] }] },
  // The part on Wisdom (Perception) checks is for those that rely on sight: which do is the DM's to say.
  { name: 'Sunlight Sensitivity', modifiers: dimmedBySun({ kind: 'attack' }, { kind: 'check', ability: 'wis', skill: 'perception' }) },
  { name: 'Sunlight Weakness', modifiers: dimmedBySun({ kind: 'attack' }, { kind: 'check' }, { kind: 'save' }) },
  { name: 'Turn Defiance', modifiers: [], turning: { kin: { name: 'Ghoul', feet: 30 } } },
  { name: 'Turn Resistance', modifiers: [], turning: {} },
  savesAgainst('Two Heads', HEADS),
  // The Death Dog's name for it.
  savesAgainst('Two-Headed', HEADS),
  { name: 'Undead Fortitude', modifiers: [], undeadFortitude: true },
  // The Vampire's and the Vampire Spawn's. The stake is the spawn's here: a vampire's is another (weaknessOf).
  {
    name: 'Vampire Weaknesses', modifiers: dimmedBySun({ kind: 'attack' }, { kind: 'check' }),
    harms: { sunlight: { damage: { amount: 20, type: 'radiant' } }, runningWater: { damage: { amount: 20, type: 'acid' } }, stake: { destroys: true } },
  },
];
/** The trait the Vampire has and the Vampire Spawn lacks: the two share the name of their weaknesses, and a stat block does not hold its creature's. */
const TRUE_VAMPIRE = 'misty escape';
const VAMPIRE_STAKED: Harm = { modifiers: [{ kind: 'condition', condition: 'paralyzed' }] };

// ── Read from the text ──

/** Whom an attack has advantage against, in the SRD's words, as the tag that holds then. */
const FOES: ReadonlyArray<readonly [RegExp, ContextTag]> = [
  [/^(?:that )?(?:doesn't have|does not have|lacks|is missing) (?:all (?:of )?its|any of its) hit points\b/, 'vsHurt'],
  [/^(?:(?:that )?(?:it|the [a-z' -]+?) has surprised|that is surprised|surprised by (?:it|the [a-z' -]+?))\b/, 'vsSurprised'],
  [/^that (?:hasn't|has not) (?:yet )?taken a turn\b/, 'vsNotActed'],
  [/^(?:(?:that is )?grappled by (?:it|the [a-z' -]+?)|(?:that )?it (?:is grappling|has grappled))(?=$|[.,;])/, 'vsGrappled'],
];
const ABILITY_WORDS: Record<string, AbilityKey> = { strength: 'str', dexterity: 'dex', constitution: 'con', intelligence: 'int', wisdom: 'wis', charisma: 'cha' };

/** What a trait's text says it does, without its name; null for a text none of these sentences is in. */
function readText(description: string, entry: string): Omit<CreatureTrait, 'name'> | null {
  const text = description.replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim().toLowerCase();
  const modifiers: Modifier[] = [];
  const attack = /\bhas advantage on (melee )?(?:weapon )?attack rolls (?:it makes )?against (?:any|a|an|each) (?:surprised (?:creature|target)|(?:creature|target) (.+))/.exec(text);
  const foe = attack && (attack[2] === undefined ? 'vsSurprised' : FOES.find(([words]) => words.test(attack[2]))?.[1]);
  if (attack && foe) modifiers.push({ kind: 'roll', on: { kind: 'attack' }, mode: 'adv', when: [foe, ...(attack[1] ? ['byMelee' as const] : []), ...(/\bduring its first turn\b/.test(text) ? ['onFirstTurn' as const] : [])] });
  if (/\bany hit (?:it|the [a-z' -]+?) (?:scores|makes|lands) against a (?:surprised creature|creature that is surprised) is a critical hit\b/.test(text)) modifiers.push({ kind: 'knack', does: 'critSurprised' });
  const footing = /\bhas advantage on ((?:[a-z]+(?:, and |, | and ))*[a-z]+) saving throws (?:made )?against (?:any )?effects? that would knock it prone\b/.exec(text);
  const abilities = footing ? footing[1].split(/, and |, | and /).flatMap((word) => ABILITY_WORDS[word] ?? []) : [];
  modifiers.push(...abilities.map((ability): Modifier => ({ kind: 'roll', on: { kind: 'save', ability }, mode: 'adv', when: ['vsProne'] })));
  const upTo = Number(/\btakes (\d+) (?:points of )?damage or less that would reduce it to 0 hit points, it is reduced to 1 hit point instead\b/.exec(text)?.[1] ?? 0);
  const reckless = /\bcan gain advantage on (?:all )?melee weapon attack rolls (?:it makes )?during that turn, but attack rolls against it have advantage until the start of its next turn\b/.test(text);
  // Of the creature itself, at all times: not "the target can't regain", nor "while it is in sunlight".
  const never = /(?:^|[.;] (?:and )?)(?:it|the (?!target|creature)[a-z' -]+?) (?:can't|cannot|can not) (regain hit points(?: (?:or|and) gain temporary hit points)?|gain temporary hit points)(?=$|[.;])/.exec(text)?.[1];
  if (!modifiers.length && !upTo && !reckless && !never) return null;
  return {
    modifiers, ...(reckless && { reckless: true }), ...(upTo > 0 && { relentless: { upTo, entry } }),
    ...(never?.startsWith('regain') && { noHealing: true }), ...(never?.includes('temporary') && { noTempHp: true }),
  };
}

/** A trait's name as the table is asked: without its notes in brackets, as creatureActions.ts baseEntryName reads one, in lower case. */
const keyOf = (name: string): string => name.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
const BY_KEY: ReadonlyMap<string, CreatureTrait> = new Map(CREATURE_TRAITS.map((t) => [keyOf(t.name), t]));

/** A stat block's traits as listed; none for anything that is no stat block. */
function listedTraits(statBlock: unknown): Array<{ name: string; description: string }> {
  const list = (statBlock as { traits?: unknown } | null | undefined)?.traits;
  if (!Array.isArray(list)) return [];
  return list.flatMap((t: unknown) => {
    const { name, description } = (t ?? {}) as { name?: unknown; description?: unknown };
    return typeof name === 'string' ? [{ name, description: typeof description === 'string' ? description : '' }] : [];
  });
}
/** The keys of those traits, each as often as it is listed. */
const traitKeys = (statBlock: unknown): string[] => listedTraits(statBlock).map((t) => keyOf(t.name));

/** The traits of a stat block that do something here, each once: by the table's name, else by what their text says. */
export function creatureTraits(statBlock: unknown): CreatureTrait[] {
  return [...new Set(listedTraits(statBlock).flatMap(({ name, description }): CreatureTrait[] => {
    const known = BY_KEY.get(keyOf(name));
    if (known) return [known];
    const read = readText(description, name);
    return read ? [{ name: name.replace(/\s*\([^)]*\)\s*/g, ' ').trim(), ...read }] : [];
  }))];
}

/** Whether the creature can regain hit points, and gain temporary ones: a swarm can do neither. */
export const canHeal = (statBlock: unknown): boolean => !creatureTraits(statBlock).some((t) => t.noHealing);
export const canGainTempHp = (statBlock: unknown): boolean => !creatureTraits(statBlock).some((t) => t.noTempHp);

/** Its trait that lets it attack recklessly, by name; undefined for none. */
export const recklessTrait = (statBlock: unknown): string | undefined => creatureTraits(statBlock).find((t) => t.reckless)?.name;

/** The trait that leaves it 1 hit point where `damage` takes it to 0 (Relentless); undefined where none does. Whether it is used up is its state's to say. */
export const relentlessFor = (statBlock: unknown, damage: number): { name: string; entry: string } | undefined => {
  const trait = damage > 0 ? creatureTraits(statBlock).find((t) => t.relentless && damage <= t.relentless.upTo) : undefined;
  return trait && { name: trait.name, entry: trait.relentless!.entry };
};

const halved = (text: string): RegExpExecArray | null =>
  /(\d+) \(([^)]+)\) ([a-z]+) damage, or (\d+) \(([^)]+)\) \3 damage if (?:it|the [a-z' -]+?) has half (?:of )?its hit points or fewer/i.exec(text.replace(/[‘’]/g, "'").replace(/[–−]/g, '-').replace(/\s+/g, ' '));
const dice = (expression: string): string => expression.replace(/\s+/g, '').toLowerCase();
/**
 * The dice an attack rolls in place of `expression` at these hit points, from its text ("10 (4d4) piercing damage, or 5 (2d4) piercing
 * damage if the swarm has half of its hit points or fewer"); null where nothing changes, or `expression` is not the text's full damage.
 */
export function halvedDice(description: string, expression: string, hp: { current: number; max: number } | null | undefined): string | null {
  const found = halved(description);
  if (!found || !hp || hp.max <= 0 || hp.current > hp.max / 2) return null;
  return dice(expression) === dice(found[2]) ? dice(found[5]) : null;
}

/** Those traits as modifiers a roll reads (effects/evaluate.ts rollReasons), each named after its trait. */
export const traitModifiers = (statBlock: unknown): SourcedModifier[] =>
  creatureTraits(statBlock).flatMap(({ name, modifiers }) => modifiers.map((modifier) => ({ source: { kind: 'feature' as const, name }, effectName: name, modifier })));

/**
 * The reasons the traits give a roll, each trait once: those whose tags `ctx` says hold, less any that `have` counts
 * already under the same name (an effect the DM put on the creature by hand).
 */
export function traitReasons(statBlock: unknown, sel: RollSelector, ctx: Partial<Record<ContextTag, boolean>>, have: readonly RollModeReason[] = []): RollModeReason[] {
  const named = new Set(have.filter((r) => !r.conditional).map((r) => keyOf(r.label)));
  return rollReasons(sel, traitModifiers(statBlock), ctx).filter((r) => {
    if (r.conditional || named.has(keyOf(r.label))) return false;
    named.add(keyOf(r.label));
    return true;
  });
}

/**
 * The DC of the Constitution save that keeps a creature at 1 hit point (Undead Fortitude), or null where it has none to
 * make: the trait missing, a critical hit, radiant damage, no damage taken. `taken`: the parts of the hit after its
 * defenses. A hit with radiant damage in it (a rider's) counts as radiant.
 */
export function fortitudeDc(statBlock: unknown, taken: ReadonlyArray<{ amount: number; type: string | null }>, critical: boolean): number | null {
  const damage = taken.reduce((sum, p) => sum + p.amount, 0);
  if (critical || damage <= 0 || taken.some((p) => p.type === 'radiant' && p.amount > 0)) return null;
  return creatureTraits(statBlock).some((t) => t.undeadFortitude) ? 5 + damage : null;
}

/** What this weakness does to the creature of a stat block, all its traits together; null where it has none. */
export function weaknessOf(statBlock: unknown, weakness: Weakness): Harm | null {
  const found = creatureTraits(statBlock);
  const harms = found.flatMap((t) => t.harms?.[weakness] ?? []);
  if (weakness === 'stake' && harms.length > 0 && traitKeys(statBlock).includes(TRUE_VAMPIRE)) return VAMPIRE_STAKED;
  const modifiers = weakness !== 'sunlight' ? [] : found.flatMap((t) => t.modifiers.flatMap((m): Modifier[] => {
    if (m.kind !== 'roll' || !m.when?.includes('inSunlight')) return [];
    const { when: _held, ...rest } = m;
    return [rest];
  }));
  if (harms.length === 0 && modifiers.length === 0) return null;
  return { ...Object.assign({}, ...harms) as Harm, ...(modifiers.length > 0 && { modifiers }) };
}

/** The trait that gives a creature advantage on saves against being turned, its own or (`kin`) one it lends to others. */
export const turningTrait = (statBlock: unknown): CreatureTrait | undefined => creatureTraits(statBlock).find((t) => t.turning);
