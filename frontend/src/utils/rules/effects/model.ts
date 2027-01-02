// Added for Mistwarden on 2026-12-12.
/**
 * One effect model for 5E: what a feature, spell or item does to the numbers
 * and rolls of the creature that has it.
 *
 * ---------------------------------------------------------------------------
 * DUPLICATED DIRECTORY — every file in utils/rules/effects/ exists in
 *   backend/src/utils/rules/effects/
 *   frontend/src/utils/rules/effects/
 * byte for byte. backend/src/utils/rules/__tests__/effectsParity.test.ts
 * compares the two directories and fails on any difference.
 * ---------------------------------------------------------------------------
 *
 * Definitions and instances share one shape, `Effect`:
 * - A definition says what a thing does: an SRD mapping in srdFeatures.ts, or
 *   a copy on a sheet's feature entry (`FeatureEntry.effects`).
 * - An instance says what is on a creature now: the sheet's `activeEffects`
 *   (hand-managed, read through an adapter in evaluate.ts). A table store with
 *   a round clock comes later.
 * A character's own passive features are never stored as instances: they are
 * evaluated from the sheet every time, so a corrected mapping applies at once.
 *
 * Only the kinds `bonus`, `set`, `roll`, `minRoll`, `proficiency`, `minusDice`, `acFloor`, `speedScale`, `aura` and `hpMaxKept` are evaluated so far (evaluate.ts),
 * `spellMod` (spellMods.ts), `condition` (services/effectConditions.ts), `noReactions` (services/reactions.ts),
 * `bonusAttack` and `bonusAction` (bonusAttacks.ts),
 * and `critRange`, `critDice`, `attackCount`, `magicStrikes`, `weaponAs`, `attackOption`, `attackNote` and `attackIgnore` (attacks.ts), `kill` (kill.ts);
 * the others are declared so stored data needs no migration when they are.
 */

import type { FeatureAttack } from './attacks';
import type { BonusActionMove, BonusAttackBy, BonusAttackHook, WeaponProperty } from './bonusAttacks';
import type { AbilityKey, DamageRider, FeatureCost, FeatureRecharge, LevelFormula, RerollRollKind, RerollRule } from '../fifthEdition';
import type { CreatureSize } from '../targetContext';

export type { AbilityKey };

export const DAMAGE_TYPES = ['acid', 'bludgeoning', 'cold', 'fire', 'force', 'lightning', 'necrotic', 'piercing', 'poison', 'psychic', 'radiant', 'slashing', 'thunder'] as const;
export type DamageType = (typeof DAMAGE_TYPES)[number];

/**
 * A number on a sheet: typed, a class-level formula, an ability modifier, the
 * proficiency bonus, the total level, or a sum of up to four of these.
 * Divine Sense: { sum: [1, { ability: 'cha' }] }. `best`: the highest of these modifiers ("Strength or Dexterity, your choice").
 */
export type Formula =
  | number
  | LevelFormula
  | { ability: AbilityKey; min?: number }
  | { best: AbilityKey[] }
  | { proficiency: true; times?: number }
  | { totalLevel: true; times?: number; divideUp?: number }
  | { sum: Formula[] };
export const DICE_SIDES = [3, 4, 6, 8, 10, 12, 20] as const;
export type DiceFormula = { count: Formula; sides: (typeof DICE_SIDES)[number] };

export const SPEED_KINDS = ['walk', 'fly', 'swim', 'climb', 'burrow'] as const;
/**
 * What a numeric modifier lands on. One string union, so a breakdown is a filter over targets.
 * `carry`: sizes larger the creature counts as for carrying capacity, each doubling it (Powerful Build: 1);
 * `attunementMax`: more magic items it may attune to; `passive.<skill>`: the passive score alone (Observant-style);
 * `speed.<kind>` other than walk: a `set` gives the base (a number, or `asWalk`), a `bonus` adds to it (rules/fifthEdition.ts fifthEditionOtherSpeeds).
 */
export type StatTarget =
  | 'ac' | 'initiative' | 'hpMax' | 'hpMaxPerLevel' | 'spellDC' | 'spellAttack' | 'carry' | 'attunementMax'
  | `speed.${(typeof SPEED_KINDS)[number]}`
  | `ability.${AbilityKey}` | `save.${AbilityKey | 'all'}` | `check.${AbilityKey | 'all'}`
  | `skill.${string}` | `passive.${'perception' | 'investigation' | 'insight'}`
  /**
   * The score as the sheet reads it (an Ioun Stone raises it, up to `max`; a lasting change lowers it, to 0 at the least, or sets it: lasting.ts)
   * and the proficiency bonus: unlike `ability.<key>`, never stored.
   */
  | `score.${AbilityKey}` | 'proficiencyBonus'
  | `attack.${'melee' | 'ranged' | 'spell' | 'all'}` | `damage.${'melee' | 'ranged' | 'spell' | 'all'}`;

export const ROLL_SELECTOR_KINDS = ['attack', 'save', 'check', 'attackAgainst', 'death'] as const;
export type RollSelector = { kind: (typeof ROLL_SELECTOR_KINDS)[number]; ability?: AbilityKey; skill?: string };

/**
 * Sheet state the evaluator reads off the sheet itself (worn armor, shield, weapons in use).
 * `wearingArmor`: body armor worn (a shield alone is no armor). `oneMeleeWeaponOnly`: exactly one weapon in use,
 * a melee weapon without the two-handed property (Dueling); `meleeWeaponEachHand`: one held in each hand, two of a row too. Weapons are known by the SRD table's names. `hears`: not deafened
 * (Countercharm), settled where the modifiers are collected, for a creature without a sheet by the effects on it.
 */
export const SHEET_TAGS = ['noBodyArmor', 'noHeavyArmor', 'noShield', 'wearingArmor', 'oneMeleeWeaponOnly', 'hears', 'holdingShield', 'wearingHeavyArmor', 'meleeWeaponEachHand'] as const;
export type SheetTag = (typeof SHEET_TAGS)[number];
/** Roll context the evaluator cannot always know; an unknown one makes a roll reason `conditional`. */
export const CONTEXT_TAGS = [
  'vsMagic', 'vsPoison', 'vsFrightened', 'vsCharmed', 'vsSeenEffect', 'inDimLight', 'targetWithin5ft', 'allyNearTarget', 'movedHalfSpeed', 'withProficiency', 'inSunlight',
  // A save against a spell, or against being given one of these conditions (a generic aura's `saveAdvantage`, aura.ts).
  'vsSpell', 'vsBlinded', 'vsDeafened', 'vsParalyzed', 'vsPetrified', 'vsPoisoned', 'vsRestrained', 'vsStunned',
  // A save against plants made or moved by magic to hinder movement (Entangle).
  'vsPlants',
  // The attacker is on the side of the aura's holder (a generic aura's `attackedAdvantage`; targetContext.ts).
  'fromAuraSide',
  // Of the same grant: the attacker is not the aura's holder itself, and the attack is a melee one (targetContext.ts, the only reader that knows).
  'notByAuraHolder', 'byMelee',
  // The attacker is an aberration, celestial, elemental, fey, fiend or undead (Protection from Evil and Good); the server alone counts it.
  'byOtherworldly',
  // A save against a spell that a fiend or an undead cast (Holy Nimbus): the server's to find (services/combatEvents.ts rollSave), as its type is the DM's to know.
  'vsFiendUndeadSpell',
  // A save against a spell whose caster is within 5 feet: the server's to find as well (the same place).
  'vsSpellWithin5ft',
  // A save against something that targets the creature alone, no area: the server's to say (services/combatEvents.ts saveTagsFor).
  'onlyTarget',
  // The Constitution save that keeps a concentration (websocket/handlers/characters.ts concentration.roll, services/creatureConcentration.ts rollSave).
  'toConcentrate',
  // The creature an effect on the attacker names (`markTargetId`) as the one its attacks have advantage against (FeatureState `foeWithin`; targetContext.ts).
  'vsMarked',
  // That creature and the attacker are both within 5 feet of the target: a double of the attacker's that flanks (targetContext.ts).
  'withMarked',
  // A creature the attacker grapples: held by an effect of the attacker's that gives the condition (targetContext.ts).
  'vsGrappled',
  // A save against a trap (services/areaZones.ts zoneDamage).
  'vsTrap',
  // A save against a spell or a feature of the creature whose aura it is in (a generic aura's `saveDisadvantage`), the server's to say, and one against damage of a type (services/effectClock.ts saveTags).
  'vsAuraHolder', ...DAMAGE_TYPES.map((t) => `vsDamage:${t}` as const),
  // A creature that has not taken a turn in this fight yet: the first round, and its turn is still to come (targetContext.ts).
  'vsNotActed',
  // The target is surprised; it misses hit points, where the roller is sent them; no creature on its own side that can be seen is within 5 feet of it (targetContext.ts).
  'vsSurprised', 'vsHurt', 'vsAlone',
  // The attacker takes its own first turn of this fight (targetContext.ts).
  'onFirstTurn',
  // A save against being knocked prone (services/effectClock.ts saveTags).
  'vsProne',
  // The target is within 5 feet and no creature but the target is within 5 feet of the attacker (targetContext.ts).
  'aloneWithTarget',
  // The attacker rides a mount that is larger than the target, which rides none (targetContext.ts).
  'vsSmallerThanMount',
  // Of a mark on the attacker that hinders it against others: the target is not the creature the mark comes from, and that one can act within 5 feet of it (targetContext.ts markReasons, the only reader that knows).
  'notVsMarker', 'markerWithin5ft',
  // An attack with a thrown weapon: of a `bonus` to every attack or damage roll alone (attacks.ts thrownBonuses), which no other reader counts.
  'thrown',
] as const;
export type ContextTag = (typeof CONTEXT_TAGS)[number];
/**
 * A state the holder is in while a feature is switched on ("while raging": `state:rage`), by the key a FeatureState names.
 * Settled where the modifiers are collected (states.ts): a reader of collected modifiers never meets one.
 */
export type StateTag = `state:${string}`;
/** All listed tags must hold. Unarmored Defense (Monk) = ['noBodyArmor', 'noShield']; Fast Movement = ['noHeavyArmor']. */
export type When = Array<SheetTag | ContextTag | StateTag>;

export const PROFICIENCY_LEVELS = ['half', 'halfUp', 'proficient', 'expertise'] as const;
export const PROFICIENCY_WHATS = ['skill', 'save', 'tool', 'weapon', 'armor', 'language'] as const;
export const SENSES = ['darkvision', 'blindsight', 'truesight', 'tremorsense'] as const;

/** What an effect does to hit points beyond the numbers a stat adds (services/effectTempHp.ts, effects/buffers.ts). */
export type TempHitPointModifier =
  /**
   * Temporary hit points given when the effect is put on a creature (False Life: 1d4 + 4); rolled once, on the source's sheet.
   * With `on`, a feature's own: given to its holder as a rest ends (`rest`: short or long, `longRest`), as a rage starts, as its
   * turn starts, or as it attacks recklessly (`reckless`), and never when an effect is put on (featureTempHp.ts). Never added to what the creature has: the higher counts.
   * `when`: only with `on`, for one given when an effect is put on is given once, and no state could take it back.
   * `stays`: only without `on`: the points outlast the effect that gave them.
   */
  | { kind: 'tempHp'; amount?: Formula; dice?: DiceFormula; on?: FeatureTempHpOn; when?: StateTag[]; stays?: true }
  /**
   * The feature's own `pool` takes damage first, before temporary hit points and hit points; the pool's maximum, spending and recharge are the feature's.
   * With `points`, of an effect put on a creature: a ward of that many, worked out on its source's sheet as it is put on (services/pointWards.ts). It is over
   * with its last point, or with `stays` waits at 0 for its refill: a trigger's `refill`, or the rest `refills` names.
   */
  | { kind: 'absorb'; points?: Formula; stays?: true; refills?: 'short' | 'long' };
export const TEMP_HP_KINDS: ReadonlyArray<TempHitPointModifier['kind']> = ['tempHp', 'absorb'];
/** When a feature's own temporary hit points come (featureTempHp.ts). */
export const FEATURE_TEMP_HP_ON = ['rest', 'longRest', 'rageStart', 'turnStart', 'reckless'] as const;
export type FeatureTempHpOn = (typeof FEATURE_TEMP_HP_ON)[number];

/**
 * The conditions an effect can give, as a 5E sheet ticks them (SRD 5.1, Appendix PH-A: Conditions). Exhaustion is a
 * level, not a tick, so an effect does not give it.
 */
export const EFFECT_CONDITIONS = ['blinded', 'charmed', 'deafened', 'frightened', 'grappled', 'incapacitated', 'invisible', 'paralyzed', 'petrified', 'poisoned', 'prone', 'restrained', 'stunned', 'unconscious'] as const;
export type EffectCondition = (typeof EFFECT_CONDITIONS)[number];

/** What a creature magic cannot put to sleep is immune to (Fey Ancestry), as a `conditionImmunity` names it: a condition marked `sleep`, never `unconscious` by other means. */
export const MAGICAL_SLEEP = 'magical sleep';

export type Modifier =
  | TempHitPointModifier
  /**
   * `max`: the bonus never lifts the stat above it, nor lowers one already higher (Ioun Stone of Agility: +2 to at most 20).
   * `damageType`, on a `damage` target: only for an attack that deals that type (attacks.ts deriveAttacks).
   */
  | { kind: 'bonus'; target: StatTarget; amount?: Formula; dice?: DiceFormula; max?: number; onWeapon?: WeaponMark; damageType?: DamageType; when?: When }
  /** Dice taken off a roll (Bane: 1d4 off attack rolls and saving throws): rolled with it, never a number on the sheet (evaluate.ts rollDiceTerms). */
  | { kind: 'minusDice'; target: StatTarget; dice: DiceFormula; when?: StateTag[] }
  /** The Armor Class is at least `value`, whatever armor is worn (Barkskin: 16); the highest floor counts (evaluate.ts acFloor). */
  | { kind: 'acFloor'; value: Formula; when?: StateTag[] }
  /** Every speed times `factor` after the bonuses: Haste 2, Slow 0.5, a Haste's lethargy 0 (evaluate.ts speedFactor). Factors multiply. */
  | { kind: 'speedScale'; factor: (typeof SPEED_FACTORS)[number]; when?: StateTag[] }
  /**
   * An aura around the holder, as the map's zones work it (services/areaZones.ts featureAuras): `effect` is the area effect it gives
   * its own side within `feet` (Aura of Protection: protection, 10 feet, 30 from paladin level 18). None while the holder is unconscious.
   * A generic aura names no `effect`: it gives `grants` (aura.ts auraGrantEffect) to the creatures `reach` names (allies where absent),
   * and ends with the effect that carries it (a concentration, a duration) as well. One that waits for a state begins and ends with it.
   */
  | ({ kind: 'aura'; feet: Formula; when?: StateTag[] } & ({ effect: (typeof AURA_EFFECTS)[number] } | { grants: AuraGrants; reach?: AuraReach }))
  /** The hit point maximum cannot be reduced: a negative `hpMax` bonus counts for nothing while it lasts (evaluate.ts hpMaxTerms). */
  | { kind: 'hpMaxKept' }
  /** Half cover wherever the creature stands: against attacks and Dexterity saves the larger of it and what walls and creatures give, never both (services/combatEvents.ts, areaZones.ts coverFromArea). */
  | { kind: 'cover'; level: 'half' }
  /**
   * A base of its own (Mage Armor: AC 13 + Dexterity without body armor); `ifHigher` only where it beats the usual one.
   * `asWalk`, on a speed other than walking: the walking speed, where it is more than `value` (a swim speed equal to the walking speed).
   */
  | { kind: 'set'; target: StatTarget; value: Formula; plusAbility?: AbilityKey; ifHigher?: true; asWalk?: true; when?: When }
  /** `noAdv`: no advantage on the roll (Elusive: attack rolls against the creature). */
  | { kind: 'roll'; on: RollSelector; mode: 'adv' | 'dis' | 'fail' | 'success' | 'noAdv'; when?: When }
  /** A floor on the roll: `value` is the least a d20 counts as (Reliable Talent: 10); `ofScore` the ability score the total may not fall below (Indomitable Might). */
  | { kind: 'minRoll'; on: RollSelector; value?: number; ofScore?: AbilityKey; when?: When }
  /** `ofPick`: the types picked for the feature it comes from, as its entry names them ("Fiendish Resilience (Fire)"). `notMagicWeapons`: not against a magical or silvered weapon, but against a spell. */
  /** `ofAncestry`: the type of the sheet's draconic ancestry too, `damage` may then be empty (Elemental Affinity). `nonmagical`: only against nonmagical damage; `except`: nor against a silvered or adamantine weapon ("... from nonmagical attacks that aren't silvered"); `attacks`: only against attacks ("from nonmagical attacks"), so not a fall; `fromSpells`: only against a spell's damage. `when` is settled as the modifiers are collected: its reader (res.ts) never asks it. */
  | { kind: 'resist'; damage: DamageType[]; level: 'resistance' | 'immunity' | 'vulnerability'; nonmagical?: true; except?: 'silvered' | 'adamantine'; attacks?: true; fromSpells?: true; fromTraps?: true; ofAncestry?: true; ofPick?: true; notMagicWeapons?: true; when?: Array<SheetTag | StateTag> }
  /**
   * `by`: only where it comes from a creature of one of these types (Protection from Evil and Good, Nature's Ward). `suspends`: an effect that
   * already gives one of the conditions is suspended as well, and goes on once this is over (Mindless Rage; services/effectConditions.ts settleSuspended).
   */
  | { kind: 'conditionImmunity'; conditions: string[]; by?: string[]; suspends?: true; when?: StateTag[] }
  /**
   * Whoever attacks the holder makes this save first, and on a failure must choose a new target or lose the attack (Sanctuary;
   * services/wards.ts). `spells`: so does whoever targets it with a harmful spell, one with an area aside. `by`: only a creature of one
   * of these types. `immuneRounds`: one that succeeds is safe from it that long. `dc`: a formula on the holder's sheet, or `spellDC`,
   * that of the caster for a spell, else of the holder's class `class`.
   */
  | { kind: 'ward'; ability: AbilityKey; dc: Formula | 'spellDC'; class?: string; spells?: true; by?: string[]; immuneRounds?: number; when?: StateTag[] }
  /**
   * The creature has the condition while the effect lasts (Hold Person: paralyzed). Set where the effect is put
   * on it, unless it is immune or has it already, and cleared where the effect ends, only where this effect set it
   * (services/effectConditions.ts).
   */
  /** `sleep`: it is magical sleep, which a creature immune to MAGICAL_SLEEP does not fall into (Sleep). */
  /** `gone`: the creature is away, not unable (Hurl Through Hell): its concentration and the grapples it holds do not end by themselves, the DM is told (services/bindingConditions.ts). */
  | { kind: 'condition'; condition: EffectCondition; sleep?: true; gone?: true }
  /**
   * A proficiency the feature gives. A `skill` key is a skill ("stealth"), an ability ("dex": its skills and its
   * plain checks, initiative with Dexterity) or `*` (all); a `save` key is an ability or `*`. `half` rounds down
   * and `halfUp` up, and counts only where the creature is not proficient already.
   * A `tool` key is a tool's name or `*`, and counts only for a tool the creature is proficient with: `expertise` doubles the bonus there.
   */
  | { kind: 'proficiency'; what: (typeof PROFICIENCY_WHATS)[number]; key: string; level: (typeof PROFICIENCY_LEVELS)[number]; when?: StateTag[] }
  /**
   * `normalInDark`: its holder sees normally in darkness, magical too, that far (the warlock's Devil's Sight), where darkvision sees
   * it as dim light and no magical darkness. Read where a check judges the light (services/stealth.ts); the map draws it as darkvision.
   */
  | { kind: 'sense'; sense: (typeof SENSES)[number]; feet: number; normalInDark?: true; when?: StateTag[] }
  /**
   * A spell the feature lets its holder cast without a slot (innate.ts): `spell` by name, or a `pick` the player makes
   * (Signature Spell), from a class's `list` (or one of `lists`), of these `schools` and one of these `names` where it has them; `level` is the level it is cast at (its own where absent), `minLevel` the level from which it counts,
   * of its class for a class or subclass feature and else the character's; `uses` its own count and recharge (none: at will); `ability` the casting ability for its DC and
   * attack, `class` the class it is a spell of, whose ability it has (spellAbility.ts; the sheet's own where both are absent);
   * `slotsToo`: its holder may also cast it with a spell slot they have, prepared or not; `ritualOnly`: only as a ritual;
   * `cost`: each cast takes from another feature in place of uses (2 Ki); `pactSlot`: each takes a pact slot besides, and is cast at its level;
   * `inPlaceOf`: it is the same spell of the feature so named, with its uses: an option of that feature's choice says the ability.
   */
  | { kind: 'spell'; spell?: string; slotsToo?: true; ritualOnly?: true; inPlaceOf?: string; pick?: { id: string; level: number; list?: string; lists?: string[]; schools?: string[]; names?: string[] }; noSlot: true; level?: number; minLevel?: number; concentration?: true; uses?: { max: Formula; recharge: FeatureRecharge }; cost?: FeatureCost; pactSlot?: true; ability?: AbilityKey; class?: string }
  | { kind: 'rider'; rider: DamageRider; when?: StateTag[] }
  | { kind: 'reroll'; rule: RerollRule }
  /** An attack the feature gives, worked out with the weapons (attacks.ts deriveAttacks). */
  | { kind: 'attack'; attack: FeatureAttack; when?: StateTag[] }
  /** What a feature does around a rest (rest.ts). */
  | { kind: 'rest'; hook: RestHook }
  /** What a feature does as a turn begins or ends, a combat starts, or its holder rolls initiative (turn.ts). */
  | { kind: 'turn'; hook: FeatureTurnHook; when?: StateTag[] }
  /** What a feature does when its holder reduces a creature to 0 hit points (kill.ts; the server runs it, services/featureKill.ts). */
  | { kind: 'kill'; hook: KillHook }
  /** A reaction the holder may take in a combat event's reaction window (reactions.ts; the server offers it, services/combatEvents.ts). */
  | { kind: 'reaction'; reaction: ReactionHook; when?: StateTag[] }
  /** What the holder's opportunity attacks can do more, or what keeps others' off it (OpportunityRule). */
  | { kind: 'opportunity'; rule: OpportunityRule; when?: StateTag[] }
  /** The holder's melee attacks reach that many feet farther, opportunity attacks too; `ownTurn`: on its own turn alone (attacks.ts longerReach). What is a melee weapon is not changed by it. */
  | { kind: 'reach'; feet: number; ownTurn?: true; when?: StateTag[] }
  /** The holder can't take reactions while it lasts (Confusion, Slow): no card is offered, none is used (services/reactions.ts reactionsBarred). */
  | { kind: 'noReactions' }
  /** The ability modifier counts in the damage of the off-hand attack (Two-Weapon Fighting); without it only a negative one does. */
  | { kind: 'offhandAbility' }
  /** Two-weapon fighting with any one-handed melee weapons, light or not. */
  | { kind: 'offhandAnyMelee' }
  /** What the feature does to a spell its owner casts (spellMods.ts). */
  | { kind: 'spellMod'; mod: SpellMod; when?: StateTag[] }
  /** Hit points the feature gives when its holder uses it (heal.ts; the server heals, services/featureHeal.ts). */
  | ({ kind: 'heal' } & FeatureHeal)
  /** What the feature asks others to save against (saveAttack.ts; the server resolves it as a spell's save, services/featureSave.ts). */
  | ({ kind: 'saveAttack' } & FeatureSaveAttack)
  /** A weapon attack's d20 scores a critical hit from `min` up (Improved Critical: 19; Superior Critical: 18). The lowest counts (attacks.ts). With `vsMarked` only against the creature its state names, and then a spell attack's d20 too. */
  | { kind: 'critRange'; min: number; when?: Array<StateTag | 'vsMarked'> }
  /**
   * Extra weapon damage dice on a critical hit with a weapon attack `on` fits (Brutal Critical: 1 at 9th level, 2 at 13th, 3 at 17th;
   * Savage Attacks: 1). Every source adds its own; the dice are the weapon's first die (attacks.ts critDiceOf, critExpression).
   * `damageType`: only for a weapon that deals that type.
   */
  | { kind: 'critDice'; count: Formula; on: AttackOn; damageType?: DamageType; when?: StateTag[] }
  /** Attacks made with one Attack action (Extra Attack: 2; the Fighter's: 3 at 11th, 4 at 20th). The highest counts: they do not add up (attacks.ts). */
  | { kind: 'attackCount'; count: Formula; onWeapon?: WeaponMark; when?: StateTag[] }
  /** The holder's unarmed strikes count as magical against resistance and immunity to nonmagical damage (Ki-Empowered Strikes; attacks.ts, res.ts); with `onWeapon` the weapon marked so in their place, and none without a mark; with `names` the attacks so named (weapons, or a feature's own); `of`: the weapons a `weaponAs` makes monk weapons, or a beast form's attacks (rules/transform.ts formView). */
  | { kind: 'magicStrikes'; onWeapon?: WeaponMark; names?: string[]; of?: 'monkWeapon' | 'beastForm'; when?: StateTag[] }
  /**
   * What the holder's weapons of one of these `names`, its `magic` ones, or the one marked `onWeapon` (none without a mark) count as, all but
   * those with a property of `not`: `ability` may stand in for their own on attack and damage rolls (the highest counts), `monk` weapons, with
   * the `finesse` property (attacks.ts weaponAsOf).
   */
  | { kind: 'weaponAs'; names?: string[]; magic?: true; onWeapon?: WeaponMark; not?: WeaponProperty[]; ability?: AbilityKey; monk?: true; finesse?: true; when?: StateTag[] }
  /** The damage of the holder's weapons (those `on` fits, or the marked one) is of this type in place of their own; what adds to it keeps its type. The last one counts (attacks.ts build). An unarmed strike and a spell's attack are no weapons. */
  | { kind: 'weaponType'; type: DamageType; on?: AttackOn; onWeapon?: WeaponMark; when?: StateTag[] }
  /**
   * A switch the holder is offered on each weapon attack `on` fits, off by default (attacks.ts attackOptions): while on, `toHit` is
   * added to the attack roll and `damage` to its damage, and `reckless` puts the Reckless effect on the holder until its next turn
   * starts (recklessEffect). `sweep`: while on, the action makes one attack against each of any number of creatures that stand as
   * it says, in place of the Attack action (Whirlwind Attack, Volley; services/turnCosts.ts). `forgo`: while on, an attack with advantage gives
   * it up, and the action has one more attack against that creature, once a turn. `proficient`: only with a weapon the holder is proficient with. Reckless Attack: { on: 'strengthMelee', reckless: true }.
   */
  | { kind: 'attackOption'; on: AttackOn; toHit?: number; damage?: number; proficient?: true; reckless?: true; sweep?: SweepReach; forgo?: true }
  /**
   * One more weapon attack on the turn, once a turn, which the server gives by itself once the attacks of the action are used
   * (services/turnCosts.ts takeAttack): `firstTurn` in the first round of a fight; `nearTarget` with the weapon of an earlier attack this
   * turn, on another creature within 5 feet of that one's target; `miss` after a weapon attack that missed. `dice`: added to its
   * damage. `flurry`: Flurry of Blows gives up to `attacks` strikes more while each is made against another creature.
   */
  | { kind: 'extraAttack'; after: (typeof EXTRA_ATTACK_AFTER)[number]; dice?: { count: number; sides: number }; attacks?: number }
  /**
   * A line said with each weapon attack `on` fits (attacks.ts attackNotes), named after its source: always, or with `after`,
   * once the attack scored a critical hit or its damage reduced a creature to 0 hit points (the server's `creature.reducedToZero`).
   * A passive about range or cover is an `attackIgnore`, which the roll counts; a note says the rest.
   */
  | { kind: 'attackNote'; on: AttackOn; text: string; after?: 'critOrKill'; /** Only on an attack whose own damage is of this type. */ damageType?: DamageType; /** What the server does with app dice: said only to who rolls real dice. */ realDice?: true }
  /**
   * A rule a weapon attack `on` fits does not follow (attacks.ts attackIgnores), read where the roll knows its target
   * (rules/targetContext.ts): `longRange`, no disadvantage for attacking at long range; `cover`, the target's half and
   * three-quarters cover count for nothing (total cover still stops the attack); `hostileNear`, no disadvantage on a ranged attack
   * for a hostile creature within 5 feet; `crossbowLoading`, the loading property of a crossbow the holder is proficient with, `firearmLoading` that of a firearm
   * (services/combatCosts.ts). `on: 'spell'` is for spell attacks (attacks.ts spellIgnores).
   */
  | { kind: 'attackIgnore'; on: AttackOn | 'spell'; ignore: (typeof ATTACK_IGNORES)[number] }
  /** A bonus action attack, shove or grapple that something its holder did this turn opens, once a turn (bonusAttacks.ts; the server counts it, services/turnCosts.ts). */
  | { kind: 'bonusAttack'; hook: BonusAttackHook; when?: Array<SheetTag | StateTag> }
  /** What the holder may do as a bonus action (Dash, Disengage, Hide; Use an Object, a Sleight of Hand check, thieves' tools), at no other cost. */
  | { kind: 'bonusAction'; does: BonusActionMove[]; when?: StateTag[] }
  /**
   * Reduced to 0 hit points and not killed outright, the holder makes this save and stands at 1 hit point on a success; `dcStep` more
   * on the DC for each such save since its last rest (Relentless Rage: 10 and 5, while raging; relentless.ts, the server rolls it).
   * `dcDamage`: the damage taken on the DC too. `notFrom`, `notCritical`: not where a part of the damage is of these types, or by a
   * critical hit. `spends`: a success takes a use of the feature, and without one no save is asked. `outright`: also where it would be killed outright.
   */
  | { kind: 'zeroHpSave'; ability: AbilityKey; dc: number; dcStep?: number; dcDamage?: true; notFrom?: DamageType[]; notCritical?: true; spends?: true; outright?: true; when?: StateTag[] }
  /** The same without a save, by itself: for a use of the feature, or for `cost` as often as that can be spent (relentless.ts enduresFall). */
  | { kind: 'zeroHpStay'; cost?: FeatureCost; outright?: true; when?: StateTag[] }
  /**
   * Damage back by itself, without a reaction, to the creature whose attack hits the holder (`hit`) or that damages it (`damage`: by an attack, a save, an area or a running effect), once a
   * blow (reflect.ts). `types`: only the damage of these types counts. `melee`: a melee attack alone; `feet`: from this near alone; `able`:
   * not while the holder is incapacitated. `amount`: a number, or what the holder took of the blow, whole or `half`; at least `min`.
   */
  | { kind: 'reflect'; on: 'hit' | 'damage'; types?: DamageType[]; melee?: true; feet?: number; able?: true; amount: Formula | 'same' | 'half'; min?: number; type: DamageType; when?: StateTag[] }
  /**
   * Difficult terrain that costs the holder no extra movement (Land's Stride: the nonmagical; `dashing`: any, on a turn it takes Dash; services/movement.ts). One kind alone: `magical`,
   * what a spell's area makes; `creatures`, other creatures' spaces; `named`, an area whose name has one of the words `named` ("ice"). Painted ground has no name (movementCost.ts FreeGround).
   */
  | { kind: 'terrain'; ignores: 'nonmagical' | 'dashing' | 'magical' | 'creatures' | 'named'; named?: string[] }
  /** A percentile roll the feature's use makes (chance.ts; the server rolls it, services/featureChance.ts). */
  | ({ kind: 'chance' } & FeatureChance)
  /** A teleport the feature's use makes (teleport.ts; the server moves and takes what it costs, services/featureTeleport.ts). */
  | ({ kind: 'teleport' } & FeatureTeleport)
  /** A turning the feature's use is (turning.ts; the server rolls and takes what it costs, services/turnUndead.ts). */
  | ({ kind: 'turning' } & FeatureTurning)
  /**
   * On the attacker's side, what its damage of these types does to the target's defenses (res.ts defensesAgainst): `resistance`
   * is ignored, or an `immunity` counts as a resistance. `ofPick`: besides, the types the feature's entries on the sheet name in
   * brackets. `spell`: only for the damage of its spells. `leastDie`: the least a damage die of its spells of these types counts as (leastDamageDie).
   */
  | { kind: 'defensePierce'; damage: DamageType[]; pierce: (typeof DEFENSE_PIERCES)[number]; ofPick?: true; spell?: true; leastDie?: number; when?: StateTag[] }
  /** A creature this holder damages has disadvantage on the save that keeps its concentration (utils/concentrationSaves.ts). */
  | { kind: 'concentrationHinder' }
  /** The Armor Class of the shield its holder carries adds to a Dexterity save against what targets it alone, unless it is incapacitated (services/effectClock.ts saveRoller). */
  | { kind: 'shieldSave' }
  /** Damage of these types from a nonmagical weapon attack is so much less, once per hit, before the resistances (res.ts hitAfterDefenses). */
  | { kind: 'weaponHitReduce'; amount: number; damage: DamageType[]; when?: Array<SheetTag | StateTag> }
  /** In medium armor, up to how much of the Dexterity modifier counts for its Armor Class, and that it gives no disadvantage on Stealth checks (fifthEdition.ts, evaluate.ts armorRollModifiers). */
  | { kind: 'mediumArmor'; dexCap?: number; quiet?: true }
  /**
   * Once a turn, the weapon's damage dice of a melee weapon hit are rolled twice and the higher total counts (services/combatEvents.ts diceTwice).
   * `oneOf`: instead, of any attack's hit that deals this type, a spell's too, one low die is rolled again (lowDieAgain).
   */
  /** On a creature another marked: what it hits with an attack, but for who marked it, has resistance to that attack's damage (services/markedFoes.ts). */
  | { kind: 'halfToOthers' }
  /** On a creature another marked: the next hit on it by an ally of who marked it, not by that one, deals this besides, and the effect is over (services/markedFoes.ts). */
  | { kind: 'nextHitTaken'; damage: DiceFormula; type: DamageType }
  /** On a creature another marked: the next hit on it, whoever makes it, deals its damage as if the creature were vulnerable to all of it, and the effect is over (services/markedFoes.ts). */
  | { kind: 'nextHitDoubled' }
  | { kind: 'weaponDiceTwice'; oneOf?: DamageType; when?: StateTag[] }
  /** The creature is so many size categories larger (or smaller) while the effect is on it, its token too (services/effectSize.ts): an effect of the table's alone, as a state's `size` makes one. */
  | { kind: 'size'; steps: 1 | -1 }
  /** A character's creature type, in place of humanoid, wherever a rule asks for it (evaluate.ts sheetCreatureType); always on. The last one counts. */
  | { kind: 'creatureType'; type: string }
  /**
   * A switch on a check `on` names, for what the app cannot know ("about the origin of stonework": `text`), off by default: `adv`antage, the proficiency bonus
   * `double`d where the check has it, or `expertise`, doubled whether or not it has it (evaluate.ts situationOffers; the roll menu's Situation).
   */
  | { kind: 'situation'; on: RollSelector & { kind: 'check' }; does: (typeof SITUATION_DOES)[number]; text: string; when?: StateTag[] }
  /**
   * More with a die its holder grants by the feature of the name `of` ("Bardic Inspiration"), for who gets it: `plus` is added with the die as it is rolled;
   * `tempHp` and `gives` come as it is granted, as `automation.effects` says (dice.ts grantExtras, services/moments.ts afterGrant). `ac`: who holds it may
   * add it to their Armor Class against one attack that hits, as a reaction, in place of a roll of their own (effects/reactions.ts).
   */
  | { kind: 'grantMore'; of: string; ac?: true; plus?: Formula; tempHp?: Formula | DiceFormula; gives?: { modifiers: Modifier[]; duration: EffectDuration }; when?: StateTag[] }
  /** Surprised, its holder can act on its first turn all the same once it switches on the state of this key, before anything else (Feral Instinct: rage; services/featureStates.ts). */
  | { kind: 'actSurprised'; state: string }
  /** A small rule of its holder's own (KNACKS). */
  | { kind: 'knack'; does: (typeof KNACKS)[number]; when?: StateTag[] }
  /**
   * What its holder gives the creatures it summons or commands, each number on the holder's sheet (summonBuff.ts, services/companions.ts): `hp` more hit
   * points and `hpPerHitDie` for each of the creature's Hit Dice, `toHit` and `damage` on its attacks, `magical` ones, `saves` on its saving throws, and
   * `tempHp` as it arrives. `spells`: only those summoned by one of these; `types`: only creatures of these types.
   */
  | { kind: 'summonBuff'; hp?: Formula; hpPerHitDie?: Formula; toHit?: Formula; damage?: Formula; magical?: true; saves?: Formula; tempHp?: Formula; spells?: string[]; types?: string[] }
  /**
   * On an item: who can use what it does beside being a weapon or armor (itemGate.ts). One of these `classes`, of at least `level` in it, or a
   * character of that level where no class is named; `attuned`: and attuned to it, for a spell cast from it too. Every one on the item must hold.
   */
  | { kind: 'itemGate'; classes?: string[]; level?: number; attuned?: true }
  /** Points or uses traded for a spell slot, or a slot for them, as its holder asks (services/featureUse.ts). */
  | ({ kind: 'slotTrade' } & SlotTrade)
  /** A use whose price its holder chooses, and what it does grows with it (services/featureUse.ts). */
  | ({ kind: 'chosenCost' } & ChosenCost)
  /** A use that lets an ally act at once (services/featureUse.ts). */
  | ({ kind: 'allyActs' } & AllyActs)
  /** Dice rolled ahead of time and used later (utils/aheadDice.ts, services/featureUse.ts). */
  | ({ kind: 'rollAhead' } & RollAhead)
  /** An item its holder's use makes (services/madeItems.ts). */
  | ({ kind: 'makesItem' } & MakesItem)
  /** An aura or an area its holder's use places at a point of the map (services/placedAuras.ts). */
  | ({ kind: 'placesArea' } & PlacesArea)
  /**
   * A use tells its holder's player what one creature within `feet` is immune, resistant and vulnerable to (services/shownDefenses.ts). It costs `cost`, else one of the
   * feature's own uses where it counts them.
   */
  | { kind: 'showsDefenses'; feet: number; cost?: FeatureCost; action?: 'action' | 'bonus' };
/**
 * What a `knack` does:
 * - `neverSurprised`: no suggestion names its holder as surprised while it is conscious (services/stealth.ts suggestSurprise);
 * - `noUnseenAdvantage`: an attacker it does not see has no advantage for that (services/combatEvents.ts bySight);
 * - `quickStand`: standing up from prone costs 5 feet (movementCost.ts standUpCostFt);
 * - `dimSight`: dim light gives no disadvantage on its Perception checks by sight (services/stealth.ts);
 * - `missKeepsHidden`: a ranged weapon attack that misses does not end its hiding (services/stealth.ts endHiding);
 * - `bestOfThree`: an attack roll with advantage, not one with Strength, rolls the lower d20 once more: the highest of three (services/combatEvents.ts resolveAttack);
 * - `doorSense`: advantage on its Perception to find secret doors (services/trapDetection.ts);
 * - `critSurprised`: its hit on a surprised creature is a critical hit (services/combatEvents.ts resolveAttack);
 * - `sneakAlone`: Sneak Attack needs no advantage where no creature but the target is within 5 feet of it (targetContext.ts appliesOnTarget);
 * - `hidesInDim`: it can hide from a creature to which it is only lightly obscured; `hidesBehind`: behind a creature at least one size
 *   larger than itself. Each stands beside the rule that nobody hides from who sees it clearly (services/stealth.ts hidingPlaces);
 * - `nimble`: it moves through the space of any creature larger than itself, a foe's too (moveSpaces.ts creatureSpaces);
 * - `markMoves`: once the creature a state names falls, the state stays and may name another one (services/unconsciousStates.ts); `when` says which state.
 * - `ethereal`: its creature is on the Ethereal Plane while the effect lasts (services/planes.ts);
 * - `noMagic`: no magic works on it or from it (antimagic.ts);
 * - `noCasting`: it casts no spell, and uses no charges and no scroll of a magic item (services/castComponents.ts mindOf);
 * - `mountEvades`: the mount it rides takes no damage on a Dexterity save that halves it, and half on a failed one (services/combatEvents.ts evadesSave);
 * - `noCriticals`: a critical hit against it is a normal hit, as against who wears adamantine armor (services/combatEvents.ts resolveAttack);
 * - `guardAfterHit`: once a creature has hit it, +4 Armor Class against that one's attacks for the rest of the turn (services/combatEvents.ts resolveAttack).
 */
export const KNACKS = ['neverSurprised', 'noUnseenAdvantage', 'quickStand', 'dimSight', 'missKeepsHidden', 'doorSense', 'kitHeals', 'bestOfThree', 'critSurprised', 'sneakAlone', 'nimble', 'guardAfterHit', 'markMoves', 'noCriticals', 'hidesInDim', 'hidesBehind', 'noCasting', 'ethereal', 'noMagic', 'mountEvades'] as const;
export type Knack = (typeof KNACKS)[number];
/**
 * The weapon a feature names, marked on its inventory row by the field of the same name: a warlock's pact weapon, a paladin's
 * Sacred Weapon, the one weapon its wielder chose for a feature (`chosenWeapon`). A modifier or rider with `onWeapon` is that weapon's alone, and any weapon's while none is marked (attacks.ts modsForWeapon).
 */
export const WEAPON_MARKS = ['pactWeapon', 'sacredWeapon', 'chosenWeapon'] as const;
export type WeaponMark = (typeof WEAPON_MARKS)[number];
export const EXTRA_ATTACK_AFTER = ['firstTurn', 'nearTarget', 'miss', 'flurry'] as const;
/** Which creatures a sweep reaches: those within that many feet of its holder, or within that many of a point it chooses. */
export type SweepReach = { ofSelf: number } | { ofPoint: number };
/** What a `defensePierce` does: the target's resistance is ignored, or its immunity counts as a resistance. */
export const DEFENSE_PIERCES = ['ignoreResistance', 'immunityAsResistance'] as const;
/** What an `attackIgnore` can set aside. */
export const ATTACK_IGNORES = ['longRange', 'cover', 'hostileNear', 'crossbowLoading', 'firearmLoading'] as const;
export type AttackIgnore = (typeof ATTACK_IGNORES)[number];
/**
 * The weapon attacks an `attackOption` or `attackNote` fits: a melee one (reach 10 feet or less) with the heavy property, a ranged
 * one, a melee one made with Strength, any melee one; `any`: every attack, a spell's too.
 */
export const ATTACK_ONS = ['heavyMelee', 'ranged', 'strengthMelee', 'melee', 'any'] as const;
export type AttackOn = (typeof ATTACK_ONS)[number];
/** What a `situation` switch does to the check. */
export const SITUATION_DOES = ['adv', 'double', 'expertise'] as const;
export const SPEED_FACTORS = [0, 0.5, 2] as const;
/** The area effects an `aura` modifier gives (validators/areaLimits.ts AREA_EFFECTS). */
export const AURA_EFFECTS = ['protection', 'courage'] as const;
/** Whom a generic aura reaches: its holder and its holder's side, every other side, every creature (its holder too), or every creature but its holder. */
export const AURA_REACHES = ['allies', 'enemies', 'all', 'others'] as const;
export type AuraReach = (typeof AURA_REACHES)[number];
/** The conditions a generic aura's save advantage can name, each with the tag a roll reads it by (CONTEXT_TAGS). */
export const AURA_SAVE_CONDITIONS = {
  blinded: 'vsBlinded', charmed: 'vsCharmed', deafened: 'vsDeafened', frightened: 'vsFrightened', paralyzed: 'vsParalyzed',
  petrified: 'vsPetrified', poisoned: 'vsPoisoned', restrained: 'vsRestrained', stunned: 'vsStunned',
} as const satisfies Partial<Record<EffectCondition, ContextTag>>;
export type AuraSaveCondition = keyof typeof AURA_SAVE_CONDITIONS;
/** The die sides a generic aura's weapon die may have (a damage rider's: rules/fifthEdition.ts RIDER_DIE_SIDES). */
export const AURA_WEAPON_DIE_SIDES = [4, 6, 8, 10, 12] as const;
/**
 * What a generic aura gives each creature it reaches, as data (aura.ts auraGrantEffect turns it into modifiers and hooks):
 * - `resist`: resistance to these damage types, with `fromSpells` only where a spell deals them;
 * - `conditionImmunity`: it can't be given these conditions;
 * - `saveAdvantage`: advantage on every saving throw, on those against spells, or on those against the listed conditions;
 * - `healPrompt`: said to the holder as its turn starts: with an action or a bonus action, one creature in the aura regains `dice` hit points;
 * - `weaponDie`: `dice` of `type` more on each weapon hit;
 * - `zeroHpRegain`: a creature at 0 hit points that starts its turn in the aura regains this many;
 * - `hpMaxKept`: its hit point maximum cannot be reduced;
 * - `attackedAdvantage`: attack rolls of the holder's side against it have advantage: with `melee` melee attacks alone, with `notOwn` not the holder's own;
 * - `attackOthersDisadvantage`: its attacks on others than the holder have disadvantage (with `reach` enemies);
 * - `saveDisadvantage`: disadvantage on every saving throw, or on those with the listed abilities; as an object also only
 *   against the holder's own spells and features (`ofHolder`), against spells (`spells`) or against damage of these types (`damage`), all that is named holding;
 * - `initiative`: this much more (or less) on its initiative rolls;
 * - `speed`: 0, or `turnStart`: a creature that starts its turn in the aura has this much more walking speed until that turn ends;
 * - `turns`: as its turn starts or ends in the aura, it gains temporary hit points or takes `damage` of `type`;
 * - `save`: a creature that starts its turn in the aura makes this save, or has the condition `gives` until the aura ends; one that
 *   succeeds is safe from the feature for `immuneRounds` (Draconic Presence). `dc`: a formula on the holder's sheet, or `spellDC` of its class `class`.
 *   `on`: `enter` asks it as a creature moves into the aura, once a turn, in place of as its turn starts; `both` asks at either;
 * - `cover`: it has half cover, wherever the attack comes from;
 * - `heard`: the save advantage is for a creature that can hear its holder: none while it is deafened (Countercharm);
 * - `onlyIf`: the whole aura acts only on a creature that has this condition, whoever gave it; as an object only where the holder
 *   is a source of it. What acts on every creature is an aura of an effect of its own;
 * - `spares`: the whole aura does not act on a creature immune to the condition `immuneTo` just then (a rage's immunity counts only
 *   during the rage), nor, with `unaware`, on one that can neither see nor hear. A hidden effect or trait spares nobody, as the missing row would tell it; a stat block's Condition Immunities line does spare, since a refused condition already says "Immune to" to players.
 */
export interface AuraGrants {
  resist?: DamageType[];
  fromSpells?: true;
  conditionImmunity?: EffectCondition[];
  saveAdvantage?: 'all' | 'spells' | AuraSaveCondition[];
  healPrompt?: { dice: DiceFormula; action: 'action' | 'bonus' };
  weaponDie?: { dice: { count: number; sides: (typeof AURA_WEAPON_DIE_SIDES)[number] }; type: DamageType };
  zeroHpRegain?: Formula;
  hpMaxKept?: true;
  cover?: 'half';
  attackedAdvantage?: true | { melee?: true; notOwn?: true };
  attackOthersDisadvantage?: true;
  saveDisadvantage?: 'all' | AbilityKey[] | { abilities?: AbilityKey[]; ofHolder?: true; spells?: true; damage?: DamageType[] };
  initiative?: Formula;
  speed?: 0 | { turnStart: Formula };
  turns?: AuraTurnGrant[];
  save?: { ability: AbilityKey; dc: Formula | 'spellDC'; class?: string; gives: EffectCondition; immuneRounds?: number; on?: 'enter' | 'both' };
  heard?: true;
  onlyIf?: EffectCondition | { condition: 'charmed' | 'frightened'; ofHolder: true };
  spares?: { immuneTo?: EffectCondition; unaware?: true };
}
/** What a generic aura does to a creature in it at the start or the end of that creature's turn. */
export type AuraTurnGrant = { at: TurnHook['at'] } & ({ tempHp: Formula | DiceFormula } | { damage: Formula | DiceFormula; type: DamageType });
export const MODIFIER_KINDS: ReadonlyArray<Modifier['kind']> = ['bonus', 'minusDice', 'acFloor', 'speedScale', 'aura', 'hpMaxKept', 'cover', 'set', 'roll', 'minRoll', 'resist', 'conditionImmunity', 'condition', 'proficiency', 'sense', 'spell', 'rider', 'reroll', 'attack', 'offhandAbility', 'rest', 'turn', 'spellMod', 'heal', 'saveAttack', 'critRange', 'critDice', 'attackCount', 'magicStrikes', 'weaponAs', 'weaponType', 'attackOption', 'extraAttack', 'attackNote', 'attackIgnore', 'bonusAttack', 'bonusAction', 'terrain', 'chance', 'kill', 'reaction', 'opportunity', 'reach', 'noReactions', 'defensePierce', 'concentrationHinder', 'shieldSave', 'zeroHpSave', 'zeroHpStay', 'reflect', 'ward', 'weaponHitReduce', 'mediumArmor', 'weaponDiceTwice', 'halfToOthers', 'nextHitTaken', 'nextHitDoubled', 'offhandAnyMelee', 'creatureType', 'size', 'situation', 'grantMore', 'actSurprised', 'knack', 'teleport', 'turning', 'summonBuff', 'itemGate', 'slotTrade', 'chosenCost', 'allyActs', 'rollAhead', 'makesItem', 'showsDefenses', 'placesArea'];

/**
 * A spell modifier, by what it does:
 * - `damage`: `amount`, `dice` or both are added to one damage roll of a spell (the first that fits) whose `school` and class spell `list`
 *   match where given, and whose damage type is `type` where given (`'ancestry'`: the type the sheet's draconic ancestry names);
 *   `cantrip`: only a cantrip's (Potent Spellcasting-style);
 *   `spell`: only the spell of that name, lower case (Agonizing Blast: eldritch blast);
 *   `as`: of this damage type in place of the roll's own, as a part of its own beside it;
 *   `once`: only on the first of the rolls one cast makes (one ray of several), where any other counts on each;
 * - `heal`: hit points of `flat` (plus the spell's level, plus `amount`) more for a healing spell of 1st level or higher, to the creature
 *   healed (`target`: Disciple of Life) or to the caster when it heals another creature (`caster`: Blessed Healer);
 * - `maximize`: the dice of a healing spell count at their highest (Supreme Healing), with `atZeroHp` only on a creature at 0 hit points;
 *   on `damage` those of a spell's damage of these `types`, for a feature that is switched on (its `when`). A critical hit doubles no die then;
 * - `doubleRange`: a spell with an attack roll reaches twice as far, a touch spell no farther (spellMods.ts attackSpellRange);
 * - `range`: the spell of that name, lower case, reaches `feet` where that is farther than its own range, a touch spell too, one on its caster or of no distance as before (spellMods.ts spellRangeOf); `doubleRange` comes on top;
 * - `noConcentration`: the holder casts the spell of that name, lower case, without concentration, however it casts it; it lasts as long all the same;
 * - `saveHinder`: every other creature has disadvantage on its saves against the holder's spells (services/spellHinder.ts);
 * - `saveHalf`: a creature that makes its save against a cantrip still takes half its damage, and nothing else (Potent Cantrip).
 */
export type SpellMod =
  | { do: 'damage'; amount?: Formula; dice?: DiceFormula; once?: true; school?: string; list?: string; type?: DamageType | 'ancestry'; as?: DamageType; cantrip?: true; spell?: string }
  | { do: 'heal'; flat: number; amount?: Formula; plusSpellLevel?: true; to: 'target' | 'caster' }
  | { do: 'maximize'; on: 'healing'; atZeroHp?: true }
  | { do: 'maximize'; on: 'damage'; types: DamageType[] }
  | { do: 'saveHalf'; cantrip: true }
  | { do: 'saveHinder' }
  | { do: 'noConcentration'; spell: string }
  | { do: 'range'; spell: string; feet: number }
  | { do: 'doubleRange' };

/** "Once per creature until it finishes": a short or long rest, or a long one (services/oncePerTarget.ts keeps the mark on the creature). */
export const ONCE_PER = ['short', 'long'] as const;
export type OncePer = (typeof ONCE_PER)[number];

/** Whom a feature heals: its holder, one creature, or several the points are shared out among. */
export const HEAL_TARGETS = ['self', 'one', 'several'] as const;
/** The conditions a feature's `cure` can end. */
export const CURE_CONDITIONS = ['charmed', 'frightened'] as const;
export type CureCondition = (typeof CURE_CONDITIONS)[number];
/** The creature types a feature's healing may do nothing for. */
export const HEAL_NOT_ON = ['undead', 'construct'] as const;
/**
 * A feature's healing. How much: `dice` and `amount` added up (Second Wind: 1d10 + the fighter level), or `points` its user
 * chooses from: `'pool'` the feature's own pool (Lay on Hands), a formula what one use shares out (Preserve Life: 5 x the
 * cleric level). `feet` is its range, 5 for a touch; `atMostHalf`: no creature above half of its hit point maximum; `notOn`:
 * no effect on these. `temp`: temporary hit points instead. `action`: what it takes of the turn, nothing where absent. A use costs `cost` where
 * given (Channel Divinity), else the points drawn from the pool, else one of the feature's own uses. `cure`: that many
 * points end one disease or one poison instead; a list of conditions: the use ends one effect that gives one of them
 * (Stillness of Mind), and costs nothing but its action where it heals nothing; `'spell'`: it ends one spell on the creature
 * (Cleansing Touch), for a use. `oncePerTarget`: once per creature until it rests, and the price of a feature that counts no uses.
 * `atMost`: how many creatures an amount (not `points`) reaches at once. `hitDice`: the healed creature's own number of Hit Dice
 * more. `kit`: a use needs one of a healer's kit and takes it from the user's inventory. `gives`: an effect in place of any
 * healing. `free`: a use costs nothing but its action. `others`: not its user.
 */
export interface FeatureHeal {
  dice?: DiceFormula;
  amount?: Formula;
  points?: 'pool' | Formula;
  to: (typeof HEAL_TARGETS)[number];
  feet?: number;
  atMostHalf?: true;
  notOn?: Array<(typeof HEAL_NOT_ON)[number]>;
  temp?: true;
  action?: 'action' | 'bonus';
  cost?: FeatureCost;
  cure?: number | CureCondition[] | 'spell';
  oncePerTarget?: OncePer;
  atMost?: Formula;
  hitDice?: true;
  kit?: true;
  gives?: FeatureGives;
  free?: true;
  others?: true;
}

/**
 * What a feature's use puts on the creatures named (services/featureHeal.ts): an effect called `name`, else as the feature, in
 * place of its earlier one there. `single`: only the last use holds, so the earlier one ends on every creature. `state`: the key of
 * the state they are in meanwhile. `once`: the roll that ends it. `whileRage`: only its raging user may use it, and it ends with that
 * rage (services/frenzy.ts). `userTempHp`: temporary hit points its user gains for each creature named.
 */
export interface FeatureGives { name?: string; modifiers: Modifier[]; duration: EffectDuration; state?: string; single?: true; once?: OnceRoll[]; whileRage?: true; userTempHp?: Formula }

/**
 * A feature that works by chance: d100, and `atMost` or lower is a success (Divine Intervention: the cleric level), 100 or more
 * without a roll. A use costs one of the feature's own uses; after a success it rests for `restDays` days besides. `action`: what
 * it takes of the turn.
 */
export interface FeatureChance { atMost: Formula; restDays?: number; action: 'action' | 'bonus' }

/**
 * A turning by a feature: the creatures of `types` within 30 feet that see or hear its user (`hear`: hear) make a Wisdom saving
 * throw against the spell save DC as a `class`, or are turned for 1 minute or until they take damage. `one`: only a creature its user
 * chooses. `keepsReactions`: a turned one still has its reactions. `cost` is taken by the server.
 */
export interface FeatureTurning { types: string[]; class: string; cost: FeatureCost; one?: true; hear?: true; keepsReactions?: true }

/**
 * A teleport by a feature's use: at most `feet`, on `action` (none where absent), for `cost`, else one of the feature's own uses
 * where it counts them. `who`: the user where absent; `swap`: the user, changing places with a willing Small or Medium creature
 * at the destination; `other`: a willing creature within 5 feet in place of the user. `surge`: only with Action Surge, once for
 * each. `after`: what the user has until the start of its next turn (`turnEnd`: the end of this one) or a roll of `once`, from character level `level`.
 */
export interface FeatureTeleport {
  feet: number;
  action?: 'action' | 'bonus' | 'reaction';
  cost?: FeatureCost;
  who?: 'swap' | 'other';
  surge?: true;
  after?: { modifiers: Modifier[]; level?: number; once?: OnceRoll[]; turnEnd?: true };
}

/**
 * A trade with the spell slots. `from`: the feature whose pool, else whose uses, is traded, the holder of this one where absent.
 * `slot`: what a slot of 1st level costs, of 2nd and so on, so the last is the highest there is; it is a new one that a long rest
 * takes away again (up to 5th level), or with `spent` one already spent that comes back. `points`: what a slot gives, `each` whatever its level or
 * `perLevel`, and none above `highest`. Where the feature counts uses of its own and is not what is traded, every trade takes one: its limit a rest.
 */
export interface SlotTrade {
  from?: string | string[];
  slot?: { costs: number[]; spent?: true };
  points?: { each?: number; perLevel?: number; highest?: number };
  action?: 'action' | 'bonus';
}

/**
 * A use for `least` (1 where absent) to `most` points or uses of `from`, the holder of this one where absent. `does` is what the least gives, and `each`
 * what every `per` (1) more add: so many `dice`, so much to its `amount`, so many `rounds`. It falls on its user, or with `to` on one creature
 * within `feet` (5 for a touch), which makes the `save`. It happens, is asked or is said as `automation.effects` is.
 * `slot`: the price is one spell slot of that many levels in place of points, a pact slot too; `inForm`: only while its user is in another shape by a feature.
 */
export interface ChosenCost {
  from?: string | string[];
  slot?: true;
  inForm?: true;
  least?: number;
  most: Formula;
  per?: number;
  to?: 'one';
  feet?: number;
  action?: 'action' | 'bonus';
  does: { heal: Formula | DiceFormula } | { tempHp: Formula | DiceFormula } | { damage: Formula | DiceFormula; type: DamageType } | { modifiers: Modifier[] };
  save?: Trigger['save'];
  duration?: EffectDuration;
  each: { dice?: number; amount?: number; rounds?: number };
}

/**
 * A use on one ally within `feet`, whose player is asked by a card, in a fight: it may make one attack at once, or `move`, `half` its speed alone and with
 * `safe` without provoking opportunity attacks. `reaction`: it takes the ally's reaction. The use costs `cost`, else one of the feature's own uses where it counts them.
 */
export interface AllyActs {
  does: Array<(typeof ALLY_ACTS)[number]>;
  feet: number;
  reaction?: true;
  half?: true;
  safe?: true;
  cost?: FeatureCost;
  action?: 'action' | 'bonus';
}
export const ALLY_ACTS = ['attack', 'move'] as const;

/**
 * So many dice rolled ahead: a use of the feature rolls them anew, in place of those left, and its recharge is how often. Each is used once, on a roll of
 * the kinds `on` (any where absent), at most `perTurn` in one turn of a fight: what it shows is added to the roll, taken off it, or stands for the d20 of a plain d20 test (`replace`, d20s alone).
 */
export interface RollAhead {
  count: Formula;
  sides: DiceFormula['sides'];
  does: 'add' | 'subtract' | 'replace';
  on?: RerollRollKind[];
  perTurn?: number;
}
/** The most of them a sheet holds. */
export const AHEAD_DICE_MAX = 20;

/**
 * An item made and put in the inventory: the Item Library's of that name where there is one, with what else is written here in place of its own fields.
 * `atMost` of the feature exist at once, and one more is refused, or with `oldestGoes` the oldest is gone. `lasts`: gone once that is over, else it stays.
 */
export interface MakesItem {
  item: {
    name: string; quantity?: number; notes?: string; kind?: (typeof MADE_KINDS)[number]; damage?: string; properties?: string[]; bonus?: number; value?: number; weight?: number;
    useRoll?: string; useRollType?: DamageType; heals?: true; consumable?: true;
  };
  atMost: Formula;
  oldestGoes?: true;
  lasts?: { rounds: number } | { until: 'short' | 'long' | 'dawn' };
  cost?: FeatureCost;
  action?: 'action' | 'bonus';
}
export const MADE_KINDS = ['weapon', 'armor', 'shield', 'gear', 'tool', 'wondrous', 'potion', 'ring', 'rod', 'scroll', 'staff', 'wand'] as const;

/**
 * A sphere of `feet` about a point within `range` of its holder, for as long as it `lasts`; one of a feature at a time. An aura with `grants` for whom it
 * `reach`es, by its holder's side, or a `zone`: what it does to all in it, `damage` as they enter and start their turn there (`turnEnd`: as they end it), half on
 * the `save`. `move`: its holder moves it so far, for a bonus action or an action of its turn. `tempHp`: temporary hit points, one number worked out or rolled once, for whom its aura
 * reaches as it is placed, and nobody later. Of the grants, those that hang on where the holder stands are not for it (PLACED_NEVER).
 */
export interface PlacesArea {
  feet: number;
  range: number;
  lasts: { rounds: number } | { until: 'short' | 'long' };
  grants?: AuraGrants;
  reach?: AuraReach;
  tempHp?: Formula | DiceFormula;
  zone?: { effect?: (typeof PLACED_ZONES)[number]; damage?: DiceFormula; type?: DamageType; save?: { ability: AbilityKey; dc: Formula | 'spellDC'; class?: string }; turnEnd?: true };
  move?: { feet: number; cost: 'bonus' | 'action' };
  cost?: FeatureCost;
  action?: 'action' | 'bonus';
}
export const PLACED_ZONES = ['slowed', 'difficult', 'heavilyObscured', 'light', 'dimLight'] as const;
/** The grants only an aura about its holder can give. */
export const PLACED_NEVER = ['healPrompt', 'attackedAdvantage', 'attackOthersDisadvantage', 'save', 'onlyIf', 'spares'] as const satisfies ReadonlyArray<keyof AuraGrants>;

/** The shapes a feature's save reaches over; `one`: a single creature within `feet`. */
export const SAVE_ATTACK_SHAPES = ['cone', 'line', 'sphere', 'one'] as const;
/**
 * Where a feature's save reaches: `feet` is a cone's and a line's length, a sphere's radius, or how far off the one creature may
 * be; `widthFt` a line's width; `range` how far off a sphere's centre may lie (absent: the sphere is about the user, who is not in it).
 */
export interface SaveAttackArea { shape: (typeof SAVE_ATTACK_SHAPES)[number]; feet: number; widthFt?: number; range?: number }
/** What a creature must be able to do for the feature to work on it. */
export const SAVE_ATTACK_SENSES = ['see', 'hear', 'seeOrHear'] as const;
/** What may decide a feature's area, its ability and its damage type: `ancestry`, the Dragonborn's Draconic Ancestry (res.ts). */
export const SAVE_ATTACK_BY = ['ancestry'] as const;

/**
 * What a failed save against a feature leaves: `gives` for `rounds` on the user's clock; with `untilTurnEnd` those are the user's
 * turns still to come, and it ends as the last of them ends ("until the end of your next turn": 1). `repeat`: the creature makes
 * the save again as each of its turns ends, a success ending it. `endsApart`: over once the creature ends its turn farther than
 * `feet` from the user, or out of its line of sight. `extend`: used again on a creature that has it, the feature asks no save
 * and lasts anew.
 */
export interface SaveAttackCondition {
  gives: EffectCondition;
  rounds: number;
  untilTurnEnd?: true;
  repeat?: true;
  endsApart?: Apart;
  extend?: true;
}
/** How far apart two creatures must be, or `outOfSight` of each other, for something to end (either is enough). */
export interface Apart { feet?: number; outOfSight?: true }

/**
 * A feature that asks others for a saving throw. `area` and `ability`, or `by` what decides them; `dc` a formula, or `'spellDC'`
 * the spell save DC of class `class` (the sheet's own where absent). `damage` once for all, `amount` added to its dice, `type` left to `by` where absent;
 * `half` of it on a success, else none. `condition` on a failure. Left out: `allies` the user's side, creatures not of
 * the types in `only` or of those in `notOn`, those without `senses`, those immune to being charmed (`notCharmImmune`).
 * `immuneRounds`: a creature that succeeds is safe from this user's feature that long. `action`: what it takes of the turn. A use
 * costs `cost` where given, else one of the feature's own uses; `atWill`: nothing. `oncePerTarget`, for an area of one creature:
 * once per creature until it rests, whatever its save came to. `marked`: only on the creature that bears the feature's mark (Trigger
 * `mark`), wherever it is, and the use ends the mark. `toZero`: a failure takes it to 0 hit points, and the damage is a success's.
 * `move`: one that fails may be moved up to that many feet straight away from the user or toward it (services/pushGrants.ts).
 * `hinders`: creatures of these types make the save with disadvantage. `passed`: what one that makes it has all the same, for `rounds` on the user's clock.
 */
export interface FeatureSaveAttack {
  area?: SaveAttackArea;
  ability?: AbilityKey;
  by?: (typeof SAVE_ATTACK_BY)[number];
  dc: Formula | 'spellDC';
  class?: string;
  damage?: { dice: DiceFormula; amount?: Formula; type?: DamageType };
  half?: true;
  condition?: SaveAttackCondition;
  allies?: true;
  only?: string[];
  notOn?: string[];
  senses?: (typeof SAVE_ATTACK_SENSES)[number];
  notCharmImmune?: true;
  immuneRounds?: number;
  action: 'action' | 'bonus';
  cost?: FeatureCost;
  atWill?: true;
  oncePerTarget?: OncePer;
  marked?: true;
  toZero?: true;
  move?: number;
  hinders?: string[];
  passed?: { modifiers: Modifier[]; rounds: number };
}

/**
 * A rest hook, by what it does:
 * - `heal`: extra healing for each creature that regains hit points by spending Hit Dice in a short rest (Song of Rest);
 * - `regain`: points back to a pool on a short rest, taken by the rest itself (Sorcerous Restoration), or spent uses where the feature has no pool (Font of Inspiration); `pool` is the name of the feature that holds it, or the names it may go by;
 * - `slots`: an action that gives spent slots back, once until a long rest: slot levels adding up to
 *   `budget` and none above `maxLevel` (Arcane Recovery), or `'all'` (Eldritch Master, `only: 'pact'`);
 * - `hitDie`: a Hit Die heals at least the Constitution modifier times `minCon`, and at least 2.
 */
export type RestHook =
  | { do: 'heal'; die: { count: Formula; sides: Formula } }
  | { do: 'regain'; pool: string | string[]; amount: Formula }
  | { do: 'slots'; budget: Formula | 'all'; maxLevel: number; only?: 'pact' }
  | { do: 'hitDie'; minCon: number };

/**
 * A feature's turn hook, by what it does:
 * - `heal`: hit points back at the start of the holder's turn, `dice` and `amount` added up, only while it has more than 0 and with `atMostHalf` no more than half left (Survivor);
 * - `regain`: points back at initiative, only where none are left, into the feature that holds them: a pool or a count of uses (Superior Inspiration, Perfect Self);
 * - `rage`: said at the end of the turn that a rage ends unless the holder attacked a hostile creature or took damage since its last turn; `persistent` says it never ends that way (Persistent Rage);
 * - `prompt`: a line said where the combat starts (Thief's Reflexes: a second turn).
 */
export type FeatureTurnHook =
  | { at: 'turnStart'; do: 'heal'; amount?: Formula; dice?: DiceFormula; atMostHalf?: true }
  | { at: 'initiative'; do: 'regain'; pool: string | string[]; amount: Formula }
  | { at: 'turnEnd'; do: 'rage'; persistent?: true }
  | { at: 'combatStart'; do: 'prompt'; text: string };

/**
 * A feature's kill hook: what it does when its holder reduces a creature to 0 hit points (kill.ts), where the server
 * can name the holder as the attacker (an attack's or a spell's damage, damage by hand on the holder's turn).
 * - `tempHp`: temporary hit points, at least `min` (Dark One's Blessing: Charisma modifier + warlock level, minimum of 1);
 *   `hostile`: only where the creature was hostile (a token marked hostile).
 */
export type KillHook = { do: 'tempHp'; amount: Formula; min?: number; hostile?: true };

/** The moments a reaction window opens at, in the order the server asks them (services/combatEvents.ts, one window at a time per event). */
export const REACTION_MOMENTS = ['castSpell', 'allyAttacked', 'attacked', 'hit', 'allyHit', 'missed', 'saveAsked', 'saved', 'saveFailed', 'allySaveFailed', 'damaged', 'allyDamaged', 'attackOver', 'foeHit', 'savePassed'] as const;
/** The moments no combat event brings (services/combatEvents.ts offerAtMoment): a foe's turn starts or ends, or it comes near. */
export const TURN_MOMENTS = ['turnStart', 'turnEnd', 'comesNear'] as const;
export type TurnMoment = (typeof TURN_MOMENTS)[number];
/** A creature falls (services/falls.ts): asked before the damage of the fall, and no combat event's either. */
export const FALL_MOMENT = 'falls';
export type ReactionMoment = (typeof REACTION_MOMENTS)[number] | TurnMoment | typeof FALL_MOMENT;

/**
 * What must hold for a reaction to be offered, each only where it is given:
 * - `feet`: how near the creature that set it off is; at `allyHit` how near the creature hit is, as for `disadvantage` on an attack on another, unless `toAttacker`;
 * - `sees`: the holder sees the creature that set it off;
 * - `attack`: only a melee or only a ranged attack, `weapon`: only a weapon's (a spell attack is none);
 * - `shield`: the holder has a shield in use; `wields`: a weapon with this property;
 * - `costs`: the feature of this name, or this one itself, has a use left; the reaction takes it, with `onMiss` (of `ac` alone) only where it turns the hit into a miss;
 * - `unlessShared`, at `allyAttacked` alone: the creature attacked has no reaction of this name itself;
 * - `marked`: the creature that set it off is the one a state of the holder's names (FeatureState `foeWithin`);
 * - `saves`, of what acts on damage: a save that lets damage through counts as well as an attack's hit;
 * - `self`, at `allyHit` alone: the holder's own hit counts too ("you or a creature near you"), whatever `feet` says.
 */
export interface ReactionNeeds {
  feet?: number;
  sees?: true;
  attack?: (typeof REACTION_ATTACKS)[number];
  weapon?: true;
  shield?: true;
  wields?: WeaponProperty;
  costs?: string;
  onMiss?: true;
  toAttacker?: true;
  unlessShared?: true;
  marked?: true;
  saves?: true;
  self?: true;
}
export const REACTION_ATTACKS = ['melee', 'ranged'] as const;

/**
 * A reaction, by what it does when its moment `on` comes to the holder:
 * - `hit`, an attack hits it, before the damage is applied:
 *   - `ac`: `amount` more Armor Class against the triggering attack, and with `rounds` an effect with it on the holder's own
 *     clock, so it ends as its next turn starts at 1 (Shield: 5, 1); without, against that attack alone (Parry);
 *   - `reroll`: that attack's d20 is rolled again and the new one stands (one of the two of an attack with advantage or disadvantage);
 *   - `halve`: the triggering attack's damage halved (Uncanny Dodge), with `types` only what it has of them;
 *   - `reduce`: the triggering attack's damage less `dice` and `amount` (Deflect Missiles: 1d10 + Dexterity + monk level), or less
 *     `perSlotLevel` for each level of a slot spent on it; `types` as above. `die` gives the dice their sides by level. With `back`
 *     the attacker takes what it took off, as damage of that type, where the sheet lists the feature `with`;
 *   - `miss`: the attack misses, a critical hit too; with `die` only where one of `sides` shows `min` or more;
 *   - `none`: it takes none of the damage, and with `ends` the holder's state of that key (FeatureState) is over;
 * - `allyHit`, another creature near the holder is hit, or damaged by a save (`saves`), before the damage lands: `ac`, `halve` and
 *   `reduce` as above, for that creature (`ac` also by `dice`, and with `orHalve` a hit all the same does half its damage); or
 *   `instead`, the holder takes the damage in its place, as that creature would have taken it with `whole`, else by its own
 *   defenses, with `half` half of it; or, before the damage is rolled, `normal`, a critical hit is an ordinary one, or `elsewhere`,
 *   the same roll hits another creature within `feet` of the holder in its place, as the holder picks, never the attacker;
 * - `castSpell`, another creature casts a spell, before anything of it is rolled: `counter`, the spell fails where its level
 *   is no higher than `level` or the slot used, else on an ability check of the holder's (Counterspell: 3);
 * - `allyAttacked`, a creature near the holder is attacked, or `attacked`, the holder itself is, before the roll:
 *   `disadvantage` on that roll (Protection);
 * - `castSpell` and `allyAttacked` too: `attack`, the holder may make a melee weapon attack against who set it off, rolled as an
 *   opportunity attack is, and what set it off goes on;
 * - `attacked`, the holder itself is, before the roll: `d20`, one more d20 is rolled for that attack and the higher or the lower
 *   of the two counts, as the holder says beforehand. It costs one of the feature's uses besides the reaction, or with `free`
 *   that use alone: it is offered, too, where the reaction is used;
 * - `attacked` too: `divert`, the attack is made on another creature, as the card names it: `cover`, one within 5 feet that gives the holder
 *   cover against it, as the holder picks; or `nearest`, where the attacker fails a save against the DC as below, the one nearest to it,
 *   within its reach. One immune to `immuneTo` is as one that saved; who saved is safe for `oncePerTarget`;
 * - `allyAttacked` too: `divert` to the `holder`, an attack on the mount the holder rides is made on the holder in its place; with `free` at no reaction;
 * - `missed`, an attack missed it: `redirect`, the attacker repeats that attack against another creature of the holder's choice
 *   (Stand Against the Tide), at no cost of the attacker's;
 * - `saveAsked`, a foe asks the holder for a save, before it is rolled: `attack`, as above, on that foe, and where it hits the save succeeds;
 * - `saved`, the holder made a Dexterity save that halves the damage: `evade`, it takes none;
 * - `saveFailed`, the holder's save of an event failed, or `allySaveFailed`, one near it did: `plus`, `amount` or `dice` more on it, or `reroll`, its
 *   d20 is rolled again and the new one stands; with `natural1` only where it showed a 1, with `free` at the cost of a use alone;
 * - `damaged`, a creature damaged the holder: `save`, that creature makes one or takes `dice`, `perSlot` more of them for each
 *   slot level above the spell's own, `half` of it on a success (Hellish Rebuke), `amount` more or in place of the dice ('same': as much
 *   as was just taken), against 8 + proficiency + the ability `dc` where it names one, else the spell save DC; or `damage`, that
 *   creature takes it without a save; or `attack`, as above (Retaliation), with `keptBy` only where the trait or feature of that name kept the holder at 1 hit point;
 * - `allyDamaged`, a creature damaged another: `save`, as above.
 * - `attackOver`, an attack on the holder is over, hit or miss: `attack`, as above, on who made it, with `minSize` only one of that size or larger;
 *   with `afterMiss` only where the holder's reaction of that name, to this attack on it or on another, made it miss: the attack is part of that reaction, so it costs none;
 * - `foeHit`, somebody else hit a foe of the holder's: `attack`, on that foe;
 * - `savePassed`, the holder or a creature within `feet` made a save against being charmed or frightened: `save`, another creature
 *   within `feet` that the holder picks makes one, against the DC as above, or has the condition for a minute (one of `gives`, as the
 *   holder picks), and saves again as each of its turns ends; with `atAsker` it is who asked the holder itself for that save that makes one,
 *   once, and however the holder's came out, as one immune to the condition answers, too; or `damage`, who asked for a save with one of
 *   `abilities` that the holder or that creature made takes it;
 * - `castSpell` too: `save`, its caster makes one against the DC as above or the spell fails, with `alone` only a spell that targets the holder alone;
 *   with `spares` the spell only fails for the holder, and is asked of a spell with the holder among its targets; `casting`, with the caster's own spellcasting ability.
 * - `turnStart` and `turnEnd`, a foe within `feet` that the holder sees starts or ends its turn, and `comesNear`, one comes within `feet`:
 *   `save`, it makes one against the DC as above or takes `dice` (`die` as above) of `type`, has all the conditions `gives` and with
 *   `stops` no speed for a minute, with a save again as each of its turns ends, and may be moved `move` feet; `maxSize` only one of
 *   that size or smaller. Of several of one feature to one of these moments the last that holds counts (a state's stronger one);
 * - `turnEnd` too: `move`, the holder moves without provoking opportunity attacks.
 * - `falls`, before the damage: `soften`, the holder itself falls and takes `amount` less of it (Slow Fall); `float`, up to `creatures`
 *   falling ones within `feet` that it sees, itself among them, sink 60 feet a round and land unhurt on their feet (Feather Fall).
 * An amount is a formula on the holder's sheet. A spell's reaction costs a slot of the spell's level (the spell's row on the sheet).
 */
export type ReactionHook = ReactionNeeds & (
  | { on: 'hit' | 'allyHit'; do: 'ac'; amount?: Formula; dice?: DiceFormula; rounds?: number; orHalve?: true }
  | { on: 'hit' | 'allyHit'; do: 'halve'; types?: DamageType[] }
  | { on: 'hit' | 'allyHit'; do: 'reduce'; amount?: Formula; dice?: DiceFormula; die?: LevelFormula; perSlotLevel?: number; types?: DamageType[]; back?: { type: DamageType; with: string } }
  | { on: 'hit'; do: 'reroll' }
  | { on: 'hit'; do: 'none'; ends?: string }
  | { on: 'hit'; do: 'miss'; die?: { sides: DiceFormula['sides']; min: number } }
  | { on: 'allyHit'; do: 'instead'; whole?: true; half?: true }
  | { on: 'allyHit'; do: 'normal' | 'elsewhere' }
  | { on: 'castSpell'; do: 'counter'; level: number }
  | { on: 'allyAttacked' | 'attacked'; do: 'disadvantage' }
  | { on: 'castSpell' | 'allyAttacked' | 'attacked' | 'foeHit' | 'saveAsked'; do: 'attack' }
  | { on: 'damaged'; do: 'attack'; keptBy?: string }
  | { on: 'attackOver'; do: 'attack'; minSize?: CreatureSize; afterMiss?: string }
  | { on: 'savePassed'; do: 'save'; ability: AbilityKey; dc?: AbilityKey; gives: Array<'charmed' | 'frightened'>; atAsker?: true }
  | { on: 'savePassed'; do: 'damage'; abilities: AbilityKey[]; dice?: DiceFormula; amount?: Formula; type: DamageType }
  | { on: 'castSpell'; do: 'save'; ability: AbilityKey | 'casting'; dc?: AbilityKey; alone?: true; spares?: true }
  | { on: 'attacked'; do: 'd20'; free?: true }
  | { on: 'attacked'; do: 'divert'; to: 'cover' }
  | { on: 'allyAttacked'; do: 'divert'; to: 'holder'; free?: true }
  | { on: 'attacked'; do: 'divert'; to: 'nearest'; ability: AbilityKey; dc?: AbilityKey; immuneTo?: 'charmed' | 'frightened'; oncePerTarget?: OncePer }
  | { on: 'missed'; do: 'redirect' }
  | { on: 'saved'; do: 'evade' }
  | { on: 'saveFailed' | 'allySaveFailed'; do: 'plus'; amount?: Formula; dice?: DiceFormula; free?: true }
  | { on: 'saveFailed' | 'allySaveFailed'; do: 'reroll'; natural1?: true; free?: true }
  | { on: 'damaged' | 'allyDamaged'; do: 'save'; ability: AbilityKey; dice?: DiceFormula; amount?: Formula | 'same'; type: DamageType; dc?: AbilityKey; perSlot?: number; half?: true }
  | { on: 'damaged'; do: 'damage'; amount: Formula | 'same'; type: DamageType }
  | { on: TurnMoment; do: 'save'; ability: AbilityKey; dc?: AbilityKey; dice?: DiceFormula; die?: LevelFormula; type?: DamageType; gives?: EffectCondition[]; stops?: true; move?: number; maxSize?: CreatureSize }
  | { on: 'turnEnd'; do: 'move' }
  | { on: typeof FALL_MOMENT; do: 'soften'; amount: Formula }
  | { on: typeof FALL_MOMENT; do: 'float'; creatures: number }
);

/**
 * What a feature changes of opportunity attacks (services/reactions.ts opportunityAttacksAfterMove).
 * Of the holder's own: `ignoreDisengage`, Disengage does not protect from them; `onEnter`, one also where a creature comes into
 * the reach of a melee weapon in use with this property, or of one of these kinds by name; `onMove`, one also where a creature moves at
 * least 5 feet inside its reach; `spell`, in place of the attack a spell with a casting time of 1 action
 * that targets that creature alone. Of others' against the holder: `notFromAttacked`, none from a creature it made a melee attack
 * against this turn; `hindered`, they are made with disadvantage (Escape the Horde). What a hit of one does is a `trigger` with `opportunity`.
 */
export type OpportunityRule = { do: 'ignoreDisengage' } | { do: 'onEnter'; wields: WeaponProperty | string[] } | { do: 'onMove' } | { do: 'spell' } | { do: 'notFromAttacked' } | { do: 'hindered' };

export type HookAction =
  | { heal: Formula | DiceFormula }
  | { damage: Formula | DiceFormula; type: DamageType }
  /** `tally`: that many successes end it, and that many failures end the saves: it stays for the rest of its time (Contagion). Counted in the instance's `tallied`. */
  | { save: { ability: AbilityKey; dc: Formula | 'sourceSpellDC' }; onSuccess: 'end' | 'none'; tally?: number }
  | { tempHp: Formula | DiceFormula }
  | { prompt: string }
  /**
   * The effect is over: "until the end of the wolf's next turn" is `{ rounds: 2 }` on that creature's clock with this at its
   * turn's end, which waits until the clock has counted that turn (its last round), so the turn it was put on in does not end it.
   */
  | { end: true }
  /** The effect is over where the creature and the effect's source are that far apart at that moment (services/effectClock.ts). */
  | { endApart: Apart }
  /** Blink: a d20 of 11 or more takes the creature to the Ethereal Plane (`away`), and it comes `back` (services/planes.ts). */
  | { blink: 'away' | 'back' }
  /** That much more walking speed until the turn ends: a generic aura's alone (`speed.turnStart`), never written by hand. */
  | { speed: number }
  /** A generic aura's save as a turn starts, or by `on` as a creature enters (AuraGrants `save`), its DC worked out: likewise never written by hand. */
  | { auraSave: { ability: AbilityKey; dc: number; gives: EffectCondition; immuneRounds?: number; on?: 'enter' | 'both' } };
/** `last`: runs only in the effect's last round, as `end` does. `notOn`: not where the creature that has the effect is of one of these types. `atZeroHp`: runs only while the creature it is `of` has 0 hit points (a generic aura's `zeroHpRegain`, services/effectClock.ts). */
export interface TurnHook { at: 'turnStart' | 'turnEnd'; of: 'target' | 'source'; action: HookAction; atZeroHp?: true; last?: true; notOn?: string[] }

/** The moments a trigger without an attack of its own waits for (services/moments.ts). */
export const MOMENTS = ['castSpell', 'zeroHp', 'used', 'diesNear', 'passes'] as const;
/** The standard actions `used` may name in place of a feature (services/turnEconomy.ts). */
export const USED_ACTIONS = ['dash', 'disengage', 'dodge', 'help', 'ready'] as const;
export type TriggerMoment = (typeof MOMENTS)[number];
/** Which spells a trigger means, each only where it is given: cast at a level from `least` to `most` (a cantrip is 0), of one of these `schools`, on the spell list of the class `list`. */
export interface SpellMatch { least?: number; most?: number; schools?: string[]; list?: string }

/**
 * What a feature or an item does when something happens. Evaluated: `on: 'hit'`, an attack of the holder hits, and
 * `on: 'natural1'`, the d20 of its weapon attack comes up 1 (evaluate.ts collectTriggers, services/hitFollowUps.ts), and the
 * moments (MOMENTS; moments.ts, services/moments.ts); the others are declared so stored data needs no migration later.
 *
 * At a moment all of it falls on the holder, or with `foesWithin` on each foe of its within that many feet, which makes the `save`. It happens, is
 * asked or is said as `automation.effects` is, and one with a `cost` is always asked. `castSpell`: the holder has cast a spell that `spell` fits, and it was not countered.
 * `zeroHp`: the holder reduced a creature to 0 hit points, with `spell` by a spell it fits. `used`: it used the feature of the name `used`, or took that action (USED_ACTIONS);
 * taking a state back (`effect.end` with `undo`) takes back the effect that came with it.
 * `diesNear`: another creature within `feet` of the holder (5 where absent) has died, with `foe` only one of another side.
 * `passes`: on its turn of a fight the holder moved by a foe, within `feet` of it and on: what harms falls on that foe, which makes the `save`, once a turn for each; hit points are the holder's.
 * `runUp`, of a hit: the attacker moved at least that many feet in a straight line toward the target right before the attack.
 * `second`, of a hit: what it does to the creature hit falls also on one other foe within that many feet of that one, which makes a `save` of its own. Of several the attacker picks.
 *
 * On a natural 1 all of it falls on the holder: `damage`, `modifiers` and the `save` against them are its own (a weapon's drawback).
 *
 * On a hit, `modifiers` go on the creature hit as an effect of their own (for `duration`, with `hooks`), and `damage` is
 * dealt to it: with the attack's own, or after `save`. `prompt` is said to the DM; so is every action that names nobody it is
 * for (a heal), and one that takes a reaction. `when`: the states the holder must be in (states.ts).
 * `save`: the creature hit makes it first, and nothing follows a success but half the damage (`half`). Its `dc`, and one of
 * `hooks`, is read off the holder's sheet. `melee`: only a melee weapon attack's hit; `weaponAttack`: never a spell attack's. `opportunity`: only an opportunity attack's.
 * `weapon`: only a hit with the weapon of that name, or for ammunition of that name with a weapon that fires it.
 * `cost`: what another feature pays for it (Stunning Strike: 1 of Ki). Such a trigger is offered to the attacker after the hit,
 * where that feature has enough left, and happens and costs only on a yes.
 * `bonus`: only a hit of the bonus attack that kind gives (Flurry of Blows). `option`: the feature does one of several things, each a
 * trigger with its own name here (Open Hand Technique): the attacker is offered them together after the hit, and at most the one picked happens.
 * `mark`: what goes on the creature hit is a mark of the feature that it does not notice, for that many days and on one creature at a
 * time; a `saveAttack` of the same feature that is `marked` needs it and ends it (Quivering Palm).
 * `critical`: only a critical hit's; `dealing`: only that of a hit that dealt this damage type; `oncePerTurn`: once a turn in a fight,
 * by the first hit it follows (services/hitFollowUps.ts). None of the three with damage of the attack's own, which is rolled before they are known.
 * `ownTurn`: in a fight only a hit on the holder's own turn; `firstRound`: only the first creature it hits in a fight's first round. Neither with damage of the attack's own.
 * `die`: the sides of the damage's dice, by the holder's level in a class (1d8, from 10th level 1d10), in place of the damage's own from the first step on.
 * Damage behind a save or a cost may leave out its `type`: it is of the hit's own, the first it dealt.
 * `maxSize`: nothing for a larger creature, `'oneLarger'` for one more than one size larger than the holder; `needsForm`: nor for an object or a formless creature; `escape`: the check that frees
 * the creature from what `modifiers` put on it (Effect `escape`). The net has all three.
 * `also`: what goes on the creature together with `damage`, behind the same save, for `duration` and with `hooks`. `failedBy5`: the
 * condition a save failed by 5 or more adds to it. Both are of an injury poison (effects/poisons.ts).
 * `coats`: of a poison in the inventory, nothing by itself: what it does once it is put on a weapon, where it stays for `minutes`, or
 * until a hit delivers it, or on that many `pieces` of ammunition (itemUse.ts coatEffect). `uses`: on a coat, the hits it has left.
 */
export interface Trigger {
  on: 'hit' | 'natural1' | 'damaged' | 'enterArea' | 'startTurnInArea' | TriggerMoment;
  reaction?: boolean;
  spell?: SpellMatch;
  foesWithin?: number;
  used?: string;
  feet?: number;
  foe?: true;
  runUp?: number;
  second?: number;
  /**
   * `push`: the creature is pushed that many feet straight away from the holder (services/forcedMove.ts). `healDealt`, of a hit alone: the holder
   * regains what the hit dealt a creature, or half of it, after its defenses, and nothing for an object; with `type` only what it dealt of that damage type.
   */
  /** `refill`: the ward of that feature regains so many points, or with `perSpellLevel` so many for each level of the spell just cast. */
  /** `table`: a table of the feature's own, rolled on at a moment (FeatureTable; services/moments.ts). */
  action: HookAction | { table: FeatureTable } | { refill: string; amount?: Formula; perSpellLevel?: number } | { damage: Formula | DiceFormula; type?: undefined } | { modifiers: Modifier[] } | { push: number } | { healDealt: 'all' | 'half'; type?: DamageType };
  when?: StateTag[];
  save?: { ability: AbilityKey; dc: Formula | 'sourceSpellDC'; half?: true };
  duration?: EffectDuration;
  hooks?: TurnHook[];
  melee?: true;
  weaponAttack?: true;
  weapon?: string;
  opportunity?: true;
  bonus?: BonusAttackBy;
  option?: string;
  cost?: FeatureCost;
  die?: LevelFormula;
  critical?: true;
  dealing?: DamageType;
  oncePerTurn?: true;
  ownTurn?: true;
  firstRound?: true;
  maxSize?: CreatureSize | 'oneLarger';
  needsForm?: true;
  escape?: Effect['escape'];
  mark?: { days: Formula };
  also?: Modifier[];
  failedBy5?: EffectCondition;
  coats?: { minutes?: number; pieces: number };
  uses?: number;
}

/**
 * A small table of a feature's own: a d`sides`, and the first of `rows` whose `upTo` is no lower than what it shows. Its `text` is said, and what it
 * `does` happens as a trigger's action would, with that row's `duration`, `save` and `foesWithin`. Modifiers without a `duration` last as long as the state
 * that set the roll off; a row without `does` is the table's to play out.
 */
export interface FeatureTable { sides: DiceFormula['sides']; rows: FeatureTableRow[] }
export interface FeatureTableRow extends Pick<Trigger, 'duration' | 'save' | 'foesWithin'> {
  upTo: number;
  text: string;
  does?: { heal: Formula | DiceFormula } | { tempHp: Formula | DiceFormula } | { damage: Formula | DiceFormula; type: DamageType } | { modifiers: Modifier[] };
}

/** `area`: a zone's or an aura's effect, put on and taken off by the server alone (services/areaZones.ts). */
export const EFFECT_SOURCE_KINDS = ['feature', 'spell', 'item', 'condition', 'manual', 'area'] as const;
export interface EffectSource { kind: (typeof EFFECT_SOURCE_KINDS)[number]; name: string; id?: string }
export const EFFECT_UNTIL = ['short', 'long', 'dawn', 'manual', 'concentration'] as const;
export type EffectDuration = { rounds: number } | { until: (typeof EFFECT_UNTIL)[number] };

/** Whether an effect helps, harms or is neither, as the map's state badges sort it; worked out from the effect where it names none (map/tokenStates.ts). */
export const EFFECT_TONES = ['beneficial', 'harmful', 'neutral'] as const;
export type EffectTone = (typeof EFFECT_TONES)[number];

/**
 * What ends a state before its time. `unconscious`: its holder has 0 hit points or the condition; `incapacitated`: it cannot act;
 * `silenced`: a Silence is on it; `speedZero`: a condition that leaves no speed (grappled, restrained); `harming`: it attacks, or casts a
 * spell that affects an enemy (Sanctuary); `idle`: its turn ends and it has neither attacked an enemy nor taken damage since its last
 * one (Rage; not with a `rage` turn hook that is `persistent`).
 */
export const STATE_ENDS = ['unconscious', 'incapacitated', 'silenced', 'speedZero', 'harming', 'idle'] as const;
export type StateEnd = (typeof STATE_ENDS)[number];
/**
 * A state a feature's definition names ("for 1 minute your weapon strikes better"): `key` is what a modifier's `when` asks for
 * (`state:<key>`), of this feature or another; `duration` is a count of rounds or a rest; `ends` what ends it sooner. The holder
 * may always end it by hand. states.ts makes the effect that switches it on. `turnEnd`: it lasts to the end of its holder's turn
 * in its last round (2: "until the end of your next turn"). `condition`: its holder has it while the state is on (Empty Body:
 * invisible). `size`: it is one size category larger or smaller meanwhile, its token too. `cost`: what another feature pays as it is switched on (Draconic Presence: 5 sorcery points). `concentration`: it is held as
 * a concentration spell is; `action`: what of the turn switching it on takes; the server takes all three, and a use of the feature where it counts them (services/featureStates.ts).
 * `noSpells`: its holder can neither cast nor concentrate meanwhile (Rage). `note`: said as its holder's turn starts, for what the table has to watch (what ends it).
 * `foeWithin`: switching it on names one creature within that many feet; its holder's attacks against that one have advantage, and
 * it is over as that one falls to 0 hit points or unconscious. What the feature gives against that one alone asks for `vsMarked`
 * beside the state. `noAdvantage`: naming it gives no advantage by itself. `once`: it is over sooner, once its holder has made such a roll.
 * `group`: one of several states of that name, of which its holder is in one at a time: this one ends another. `change`: switched on while another of its
 * group is on, it costs no use and no points but the `action` named here, and has the time that one has left; `level`: from that level on, of `class` or of
 * the character. `with`: it goes with the state of that key: switched on only while that one is on, and over with it. As that one begins its holder is asked
 * which of them (services/statePicks.ts), and without `change` one picked stays. `light`: its holder's token sheds bright light that many feet far, and dim light as far again.
 */
export interface FeatureState { key: string; duration: { rounds: number } | { until: 'short' | 'long' }; ends?: StateEnd[]; turnEnd?: true; condition?: EffectCondition; size?: 1 | -1; cost?: FeatureCost; action?: 'action' | 'bonus'; concentration?: true; noSpells?: true; note?: string; foeWithin?: number; noAdvantage?: true; once?: OnceRoll[]; group?: string; change?: StateChange; with?: string; light?: number }
export interface StateChange { action?: 'action' | 'bonus'; level?: number; class?: string }
/** A state's key: lower case letters, digits and dashes, a letter first. */
export const STATE_KEY = /^[a-z][a-z0-9-]{0,39}$/;

/**
 * A roll that uses an effect up ("advantage on the next melee attack you make"): an attack, with `melee` only a melee one, or an
 * ability check, with `skill` only of that one; initiative is the check `initiative` (services/combatCosts.ts endOnce).
 */
export interface OnceRoll { kind: 'attack' | 'check'; skill?: string; melee?: true }

/** The one shape. Definitions omit an id and a target; instances will carry them. */
export interface Effect {
  name: string;
  source: EffectSource;
  modifiers: Modifier[];
  duration?: EffectDuration;
  concentration?: boolean;
  hooks?: TurnHook[];
  trigger?: Trigger;
  /** Kept but not evaluated: the owner's per-source switch. */
  off?: true;
  /** Instances: over once its creature has made one of these rolls. */
  once?: OnceRoll[];
  /** Helps, harms or neither, where the effect cannot say so itself. */
  tone?: EffectTone;
  /**
   * Instances only: the creature an `onlyMarked` rider holds against (Hunter's Mark), or the one a state names (`foeWithin`), a character's id, or a
   * token's for a token with no character. Set at the cast and moved by `effect.mark`.
   */
  markTargetId?: string;
  /** Instances only: the slot level the spell was cast with (upcast.ts castSpellEffect); what Dispel Magic checks against (dispel.ts). */
  spellLevel?: number;
  /** Instances only, set by the server alone: the saves of a hook with a `tally` so far. */
  tallied?: { passed: number; failed: number };
  /** As sent to a player only, never stored: a stronger casting of the same spell on this creature counts in its place (evaluate.ts counting). */
  outweighed?: true;
  /** Definitions: what a higher slot changes (upcast.ts). */
  upcast?: SpellUpcast;
  /**
   * An end hook: the effect put on the same creature when this one ends, by any path (services/effectEndHooks.ts).
   * Haste: its lethargy. Its clock is the creature's own turn.
   */
  onEnd?: Effect;
  /** Instances only: the row that times a character's form (Wild Shape, Polymorph); its end, by any path, ends the form (services/transform.ts). */
  form?: true;
  /** Instances only, set by the server alone: the creature is out of breath, and drops to 0 hit points as the rounds run out (services/suffocating.ts). */
  suffocating?: true;
  /**
   * Instances only, set by the server alone and never sent: a feature's state its holder switched on, and what it took of the
   * sheet: `amount` from the pool or the uses of the feature `name`, neither where it took none; `temp`: the temporary hit points its start gave, and those held before. What taking it back gives back (services/featureStates.ts).
   */
  switched?: { name?: string; amount?: number; temp?: { got: number; had: number }; /** It ended its holder's surprise (`actSurprised`). */ surprised?: true; /** The state of its group it took the place of, which taking it back brings back with the rounds it had and as old as it was (`at`); `anew`: this one was used anew and has its own time, else, by a `change`, those rounds itself. */ changed?: { effect: Effect; rounds: number | null; at: string; anew?: true } };
  /** Instances only, set by the server alone and never sent: the lights its holder's tokens shed meanwhile, areas of the map that go with it (FeatureState `light`; services/stateLights.ts). */
  lights?: string[];
  /** Instances only, set by the server alone and never sent: the temporary hit points who gave it gains for this creature, once it is in force (services/effectTempHp.ts). */
  userTempHp?: number;
  /** Instances only, set by the server alone and sent to the DM only: the conditions it gives that a `conditionImmunity` with `suspends` holds back for now, out of `modifiers` meanwhile. */
  suspended?: Array<Extract<Modifier, { kind: 'condition' }>>;
  /** Instances only, set by the server alone and never sent: of the effect that counts the time of an aura or area placed at a point (PlacesArea), what the aura gives and to whom, and how it is moved. */
  placed?: { move?: PlacesArea['move']; aura?: { modifiers: Modifier[]; hooks: TurnHook[]; harmful?: true; reach?: AuraReach; side: 'party' | 'hostile' | 'neutral' | null } };
  /** Instances only, set by the server alone: what an `absorb` with `points` has taken. Sent with its points to who plays the creature or gave it, and to the DM. */
  absorbed?: number;
  /** Instances only, set by the server alone and never sent: the footprint each token of the creature had before effects changed its size, and the one they gave it (services/effectSize.ts). */
  sized?: Array<{ tokenId: string; was: { width: number; height: number }; set: { width: number; height: number } }>;
  /** Definitions: the state this feature can switch on (states.ts stateEffect). */
  state?: FeatureState;
  /** Instances: the creature is in this state while the effect is on it. `foe`: it names a creature (`markTargetId`) and gives no advantage against it. */
  inState?: Pick<FeatureState, 'key' | 'ends' | 'with'> & { foe?: true };
  /**
   * Instances: the check that frees the creature from it (SRD 5.1: "escape DC 14"). Without an `ability`, a grapple's: Strength
   * (Athletics) or Dexterity (Acrobatics) against the DC. A player is sent it for their own creature, else as a DC is.
   * `ofSave`: it is a spell's save DC, told to a player as one only; an area's without `ability` is Strength or Dexterity.
   */
  escape?: { dc: number; ability?: AbilityKey; ofSave?: true };
}

/**
 * What a spell does more when cast with a slot above `base`, its own level: per step of `every` slot levels (1 where absent),
 * `dice` more dice on its rider, attack die and temporary hit point dice, and `amount` more on its temporary hit points and
 * `hpMax` bonus. `rounds`: the duration from a slot level on, the highest that applies (Hunter's Mark: 8 hours at 3rd).
 */
export interface SpellUpcast {
  base: number;
  every?: number;
  dice?: number;
  amount?: number;
  rounds?: Array<{ from: number; rounds: number }>;
  /** From this slot level on it lasts until something ends it. */
  endless?: number;
}

/** An effect's ward with points of its own (`absorb`), or undefined. */
export const pointWard = (effect: Pick<Effect, 'modifiers' | 'off'> | undefined): (Extract<Modifier, { kind: 'absorb' }> & { points: Formula }) | undefined =>
  (effect?.off ? undefined : effect?.modifiers.find((m): m is Extract<Modifier, { kind: 'absorb' }> & { points: Formula } => m.kind === 'absorb' && m.points !== undefined));
/** What is left of it; the server writes its points as a number. */
export const pointsLeft = (effect: Pick<Effect, 'modifiers' | 'off' | 'absorbed'>): number => {
  const points = pointWard(effect)?.points;
  return typeof points === 'number' ? Math.max(0, points - (effect.absorbed ?? 0)) : 0;
};

export const EFFECTS_PER_SOURCE_MAX = 10;
export const MODIFIERS_PER_EFFECT_MAX = 20;

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

/** How the id of an effect's source begins where the effect counts the time of a placed area (services/placedAuras.ts) or a made item (services/madeItems.ts): the server alone writes one. */
export const PLACED_SOURCE = 'named:placed:';
export const MADE_SOURCE = 'named:made:';
export const reservedSource = (id: unknown): boolean => typeof id === 'string' && (id.startsWith(PLACED_SOURCE) || id.startsWith(MADE_SOURCE));

/**
 * Effects as stored on a sheet, or undefined for none: each a named object
 * with a known source kind and a list of modifiers of known kinds. The server
 * checks the rest on save (validators/effects.ts), and the evaluator reads
 * every value defensively, so a hand-edited file shows nothing rather than
 * throwing. A copy, so a caller's edit never reaches the stored sheet.
 */
export function readEffects(raw: unknown): Effect[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const effects = raw.slice(0, EFFECTS_PER_SOURCE_MAX).filter((e): e is Effect =>
    isRecord(e) && typeof e.name === 'string' && e.name.trim() !== '' && isRecord(e.source)
    && (EFFECT_SOURCE_KINDS as readonly unknown[]).includes(e.source.kind) && typeof e.source.name === 'string'
    && Array.isArray(e.modifiers) && e.modifiers.length <= MODIFIERS_PER_EFFECT_MAX
    && e.modifiers.every((m) => isRecord(m) && ([...MODIFIER_KINDS, ...TEMP_HP_KINDS] as readonly unknown[]).includes(m.kind)));
  return effects.length ? (JSON.parse(JSON.stringify(effects)) as Effect[]) : undefined;
}
