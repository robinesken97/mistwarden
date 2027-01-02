/**
 * The sample diseases, the sample poisons and the three madness tables of
 * SRD 5.1 as data, and the pure rules around them: the state a creature's
 * affliction is in, the next one after a rest or a save, and the effect
 * (utils/rules/effects/model.ts) that stands for the present one.
 *
 * An effect has no note field, so what its modifiers cannot say comes back as
 * text for the DM. Exhaustion, poison damage and halved healing are only told.
 * The state lives in `effect.source.id` (stateId, readStateId).
 */

import type { AbilityKey, Effect, EffectCondition, Modifier } from './rules/effects/model';

export interface DiceRoll { count: number; sides: number }
export type SaveResult = 'success' | 'failure';

/** Rounds of six seconds. */
const MINUTE = 10;
const HOUR = 600;
/** The longest duration an effect counts (validators/effects.ts); anything longer is the DM's to end. */
const ROUNDS_MAX = 14400;

// ── Diseases ──

export interface Disease {
  kind: 'disease';
  id: 'cackle-fever' | 'sewer-plague' | 'sight-rot';
  name: string;
  /** Who can catch it, as the SRD says; the DM judges. */
  catches: string;
  /** The Constitution save against catching it. */
  infectionDc: number;
  /** Until the symptoms show; `count` alone where it is a fixed time. */
  incubation: { count: number; sides?: number; unit: 'hours' | 'days' | 'day' };
  /** The save at the end of each long rest; null where the disease worsens without one. */
  longRestSave: { ability: AbilityKey; dc: number } | null;
  stages: readonly string[];
  cure: string;
}

export const DISEASES: readonly Disease[] = [
  {
    kind: 'disease', id: 'cackle-fever', name: 'Cackle Fever', catches: 'humanoids, though not gnomes', infectionDc: 10,
    incubation: { count: 1, sides: 4, unit: 'hours' }, longRestSave: { ability: 'con', dc: 13 },
    stages: ['fever, one level of exhaustion and fits of mad laughter under stress', 'after three failed saves, a form of indefinite madness as well'],
    cure: 'Each successful save after a long rest lowers the DC by 1d6; at 0 the creature recovers.',
  },
  {
    kind: 'disease', id: 'sewer-plague', name: 'Sewer Plague', catches: 'humanoids', infectionDc: 11,
    incubation: { count: 1, sides: 4, unit: 'days' }, longRestSave: { ability: 'con', dc: 11 },
    stages: ['one level of exhaustion', 'a further level for each failed save after a long rest'],
    cure: 'A successful save after a long rest lowers the exhaustion by one level; below 1 the creature recovers.',
  },
  {
    kind: 'disease', id: 'sight-rot', name: 'Sight Rot', catches: 'beasts and humanoids', infectionDc: 15,
    incubation: { count: 1, unit: 'day' }, longRestSave: null,
    stages: ['-1', '-2', '-3', '-4', '-5 and blinded'],
    cure: 'Three doses of Eyebright ointment, one before a long rest. Blindness lasts until magic such as Lesser Restoration or Heal restores the sight.',
  },
];

/** Sight Rot's last penalty, and the Eyebright doses that cure it. */
export const SIGHT_ROT_PENALTY_MAX = 5;
export const EYEBRIGHT_DOSES = 3;
/** Cackle Fever: the failed saves that bring indefinite madness. */
export const CACKLE_FAILURES_MADNESS = 3;
export const EXHAUSTION_MAX = 6;

// ── Poisons ──

export type PoisonType = 'contact' | 'ingested' | 'inhaled' | 'injury';

export interface Poison {
  kind: 'poison';
  id: string;
  name: string;
  type: PoisonType;
  /** Price of one dose in gold pieces. */
  priceGp: number;
  /** The Constitution save. */
  dc: number;
  /** Poison damage on a failed save; `half`: half as much on a successful one. */
  damage?: DiceRoll & { average: number; half?: true };
  /** The conditions it gives on a failed save. */
  conditions: readonly EffectCondition[];
  /** How long they last: rounds, or hours rolled. None where only the saves end it. */
  duration?: { rounds: number } | { hours: DiceRoll };
  /** A save made again: when, the successes that end it, and the damage of each failed one. */
  repeat?: { at: 'turnStart' | 'turnEnd' | 'day'; successes: number; damage?: DiceRoll & { average: number } };
  /** Drow poison: what a save failed by 5 or more adds. */
  failedByFive?: EffectCondition;
  note?: string;
}

const d6 = (count: number, average: number): DiceRoll & { average: number } => ({ count, sides: 6, average });
const WAKES = 'The creature wakes up if it takes damage or if another creature takes an action to shake it awake.';

export const POISONS: readonly Poison[] = [
  { kind: 'poison', id: 'assassins-blood', name: "Assassin's Blood", type: 'ingested', priceGp: 150, dc: 10, damage: { count: 1, sides: 12, average: 6, half: true }, conditions: ['poisoned'], duration: { rounds: 24 * HOUR } },
  { kind: 'poison', id: 'burnt-othur-fumes', name: 'Burnt Othur Fumes', type: 'inhaled', priceGp: 500, dc: 13, damage: d6(3, 10), conditions: [], repeat: { at: 'turnStart', successes: 3, damage: d6(1, 3) } },
  { kind: 'poison', id: 'crawler-mucus', name: 'Crawler Mucus', type: 'contact', priceGp: 200, dc: 13, conditions: ['poisoned', 'paralyzed'], duration: { rounds: MINUTE }, repeat: { at: 'turnEnd', successes: 1 } },
  { kind: 'poison', id: 'drow-poison', name: 'Drow Poison', type: 'injury', priceGp: 200, dc: 13, conditions: ['poisoned'], duration: { rounds: HOUR }, failedByFive: 'unconscious', note: WAKES },
  { kind: 'poison', id: 'essence-of-ether', name: 'Essence of Ether', type: 'inhaled', priceGp: 300, dc: 15, conditions: ['poisoned', 'unconscious'], duration: { rounds: 8 * HOUR }, note: WAKES },
  { kind: 'poison', id: 'malice', name: 'Malice', type: 'inhaled', priceGp: 250, dc: 15, conditions: ['poisoned', 'blinded'], duration: { rounds: HOUR } },
  { kind: 'poison', id: 'midnight-tears', name: 'Midnight Tears', type: 'ingested', priceGp: 1500, dc: 17, damage: { ...d6(9, 31), half: true }, conditions: [], note: 'No effect until the stroke of midnight; then, unless the poison has been neutralized, the creature makes the save.' },
  { kind: 'poison', id: 'oil-of-taggit', name: 'Oil of Taggit', type: 'contact', priceGp: 400, dc: 13, conditions: ['poisoned', 'unconscious'], duration: { rounds: 24 * HOUR }, note: 'The creature wakes up if it takes damage.' },
  { kind: 'poison', id: 'pale-tincture', name: 'Pale Tincture', type: 'ingested', priceGp: 250, dc: 16, damage: d6(1, 3), conditions: ['poisoned'], repeat: { at: 'day', successes: 7, damage: d6(1, 3) }, note: "Until the poison ends, the damage it deals can't be healed by any means." },
  { kind: 'poison', id: 'purple-worm-poison', name: 'Purple Worm Poison', type: 'injury', priceGp: 2000, dc: 19, damage: { ...d6(12, 42), half: true }, conditions: [] },
  { kind: 'poison', id: 'serpent-venom', name: 'Serpent Venom', type: 'injury', priceGp: 200, dc: 11, damage: { ...d6(3, 10), half: true }, conditions: [] },
  { kind: 'poison', id: 'torpor', name: 'Torpor', type: 'ingested', priceGp: 600, dc: 15, conditions: ['poisoned', 'incapacitated'], duration: { hours: { count: 4, sides: 6 } } },
  { kind: 'poison', id: 'truth-serum', name: 'Truth Serum', type: 'ingested', priceGp: 150, dc: 11, conditions: ['poisoned'], duration: { rounds: HOUR }, note: "The creature can't knowingly speak a lie, as if under Zone of Truth." },
  { kind: 'poison', id: 'wyvern-poison', name: 'Wyvern Poison', type: 'injury', priceGp: 1200, dc: 15, damage: { ...d6(7, 24), half: true }, conditions: [] },
];

/** Whether a creature goes on carrying the poison: a condition, a save to repeat, or damage still to come at midnight. The others are over at once. */
export const poisonLasts = (poison: Poison): boolean => poison.conditions.length > 0 || !!poison.repeat || poison.id === 'midnight-tears';

// ── Madness ──

export interface MadnessRow {
  from: number;
  to: number;
  text: string;
  conditions?: readonly EffectCondition[];
  modifiers?: readonly Modifier[];
  /** Blinded on the first quarter of a further roll, else deafened. */
  blindedOrDeafened?: true;
}

export interface Madness {
  kind: 'madness';
  id: 'madness-short' | 'madness-long' | 'madness-indefinite';
  name: string;
  /** 1d10 minutes, 1d10 × 10 hours, or until cured. */
  lasts: { die: number; times: number; unit: 'minutes' | 'hours' } | null;
  cure: string;
  rows: readonly MadnessRow[];
}

const checkDis: Modifier = { kind: 'roll', on: { kind: 'check' }, mode: 'dis' };
// Not attack rolls: they are rolled without naming an ability, so such a modifier would count for nothing there.
const strDexDis: Modifier[] = (['check', 'save'] as const).flatMap((kind) =>
  (['str', 'dex'] as const).map((ability): Modifier => ({ kind: 'roll', on: { kind, ability }, mode: 'dis' })));
const RESTORATION = 'Calm Emotions suppresses it; Lesser Restoration ends it, and Remove Curse or Dispel Evil and Good might, depending on the source.';

export const MADNESS: readonly Madness[] = [
  {
    kind: 'madness', id: 'madness-short', name: 'Short-Term Madness', lasts: { die: 10, times: 1, unit: 'minutes' }, cure: RESTORATION,
    rows: [
      { from: 1, to: 20, text: 'Retreats into their mind and is paralyzed. The effect ends if the creature takes any damage.', conditions: ['paralyzed'] },
      { from: 21, to: 30, text: 'Incapacitated, and spends the time screaming, laughing or weeping.', conditions: ['incapacitated'] },
      { from: 31, to: 40, text: 'Frightened, and must use action and movement each round to flee from the source of the fear.', conditions: ['frightened'] },
      { from: 41, to: 50, text: 'Babbles, incapable of normal speech or spellcasting.' },
      { from: 51, to: 60, text: 'Must use the action each round to attack the nearest creature.' },
      { from: 61, to: 70, text: 'Vivid hallucinations, with disadvantage on ability checks.', modifiers: [checkDis] },
      { from: 71, to: 75, text: "Does whatever anyone says that isn't obviously self-destructive." },
      { from: 76, to: 80, text: 'An overpowering urge to eat something strange such as dirt, slime or offal.' },
      { from: 81, to: 90, text: 'Stunned.', conditions: ['stunned'] },
      { from: 91, to: 100, text: 'Falls unconscious.', conditions: ['unconscious'] },
    ],
  },
  {
    kind: 'madness', id: 'madness-long', name: 'Long-Term Madness', lasts: { die: 10, times: 10, unit: 'hours' }, cure: RESTORATION,
    rows: [
      { from: 1, to: 10, text: 'Compelled to repeat a specific activity over and over, such as washing hands, touching things, praying or counting coins.' },
      { from: 11, to: 20, text: 'Vivid hallucinations, with disadvantage on ability checks.', modifiers: [checkDis] },
      { from: 21, to: 30, text: 'Extreme paranoia: disadvantage on Wisdom and Charisma checks.', modifiers: [{ kind: 'roll', on: { kind: 'check', ability: 'wis' }, mode: 'dis' }, { kind: 'roll', on: { kind: 'check', ability: 'cha' }, mode: 'dis' }] },
      { from: 31, to: 40, text: 'Intense revulsion for something, usually the source of the madness, as the antipathy of Antipathy/Sympathy.' },
      { from: 41, to: 45, text: 'A powerful delusion: choose a potion; the creature imagines it is under its effects.' },
      { from: 46, to: 55, text: 'Attached to a "lucky charm", a person or an object: disadvantage on attack rolls, ability checks and saving throws while more than 30 feet from it.' },
      { from: 56, to: 65, text: 'Blinded (25%) or deafened (75%).', blindedOrDeafened: true },
      { from: 66, to: 75, text: 'Uncontrollable tremors or tics: disadvantage on attack rolls, ability checks and saving throws that involve Strength or Dexterity.', modifiers: strDexDis },
      { from: 76, to: 85, text: "Partial amnesia: keeps racial traits and class features, but doesn't recognize other people or remember anything before the madness." },
      { from: 86, to: 90, text: 'Whenever the creature takes damage, a DC 15 Wisdom save or it is affected as though it failed a save against Confusion, for 1 minute.' },
      { from: 91, to: 95, text: 'Loses the ability to speak.' },
      { from: 96, to: 100, text: 'Falls unconscious. No amount of jostling or damage can wake the creature.', conditions: ['unconscious'] },
    ],
  },
  {
    kind: 'madness', id: 'madness-indefinite', name: 'Indefinite Madness', lasts: null, cure: 'Greater Restoration or more powerful magic.',
    rows: [
      { from: 1, to: 15, text: '"Being drunk keeps me sane."' },
      { from: 16, to: 25, text: '"I keep whatever I find."' },
      { from: 26, to: 30, text: '"I try to become more like someone else I know-adopting his or her style of dress, mannerisms, and name."' },
      { from: 31, to: 35, text: '"I must bend the truth, exaggerate, or outright lie to be interesting to other people."' },
      { from: 36, to: 45, text: '"Achieving my goal is the only thing of interest to me, and I\'ll ignore everything else to pursue it."' },
      { from: 46, to: 50, text: '"I find it hard to care about anything that goes on around me."' },
      { from: 51, to: 55, text: '"I don\'t like the way people judge me all the time."' },
      { from: 56, to: 70, text: '"I am the smartest, wisest, strongest, fastest, and most beautiful person I know."' },
      { from: 71, to: 80, text: '"I am convinced that powerful enemies are hunting me, and their agents are everywhere I go. I am sure they\'re watching me all the time."' },
      { from: 81, to: 85, text: '"There\'s only one person I can trust. And only I can see this special friend."' },
      { from: 86, to: 95, text: '"I can\'t take anything seriously. The more serious the situation, the funnier I find it."' },
      { from: 96, to: 100, text: '"I\'ve discovered that I really like killing people."' },
    ],
  },
];

export const madnessRow = (madness: Madness, roll: number): MadnessRow | undefined => madness.rows.find((r) => roll >= r.from && roll <= r.to);

// ── State ──

export type Affliction = Disease | Poison | Madness;

export const AFFLICTIONS: readonly Affliction[] = [...DISEASES, ...POISONS, ...MADNESS];
export const afflictionById = (id: string): Affliction | undefined => AFFLICTIONS.find((a) => a.id === id);

/** What one creature's affliction has come to. Each field only where its affliction has it. */
export interface AfflictionState {
  /** A disease whose symptoms have not shown yet. */
  incubating?: true;
  /** Cackle Fever: the DC as it now stands, and the failed long-rest saves. */
  dc?: number;
  failures?: number;
  /** Sewer Plague: the levels of exhaustion it has given. */
  exhaustion?: number;
  /** Sight Rot: the penalty as a positive number, and the Eyebright doses taken. */
  penalty?: number;
  doses?: number;
  /** A poison's successful repeated saves; `deep`: drow poison's save failed by 5 or more. */
  successes?: number;
  deep?: true;
  /** Madness: the table's roll, and where its row is blinded or deafened, which. */
  roll?: number;
  sense?: 'blinded' | 'deafened';
}

/** The state a creature starts in. `roll` and `senseRoll` (1 to 4) are madness's. */
export function startState(affliction: Affliction, opts: { incubating?: boolean; failedByFive?: boolean; roll?: number; senseRoll?: number } = {}): AfflictionState {
  if (affliction.kind === 'disease') {
    return {
      ...(opts.incubating && { incubating: true as const }),
      ...(affliction.id === 'cackle-fever' ? { dc: 13, failures: 0 } : affliction.id === 'sewer-plague' ? { exhaustion: 1 } : { penalty: 1, doses: 0 }),
    };
  }
  if (affliction.kind === 'poison') return { ...(affliction.repeat && { successes: 0 }), ...(opts.failedByFive && affliction.failedByFive && { deep: true as const }) };
  const roll = opts.roll ?? 1;
  return { roll, ...(madnessRow(affliction, roll)?.blindedOrDeafened && { sense: opts.senseRoll === 1 ? 'blinded' as const : 'deafened' as const }) };
}

const NUMBERS = { dc: 'dc', f: 'failures', x: 'exhaustion', p: 'penalty', d: 'doses', s: 'successes', r: 'roll' } as const;
const PREFIX = 'aff:';

/** The state as `effect.source.id` keeps it (at most 100 characters): "aff:cackle-fever;dc=9;f=1". */
export function stateId(affliction: Affliction, state: AfflictionState): string {
  const parts = Object.entries(NUMBERS).flatMap(([short, key]) => (state[key] === undefined ? [] : [`${short}=${state[key]}`]));
  return [`${PREFIX}${affliction.id}`, ...parts, ...(state.incubating ? ['i'] : []), ...(state.deep ? ['deep'] : []), ...(state.sense ? [state.sense] : [])].join(';');
}

/** Ids for the server alone: those that name tokens (services/effects.ts NAMED, services/oncePerTarget.ts MARK), and the row or combat event an effect came with (services/moments.ts cameWith). */
const TOLD_NOBODY = [PREFIX, 'named:', 'once:', 'with:'];

/** An effect's source as a player is sent it: without the state an affliction keeps in its id (a DC, an incubation, a d100), or the names a creature had. */
export function playerSource<T extends { id?: string }>(source: T): T {
  if (!TOLD_NOBODY.some((prefix) => source.id?.startsWith(prefix))) return source;
  const { id: _state, ...shown } = source;
  return shown as T;
}

/** Whether this effect is a poison or a disease in a creature's system: suspended while the creature is petrified (SRD 5.1, Petrified). */
export const isPoisonOrDisease = (effect: Pick<Effect, 'source'> | undefined): boolean => {
  // The disease a Contagion spell puts on.
  if (effect?.source.kind === 'spell' && effect.source.name.trim().toLowerCase() === 'contagion') return true;
  const kind = readStateId(effect?.source.id)?.affliction.kind;
  return kind === 'poison' || kind === 'disease';
};

/** The affliction and state a `source.id` holds, or null for any other. */
export function readStateId(id: unknown): { affliction: Affliction; state: AfflictionState } | null {
  if (typeof id !== 'string' || !id.startsWith(PREFIX)) return null;
  const [head, ...parts] = id.slice(PREFIX.length).split(';');
  const affliction = afflictionById(head);
  if (!affliction) return null;
  const state: AfflictionState = {};
  for (const part of parts) {
    const [short, value] = part.split('=');
    const key = NUMBERS[short as keyof typeof NUMBERS];
    if (key && /^\d{1,3}$/.test(value ?? '')) state[key] = Number(value);
    else if (part === 'i') state.incubating = true;
    else if (part === 'deep') state.deep = true;
    else if (part === 'blinded' || part === 'deafened') state.sense = part;
  }
  return { affliction, state };
}

// ── The next state ──

export interface Step {
  /** Null once the creature has recovered. */
  state: AfflictionState | null;
  text: string[];
  /** Cackle Fever's third failed save: an indefinite madness is owed. */
  madness?: true;
  /** Sight Rot cured after it had blinded: the blindness stays until magic restores the sight. */
  blinded?: true;
}

/** Whether the next step needs a saving throw, and its DC. */
export function saveOwed(affliction: Affliction, state: AfflictionState): { ability: AbilityKey; dc: number } | null {
  if (affliction.kind === 'disease') {
    if (state.incubating || !affliction.longRestSave) return null;
    return { ability: affliction.longRestSave.ability, dc: state.dc ?? affliction.longRestSave.dc };
  }
  return affliction.kind === 'poison' && affliction.repeat ? { ability: 'con', dc: affliction.dc } : null;
}

const RECOVERED = (name: string): Step => ({ state: null, text: [`Recovers from ${name}.`] });
const exhaustionText = (level: number): string => (level >= EXHAUSTION_MAX ? `Exhaustion level ${EXHAUSTION_MAX}: the creature dies.` : `Exhaustion level ${level} from the disease (set it by hand).`);

/**
 * A disease one long rest later. `d6` is Cackle Fever's drop of the DC on a
 * success; `ointment`, a dose of Eyebright put on before this rest (Sight Rot).
 * While it incubates the step is the symptoms showing, with no save.
 */
export function afterRest(affliction: Disease, state: AfflictionState, saveResult: SaveResult | null, d6Roll: number, ointment = false): Step {
  if (state.incubating) {
    const { incubating: _shown, ...shown } = state;
    return { state: shown, text: ['The symptoms show.'] };
  }
  if (affliction.id === 'sight-rot') {
    if (ointment) {
      const doses = (state.doses ?? 0) + 1;
      return doses >= EYEBRIGHT_DOSES ? { ...RECOVERED(affliction.name), ...((state.penalty ?? 1) >= SIGHT_ROT_PENALTY_MAX && { blinded: true as const }) } : { state: { ...state, doses }, text: [`Eyebright ointment, dose ${doses} of ${EYEBRIGHT_DOSES}: no worse after this rest.`] };
    }
    const penalty = Math.min(SIGHT_ROT_PENALTY_MAX, (state.penalty ?? 1) + 1);
    return { state: { ...state, penalty }, text: [penalty >= SIGHT_ROT_PENALTY_MAX ? 'The penalty is -5: the creature is blinded.' : `The penalty worsens to -${penalty}.`] };
  }
  if (affliction.id === 'sewer-plague') {
    const exhaustion = saveResult === 'success' ? (state.exhaustion ?? 1) - 1 : Math.min(EXHAUSTION_MAX, (state.exhaustion ?? 1) + 1);
    return exhaustion < 1 ? RECOVERED(affliction.name) : { state: { ...state, exhaustion }, text: [exhaustionText(exhaustion)] };
  }
  const dc = state.dc ?? 13;
  if (saveResult === 'success') {
    const next = Math.max(0, dc - d6Roll);
    return next === 0 ? RECOVERED(affliction.name) : { state: { ...state, dc: next }, text: [`The DC drops by ${d6Roll} to ${next}.`] };
  }
  const failures = Math.min(CACKLE_FAILURES_MADNESS, (state.failures ?? 0) + 1);
  const madness = failures === CACKLE_FAILURES_MADNESS && (state.failures ?? 0) < CACKLE_FAILURES_MADNESS;
  return {
    state: { ...state, failures },
    text: [madness ? 'Third failed save: the creature gains a form of indefinite madness.' : `Failed saves: ${failures}.`],
    ...(madness && { madness: true as const }),
  };
}

const dice = (d: DiceRoll & { average: number }): string => `${d.average} (${d.count}d${d.sides}) poison damage`;

/** A poison's repeated save: at its count of successes it ends, a failure deals its damage again. */
export function afterPoisonSave(poison: Poison, state: AfflictionState, saveResult: SaveResult): Step {
  const need = poison.repeat?.successes ?? 1;
  if (saveResult === 'failure') return { state, text: [`Failed save.${poison.repeat?.damage ? ` It takes ${dice(poison.repeat.damage)}.` : ''}`] };
  const successes = (state.successes ?? 0) + 1;
  return successes >= need ? { state: null, text: [`The ${poison.name} ends.`] } : { state: { ...state, successes }, text: [`Successful saves: ${successes} of ${need}.`] };
}

// ── The effect ──

const conditionModifiers = (conditions: readonly EffectCondition[]): Modifier[] => conditions.map((condition) => ({ kind: 'condition', condition }));

function diseaseParts(disease: Disease, state: AfflictionState): { modifiers: Modifier[]; text: string[] } {
  if (state.incubating) {
    const { count, sides, unit } = disease.incubation;
    return { modifiers: [], text: [`${disease.name} incubates: the symptoms show ${sides ? `after ${count}d${sides} ${unit}` : `${count} ${unit} after infection`}.`] };
  }
  if (disease.id === 'cackle-fever') {
    return {
      modifiers: [],
      text: [
        "One level of exhaustion that can't be removed until the disease is cured (set it by hand).",
        `Under great stress (combat, damage, fear, a nightmare): DC ${state.dc} Constitution save, or 5 (1d10) psychic damage and incapacitated with mad laughter for 1 minute, saving again at the end of each of its turns.`,
        'A humanoid starting its turn within 10 feet of the laughing creature: DC 10 Constitution save or infected; one success is immunity to that creature\'s laughter for 24 hours.',
        `After each long rest: DC ${state.dc} Constitution save.`,
      ],
    };
  }
  if (disease.id === 'sewer-plague') {
    return {
      modifiers: [],
      text: [
        exhaustionText(state.exhaustion ?? 1),
        'Regains half the hit points from Hit Dice and none from a long rest (by hand).',
        'After each long rest: DC 11 Constitution save.',
      ],
    };
  }
  const penalty = state.penalty ?? 1;
  return {
    modifiers: [{ kind: 'bonus', target: 'attack.all', amount: -penalty }, ...conditionModifiers(penalty >= SIGHT_ROT_PENALTY_MAX ? ['blinded'] : [])],
    text: [
      `-${penalty} to attack rolls and ability checks that rely on sight: counted on a sheet's weapon attacks; take it off other attack rolls and those checks by hand.`,
      penalty >= SIGHT_ROT_PENALTY_MAX ? 'Blinded until magic such as Lesser Restoration or Heal restores its sight.' : disease.cure,
    ],
  };
}

function poisonParts(poison: Poison, state: AfflictionState): { modifiers: Modifier[]; text: string[] } {
  const conditions = [...poison.conditions, ...(state.deep && poison.failedByFive ? [poison.failedByFive] : [])];
  const text = [`${poison.name} (${poison.type}), DC ${poison.dc} Constitution save.`];
  if (poison.damage) text.push(`On a failed save ${dice(poison.damage)}${poison.damage.half ? ', half as much on a successful one' : ''} (apply it by hand).`);
  if (poison.failedByFive) text.push(`A save failed by 5 or more also leaves the creature ${poison.failedByFive}.`);
  if (poison.repeat) {
    const when = { turnStart: 'at the start of each of its turns', turnEnd: 'at the end of each of its turns', day: 'every 24 hours' }[poison.repeat.at];
    text.push(`It saves again ${when}; ${poison.repeat.successes === 1 ? 'a success ends it' : `${poison.repeat.successes} successful saves end it`}${poison.repeat.damage ? `, each failed one deals ${dice(poison.repeat.damage)}` : ''}.`);
  }
  if (poison.note) text.push(poison.note);
  return { modifiers: conditionModifiers(conditions), text };
}

function madnessParts(madness: Madness, state: AfflictionState): { modifiers: Modifier[]; text: string[] } {
  const row = madnessRow(madness, state.roll ?? 1)!;
  return {
    modifiers: [...conditionModifiers([...(row.conditions ?? []), ...(state.sense ? [state.sense] : [])]), ...(row.modifiers ?? [])],
    text: [
      `${madness.name} (d100: ${state.roll}): ${row.text}`,
      ...(state.sense ? [`It is ${state.sense}.`] : []),
      // The effect counts it on checks and saves only (strDexDis).
      ...(row.modifiers === strDexDis ? ['Give its Strength and Dexterity attack rolls disadvantage by hand.'] : []),
      madness.cure,
    ],
  };
}

/**
 * The effect that stands for the present state, and what the DM is told beside
 * it. `rounds`: what is left of its duration, or a rolled one (torpor, short
 * madness); left out, the data's own. More than an effect counts, or none:
 * it lasts until the DM ends it.
 */
export function afflictionEffect(affliction: Affliction, state: AfflictionState, rounds?: number): { effect: Effect; text: string[] } {
  const parts = affliction.kind === 'disease' ? diseaseParts(affliction, state) : affliction.kind === 'poison' ? poisonParts(affliction, state) : madnessParts(affliction, state);
  const duration = rounds ?? (affliction.kind === 'poison' && affliction.duration && 'rounds' in affliction.duration ? affliction.duration.rounds : undefined);
  const repeat = affliction.kind === 'poison' && affliction.repeat && affliction.repeat.at !== 'day' ? affliction.repeat.at : null;
  return {
    effect: {
      name: affliction.name,
      source: { kind: 'condition', name: affliction.name, id: stateId(affliction, state) },
      modifiers: parts.modifiers,
      duration: duration !== undefined && duration <= ROUNDS_MAX ? { rounds: duration } : { until: 'manual' },
      // A reminder only: the DM steps the affliction, nothing advances by itself. No DC, as the target's owner may be told it.
      ...(repeat && { hooks: [{ at: repeat, of: 'target' as const, action: { prompt: 'Constitution saving throw against the poison is due.' } }] }),
      tone: 'harmful',
    },
    text: parts.text,
  };
}

/** The rounds a rolled time comes to. */
export const roundsOf = (amount: number, unit: 'minutes' | 'hours'): number => amount * (unit === 'minutes' ? MINUTE : HOUR);
