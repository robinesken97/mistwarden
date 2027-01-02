// Added for Mistwarden on 2026-12-18 (table rules: rests, hit points, feats, multiclass minimums, encumbrance).
/**
 * What DMs handle differently, as a campaign's table rules (Campaign.rules,
 * flat beside the equipment settings), read with their defaults. The default
 * is the SRD 5.1 rule, so no stored row needs a migration; `areaHit` alone
 * defaults to the table's grid reading (`touch`), and a campaign that never set
 * it reads areas so. Rules in our own words.
 *
 * - restVariant: how long a short and a long rest take (SRD 5.1 "Resting";
 *   the DMG's gritty and epic variants).
 * - longRestHealing: what a long rest does for hit points: `full` (SRD) or `slow`, the DMG's slow natural healing (no hit
 *   points at the end of a rest; Hit Dice may be spent at the end of a long rest as on a short one). A stored `none`
 *   (an earlier name for the same thing) reads as `slow`.
 * - levelUpHp: how a level's hit points are taken.
 * - levelUpTraining: a player levels up only once the character has trained for
 *   that level (services/downtime.ts, the DM's price and days). Off (SRD).
 * - freeFeatAtLevel1: one feat at level 1 (needs the Feats optional rule).
 * - initiativeVariant: how a 5E fight's order is made (rules/initiative.ts): `standard` is the SRD's d20; `fixed` a score of 10
 *   plus the modifier, nothing rolled; `side` one d20 for the party and one for the others; `speedFactor` rolled anew each
 *   round, with the creature's size and held weapon.
 * - multiclassMinimums: the ability scores a new class asks for (needs the
 *   Multiclassing optional rule).
 * - encumbrance: `simple` is the SRD's carrying capacity; `variant` adds the
 *   speed and roll penalties of the optional encumbrance rule. Whether weight
 *   counts at all stays Campaign.trackEncumbrance (off is off, as before).
 * - unseenKillFeatures: a creature the attacker drops counts for their kill
 *   features (Dark One's Blessing) though their player does not see it (SRD:
 *   the feature fires). Off, it counts only for a creature their player sees,
 *   so the temporary hit points never tell them an unseen one dropped.
 * - playersPushFreely: a player may push or pull a creature from one they
 *   control without a spell or a shove that grants it (token.push without
 *   eventId, services/forcedMove.ts). Off (SRD): forced movement comes from an
 *   effect, and the GM always may.
 * - castInForm: a creature in a form (Wild Shape, Polymorph) may cast a new
 *   spell (services/combatEvents.ts castingOf). Off (SRD 5.1): it cannot, but
 *   for what a cast already made goes on doing and the druid's Beast Spells.
 * - waterCombat: what water does to a weapon attack (SRD 5.1 "Underwater
 *   Combat", rules/worldRules.ts underwaterAttack) is suggested. On (SRD).
 * - waterFire: a creature under water has resistance to fire damage (SRD 5.1 "Underwater
 *   Combat", services/immersion.ts). On (SRD).
 * - longCasting: in a fight a casting time of a minute or more takes the action of each
 *   turn and concentration until it is done (SRD 5.1 "Longer Casting Times",
 *   services/heldSpells.ts). On (SRD). Off, such a spell is cast with one action.
 * - longRestLimit: a second long rest within 24 hours is named to the DM and may go on
 *   (SRD 5.1 "Long Rest", services/longRest.ts). On (SRD); under the normal rest length only.
 * - healersKitForHitDice: the first Hit Die spent since a rest takes one use of a healer's kit from the character's
 *   inventory (rules/hitDiceRules.ts). Off (SRD): Hit Dice need nothing.
 * - hitDiceInFight: in a fight, Hit Dice are spent with an action, up to half of them, once between rests; a short rest
 *   gives back a quarter of them and a long rest all (rules/hitDiceRules.ts). Off (SRD).
 * - instantDeath: damage that takes a character to 0 hit points with at least
 *   its hit point maximum left over, or as much at 0, kills it (SRD 5.1 "Instant
 *   Death", effects/relentless.ts killsOutright). Off, the DM decides.
 * - materialComponents: what a cast asks of the caster's inventory
 *   (rules/spellComponents.ts): nothing (`off`), priced and consumed materials
 *   (`costly`) or every material (`all`, the SRD).
 * - coinWeight: fifty coins weigh a pound (SRD 5.1 "Coinage"). Off, coins weigh
 *   nothing. Counts only where weight does (Campaign.trackEncumbrance).
 * - areaHit: who is in a spell's area (utils/areaGeometry.ts areaHitFor).
 *   `touch`: a square is hit when the area covers any part of it, a creature
 *   when any square it stands on is (a line counts each square's centre,
 *   AREA_HIT_BY_SHAPE). `centre`: the centre of the creature's whole footprint,
 *   the rule before.
 * - lineHit: under `areaHit: touch`, which squares a line counts: those whose
 *   centre it covers (`centre`, the default), a third or a quarter of which it
 *   covers, or any part (`touch`). A creature as any square it stands on.
 * - moralePrompts: the DM gets a morale check card as a creature of theirs drops to half its hit points or fewer
 *   (services/eventPrompts.ts): a reminder, nothing rolled. Off by default: a house rule.
 * - wallsStopAreas: a spell's area does not reach a square with total cover from its
 *   point of origin (SRD 5.1 "Areas of Effect"), but for a spell that spreads around
 *   corners (utils/areaGeometry.ts areaPath). On (SRD).
 * - wallsStopPlayers: a player's drop is refused where walls, windows or shut doors leave no way to it (the server's
 *   services/wayRound.ts). Read only on a map with dynamic lighting on. On.
 * - autoSuccess: an ability check the DM asks for needs no luck where the DC is low for the creature (automaticSuccess
 *   below, services/rollRequests.ts). Off (SRD): every check is rolled.
 * - proficiencyDie: in a check or save the DM asks for, a die stands in for the proficiency bonus (proficiencyDieSides).
 *   Off (SRD): the bonus is added.
 * - skillOtherAbility: the DM may ask for a skill with another ability than its own (SRD 5.1, "Variant: Skills with
 *   Different Abilities"). On, as the SRD offers it.
 * - climbOnto, disarm, markFoe, overrun, shoveAside, cleave: optional combat actions a table may add
 *   (services/turnEconomy.ts, services/turnEvents.ts). Off.
 * - lastingInjuries, shockPrompts: the DM gets a card as a character takes a critical hit or drops to 0 hit points
 *   (lastingInjuries), or takes half their hit point maximum or more at once (shockPrompts); services/optionalPrompts.ts.
 * - fortuneDice: a character has 5 + half their level points, new at each level, each a d6 added to a roll or a failed
 *   death save turned (frontend utils/fortuneDice.ts).
 * - crowdAttacks: the DM's stat block attacks work out how many of a crowd hit (frontend utils/crowdAttacks.ts).
 * - firearms: a weapon with the "Reload (n)" property is reloaded after n shots, one with "Spray fire" may spray an area
 *   (services/firearms.ts).
 * - rearAdvantage: an attack from behind the way a token faces has advantage (rules/targetContext.ts fromBehind).
 * - potionMixing, scrollMishaps: the DM gets a card as a character drinks a potion while another may still work, or fails to
 *   cast from a Spell Scroll, with the campaign's table for it (services/optionalPrompts.ts).
 *   All eight are off by default: none is an SRD 5.1 rule.
 * - chaseSprintLimit, chaseSprintSave, chaseComplications, chaseExhaustionRest, chaseOpportunityAttacks: how a chase is run
 *   (the server's services/chase.ts). Each creature sprints 3 + its Constitution modifier times for free, a DC 10 check
 *   follows each sprint after that (a saving throw with chaseSprintSave), something may be in the way after each turn
 *   (`turn`), each round or never, a short rest already ends the exhaustion it brought (`short`; `long`: only a long
 *   one), and nobody in it makes opportunity attacks on another in it.
 *
 * ---------------------------------------------------------------------------
 * DUPLICATED FILE — it exists in
 *   backend/src/utils/rules/tableRules.ts
 *   frontend/src/utils/rules/tableRules.ts
 * byte for byte. backend/src/utils/rules/__tests__/tableRules.test.ts
 * compares the two. The server reads it for a rest that passes
 * (services/effectClock.ts), a level-up saved (routes/characters.ts) and a
 * creature's speed (services/creatureSpeeds.ts); the client for the rest
 * dialog, the level-up and the sheet.
 * ---------------------------------------------------------------------------
 */

import type { ComponentMode } from './spellComponents';

export const REST_VARIANTS = ['normal', 'gritty', 'epic'] as const;
export type RestVariant = (typeof REST_VARIANTS)[number];
export const LONG_REST_HEALINGS = ['full', 'slow'] as const;
export type LongRestHealing = (typeof LONG_REST_HEALINGS)[number];
export const LEVEL_UP_HPS = ['choose', 'average', 'roll', 'rerollOnes'] as const;
export type LevelUpHp = (typeof LEVEL_UP_HPS)[number];
export const ENCUMBRANCES = ['simple', 'variant'] as const;
export type Encumbrance = (typeof ENCUMBRANCES)[number];
export const INITIATIVE_VARIANTS = ['standard', 'fixed', 'side', 'speedFactor'] as const;
export type InitiativeVariant = (typeof INITIATIVE_VARIANTS)[number];
export const AREA_HITS = ['touch', 'centre'] as const;
export type AreaHitRule = (typeof AREA_HITS)[number];
export const LINE_HITS = ['centre', 'third', 'quarter', 'touch'] as const;
export type LineHitRule = (typeof LINE_HITS)[number];

export const CHASE_COMPLICATIONS = ['turn', 'round', 'off'] as const;
export type ChaseComplications = (typeof CHASE_COMPLICATIONS)[number];
export const CHASE_EXHAUSTION_RESTS = ['short', 'long'] as const;
export type ChaseExhaustionRest = (typeof CHASE_EXHAUSTION_RESTS)[number];

export const MATERIAL_COMPONENTS = ['off', 'costly', 'all'] as const satisfies readonly ComponentMode[];

export interface TableRules {
  /** How a fight's order is made; `standard` is the SRD's. */
  initiativeVariant: InitiativeVariant;
  restVariant: RestVariant;
  longRestHealing: LongRestHealing;
  levelUpHp: LevelUpHp;
  freeFeatAtLevel1: boolean;
  /** True: a player's level-up needs training bought in the days between adventures (a house rule; off is the SRD). */
  levelUpTraining: boolean;
  /** True: a new class asks for its ability scores (SRD). */
  multiclassMinimums: boolean;
  encumbrance: Encumbrance;
  /** True: kill features fire for a creature the attacker's player does not see (SRD). */
  unseenKillFeatures: boolean;
  /** True: a player pushes or pulls a creature without a spell's grant (a house rule; off is the SRD). */
  playersPushFreely: boolean;
  /** True: a creature in a form casts as it would in its own shape (a house rule; off is the SRD). */
  castInForm: boolean;
  /** True: an attack under water has its disadvantage or its miss suggested (SRD). */
  waterCombat: boolean;
  /** True: fire does half its damage to a creature under water (SRD). */
  waterFire: boolean;
  /** True: a casting time of a minute or more takes the action of each turn in a fight (SRD). */
  longCasting: boolean;
  /** True: the DM is told of a second long rest within 24 hours (SRD). */
  longRestLimit: boolean;
  /** True: spending Hit Dice takes a use of a healer's kit first (optional; off is the SRD). */
  healersKitForHitDice: boolean;
  /** True: Hit Dice may be spent with an action in a fight, and rests give more of them back (optional; off is the SRD). */
  hitDiceInFight: boolean;
  /** True: damage with the hit point maximum left over at 0 kills a character (SRD). */
  instantDeath: boolean;
  /** Which material components a cast asks for. */
  materialComponents: ComponentMode;
  /** True: coins count in the carried weight (SRD). */
  coinWeight: boolean;
  /** Who is in a spell's area: any square touched (`touch`), or the centre of the whole footprint (`centre`). */
  areaHit: AreaHitRule;
  /** Under `areaHit: touch`, which squares a line counts: by their centre, a third or a quarter covered, or any part. */
  lineHit: LineHitRule;
  /** True: walls and closed doors stop a spell's area (SRD). */
  wallsStopAreas: boolean;
  /** True: on a map with dynamic lighting, walls and shut doors stop the tokens players move. */
  wallsStopPlayers: boolean;
  /** True: a requested ability check succeeds without luck where its DC is low for the creature. */
  autoSuccess: boolean;
  /** True: a die is rolled in place of the proficiency bonus in a requested check or save. */
  proficiencyDie: boolean;
  /** True: a skill check may be asked with another ability than the skill's own (SRD variant). */
  skillOtherAbility: boolean;
  /** True: the inventory says when a container holds more than it can (SRD 5.1, "Container Capacity"). */
  containerCapacity: boolean;
  /** True: a creature may climb onto a bigger one by a contest (optional). */
  climbOnto: boolean;
  /** True: an attack may knock a held item from a creature (optional). */
  disarm: boolean;
  /** True: a creature may mark a foe for its opportunity attacks (optional). */
  markFoe: boolean;
  /** True: a creature may force its way through a foe's space (optional). */
  overrun: boolean;
  /** True: a shove may move the target to the side (optional). */
  shoveAside: boolean;
  /** True: the DM is told of damage a melee blow may carry over to another creature (optional). */
  cleave: boolean;
  /** True: the DM is prompted for a morale check at half hit points (a house rule). */
  moralePrompts: boolean;
  /** True: the DM is prompted for a lasting injury. */
  lastingInjuries: boolean;
  /** True: the DM is prompted for a shock save after heavy damage at once. */
  shockPrompts: boolean;
  /** True: characters have fortune dice. */
  fortuneDice: boolean;
  /** True: a crowd's hits are worked out for the DM. */
  crowdAttacks: boolean;
  /** True: weapons reload and may spray fire. */
  firearms: boolean;
  /** True: an attack from behind a creature has advantage. */
  rearAdvantage: boolean;
  /** True: the DM is prompted where two potions meet in one body. */
  potionMixing: boolean;
  /** True: the DM is prompted where a Spell Scroll fails. */
  scrollMishaps: boolean;
  /** True: in a chase only 3 + the Constitution modifier sprints are free. */
  chaseSprintLimit: boolean;
  /** True: a sprint beyond those asks for a Constitution saving throw, not a check. */
  chaseSprintSave: boolean;
  /** When something may be in the way in a chase. */
  chaseComplications: ChaseComplications;
  /** The shortest rest that ends the exhaustion a chase brought. */
  chaseExhaustionRest: ChaseExhaustionRest;
  /** True: those in a chase make opportunity attacks on each other. */
  chaseOpportunityAttacks: boolean;
}

export const TABLE_RULE_DEFAULTS: Readonly<TableRules> = {
  initiativeVariant: 'standard', restVariant: 'normal', longRestHealing: 'full', levelUpHp: 'choose', levelUpTraining: false, freeFeatAtLevel1: false, multiclassMinimums: true, encumbrance: 'simple',
  unseenKillFeatures: true, playersPushFreely: false, castInForm: false, waterCombat: true,
  waterFire: true, longCasting: true, longRestLimit: true, healersKitForHitDice: false, hitDiceInFight: false,
  instantDeath: false, materialComponents: 'off', coinWeight: false, areaHit: 'touch', lineHit: 'centre', wallsStopAreas: true, wallsStopPlayers: true, moralePrompts: false,
  autoSuccess: false, proficiencyDie: false, skillOtherAbility: true, containerCapacity: false,
  climbOnto: false, disarm: false, markFoe: false, overrun: false, shoveAside: false, cleave: false,
  lastingInjuries: false, shockPrompts: false, fortuneDice: false, crowdAttacks: false, firearms: false, rearAdvantage: false,
  potionMixing: false, scrollMishaps: false,
  chaseSprintLimit: true, chaseSprintSave: false, chaseComplications: 'turn', chaseExhaustionRest: 'short', chaseOpportunityAttacks: false,
};
/** The house rules that are on or off and off by default (Campaign settings, Optional rules). */
export const OPTIONAL_TABLE_RULES = ['lastingInjuries', 'shockPrompts', 'fortuneDice', 'crowdAttacks', 'firearms', 'rearAdvantage', 'potionMixing', 'scrollMishaps'] as const;
export type OptionalTableRule = (typeof OPTIONAL_TABLE_RULES)[number];

export const TABLE_RULE_KEYS = Object.keys(TABLE_RULE_DEFAULTS) as readonly (keyof TableRules)[];

/** The stored rules read with the defaults: a value that is no choice counts as left out. */
export function tableRulesOf(stored: unknown): TableRules {
  const map = stored && typeof stored === 'object' && !Array.isArray(stored) ? (stored as Record<string, unknown>) : {};
  const out: TableRules = { ...TABLE_RULE_DEFAULTS };
  if ((INITIATIVE_VARIANTS as readonly unknown[]).includes(map.initiativeVariant)) out.initiativeVariant = map.initiativeVariant as InitiativeVariant;
  if ((REST_VARIANTS as readonly unknown[]).includes(map.restVariant)) out.restVariant = map.restVariant as RestVariant;
  if ((LONG_REST_HEALINGS as readonly unknown[]).includes(map.longRestHealing)) out.longRestHealing = map.longRestHealing as LongRestHealing;
  else if (map.longRestHealing === 'none') out.longRestHealing = 'slow';
  if ((LEVEL_UP_HPS as readonly unknown[]).includes(map.levelUpHp)) out.levelUpHp = map.levelUpHp as LevelUpHp;
  if ((ENCUMBRANCES as readonly unknown[]).includes(map.encumbrance)) out.encumbrance = map.encumbrance as Encumbrance;
  if (typeof map.levelUpTraining === 'boolean') out.levelUpTraining = map.levelUpTraining;
  if (typeof map.freeFeatAtLevel1 === 'boolean') out.freeFeatAtLevel1 = map.freeFeatAtLevel1;
  if (typeof map.multiclassMinimums === 'boolean') out.multiclassMinimums = map.multiclassMinimums;
  if (typeof map.unseenKillFeatures === 'boolean') out.unseenKillFeatures = map.unseenKillFeatures;
  if (typeof map.playersPushFreely === 'boolean') out.playersPushFreely = map.playersPushFreely;
  if (typeof map.castInForm === 'boolean') out.castInForm = map.castInForm;
  if (typeof map.waterCombat === 'boolean') out.waterCombat = map.waterCombat;
  if (typeof map.waterFire === 'boolean') out.waterFire = map.waterFire;
  if (typeof map.longCasting === 'boolean') out.longCasting = map.longCasting;
  if (typeof map.longRestLimit === 'boolean') out.longRestLimit = map.longRestLimit;
  if (typeof map.healersKitForHitDice === 'boolean') out.healersKitForHitDice = map.healersKitForHitDice;
  if (typeof map.hitDiceInFight === 'boolean') out.hitDiceInFight = map.hitDiceInFight;
  if (typeof map.instantDeath === 'boolean') out.instantDeath = map.instantDeath;
  if ((MATERIAL_COMPONENTS as readonly unknown[]).includes(map.materialComponents)) out.materialComponents = map.materialComponents as ComponentMode;
  if (typeof map.coinWeight === 'boolean') out.coinWeight = map.coinWeight;
  if ((AREA_HITS as readonly unknown[]).includes(map.areaHit)) out.areaHit = map.areaHit as AreaHitRule;
  if ((LINE_HITS as readonly unknown[]).includes(map.lineHit)) out.lineHit = map.lineHit as LineHitRule;
  if (typeof map.wallsStopAreas === 'boolean') out.wallsStopAreas = map.wallsStopAreas;
  if (typeof map.wallsStopPlayers === 'boolean') out.wallsStopPlayers = map.wallsStopPlayers;
  if (typeof map.autoSuccess === 'boolean') out.autoSuccess = map.autoSuccess;
  if (typeof map.proficiencyDie === 'boolean') out.proficiencyDie = map.proficiencyDie;
  if (typeof map.skillOtherAbility === 'boolean') out.skillOtherAbility = map.skillOtherAbility;
  if (typeof map.containerCapacity === 'boolean') out.containerCapacity = map.containerCapacity;
  for (const key of ['climbOnto', 'disarm', 'markFoe', 'overrun', 'shoveAside', 'cleave'] as const) {
    if (typeof map[key] === 'boolean') out[key] = map[key];
  }
  for (const key of ['chaseSprintLimit', 'chaseSprintSave', 'chaseOpportunityAttacks'] as const) {
    if (typeof map[key] === 'boolean') out[key] = map[key];
  }
  if ((CHASE_COMPLICATIONS as readonly unknown[]).includes(map.chaseComplications)) out.chaseComplications = map.chaseComplications as ChaseComplications;
  if ((CHASE_EXHAUSTION_RESTS as readonly unknown[]).includes(map.chaseExhaustionRest)) out.chaseExhaustionRest = map.chaseExhaustionRest as ChaseExhaustionRest;
  if (typeof map.moralePrompts === 'boolean') out.moralePrompts = map.moralePrompts;
  for (const key of OPTIONAL_TABLE_RULES) if (typeof map[key] === 'boolean') out[key] = map[key] as boolean;
  return out;
}

// ---------------------------------------------------------------------------
// Rests
// ---------------------------------------------------------------------------

export type RestKind = 'short' | 'long';

/** How long each rest takes, in minutes. Normal is the SRD's hour and eight hours. */
export const REST_MINUTES: Readonly<Record<RestVariant, Readonly<Record<RestKind, number>>>> = {
  normal: { short: 60, long: 480 },
  gritty: { short: 480, long: 10080 },
  epic: { short: 5, long: 60 },
};

export const restMinutes = (variant: RestVariant, kind: RestKind): number => REST_MINUTES[variant][kind];

/** "5 minutes", "1 hour", "8 hours", "7 days". */
export function durationWords(minutes: number): string {
  const [n, unit] = minutes % 1440 === 0 ? [minutes / 1440, 'day'] : minutes % 60 === 0 ? [minutes / 60, 'hour'] : [minutes, 'minute'];
  return `${n} ${unit}${n === 1 ? '' : 's'}`;
}

/** "It takes 1 hour.", the rest window's lead. */
export const restTakes = (variant: RestVariant, kind: RestKind): string => `It takes ${durationWords(restMinutes(variant, kind))}.`;

/** Whether a long rest brings hit points back: only the SRD's does. Slow natural healing leaves them to Hit Dice. */
export const longRestHeals = (healing: LongRestHealing): boolean => healing === 'full';

// ---------------------------------------------------------------------------
// Hit points on level-up
// ---------------------------------------------------------------------------

/** How a level-up's hit points may be taken: by the fixed average, by a roll, or by either. */
export function levelUpHpWays(rule: LevelUpHp): { average: boolean; roll: boolean } {
  return { average: rule === 'choose' || rule === 'average', roll: rule !== 'average' };
}

/** Whether a recorded level-up (its `choices.hp`) was taken in a way the rule allows. */
export function levelUpHpAllowed(rule: LevelUpHp, taken: unknown): boolean {
  const ways = levelUpHpWays(rule);
  return taken === 'average' ? ways.average : taken === 'roll' ? ways.roll : false;
}

/** A die rolled by the rule: with `rerollOnes`, a 1 is rolled once more and the second roll stands. */
export function levelUpHpDie(rule: LevelUpHp, sides: number, rollOne: (sides: number) => number): number {
  const first = rollOne(sides);
  return rule === 'rerollOnes' && first === 1 ? rollOne(sides) : first;
}

// ---------------------------------------------------------------------------
// Multiclass minimums
// ---------------------------------------------------------------------------

export type MulticlassAbility = 'strength' | 'dexterity' | 'constitution' | 'intelligence' | 'wisdom' | 'charisma';

/** What a class asks of who multiclasses into or out of it: every ability of `all` and one of `any`, at `score` or higher (13 where absent). */
export interface MulticlassMinimum { all?: readonly MulticlassAbility[]; any?: readonly MulticlassAbility[]; score?: number }

/** The minimums class rows of the library state, by class name in lower case. A name not in it goes by the SRD table. */
export type ClassMinimums = ReadonlyMap<string, MulticlassMinimum>;

/** SRD 5.1 "Multiclassing", Prerequisites: every ability listed, 13 or higher; the fighter either of two. */
export const MULTICLASS_PREREQUISITES: Readonly<Record<string, MulticlassMinimum>> = {
  barbarian: { all: ['strength'] }, bard: { all: ['charisma'] }, cleric: { all: ['wisdom'] }, druid: { all: ['wisdom'] },
  fighter: { any: ['strength', 'dexterity'] }, monk: { all: ['dexterity', 'wisdom'] }, paladin: { all: ['strength', 'charisma'] },
  ranger: { all: ['dexterity', 'wisdom'] }, rogue: { all: ['dexterity'] }, sorcerer: { all: ['charisma'] },
  warlock: { all: ['charisma'] }, wizard: { all: ['intelligence'] },
};
export const MULTICLASS_MINIMUM = 13;

/**
 * The minimums the library's class rows state (`progression.multiclass.minimums`).
 * shortcut: a sheet names its classes by name only, so of two books' rows of one name the first listed counts, on the server
 * and the client alike; keep the row's source on the sheet's class if a table ever plays both.
 */
export function classMinimums(rows: ReadonlyArray<{ name: string; progression: unknown }>): ClassMinimums {
  const seen = new Set<string>();
  const out = new Map<string, MulticlassMinimum>();
  for (const row of rows) {
    const key = row.name.trim().toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const own = (row.progression as { multiclass?: { minimums?: MulticlassMinimum } } | null | undefined)?.multiclass?.minimums;
    if (own) out.set(key, own);
  }
  return out;
}

/** What a class asks: its row's own minimums, else the SRD table's; undefined for a class neither knows. */
export function minimumOf(className: string, own?: ClassMinimums): MulticlassMinimum | undefined {
  const key = className.trim().toLowerCase();
  return own?.get(key) ?? MULTICLASS_PREREQUISITES[key];
}

/** Whether `score` of each ability meets one class's minimum. A class with no entry (homebrew that states none) asks for nothing. */
export function meetsMinimum(className: string, score: (ability: MulticlassAbility) => number, own?: ClassMinimums): boolean {
  const p = minimumOf(className, own);
  if (!p) return true;
  const enough = (a: MulticlassAbility) => score(a) >= (p.score ?? MULTICLASS_MINIMUM);
  return (p.all ?? []).every(enough) && (!p.any || p.any.some(enough));
}

/** Whether a new class may be taken: the minimums of the new class and of every class held (SRD 5.1), unless the table ignores them. */
export function mayMulticlassInto(rules: Pick<TableRules, 'multiclassMinimums'>, newClass: string, held: readonly string[], score: (ability: MulticlassAbility) => number, own?: ClassMinimums): boolean {
  if (!rules.multiclassMinimums) return true;
  return [newClass, ...held].every((name) => meetsMinimum(name, score, own));
}

// ---------------------------------------------------------------------------
// Encumbrance (the optional rule): by weight against the Strength score
// ---------------------------------------------------------------------------

export type LoadLevel = 'light' | 'encumbered' | 'heavy';

/** Pounds a point of Strength carries before it slows (x5) and before it slows a lot (x10). */
export const ENCUMBERED_PER_STRENGTH = 5;
export const HEAVY_PER_STRENGTH = 10;
/** Feet the speed drops at each level. */
export const LOAD_SPEED_PENALTY: Readonly<Record<LoadLevel, number>> = { light: 0, encumbered: 10, heavy: 20 };

/** SRD 5.1, "Coinage": fifty coins, of whatever metal, weigh a pound. */
export const COINS_PER_POUND = 50;

/** The weight of a sheet's coins (its `currency`, a count for each metal), in pounds. */
export function coinsWeight(currency: unknown): number {
  const counts = currency && typeof currency === 'object' && !Array.isArray(currency) ? Object.values(currency) : [];
  return counts.reduce((sum: number, n) => sum + (typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : 0), 0) / COINS_PER_POUND;
}

/** What the coins add to the carried weight under the campaign's rule. */
type CoinRule = Partial<Pick<TableRules, 'coinWeight'>>;

/** The weight an inventory adds up to: an item with no weight counts nothing, one with no quantity is one, one used up (0) nothing. With `rules.coinWeight` the coins of `currency` count too. */
export function carriedWeight(inventory: unknown, rules: CoinRule = {}, currency?: unknown): number {
  const coins = rules.coinWeight ? coinsWeight(currency) : 0;
  if (!Array.isArray(inventory)) return coins;
  return coins + inventory.reduce((sum: number, raw) => {
    const row = raw && typeof raw === 'object' ? (raw as { weight?: unknown; quantity?: unknown }) : {};
    const weight = typeof row.weight === 'number' && Number.isFinite(row.weight) && row.weight > 0 ? row.weight : 0;
    const quantity = typeof row.quantity === 'number' && Number.isFinite(row.quantity) && row.quantity >= 0 ? row.quantity : 1;
    return sum + weight * quantity;
  }, 0);
}

/** How loaded a creature is under the variant: over 5 times its Strength score in pounds, and over 10 times. A sheet with no Strength score is never loaded. */
export function loadLevel(weight: number, strengthScore: number): LoadLevel {
  const score = Number.isFinite(strengthScore) ? Math.max(0, strengthScore) : 0;
  if (score === 0) return 'light';
  if (weight > score * HEAVY_PER_STRENGTH) return 'heavy';
  return weight > score * ENCUMBERED_PER_STRENGTH ? 'encumbered' : 'light';
}

/**
 * The feet a load takes off the speed: nothing unless the table plays the variant and tracks weight.
 * `tracks` is Campaign.trackEncumbrance, `currency` the sheet's coins.
 */
export function loadSpeedPenalty(rules: Pick<TableRules, 'encumbrance'> & CoinRule, tracks: boolean, inventory: unknown, strengthScore: number, currency?: unknown): number {
  return rules.encumbrance === 'variant' && tracks ? LOAD_SPEED_PENALTY[loadLevel(carriedWeight(inventory, rules, currency), strengthScore)] : 0;
}

/** Whether the load gives disadvantage on Strength, Dexterity and Constitution checks, attacks and saves (heavily encumbered, variant only). */
export function heavyLoad(rules: Pick<TableRules, 'encumbrance'> & CoinRule, tracks: boolean, inventory: unknown, strengthScore: number, currency?: unknown): boolean {
  return rules.encumbrance === 'variant' && tracks && loadLevel(carriedWeight(inventory, rules, currency), strengthScore) === 'heavy';
}

// ---------------------------------------------------------------------------
// Optional check rules
// ---------------------------------------------------------------------------

/**
 * Whether a check succeeds with no roll under `autoSuccess`: a DC of at most the ability score less 5, or, with
 * proficiency, a DC of at most 10 (15 from level 11). Not for saves, attacks or contests.
 */
export function automaticSuccess({ dc, score, proficient, level }: { dc: number; score: number | null; proficient: boolean; level: number }): boolean {
  return (score !== null && dc <= score - 5) || (proficient && dc <= (level >= 11 ? 15 : 10));
}

/** The die that stands in for a proficiency bonus of +2 to +6 (d4 to d12), or null for any other number. */
export function proficiencyDieSides(bonus: number): number | null {
  return Number.isInteger(bonus) && bonus >= 2 && bonus <= 6 ? bonus * 2 : null;
}

/**
 * The proficiency dice in place of a breakdown's proficiency terms: one die for the bonus, two where it is doubled
 * (expertise). Any other term, a half proficiency too, stays a number. `removed` is what the flat bonus loses.
 */
export function proficiencyDice<T extends { amount: number; kind?: string; dice?: string; granted?: boolean }>(terms: readonly T[], bonus: number): { terms: T[]; dice: string; removed: number } {
  const sides = proficiencyDieSides(bonus);
  let dice = '';
  let removed = 0;
  const out = terms.map((term) => {
    const times = term.amount === bonus ? 1 : term.amount === bonus * 2 ? 2 : 0;
    if (!sides || !times || !(term.granted || term.kind === 'proficiency' || term.kind === 'expertise')) return term;
    dice += `+${times}d${sides}`;
    removed += term.amount;
    return { ...term, amount: 0, dice: `${times}d${sides}` };
  });
  return { terms: out, dice, removed };
}

// ---------------------------------------------------------------------------
// Containers (SRD 5.1, "Container Capacity")
// ---------------------------------------------------------------------------

/** The pounds of gear a container holds, by its name in lower case. Those the table measures in liquid are left out. */
export const CONTAINER_CAPACITY_LB: Readonly<Record<string, number>> = {
  backpack: 30, basket: 40, chest: 300, pouch: 6, sack: 30, 'bag of holding': 500,
};

interface StoredRow { name?: unknown; weight?: unknown; quantity?: unknown; containedIn?: unknown }
const nameKey = (v: unknown): string => (typeof v === 'string' ? v.trim().toLowerCase() : '');

/** What a row of this name holds, in pounds; null where it is no container. */
export const containerCapacityOf = (name: unknown): number | null => CONTAINER_CAPACITY_LB[nameKey(name)] ?? null;

/**
 * Each container with something kept in it: what it holds and what it may. A row is in the container it names
 * (`containedIn`); two rows of one name, or a row of several, hold that many times as much. A container kept in another
 * weighs there with what it holds, but for a Bag of Holding, which weighs the same whatever is in it (SRD 5.1).
 */
export function containerLoads(inventory: unknown): Array<{ name: string; weight: number; capacity: number }> {
  const rows = (Array.isArray(inventory) ? inventory : []).filter((r): r is StoredRow => !!r && typeof r === 'object');
  const holders = new Map<string, { name: string; weight: number; capacity: number }>();
  for (const row of rows) {
    const each = containerCapacityOf(row.name);
    if (each === null) continue;
    const key = nameKey(row.name);
    const count = typeof row.quantity === 'number' && row.quantity >= 0 ? row.quantity : 1;
    const held = holders.get(key) ?? { name: (row.name as string).trim(), weight: 0, capacity: 0 };
    holders.set(key, { ...held, capacity: held.capacity + each * count });
  }
  // `seen` stops two containers named as each other's contents from counting round and round.
  const inside = (key: string, root: string, seen: Set<string>): number => rows.reduce((sum, row) => {
    const own = nameKey(row.name);
    // No container counts in one of its own name, nor in what is kept inside it.
    if (nameKey(row.containedIn) !== key || own === key || own === root) return sum;
    const nested = holders.has(own) && own !== 'bag of holding' && !seen.has(own) ? inside(own, root, seen.add(own)) : 0;
    return sum + carriedWeight([row]) + nested;
  }, 0);
  for (const [key, held] of holders) held.weight = inside(key, key, new Set([key]));
  return [...holders.values()].filter((h) => h.weight > 0);
}
