/**
 * 5E Character Data Type Definitions (Frontend)
 *
 * The shape the backend's schema accepts (backend/src/validators/game-systems/
 * fifthEdition.schema.ts), which decides what is stored. A field the schema lets be
 * absent is optional here, since the server sends a sheet as it was stored.
 * backend/src/__tests__/keepInStep.test.ts fails when the two disagree.
 */

import type { LastLongRest } from '@/utils/rules/dayRules';
import type { SheetChrome } from './sheetChrome';
import type { FeatureEntry, FeatureUses } from '@/utils/featureEntries';
import type { AbilityKey, ClassCasting, GrantedDie } from '@/utils/rules/fifthEdition';
import type { FifthEditionCustomSkill } from '@/utils/rules/fifthEdition';
import type { DamageType, Effect, EffectCondition, Modifier } from '@/utils/rules/effects/model';
import type { ChoicePick, ChoiceSpellSource } from '@/utils/rules/effects/choices';
import type { PreparedRow } from '@/utils/rules/classSpells';
import type { ScorePartsField } from '@/utils/rules/scoreParts';
import type { LastingMark } from '@/utils/rules/effects/lasting';
import type { Imbued } from '@/utils/rules/effects/imbue';
import type { ArtifactProperty } from '@/utils/rules/effects/artifacts';
import type { ItemMind } from '@/utils/rules/itemLore';
import type { ItemSpellList, RowCurse } from '@/utils/rules/itemUse';
import type { ITEM_KINDS } from '@/types/items';

/**
 * Ability score with modifier
 */
export interface FifthEditionAbilityScore {
  score: number;
  modifier: number;
}

/**
 * All ability scores for 5E
 */
export interface FifthEditionStats {
  strength: FifthEditionAbilityScore;
  dexterity: FifthEditionAbilityScore;
  constitution: FifthEditionAbilityScore;
  intelligence: FifthEditionAbilityScore;
  wisdom: FifthEditionAbilityScore;
  charisma: FifthEditionAbilityScore;
}

/**
 * Saving throw proficiency and bonus
 */
export interface FifthEditionSavingThrow {
  proficient: boolean;
  /** The total, kept in step by the editor: ability, proficiency and other bonus. */
  bonus: number;
  /** What the maths cannot know: Aura of Protection, a Ring of Protection. */
  otherBonus?: number;
}

/**
 * All saving throws
 */
export interface FifthEditionSavingThrows {
  strength: FifthEditionSavingThrow;
  dexterity: FifthEditionSavingThrow;
  constitution: FifthEditionSavingThrow;
  intelligence: FifthEditionSavingThrow;
  wisdom: FifthEditionSavingThrow;
  charisma: FifthEditionSavingThrow;
}

/**
 * Skill proficiency, expertise, and bonus
 */
export interface FifthEditionSkill {
  proficient: boolean;
  expertise: boolean;
  /** The total, kept in step by the editor: ability, proficiency and other bonus. */
  bonus: number;
  /** What the maths cannot know: Jack of All Trades, a magic item. */
  otherBonus?: number;
}

/**
 * A check the eighteen skills do not cover — a tool proficiency, or anything a
 * table invented.
 *
 * Re-exported from the shared rules module so the sheet type and the maths that
 * derives the bonus cannot describe different shapes.
 */
export type { FifthEditionCustomSkill };

/**
 * All 5E skills
 */
export interface FifthEditionSkills {
  acrobatics: FifthEditionSkill;
  animalHandling: FifthEditionSkill;
  arcana: FifthEditionSkill;
  athletics: FifthEditionSkill;
  deception: FifthEditionSkill;
  history: FifthEditionSkill;
  insight: FifthEditionSkill;
  intimidation: FifthEditionSkill;
  investigation: FifthEditionSkill;
  medicine: FifthEditionSkill;
  nature: FifthEditionSkill;
  perception: FifthEditionSkill;
  performance: FifthEditionSkill;
  persuasion: FifthEditionSkill;
  religion: FifthEditionSkill;
  sleightOfHand: FifthEditionSkill;
  stealth: FifthEditionSkill;
  survival: FifthEditionSkill;
}

/**
 * Hit points tracking
 */
export interface FifthEditionHitPoints {
  maximum: number;
  current: number;
  temporary: number;
  /** Which effect's grant the temporary hit points are, so they go when it ends (rules/effects/tempHp.ts). Server-written. */
  temporaryFrom?: { effectId: string; amount: number };
  /** A form the character is in (Wild Shape, Polymorph): its hit points on top of these, and what ends it (backend services/transform.ts). Server-written. */
  form?: FifthEditionForm;
}

/**
 * A creature's shape the character has taken; a whole-sheet save keeps the stored one. The stored form also holds a copy
 * of its creature (`creature`, backend services/transform.ts), the server's alone: the schema takes none from a sheet
 * sent, so this type leaves it out, and the form's page reads `view` (character.form.view) instead.
 */
export interface FifthEditionForm {
  creatureId: string;
  name: string;
  current: number;
  maximum: number;
  source: { kind: 'feature' | 'spell'; name: string };
  /** Intelligence, Wisdom and Charisma: the character's own, or the form's. */
  mind: 'own' | 'form';
  /** The row of the table's effects that times it. */
  effectId?: string;
  permanentAfterFull?: boolean;
  permanent?: true;
  spellLevel?: number;
  /** Each of the character's tokens as it looked before. */
  looks: Array<{ tokenId: string; imageUrl: string; size: { width: number; height: number } }>;
}

/**
 * Hit dice for a specific class
 */
export interface FifthEditionHitDice {
  class: string;
  /**
   * The older pool string, e.g. "5d10" — count and die packed together. Read
   * so existing sheets keep working; never written any more. `die` wins.
   */
  total?: string;
  /** One hit die's roll: "d10", or "2d6" / "1d10+1" for a homebrew pool. */
  die?: string;
  /** How many dice the pool holds at full. */
  maximum?: number;
  remaining: number;
}

/**
 * Death saving throws
 */
export interface FifthEditionDeathSaves {
  successes: number;
  failures: number;
}

/**
 * A further way the same weapon or spell deals damage.
 *
 * The rules attach a second die to a weapon often enough that one damage line
 * cannot describe it: a spear is "1d6 piercing" in one hand and "1d8" in two,
 * printed as "versatile (1d8)" in the Weapons table (SRD 5.1, "Weapons"). The
 * built-in Longsword template used to record its two-handed die in the free-text
 * note, where it read as prose and could not be rolled.
 *
 * `label` is what the sheet calls this line — "Two-handed", "At 5th level",
 * "Radiant rider" — and is free text, because the reasons are not enumerable.
 */
export interface FifthEditionAdditionalDamage {
  label?: string;
  damageRoll?: string;
  damageType?: string;
}

/**
 * Attack/weapon entry
 */
export interface FifthEditionAttack {
  name: string;
  attackBonus: number;
  damageRoll?: string;
  damageType?: string;
  range?: number;
  properties?: string[];
  notes?: string;
  /** Extra damage lines beyond the primary one. Absent on most attacks. */
  additionalDamage?: FifthEditionAdditionalDamage[];
  /** A row made manual from a worked-out attack: where it came from (utils/rules/effects/attacks.ts), so that one is not shown twice (Mistwarden, 2026-12-12). */
  derivedFrom?: { inventoryIndex?: number; libraryItemId?: string; feature?: string };
  mode?: 'manual';
}

/**
 * Currency tracking
 */
export interface FifthEditionCurrency {
  cp: number;
  sp: number;
  ep: number;
  gp: number;
  pp: number;
}

/**
 * Inventory item
 */
export interface FifthEditionInventoryItem {
  name: string;
  /** The name of the container row this one is kept in. */
  containedIn?: string;
  quantity?: number;
  weight?: number;
  notes?: string;
  equippable?: boolean;
  equipped?: boolean;
  requiresAttunement?: boolean;
  attuned?: boolean;
  /** In gold pieces. */
  value?: number;
  /** The Item Library row it was added from. */
  libraryItemId?: string;
  /** The row whose fields were last applied: the campaign's override, where there is one. */
  libraryAppliedId?: string;
  /** That row's updatedAt when applied (ISO). */
  librarySyncedAt?: string;
  /** The row's `effects` came with the library item (else they were set by hand): only those are taken off when it has none any more. */
  libraryEffects?: boolean;
  /** A magic variant's bonus (1 to 3) on its base item: "+2 Chain Mail", linked to Chain Mail (Mistwarden, 2026-12-14). */
  libraryBonus?: number;
  /** The base item a base-dependent entry stands on: Adamantine Armor on Chain Mail. */
  libraryBaseItemId?: string;
  /** A magic item's rarity, as the library gave it. */
  rarity?: 'common' | 'uncommon' | 'rare' | 'very rare' | 'legendary' | 'artifact';
  /** Charges, counted as a feature's uses; absent on an item without them (Mistwarden, 2026-12-11). */
  charges?: FifthEditionItemCharges;
  /** What using it rolls: a potion's "2d4+2". */
  useRoll?: string;
  /** What each charge spent past the first adds to `useRoll`: a Wand of Magic Missiles' "1d4+1" (utils/sheetMechanics.ts chargedUseRoll; Mistwarden, C-p10). */
  useRollPerCharge?: string;
  /** The damage type `useRoll` rolls (force for Magic Missile). */
  useRollType?: DamageType;
  /** The feature that made it, its own id, who made it and when; the server writes it (backend services/madeItems.ts). */
  madeBy?: { feature: string; id: string; maker: string; at: number };
  /** Using it uses one up (utils/sheetMechanics.ts consumeItem). */
  consumable?: boolean;
  /** What its `useRoll` rolls is healing: using it adds the roll to the hit points at once (the mark is the player's consent). A potion without it offers the roll as Heal n. */
  heals?: boolean;
  /** Armor or a shield, for the Armor Class and speed the sheet works out (Mistwarden, 2026-12-12). */
  armor?: FifthEditionItemArmor;
  /** A flat bonus to Armor Class outside an armor row (a ring, a cloak); counted while equipped, and attuned where the item asks (Mistwarden, 2026-12-12). */
  acBonus?: number;
  /** What the item does while in use, instead of its SRD mapping (utils/rules/effects/evaluate.ts); the server stores an instance's mapping here (Mistwarden, 2026-12-25). */
  effects?: Effect[];
  /** Switches off what the item's effects or its SRD mapping do (utils/rules/effects/srdFeatures.ts), such as a Ring of Protection's +1 (Mistwarden, 2026-12-12). */
  effectsOff?: true;
  /** The Item Library row's own data, copied when it is given or added (Mistwarden, 2026-12-14): the rules read these, not the name. */
  kind?: (typeof ITEM_KINDS)[number];
  /** "Martial melee weapon", "Weapon (any sword)". */
  subtype?: string;
  /** "1d8 slashing". */
  damage?: string;
  /** "Versatile (1d10)", "Two-handed", "Finesse". */
  properties?: string[];
  /** A magic weapon's bonus to hit and damage (ItemTemplate.bonus); armor keeps its own in `armor.bonus`. */
  bonus?: number;
  /** The hands a weapon is held in, as its Two-handed switch set it; absent, its two-handed property decides (rules/fifthEdition.ts equipSlotUse). */
  hands?: 1 | 2;
  /** The hand an equipped item is in; `each` is two of the row, one in each. Absent, its place in the list decides (rules/fifthEdition.ts equipPlaces). */
  hand?: 'main' | 'off' | 'each';
  /** Ammunition fired from this row since its last recovery (utils/rules/itemUse.ts; the server's item.ammo.* events). */
  ammoSpent?: number;
  /** Shots fired from this weapon since it was last reloaded (the house rule `firearms`). */
  shotsFired?: number;
  /** The spells an item not in SRD_ITEM_SPELLS casts, and whose save DC they use (utils/rules/itemUse.ts). */
  itemSpells?: ItemSpellList;
  /** The DM only spells of the library it casts, linked by the server; kept as sent. */
  itemSpellIds?: string[];
  /** The option of a feature that is in the item (rules/effects/imbue.ts); the server puts it in and takes it out. */
  imbued?: Imbued;
  /** The warlock's pact weapon, the paladin's Sacred Weapon, the one weapon chosen for a feature: one row each (utils/sheetMechanics.ts markWeapon). */
  pactWeapon?: true;
  sacredWeapon?: true;
  chosenWeapon?: true;
  /** The curse the item has, once it has shown itself (utils/rules/itemUse.ts RowCurse); the server keeps it whatever a player's save says. */
  curse?: RowCurse;
  /** What its owner knows of a sentient item's mind (utils/rules/itemLore.ts); the server keeps it whatever a player's save says. */
  mind?: ItemMind;
  /** The properties of an artifact its owner knows (utils/rules/effects/artifacts.ts), kept by the server the same way. */
  artifact?: ArtifactProperty[];
  /** A Spell Scroll's spell and level, where its name does not give them. */
  scroll?: { spell: string; level?: number };
}

/** What worn armor gives: its weight class, its base (a shield's is what it adds), a magic bonus and the Strength it asks for. */
export interface FifthEditionItemArmor {
  kind: 'light' | 'medium' | 'heavy' | 'shield';
  base: number;
  bonus?: number;
  strengthReq?: number;
  /** Disadvantage on Dexterity (Stealth) checks while worn. */
  stealthDisadvantage?: true;
  /** Adamantine armor (Item Library material): a critical hit against the wearer is a normal hit. */
  adamantine?: true;
}

/** An item's charges: a feature's uses, plus the roll some items regain them by ("1d6+1"). */
export interface FifthEditionItemCharges extends FeatureUses {
  rechargeRoll?: string;
}

/**
 * Spell slot tracking for a specific level
 */
export interface FifthEditionSpellSlot {
  total: number;
  expended: number;
}

/**
 * Spell slots for all levels (1-9)
 */
export interface FifthEditionSpellSlots {
  '1': FifthEditionSpellSlot;
  '2': FifthEditionSpellSlot;
  '3': FifthEditionSpellSlot;
  '4': FifthEditionSpellSlot;
  '5': FifthEditionSpellSlot;
  '6': FifthEditionSpellSlot;
  '7': FifthEditionSpellSlot;
  '8': FifthEditionSpellSlot;
  '9': FifthEditionSpellSlot;
}

/**
 * Pact Magic's slots, kept apart from the others: all of one level, back on a
 * short or a long rest (Mistwarden, 2026-12-12). A sheet saved before keeps
 * its pact slots among `slots`, as they were written.
 */
export interface FifthEditionPactSlots extends FifthEditionSpellSlot {
  /** The level every pact slot is, 1 to 5. */
  level: number;
}

/**
 * Individual spell entry
 */
export interface FifthEditionSpell {
  level: number;
  name: string;
  prepared: boolean;
  /** Always prepared (a domain, oath or subclass spell): shown prepared, locked, and not counted toward the maximum. Cantrips never count (Mistwarden, 2026-12-12). */
  alwaysPrepared?: boolean;
  /** The class the spell is prepared or known for, by name; counts toward that class's own maximum (Mistwarden, 2026-12-12). */
  class?: string;
  /** The ability it is cast with, where its class does not say: a feat's, or a class's the SRD lacks (utils/rules/spellAbility.ts; Mistwarden, 2026-12-25). */
  ability?: AbilityKey;
  ritual: boolean;
  concentration: boolean;
  /** What a spell of the player's own does; a library spell's text is read from the library. */
  description?: string;
  /** A spell of the player's own: what the library would otherwise say (Mistwarden, 2026-12-11). */
  castingTime?: string;
  range?: string;
  duration?: string;
  school?: string;
  /** Its component line ("V, S, M (a pearl worth 100 gp)"), before the library's at a cast (rules/effects/castMaterials.ts). */
  components?: string;
  /** The Spell Library row it was added from. */
  librarySpellId?: string;
  /** The choice pick that wrote the row (a Pact of the Tome cantrip): taking the pick back removes this row alone (Mistwarden, 2026-12-19). */
  fromChoice?: ChoiceSpellSource;
  /** The choice pick that made this row of the class always prepared (a land's Circle Spells): taking the pick back takes that alone (Mistwarden, 2026-12-25). */
  alwaysFrom?: ChoiceSpellSource;
  /** What preparing wrote, on a row it wrote for a spell of the class's list: unprepared, a row that still says the same goes again (utils/rules/classSpells.ts prepareSpell; Mistwarden, 2027-01-02). */
  fromPreparing?: PreparedRow;
  /** The row whose fields were last applied. */
  libraryAppliedId?: string;
  /** That row's updatedAt when applied (ISO). */
  librarySyncedAt?: string;
}

/**
 * Spellcasting information
 */
export interface FifthEditionSpellcasting {
  class?: string;
  ability?: string;
  /** Derived: 8 + proficiency bonus + ability modifier + spellSaveDCOtherBonus. */
  spellSaveDC?: number;
  /** Derived: proficiency bonus + ability modifier + spellAttackOtherBonus. */
  spellAttackBonus?: number;
  /** Adjustments from items and features; separate, since some raise only one. */
  spellSaveDCOtherBonus?: number;
  spellAttackOtherBonus?: number;
  cantrips?: string[];
  slots?: FifthEditionSpellSlots;
  pactSlots?: FifthEditionPactSlots;
  /** Slots of 1st to 5th level made from sorcery points, by level: counted in `slots` and taken away again by a long rest (Mistwarden, 2026-12-12). */
  createdSlots?: Partial<Record<'1' | '2' | '3' | '4' | '5', number>>;
  /** What the player changes of the spells a feature gives without a slot, as rows keyed `feature|spell` lower case: the uses spent, and the spell picked (rules/effects/innate.ts; Mistwarden, 2026-12-13). */
  innate?: Array<{ key: string; used?: number; spell?: string }>;
  spells?: FifthEditionSpell[];
}

/**
 * Character appearance
 */
export interface FifthEditionAppearance {
  age?: string | number | null;
  height?: string;
  weight?: string;
  eyes?: string;
  skin?: string;
  hair?: string;
}

/**
 * Character personality
 */
export interface FifthEditionPersonality {
  traits?: string;
  ideals?: string;
  bonds?: string;
  flaws?: string;
}

/**
 * Allies and organizations
 */
export interface FifthEditionAlliesAndOrganizations {
  name?: string;
  description?: string;
}

/** One use of a feature's rider on a damage roll: `id` makes a use count once, `turn` the fight's turn it was in. */
export interface FifthEditionRiderUse {
  id: string;
  name: string;
  turn?: string;
}

/**
 * Complete 5E character data
 *
 * REQUIRED fields:
 * - characterName, class, level, race, proficiencyBonus, stats
 *
 * OPTIONAL fields:
 * - All other fields (can be added progressively)
 */
export interface FifthEditionCharacterData extends SheetChrome {
  // Required: Core identity
  characterName: string;
  class: string;
  level: number;
  race: string;
  proficiencyBonus: number;
  stats: FifthEditionStats;

  // Optional: Additional details
  /** What each score in `stats` is made of (utils/rules/scoreParts.ts); a score without an entry is all base. */
  scoreParts?: ScorePartsField;
  playerName?: string;
  background?: string;
  alignment?: string;
  experiencePoints?: number;
  /** A count since 2026-12-07; older sheets hold `true`/`false`. Read it with inspirationCount. */
  inspiration?: number | boolean;
  /** Fortune dice left, and the level they were counted at (utils/fortuneDice.ts). */
  fortuneDice?: { level: number; left: number };
  savingThrows?: FifthEditionSavingThrows;
  skills?: FifthEditionSkills;
  /**
   * Checks the eighteen skills do not cover — tool proficiencies above all.
   *
   * The bonus is derived by `fifthEditionCustomSkillBonus`, not stored, so it follows
   * the character's ability scores and level without anyone re-entering it.
   */
  customSkills?: FifthEditionCustomSkill[];
  /** Total passive Perception: 10 + Perception bonus + `passivePerceptionBonus`. */
  passivePerception?: number;
  /** Non-skill additions to passive Perception (a feat, items). */
  passivePerceptionBonus?: number;
  armorClass?: number;
  /** Whether Armor Class follows from the worn armor ('computed') or was typed ('manual'); absent on an older sheet (see utils/rules/fifthEdition.ts). */
  acMode?: 'computed' | 'manual';
  /** Total initiative modifier: Dexterity modifier plus `initiativeBonus`. */
  initiative?: number;
  /** Non-Dexterity initiative bonuses (a feat, Jack of All Trades, subclasses). */
  initiativeBonus?: number;
  /**
   * Initiative rolled with advantage, two d20s keeping the higher, unless a
   * level of exhaustion or the poisoned condition cancels it. Absent on a
   * sheet saved before it existed.
   */
  initiativeAdvantage?: boolean;
  speed?: number;
  /** The species' speed, which armor can lower. */
  baseSpeed?: number;
  /** As acMode, for speed. */
  speedMode?: 'computed' | 'manual';
  /** Whether the most spells that can be prepared follows from the classes ('computed', also where absent) or was typed ('manual'). */
  preparedMaxMode?: 'computed' | 'manual';
  /** The typed maximum of prepared spells, used in manual mode. */
  preparedMax?: number;
  /** Whether a level-up sets the spell slot totals from the classes ('computed', also where absent) or leaves the typed ones ('manual'). Nothing else recomputes them. */
  slotsMode?: 'computed' | 'manual';
  /** Darkvision in feet; 0 or absent is none. Linked tokens follow it when the GM changes it. */
  darkvisionFeet?: number;
  /** The sheet's portrait, an uploaded picture's address. The token picture stands in without one. */
  portraitUrl?: string;
  hp?: FifthEditionHitPoints;
  conditions?: string[];
  /** Exhaustion 0-6; six cumulative levels, not a yes/no condition. */
  exhaustionLevel?: number;
  /** Days without food, in halves; absent is 0. */
  daysWithoutFood?: number;
  /** How many of the present exhaustion levels come from hunger or thirst: a long rest does not go below them. Where it is above `exhaustionLevel`, that counts. */
  needsExhaustion?: number;
  /** How many of them a chase brought: the server takes them off with a rest. */
  chaseExhaustion?: number;
  /** The id of the last day of travel applied to this sheet. */
  lastTravelDay?: string;
  /** When the last long rest ended, in the campaign's passed time (rules/dayRules.ts LastLongRest). */
  longRest?: LastLongRest;
  /** The days between adventures: the ids of the last few applied, and what is learned or made so far (the server writes it). */
  downtime?: { applied?: string[]; passed?: string[]; stood?: string[]; projects?: Array<{ kind: 'training' | 'crafting' | 'magicItem' | 'level'; name: string; days: number; of: number }> };
  /** The unused d20 results of a feature that foretells them (`FeatureEntry.foretold`); the owner and the GM read them (utils/foretold.ts). */
  foretoldRolls?: number[];
  /** Dice a feature rolled ahead of time and has not used (rules/effects/model.ts RollAhead), with what each shows; the owner and the GM read them, and the server rolls and spends them. */
  aheadDice?: Array<{ id: string; sides: number; value: number; feature: string }>;
  /** Dice other characters' features granted this one (`FeatureEntry.grant`), each spent by a roll; the server adds and spends them. */
  grantedDice?: GrantedDie[];
  /** The options picked for a feature's choice (rules/effects/choices.ts), each also written as a feature entry; the server checks a pick. */
  choices?: ChoicePick[];
  hitDice?: FifthEditionHitDice[];
  /** A Hit Die spent since the last rest already had the party's Song of Rest die; the next rest clears it. Server-written. */
  songOfRestHeard?: true;
  /** A healer's kit was used for the Hit Dice since the last rest (rules/hitDiceRules.ts). */
  hitDiceTreated?: true;
  /** The Hit Dice spent with an action in a fight since the last rest, and the turn it was (rules/hitDiceRules.ts). */
  hitDiceAction?: { dice: number; turn: string };
  /** Overchannel's uses since the last long rest (rules/effects/castingOptions.ts): the second and later hurt the caster. */
  overchannelUsed?: number;
  /** The saves a feature made against 0 hit points since the last rest, by its name (rules/effects/relentless.ts). Server-written. */
  zeroHpSaves?: Record<string, number>;
  /** The names typed onto the sheet by who may not see DM only entries. Server-written; what a page sends of it is ignored. */
  typedNames?: string[];
  /** What damage rolls used of feature riders (once per turn, spell slots), the last twenty. */
  riderUses?: FifthEditionRiderUse[];
  deathSaves?: FifthEditionDeathSaves;
  attacks?: FifthEditionAttack[];
  currency?: FifthEditionCurrency;
  inventory?: FifthEditionInventoryItem[];
  /**
   * The four proficiency boxes as the player typed them, each free text.
   *
   * `proficienciesAndLanguages` below is the same four flattened into one list,
   * kept for exports and for sheets written before this existed. It cannot
   * replace this: flattening loses which box an entry came from, and guessing
   * it back put anything unrecognised — Thieves' Cant, Druidic — under weapons.
   */
  proficiencies?:
    | {
        armor?: string;
        weapons?: string;
        tools?: string;
        languages?: string;
      }
    /** The one list sheets from before 1.3.0 stored, until they are saved again. */
    | string[];
  proficienciesAndLanguages?: string[];
  /**
   * Features and traits: a name plus an optional description.
   *
   * Strings are still read, because every sheet saved before descriptions
   * existed holds them and so does any exported JSON. They mean a feature with
   * no description, and are never split apart to invent one — see
   * utils/featureEntries.
   */
  featuresAndTraits?: Array<string | FeatureEntry>;
  spellcasting?: FifthEditionSpellcasting;
  appearance?: FifthEditionAppearance;
  personality?: FifthEditionPersonality;
  backstory?: string;
  alliesAndOrganizations?: FifthEditionAlliesAndOrganizations;
  treasure?: string;
  additionalFeaturesAndTraits?: string;
  /**
   * Levels per class, for multiclassing (Mistwarden, 2026-12-06). `class`
   * stays the text the sheet shows ("Fighter 3 / Rogue 2") and `level` the
   * total. Absent on a sheet never levelled up by the assistant, which reads
   * `class` and `level` as one class.
   */
  classes?: FifthEditionClassLevel[];
  /** What each level-up through the assistant changed, oldest first (utils/levelUp.ts). */
  levelUps?: LevelUpEntry[];
  /** What was picked of what the species, class, background and features offered, and the gear they gave (utils/originPicks.ts). Absent on an older sheet. */
  originPicks?: OriginPick[];
  /** The spell concentrated on; null or absent for none (Mistwarden, 2026-12-11). */
  concentration?: FifthEditionConcentration | null;
  /** Effects on the character for a while: a spell, a potion, a feature. */
  activeEffects?: FifthEditionActiveEffect[];
}

/** The names taken for one offer ("class:rogue:skills"). */
export interface OriginPick { id: string; names: string[] }

export interface FifthEditionConcentration {
  spell: string;
  librarySpellId?: string;
  /** ISO date and time. */
  startedAt?: string;
  duration?: string;
  /** A spell not cast to its end yet: readied, or with a long casting under way (Mistwarden, 2026-12-25; the server sets it). */
  holding?: 'readied' | 'casting';
  /** Constitution saves owed for damage taken while concentrating, oldest first; the server notes them (Mistwarden, 2026-12-12). `hidden`: a player is sent it without its numbers. */
  /** With `total`: failed already and offered (the server's note), no longer owed. */
  pendingSaves?: Array<{ dc?: number; damage?: number; hidden?: true; disadvantage?: true; total?: number | null; own?: true }>;
}

/** What ends an effect: a rest (dawn comes with a long one), the concentration it hangs on, or only the player. */
export type FifthEditionEffectUntil = 'short' | 'long' | 'dawn' | 'manual' | 'concentration';

export interface FifthEditionActiveEffect {
  id: string;
  name: string;
  source?: string;
  until?: FifthEditionEffectUntil;
  note?: string;
  /** Added to armour class while it lasts. */
  acBonus?: number;
  /** Sets the base Armor Class without body armor while it lasts, when higher than the usual base: Mage Armor 13, with Dexterity added. */
  acBase?: number;
  /** What it does in the effect model (utils/rules/effects), beside acBonus and acBase (Mistwarden, 2026-12-12). */
  modifiers?: Modifier[];
  /** A penalty that wears off: each long rest moves its negative bonuses 1 nearer 0 and drops it at 0 (Raise Dead; Mistwarden, 2026-12-13). */
  fades?: true;
  /** A lasting change the DM gave (utils/rules/effects/lasting.ts): how it ends and when it was given. The server keeps it through a player's save (Mistwarden, 2026-12-21). */
  lasting?: LastingMark;
  /** The condition a state switched on by name ticked on the sheet, taken off as it ends (utils/sheetMechanics.ts addEffect). */
  gaveCondition?: EffectCondition;
}

export interface FifthEditionClassLevel {
  name: string;
  level: number;
  subclass?: string;
  /** How a class of the library casts where its name does not say it, written by the level-up and the builder. */
  casting?: ClassCasting;
}

/** One field a level-up changed: a value it replaced, or entries it appended to a list. */
export interface LevelUpChange {
  /** Dotted path into the sheet: "hp.maximum", "spellcasting.slots.1.total". */
  path: string;
  before?: unknown;
  after?: unknown;
  added?: unknown[];
  /** Entries taken out of a list, whole, with the place each had (a class feature an optional one replaced). */
  removed?: Array<{ index: number; item: unknown }>;
}

export interface LevelUpEntry {
  at: string;
  className: string;
  /** The class's level reached. */
  classLevel: number;
  /** The character's level reached. */
  level: number;
  /** The die as rolled, absent when the average was taken. */
  hpRoll?: number;
  hpGain: number;
  choices?: Record<string, unknown>;
  changes: LevelUpChange[];
}
