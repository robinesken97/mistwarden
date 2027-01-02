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

/** A sentence that bars healing (`temp`: temporary hit points). Not `sure`: somebody else may be meant, or only at times. */
export interface HealingBar { healing?: true; temp?: true; sure: boolean; text: string }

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
  /** What says that it cannot regain hit points, or gain temporary ones. */
  bars?: HealingBar[];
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

// Only what is surely the plain trait counts by itself. Anything with a word too many is a note for the DM: a note too many costs a glance, a wrong number a fight.

const plain = (text: string): string => text.replace(/[‘’]/g, "'").replace(/[–−]/g, '-').replace(/\s+/g, ' ').trim();

/** Words that go on with a sentence: none of them is part of a name, so a condition after it is not taken for some. */
const GOES_ON = "in|on|at|with|within|while|when|whenever|if|unless|until|and|or|that|who|by|near|under|during|for|from|has|have|is|are|can|can't|cannot";
/** Whoever a trait does something to, or who helps: never the creature itself. */
const OTHERS = "creatures?|targets?|victims?|humanoids?|characters?|prey|foes?|enemy|enemies|opponents?|afflicted|ally|allies|those|anyone|whoever|host|owner|rider|attacker";
const SWARM = 'the swarm(?: of [a-z]+(?: [a-z]+)?)?';
/** The creature in its own text: "it", "the swarm", or words of its name ("the ghast" for "Old Ghast 2"). Without a name given, whatever may be one. */
function selfOf(name: string | undefined): string {
  if (name === undefined) return `(?:it|the (?:(?!(?:${GOES_ON}|${OTHERS})\\b)[a-z'-]+ ?){1,4}(?<! ))`;
  const words = plain(name).toLowerCase().replace(/[^\p{L}' -]+/gu, ' ').split(' ').filter((w) => /\p{L}/u.test(w)).slice(0, 16);
  const runs = words.flatMap((_, from) => words.slice(from).map((_w, i) => words.slice(from, from + i + 1).join(' '))).sort((x, y) => y.length - x.length);
  return `(?:it|${[SWARM, ...runs.map((r) => `the ${r}`)].join('|')})`;
}
/** Anybody, for a sentence that is only told. */
const ANYBODY = `(?:it|(?:the|a|an) (?:(?!(?:${GOES_ON})\\b)[a-z'-]+ ?){1,4}(?<! ))`;
const FIGHT = '(?:combat|a combat|the combat|this combat|each combat|any combat|a fight|the fight|a battle|the battle)';
const FIRST = `(?:in|during|on) (?:the|its) first (?:round|turn)(?: of ${FIGHT})?`;
/** What may stand after whom it is against. */
const TAIL = `(?: yet| in ${FIGHT}|,? ${FIRST})*[.;]?$`;
/** Whom an attack has advantage against, as the tag that holds then; `self` is the creature. */
const foesOf = (self: string): ReadonlyArray<readonly [string, ContextTag]> => [
  ["(?:(?:that |which )?(?:doesn't have|does not have|don't have|do not have|lacks|lack|is missing|are missing) (?:all (?:of )?(?:its|their)|(?:any|some) of (?:its|their)|any|some) hit points|(?:that |which )?(?:has|have) (?:fewer|less) than (?:all (?:of )?)?(?:its|their) (?:full |maximum |normal )?hit points)", 'vsHurt'],
  [`(?:(?:that |which )?${self} (?:has |have )?surprised|(?:that |which )?(?:is|are|was|were) surprised(?: by ${self})?|surprised by ${self})`, 'vsSurprised'],
  ["(?:that |which |who )?(?:hasn't|has not|haven't|have not) (?:yet )?(?:taken (?:a|its|their|its first|their first|any) turns?|acted)", 'vsNotActed'],
  [`(?:(?:that |which )?(?:is |are )?(?:currently )?grappled by ${self}|(?:that |which )?${self} (?:is (?:currently )?grappling|has grappled|grapples))`, 'vsGrappled'],
];
const LOOSE_FOES = foesOf(ANYBODY);
const ABILITY_WORDS: Record<string, AbilityKey> = { strength: 'str', dexterity: 'dex', constitution: 'con', intelligence: 'int', wisdom: 'wis', charisma: 'cha' };
const critWords = (self: string): string => `(?:any|every|each) (?:hit|attack that hits)(?: (?:${self} )?(?:scores|makes|lands))?(?: (?:against|on))? (?:a|any) (?:surprised (?:creature|target)|(?:creature|target) that is surprised) is a critical hit`;
const ATTACK = /^(.*?)\bhas advantage on (?:all |its |any )?(melee )?(?:weapon )?attack(?:s| rolls) (?:(?:that )?(?:it makes|made) )?against (?:(?:any|an?|each|every|all|other) )*(surprised )?(?:creature|target|foe|enemy|opponent|enemie)s?(?: (.+)|[.;]?)$/;
const FOOTING = new RegExp(`^(.*?)\\bhas advantage on ((?:[a-z]+(?:, and |, | and ))*[a-z]+) (?:saving throws|saves) (?:made )?against (?:any |being |all )?(?:effects? that would knock ${ANYBODY} prone|(?:being )?knocked prone)(.*)$`);
/** What every swarm's text says of its space: the one sentence on another creature that bars no healing from being its own. */
const ROOM = `(?:occupy another creature's space(?: and vice versa)?|move through any opening large enough for an? [a-z]+(?: [a-z]+)?)`;
const spaceOf = (self: string): string => `${self} can ${ROOM}(?:,? and (?:${self} )?(?:can )?${ROOM})*`;
const NO_HEALING = new RegExp(`^(?:(.*?),? and )?(${ANYBODY}) (?:can't|cannot|can not|can never|can neither) ((?:regain(?: any)? hit points|be healed|heal)(?:,? (?:or|and|nor)(?: (?:gain|receive))?(?: any)? temporary hit points)?|(?:gain|receive)(?: any)? temporary hit points(?:,? (?:or|and|nor) regain(?: any)? hit points)?)[.;]?$`);
const KEPT = `takes (\\d+) (?:damage or (?:less|fewer)|or (?:less|fewer) (?:points of )?damage|points of damage or (?:less|fewer)) that would (?:reduce|drop|bring|take) it to 0 hit points, it (?:is reduced to|drops to|is left with|stays at|has) 1 hit point instead`;
const RESTED = '(?:an? )?(?:(?:short|long)(?: rest)? or (?:an? )?)?(?:short|long) rest';
const TIMES = '(?:once|twice|(?:\\d+|one|two|three|four|five)(?: times?| uses?)?)';
/** A sentence, or a note in a name, that says how often and nothing else (creatureActions.ts reads the number). */
const limitSaid = (self: string): RegExp => {
  const again = `(?:can't|cannot|can not) (?:use (?:it|this trait)|do so) again until (?:(?:${self} )(?:finishes|has finished|completes|takes) ${RESTED}|the next (?:dawn|day))`;
  return new RegExp(`^(?:(?:(?:once|after|when) ${self} (?:has used (?:it|this trait)|uses (?:it|this trait)|has done so|does so), )?${self} ${again}|${self} can (?:use (?:it|this trait)|do so|do this) (?:only )?(?:${TIMES} (?:an?|per|each|every) day|once (?:per|every) ${RESTED})|(?:this trait|it) recharges (?:after|on) ${RESTED})[.;]?$`);
};
const LIMIT_NOTED = new RegExp(`^(?:recharges? (?:\\d(?: ?- ?\\d)?|(?:after|on|with) (?:finishing )?${RESTED})|${TIMES}(?: ?/ ?| per | an? | each | every )(?:day|${RESTED}))$`);

/** What a trait's text says it does, without its name; null for a text none of these sentences is in. `entry`: its name, whose notes in brackets limit it too. `named`: the creature's. */
function readText(description: string, entry: string, named: string | undefined): Omit<CreatureTrait, 'name'> | null {
  const self = selfOf(named);
  const text = plain(description);
  const sentences = text.split(/(?<=[.;]) /);
  const notes = [...plain(entry).toLowerCase().matchAll(/\(([^)]*)\)/g)].map((m) => m[1].trim());
  /** What the sentences change, each `sure` by itself. */
  const found: Array<{ modifier: Modifier; note: TraitNote; sure: boolean }> = [];
  const bars: HealingBar[] = [];
  let relentless: CreatureTrait['relentless'];
  let reckless = false;
  // Sentences that are none of the plain ones may limit the rest, whatever they say.
  let [limits, more, spaces] = [0, 0, 0];
  for (const said of sentences) {
    const line = said.toLowerCase();
    const attack = ATTACK.exec(line);
    const foe = attack && (attack[3] ? 'vsSurprised' as const : LOOSE_FOES.find(([words]) => new RegExp(`^${words}(?![a-z'-])`).test(attack[4] ?? ''))?.[1]);
    const crit = new RegExp(`\\b${critWords(ANYBODY)}`).test(line);
    const footing = FOOTING.exec(line);
    const never = NO_HEALING.exec(line);
    const kept = new RegExp(`\\b${KEPT}`).exec(line);
    if (attack && foe) {
      const [, lead, melee, surprised, whom = ''] = attack;
      const when = [foe, ...(melee ? ['byMelee' as const] : []), ...(/\bfirst turn\b/.test(line) ? ['onFirstTurn' as const] : [])];
      const against = foesOf(self).find(([, tag]) => tag === foe)![0];
      const sure = new RegExp(`^(?:${FIRST}, )?${self} (?:also )?$`).test(lead) && new RegExp(surprised ? `^${TAIL}` : `^ ${against}${TAIL}`).test(whom && ` ${whom}`)
        // Who is surprised or has not acted is so in the first round alone; the others may be hurt or held in any.
        && (!/\bfirst round\b/.test(line) || foe === 'vsSurprised' || foe === 'vsNotActed');
      found.push({ modifier: { kind: 'roll', on: { kind: 'attack' }, mode: 'adv', when }, note: { on: { kind: 'attack' }, when, text: said }, sure });
    } else if (crit) {
      found.push({ modifier: { kind: 'knack', does: 'critSurprised' }, note: { on: { kind: 'attack' }, when: ['vsSurprised'], text: said }, sure: new RegExp(`^${critWords(self)}[.;]?$`).test(line) });
    } else if (footing) {
      const sure = new RegExp(`^${self} (?:also )?$`).test(footing[1]) && /^[.;]?$/.test(footing[3]);
      for (const ability of footing[2].split(/, and |, | and /).flatMap((word) => ABILITY_WORDS[word] ?? [])) {
        const on = { kind: 'save' as const, ability };
        found.push({ modifier: { kind: 'roll', on, mode: 'adv', when: ['vsProne'] }, note: { on, when: ['vsProne'], text: said }, sure });
      }
    } else if (never) {
      const [, first, who, what] = never;
      // A victim's is no matter of the creature's own.
      if (!new RegExp(`\\b(?:${OTHERS})\\b`).test(who)) {
        bars.push({ ...(/regain|heal/.test(what) && { healing: true }), ...(what.includes('temporary') && { temp: true }), text, sure: new RegExp(`^${self}$`).test(who) && (!first || new RegExp(`^${spaceOf(self)}$`).test(first)) });
      }
    } else if (kept) {
      relentless = { upTo: Number(kept[1]), entry, ...(!new RegExp(`^(?:if|when|whenever) ${self} ${KEPT}[.;]?$`).test(line) && { unsure: true as const }) };
    } else if (/\bcan gain advantage on (?:all )?melee weapon attack rolls (?:it makes )?during that turn, but attack rolls against it have advantage until the start of its next turn\b/.test(line)) reckless = true;
    else if (new RegExp(`^${spaceOf(self)}[.;]?$`).test(line)) spaces += 1;
    else if (limitSaid(self).test(line)) limits += 1;
    else if (line) more += 1;
  }
  if (!found.length && !bars.length && !relentless && !reckless) return null;
  const whole = more === 0 && (limits === 0 || !!relentless);
  const always = whole && notes.length === 0;
  const counted = found.filter((f) => always && f.sure);
  const asks = found.filter((f) => !counted.includes(f)).map(({ note }) => (always ? note : { ...note, text: notes.length > 0 ? `${notes.join(', ')}: ${text}` : text }));
  return {
    modifiers: counted.map((f) => f.modifier), ...(asks.length > 0 && { asks }), ...(reckless && { reckless: true }),
    ...(relentless && { relentless: whole && notes.every((n) => LIMIT_NOTED.test(n)) ? relentless : { ...relentless, unsure: true as const } }),
    // Nobody else may be named before it: with its space and no healing alone in the text, nobody is.
    ...(bars.length > 0 && { bars: bars.map((b) => ({ ...b, sure: b.sure && always && bars.length + spaces === sentences.length })) }),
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

/** What texts were read as: a stat block is asked at every roll and every look at the map. */
const READ = new Map<string, ReturnType<typeof readText>>();
function textRead(description: string, entry: string, named: string | undefined): ReturnType<typeof readText> {
  const key = JSON.stringify([named, entry, description]);
  const held = READ.get(key);
  if (held !== undefined) return held;
  if (READ.size >= 1000) READ.clear();
  const read = readText(description, entry, named);
  READ.set(key, read);
  return read;
}

/**
 * The traits of a stat block that do something here, each once: by the table's name, else by what their text says. `named`: the
 * creature's name (its token's, or its form's), by which a text may call it: a stat block holds none. Left out only where no roll
 * or damage follows from a text.
 */
export function creatureTraits(statBlock: unknown, named?: string): CreatureTrait[] {
  return [...new Set(listedTraits(statBlock).flatMap(({ name, description }): CreatureTrait[] => {
    const known = BY_KEY.get(keyOf(name));
    if (known) return [known];
    const read = textRead(description, name, named);
    return read ? [{ name: name.replace(/\s*\([^)]*\)\s*/g, ' ').trim(), ...read }] : [];
  }))];
}

/**
 * What bars the creature of this name from regaining hit points, or with `temp` from gaining temporary ones, as a swarm is: `sure`
 * where its text plainly says so of itself. Else the DM judges by `text`. Null for none.
 */
export function healingBar(statBlock: unknown, name: string, temp = false): { sure: boolean; name: string; text: string } | null {
  const bars = creatureTraits(statBlock, name).flatMap((t) => (t.bars ?? []).filter((b) => (temp ? b.temp : b.healing))
    .map((b) => ({ sure: b.sure, name: t.name, text: b.text })));
  return bars.find((b) => b.sure) ?? bars[0] ?? null;
}

/** Its trait that lets it attack recklessly, by name; undefined for none. */
export const recklessTrait = (statBlock: unknown): string | undefined => creatureTraits(statBlock).find((t) => t.reckless)?.name;

/** The trait that leaves it 1 hit point where `damage` takes it to 0 (Relentless); undefined where none does. Whether it is used up is its state's to say. */
export const relentlessFor = (statBlock: unknown, named: string | undefined, damage: number): { name: string; entry: string; unsure?: true } | undefined => {
  const trait = damage > 0 ? creatureTraits(statBlock, named).find((t) => t.relentless && damage <= t.relentless.upTo) : undefined;
  return trait && { name: trait.name, entry: trait.relentless!.entry, ...(trait.relentless!.unsure && { unsure: true as const }) };
};

const PART = '\\d+(?: \\([^)]+\\))? [a-z]+ damage';
const LOWERED = new RegExp(`(${PART}(?:,? plus ${PART})*)(,? or (?:only )?(${PART}(?:,? plus ${PART})*) (?:if|when|while) (?:it|${SWARM}) (?:(?:has|is at|is at or below|is reduced to|is down to) (?:only |no more than )?half (?:of )?its (?:maximum |total |normal )?hit points(?: (?:or|and) (?:fewer|less|lower|below))?|is bloodied))(?=[.;]|$)`, 'i');
const dice = (expression: string): string => expression.replace(/\s+/g, '').toLowerCase();
const partsOf = (list: string): Array<{ dice: string; type: string }> =>
  [...list.matchAll(/(\d+)(?: \(([^)]+)\))? ([a-z]+) damage/gi)].map((m) => ({ dice: dice(m[2] ?? m[1]), type: m[3].toLowerCase() }));
/** The full and the lower damage of an attack's text, part by part, and the words of the lower; null where the two do not match, or it is not surely the attacker's own hit points that lower it. */
function loweredOf(description: string): { full: string[]; fewer: string[]; words: string } | null {
  const found = LOWERED.exec(plain(description));
  if (!found) return null;
  const [full, fewer] = [partsOf(found[1]), partsOf(found[3])];
  return full.length === fewer.length && full.every((p, i) => p.type === fewer[i].type) ? { full: full.map((p) => p.dice), fewer: fewer.map((p) => p.dice), words: found[2] } : null;
}
/**
 * The dice an attack rolls in place of `expressions` at these hit points, part by part, from its text ("10 (4d4) piercing damage, or
 * 5 (2d4) piercing damage if the swarm has half of its hit points or fewer"); null where nothing changes, or `expressions` do not
 * begin with the text's full damage. Parts after it (a rider's) stay as they are.
 */
export function halvedDice(description: string, expressions: readonly string[], hp: { current: number; max: number } | null | undefined): string[] | null {
  const found = loweredOf(description);
  if (!found || !hp || hp.max <= 0 || hp.current > hp.max / 2 || found.full.some((d, i) => dice(expressions[i] ?? '') !== d)) return null;
  return expressions.map((e, i) => found.fewer[i] ?? e);
}
/** An attack's text without that lower damage, for a reader of its full damage, only where the server lowers it (halvedDice); else as it is. */
export const withoutLowered = (description: string): string => {
  const found = loweredOf(description);
  return found ? plain(description).replace(found.words, '') : description;
};

/** Those traits as modifiers a roll reads (effects/evaluate.ts rollReasons), each named after its trait. */
export const traitModifiers = (statBlock: unknown, named: string): SourcedModifier[] =>
  creatureTraits(statBlock, named).flatMap(({ name, modifiers }) => modifiers.map((modifier) => ({ source: { kind: 'feature' as const, name }, effectName: name, modifier })));

/** The sentences the DM has to judge on this roll, each with its trait's name: those whose tags `ctx` all says hold. */
export const traitNotes = (statBlock: unknown, named: string, sel: RollSelector, ctx: Partial<Record<ContextTag, boolean>>): Array<{ name: string; text: string }> =>
  creatureTraits(statBlock, named).flatMap(({ name, asks = [] }) => asks
    .filter(({ on, when }) => on.kind === sel.kind && (!('ability' in on) || ('ability' in sel && on.ability === sel.ability)) && when.every((tag) => ctx[tag] === true))
    .map(({ text }) => ({ name, text })));

/** What the DM is told of one. */
export const traitNoteText = (name: string, creature: string, roll: 'attack' | 'save', text: string): string =>
  `${name}: not counted on this ${roll} of ${creature}, as its text says more than the app can judge. Judge it by hand: "${text}"`;

/**
 * The reasons the traits give a roll, each trait once: those whose tags `ctx` says hold, less any that `have` counts
 * already under the same name (an effect the DM put on the creature by hand).
 */
export function traitReasons(statBlock: unknown, named: string, sel: RollSelector, ctx: Partial<Record<ContextTag, boolean>>, have: readonly RollModeReason[] = []): RollModeReason[] {
  const counted = new Set(have.filter((r) => !r.conditional).map((r) => keyOf(r.label)));
  return rollReasons(sel, traitModifiers(statBlock, named), ctx).filter((r) => {
    if (r.conditional || counted.has(keyOf(r.label))) return false;
    counted.add(keyOf(r.label));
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
