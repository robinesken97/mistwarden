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

/** A sentence for the DM to judge on a roll `on` which all of `when` holds. */
export interface TraitNote { on: RollSelector; when: ContextTag[]; text: string }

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
  relentless?: { upTo: number; entry: string; /** Its text sets a condition nobody here can judge. */ unsure?: true };
  /** Sentences that would change a roll but hang on a condition nobody here can judge ("While it is in water, ..."): the DM is told, nothing is counted. */
  asks?: TraitNote[];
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

/** The creature as its own text names it ("it", "the giant rat"): never a word that goes on with the sentence, so a condition after the name is not taken for part of it. */
const NAME = "(?:it|(?:the|a|an) (?:(?!(?:in|on|at|with|within|while|when|whenever|if|unless|until|and|or|that|who|by|near|under|during|for|from|has|have|is|are|can|can't|cannot)\\b)[a-z'-]+ ?){1,4}(?<! ))";
const FIGHT = '(?:combat|a combat|the combat|this combat|each combat|any combat|a fight|the fight|a battle|the battle)';
const FIRST = `(?:in|during|on) (?:the|its) first (?:round|turn)(?: of ${FIGHT})?`;
/** What may stand before a trait's "has advantage" and after whom it is against, for it to hold at all times the tags say. Anything else is a condition nobody here can judge. */
const LEAD = `^(?:${FIRST}, )?${NAME} (?:also )?`;
const TAIL = `(?: yet| in ${FIGHT}|,? ${FIRST})*[.;]?$`;
const CONDITION = /\b(?:while|when|whenever|if|unless|until|once|twice|as long as|so long as|provided|except|after|before)\b/;
/** Whom an attack has advantage against, as the tag that holds then. */
const FOES: ReadonlyArray<readonly [string, ContextTag]> = [
  ["(?:(?:that |which )?(?:doesn't have|does not have|don't have|do not have|lacks|lack|is missing|are missing) (?:all (?:of )?(?:its|their)|(?:any|some) of (?:its|their)|any|some) hit points|(?:that |which )?(?:has|have) (?:fewer|less) than (?:all (?:of )?)?(?:its|their) (?:full |maximum |normal )?hit points)", 'vsHurt'],
  [`(?:(?:that |which )?${NAME} (?:has |have )?surprised|(?:that |which )?(?:is|are|was|were) surprised(?: by ${NAME})?|surprised by ${NAME})`, 'vsSurprised'],
  ["(?:that |which |who )?(?:hasn't|has not|haven't|have not) (?:yet )?(?:taken (?:a|its|their|its first|their first|any) turns?|acted)", 'vsNotActed'],
  [`(?:(?:that |which )?(?:is |are )?(?:currently )?grappled by ${NAME}|(?:that |which )?${NAME} (?:is (?:currently )?grappling|has grappled|grapples))`, 'vsGrappled'],
];
const ABILITY_WORDS: Record<string, AbilityKey> = { strength: 'str', dexterity: 'dex', constitution: 'con', intelligence: 'int', wisdom: 'wis', charisma: 'cha' };
const SURPRISED_CRIT = `(?:any|every|each) (?:hit|attack that hits)(?: (?:${NAME} )?(?:scores|makes|lands))?(?: (?:against|on))? (?:a|any) (?:surprised (?:creature|target)|(?:creature|target) that is surprised) is a critical hit`;
/** Whoever a trait does something to: a sentence on healing that comes after one of these may be about them. */
const VICTIM = /\b(?:creatures?|targets?|victims?|humanoids?|characters?|prey|foes?|enem(?:y|ies)|opponents?|afflicted|those|anyone|whoever)\b/;
const NO_HEALING = new RegExp(`^(?:(.*?),? and )?(${NAME}) (?:can't|cannot|can not|can never|can neither) ((?:regain(?: any)? hit points|be healed|heal)(?:,? (?:or|and|nor)(?: (?:gain|receive))?(?: any)? temporary hit points)?|(?:gain|receive)(?: any)? temporary hit points(?:,? (?:or|and|nor) regain(?: any)? hit points)?)[.;]?$`);

const plain = (text: string): string => text.replace(/[‘’]/g, "'").replace(/[–−]/g, '-').replace(/\s+/g, ' ').trim();

/** What a trait's text says it does, without its name; null for a text none of these sentences is in. */
function readText(description: string, entry: string): Omit<CreatureTrait, 'name'> | null {
  const text = plain(description);
  const low = text.toLowerCase();
  const modifiers: Modifier[] = [];
  const asks: TraitNote[] = [];
  let [noHealing, noTempHp] = [false, false];
  let before = '';
  for (const said of text.split(/(?<=[.;]) /)) {
    const line = said.toLowerCase();
    const firstTurn = /\bfirst turn\b/.test(line) ? ['onFirstTurn' as const] : [];
    const attack = /^(.*?)\bhas advantage on (?:all |its |any )?(melee )?(?:weapon )?attack(?:s| rolls) (?:(?:that )?(?:it makes|made) )?against (?:(?:any|an?|each|every|all|other) )*(surprised )?(?:creature|target|foe|enemy|opponent|enemie)s?(?: (.+)|[.;]?)$/.exec(line);
    if (attack) {
      const [, lead, melee, surprised, whom = ''] = attack;
      const foe = surprised ? 'vsSurprised' as const : FOES.find(([words]) => new RegExp(`^${words}(?![a-z'-])`).test(whom))?.[1];
      const when = foe && [foe, ...(melee ? ['byMelee' as const] : []), ...firstTurn];
      const always = new RegExp(LEAD + '$').test(lead) && !CONDITION.test(lead)
        && (surprised ? new RegExp(`^${TAIL}`).test(whom && ` ${whom}`) : FOES.some(([words, tag]) => tag === foe && new RegExp(`^${words}${TAIL}`).test(whom)));
      if (when && always) modifiers.push({ kind: 'roll', on: { kind: 'attack' }, mode: 'adv', when });
      else if (when) asks.push({ on: { kind: 'attack' }, when, text: said });
    }
    if (new RegExp(`^${SURPRISED_CRIT}[.;]?$`).test(line)) modifiers.push({ kind: 'knack', does: 'critSurprised' });
    else if (new RegExp(`\\b${SURPRISED_CRIT}`).test(line)) asks.push({ on: { kind: 'attack' }, when: ['vsSurprised'], text: said });
    const footing = new RegExp(`^(.*?)\\bhas advantage on ((?:[a-z]+(?:, and |, | and ))*[a-z]+) (?:saving throws|saves) (?:made )?against (?:any |being |all )?(?:effects? that would knock ${NAME} prone|(?:being )?knocked prone)(.*)$`).exec(line);
    if (footing) {
      const always = new RegExp(LEAD + '$').test(footing[1]) && !CONDITION.test(footing[1]) && /^[.;]?$/.test(footing[3]);
      for (const ability of footing[2].split(/, and |, | and /).flatMap((word) => ABILITY_WORDS[word] ?? [])) {
        if (always) modifiers.push({ kind: 'roll', on: { kind: 'save', ability }, mode: 'adv', when: ['vsProne'] });
        else asks.push({ on: { kind: 'save', ability }, when: ['vsProne'], text: said });
      }
    }
    // Of the creature itself, at all times: not a victim's ("the cursed target can't", or "it" once a creature is named), nor "while it is in sunlight".
    const never = NO_HEALING.exec(line);
    if (never && !CONDITION.test(never[1] ?? '') && !VICTIM.test(never[2])) {
      const own = never[2] !== 'it' && (/^the swarm\b/.test(never[2]) || new RegExp(`^${never[2]}(?![a-z-])`).test(low));
      if (own || !VICTIM.test(`${before} ${never[1] ?? ''}`.replace(/\banother creature's space\b/g, ''))) {
        noHealing ||= /regain|heal/.test(never[3]);
        noTempHp ||= never[3].includes('temporary');
      }
    }
    before += ` ${line}`;
  }
  const kept = /(?:^|[.;] )([^.;]*?)\btakes (\d+) (?:or (?:less|fewer) )?(?:points of )?damage (?:or (?:less|fewer) )?that would (?:reduce|drop|bring|take) it to 0 hit points, it (?:is reduced to|drops to|is left with|stays at|has) 1 hit point instead\b([^.;]*)/.exec(low);
  const upTo = kept && / or (?:less|fewer) /.test(kept[0]) ? Number(kept[2]) : 0;
  const unsure = kept && (!new RegExp(`^(?:if|when|whenever) ${NAME} $`).test(kept[1]) || CONDITION.test(kept[3]));
  const reckless = /\bcan gain advantage on (?:all )?melee weapon attack rolls (?:it makes )?during that turn, but attack rolls against it have advantage until the start of its next turn\b/.test(low);
  if (!modifiers.length && !asks.length && !upTo && !reckless && !noHealing && !noTempHp) return null;
  return {
    modifiers, ...(asks.length > 0 && { asks }), ...(reckless && { reckless: true }), ...(upTo > 0 && { relentless: { upTo, entry, ...(unsure && { unsure: true as const }) } }),
    ...(noHealing && { noHealing: true }), ...(noTempHp && { noTempHp: true }),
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
export const relentlessFor = (statBlock: unknown, damage: number): { name: string; entry: string; unsure?: true } | undefined => {
  const trait = damage > 0 ? creatureTraits(statBlock).find((t) => t.relentless && damage <= t.relentless.upTo) : undefined;
  return trait && { name: trait.name, entry: trait.relentless!.entry, ...(trait.relentless!.unsure && { unsure: true as const }) };
};

const PART = '\\d+(?: \\([^)]+\\))? [a-z]+ damage';
const LOWERED = new RegExp(`(${PART}(?:,? plus ${PART})*)(,? or (?:only )?(${PART}(?:,? plus ${PART})*) (?:if|when|while|once) ${NAME} (?:(?:has|is at|is at or below|is reduced to|is down to) (?:only |no more than )?half (?:of )?its (?:maximum |total |normal )?hit points(?: (?:or|and) (?:fewer|less|lower|below))?|is bloodied)(?![a-z]))`, 'i');
const dice = (expression: string): string => expression.replace(/\s+/g, '').toLowerCase();
const partsOf = (list: string): Array<{ dice: string; type: string }> =>
  [...list.matchAll(/(\d+)(?: \(([^)]+)\))? ([a-z]+) damage/gi)].map((m) => ({ dice: dice(m[2] ?? m[1]), type: m[3].toLowerCase() }));
/**
 * The dice an attack rolls in place of `expressions` at these hit points, part by part, from its text ("10 (4d4) piercing damage, or
 * 5 (2d4) piercing damage if the swarm has half of its hit points or fewer"); null where nothing changes, or `expressions` do not
 * begin with the text's full damage. Parts after it (a rider's) stay as they are.
 */
export function halvedDice(description: string, expressions: readonly string[], hp: { current: number; max: number } | null | undefined): string[] | null {
  const found = LOWERED.exec(plain(description));
  if (!found || !hp || hp.max <= 0 || hp.current > hp.max / 2) return null;
  const [full, fewer] = [partsOf(found[1]), partsOf(found[3])];
  if (full.length !== fewer.length || full.some((p, i) => p.type !== fewer[i].type || dice(expressions[i] ?? '') !== p.dice)) return null;
  return expressions.map((e, i) => fewer[i]?.dice ?? e);
}
/** An attack's text without that lower damage, for a reader of its full damage: the server lowers it (halvedDice). */
export const withoutLowered = (description: string): string => {
  const found = LOWERED.exec(plain(description));
  return found ? plain(description).replace(found[2], '') : description;
};

/** Those traits as modifiers a roll reads (effects/evaluate.ts rollReasons), each named after its trait. */
export const traitModifiers = (statBlock: unknown): SourcedModifier[] =>
  creatureTraits(statBlock).flatMap(({ name, modifiers }) => modifiers.map((modifier) => ({ source: { kind: 'feature' as const, name }, effectName: name, modifier })));

/** The sentences the DM has to judge on this roll, each with its trait's name: those whose tags `ctx` all says hold. */
export const traitNotes = (statBlock: unknown, sel: RollSelector, ctx: Partial<Record<ContextTag, boolean>>): Array<{ name: string; text: string }> =>
  creatureTraits(statBlock).flatMap(({ name, asks = [] }) => asks
    .filter(({ on, when }) => on.kind === sel.kind && (!('ability' in on) || ('ability' in sel && on.ability === sel.ability)) && when.every((tag) => ctx[tag] === true))
    .map(({ text }) => ({ name, text })));

/** What the DM is told of one. */
export const traitNoteText = (name: string, creature: string, roll: 'attack' | 'save', text: string): string =>
  `${name}: not counted on this ${roll} of ${creature}, as it hangs on a condition. Judge it by hand: "${text}"`;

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
