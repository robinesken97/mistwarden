/**
 * 5E Zod Validation Schema
 * Runtime validation for 5E character data
 */

import { z } from 'zod';
import { themeColorSchema } from './sheetChrome';
import {
  sheetCharacterNameSchema,
  sheetShortTextSchema as shortText,
  sheetLongTextSchema as longText,
} from './sheetText';
import { fifthEditionFeatureEntrySchema, featureUsesFields, notOverspent } from './featureEntry.schema';
import { FEATURE_USES_MAX, FORETOLD_MAX } from '../../utils/featureEntries';
import { ABILITY_KEYS, CASTER_KINDS, FIFTH_EDITION_ABILITY_NAMES, GRANT_DIE_SIDES, GRANTED_DICE_MAX, GRANTED_PLUS_MAX, GRANTED_DIE_TEXT_MAX, REROLL_ROLL_KINDS, type RerollRollKind } from '../../utils/rules/fifthEdition';
import { isExactAssetAddress } from '../../utils/asset-urls';
import { isNumberless } from '../../utils/concentrationSaves';
import { alliesAndOrganizationsSchema } from './alliesAndOrganizations.schema';
import {
  FIFTH_EDITION_ACTIVE_EFFECTS_MAX,
  FIFTH_EDITION_ATTACK_DAMAGE_ROLLS_MAX,
  FIFTH_EDITION_CUSTOM_SKILL_NAME_MAX,
  FIFTH_EDITION_CUSTOM_SKILLS_MAX,
  FIFTH_EDITION_DAMAGE_ROLL_TEXT_MAX,
  FIFTH_EDITION_DAMAGE_TYPE_MAX,
  FIFTH_EDITION_DARKVISION_FEET_MAX,
  FIFTH_EDITION_HIT_DIE_MAX,
  FIFTH_EDITION_PROFICIENCY_BOX_MAX,
  FIFTH_EDITION_WEAPON_PROPERTIES_MAX,
  FIFTH_EDITION_WEAPON_PROPERTY_LENGTH_MAX,
  SCORE_BONUSES_MAX,
  SHEET_ID_MAX,
  SHEET_LIST_MAX,
  SPELL_SLOTS_MAX,
} from './sheetLimits';
import { sheetList } from './sheetLists';
import { ITEM_KINDS, ITEM_LIMITS } from '../items';
import { asOneValue, modifierSchema, sheetEffects } from '../effects';
import { AHEAD_DICE_MAX, DAMAGE_TYPES, DICE_SIDES, EFFECT_CONDITIONS, MODIFIERS_PER_EFFECT_MAX } from '../../utils/rules/effects/model';
import { CHOICE_PICKS_MAX, CHOICE_SPELLS_MAX, CHOICE_TEXT_MAX } from '../../utils/rules/effects/choices';
import { ARTIFACT_KINDS, ARTIFACT_PROPERTIES_MAX } from '../../utils/rules/effects/artifacts';
import { MIND_VOICES } from '../../utils/rules/itemLore';
import { LASTING_DICE, LASTING_ENDS, LASTING_RESULT_KEYS } from '../../utils/rules/effects/lasting';
import { SCORE_BONUS_KINDS } from '../../utils/rules/scoreParts';
import { MAX_BONUS_OVERRIDE, MIN_BONUS_OVERRIDE } from '../../utils/rules/fifthEdition';

/**
 * A bonus the player types in by hand: initiative, passive Perception, the
 * spellcasting adjustments. Held to the range a custom skill's other bonus
 * has; nothing legitimate comes near it, and an initiative bonus past the dice
 * roller's limit made the roll fall back to a flat d20.
 */
const manualBonusSchema = z.number().int().min(MIN_BONUS_OVERRIDE).max(MAX_BONUS_OVERRIDE);

/**
 * One of the four proficiency boxes. The flattened list below is split from
 * them at commas, so one of its entries can be a whole box.
 */
const proficiencyBoxSchema = z.string().max(FIFTH_EDITION_PROFICIENCY_BOX_MAX);

/**
 * Ability score with modifier
 */
const abilityScoreSchema = z.object({
  score: z.number().int().min(1).max(30),
  modifier: z.number().int().min(-5).max(10),
});

/**
 * All ability scores
 */
const statsSchema = z.object({
  strength: abilityScoreSchema,
  dexterity: abilityScoreSchema,
  constitution: abilityScoreSchema,
  intelligence: abilityScoreSchema,
  wisdom: abilityScoreSchema,
  charisma: abilityScoreSchema,
});

/**
 * Saving throw
 *
 * `bonus` is the total. The editor works it out from the ability modifier and
 * proficiency, plus `otherBonus` for what the sheet cannot derive: a Paladin's
 * Aura of Protection, a Ring of Protection. Optional, so every sheet stored
 * without it stays valid, and unbounded like `bonus`, because a sheet saved
 * before it existed has it worked out as its stored total minus the derived
 * one, which can be any whole number.
 */
const savingThrowSchema = z.object({
  proficient: z.boolean(),
  bonus: z.number().int(),
  otherBonus: z.number().int().optional(),
});

/**
 * All saving throws
 */
const savingThrowsSchema = z.object({
  strength: savingThrowSchema,
  dexterity: savingThrowSchema,
  constitution: savingThrowSchema,
  intelligence: savingThrowSchema,
  wisdom: savingThrowSchema,
  charisma: savingThrowSchema,
});

/**
 * Skill
 *
 * As a saving throw: `bonus` is the total, and `otherBonus` holds what the
 * sheet cannot derive, such as Jack of All Trades or a magic item.
 */
const skillSchema = z.object({
  proficient: z.boolean(),
  expertise: z.boolean(),
  bonus: z.number().int(),
  otherBonus: z.number().int().optional(),
});

/**
 * A check the eighteen skills do not cover.
 *
 * Tool proficiencies are why this exists: "proficiency with a tool allows you
 * to add your proficiency bonus to any ability check you make using that tool"
 * (SRD 5.1, "Tools") — the same arithmetic as a skill, with nowhere to live.
 * Players were recording Thieves' Tools as a weapon to get a rollable entry,
 * which put a lockpick on the combat tab and gave it an attack roll.
 *
 * The bonus is derived, not stored: ability modifier plus proficiency, doubled
 * for expertise, plus `otherBonus` for what the sheet cannot work out. Empty
 * names are tolerated because a row exists from the moment it is added; readers
 * drop them.
 */
const customSkillSchema = z.object({
  name: z.string().max(FIFTH_EDITION_CUSTOM_SKILL_NAME_MAX),
  ability: z.enum([
    'strength',
    'dexterity',
    'constitution',
    'intelligence',
    'wisdom',
    'charisma',
  ]),
  proficient: z.boolean().optional(),
  expertise: z.boolean().optional(),
  otherBonus: z.number().int().min(-30).max(30).optional(),
});

/**
 * All skills
 */
const skillsSchema = z.object({
  acrobatics: skillSchema,
  animalHandling: skillSchema,
  arcana: skillSchema,
  athletics: skillSchema,
  deception: skillSchema,
  history: skillSchema,
  insight: skillSchema,
  intimidation: skillSchema,
  investigation: skillSchema,
  medicine: skillSchema,
  nature: skillSchema,
  perception: skillSchema,
  performance: skillSchema,
  persuasion: skillSchema,
  religion: skillSchema,
  sleightOfHand: skillSchema,
  stealth: skillSchema,
  survival: skillSchema,
});

/**
 * A form (rules/transform.ts): the creature from the library, its hit points,
 * what started it, the row that times it (`effectId`, absent once it is
 * permanent), and each of the character's tokens as it looked before.
 */
const transformFormSchema = z.object({
  creatureId: z.string().min(1).max(100),
  name: z.string().min(1).max(200),
  current: z.number().int().min(0),
  maximum: z.number().int().min(1),
  source: z.object({ kind: z.enum(['feature', 'spell']), name: z.string().min(1).max(100) }),
  mind: z.enum(['own', 'form']),
  effectId: z.string().min(1).max(100).optional(),
  permanentAfterFull: z.boolean().optional(),
  permanent: z.literal(true).optional(),
  spellLevel: z.number().int().min(1).max(9).optional(),
  // No `creature`: the copy of its creature a form keeps (services/transform.ts StoredForm.creature) is the server's to
  // write, never a request's. A whole-sheet save keeps the stored form (withStoredForm), so a sent copy is dropped here.
  looks: z.array(z.object({
    tokenId: z.string().min(1).max(100),
    imageUrl: z.string().max(500),
    size: z.object({ width: z.number().min(0.25).max(10), height: z.number().min(0.25).max(10) }),
  })).max(20),
});

/**
 * Hit points
 */
const hitPointsSchema = z.object({
  maximum: z.number().int().min(1),
  current: z.number().int(),
  temporary: z.number().int().min(0),
  // Mistwarden (2026-12-13): which effect's grant the temporary hit points are (rules/effects/tempHp.ts), so they go when it ends.
  temporaryFrom: z.object({ effectId: z.string().min(1).max(100), amount: z.number().int().min(0) }).optional(),
  // Mistwarden (2026-12-18): a form the character has taken (Wild Shape, Polymorph): its hit points on top of these, which it leaves
  // untouched, and what ends it (services/transform.ts). Optional and additive: absent is no form.
  form: transformFormSchema.optional(),
});

/**
 * Hit dice
 */
const hitDiceSchema = z.object({
  // Required, as an attack's, an item's and a spell's name are. The editor
  // starts a new hit die with the character's class, and leaves out of the
  // save an attack, item or spell row added and never typed in.
  class: shortText.min(1),
  // The older field, packing count and die into one string ("5d10"). Optional
  // now that `die` and `maximum` carry those separately; still accepted so
  // sheets written before them keep saving.
  total: shortText.optional(),
  /** One hit die's roll — "d10", or "2d6" for a pool that is not a single die. */
  die: z.string().max(FIFTH_EDITION_HIT_DIE_MAX).optional(),
  /** How many dice the pool holds at full. */
  maximum: z.number().int().min(0).optional(),
  remaining: z.number().int().min(0),
});

/**
 * Death saves
 */
const deathSavesSchema = z.object({
  successes: z.number().int().min(0).max(3),
  failures: z.number().int().min(0).max(3),
});

/**
 * Attack/weapon
 * Notes, properties optional; allow empty damage/type for partial entries
 */
/**
 * A further way the same weapon or spell deals damage.
 *
 * A spear is 1d6 in one hand and 1d8 in two — "versatile (1d8)" in the Weapons
 * table (SRD 5.1, "Weapons") — and one damage line cannot say that. The built-in
 * Longsword template recorded its two-handed die in the free-text note instead,
 * where nothing could roll it.
 *
 * Every field tolerates empty, because a row exists from the moment it is added
 * and is filled in afterwards. Readers skip a row with no dice in it.
 */
const additionalDamageSchema = z.object({
  label: z.string().max(FIFTH_EDITION_DAMAGE_ROLL_TEXT_MAX).optional(),
  damageRoll: z.string().max(FIFTH_EDITION_DAMAGE_ROLL_TEXT_MAX).optional(),
  damageType: z.string().max(FIFTH_EDITION_DAMAGE_TYPE_MAX).optional(),
});

const attackSchema = z.object({
  name: shortText.min(1),
  attackBonus: z.number().int(),
  damageRoll: shortText.optional(),
  damageType: shortText.optional(),
  range: z.number().min(0).optional(),
  // Free text, deliberately not an enum. The eleven the rules name are the
  // common case, not the limit — a homebrew game may name any number more, and
  // the sheet draws a badge for whatever is stored. Bounded only so the field
  // cannot be used as storage, the same reason token conditions are bounded.
  properties: z.array(z.string().max(FIFTH_EDITION_WEAPON_PROPERTY_LENGTH_MAX)).max(FIFTH_EDITION_WEAPON_PROPERTIES_MAX).optional(),
  notes: longText.optional(),
  additionalDamage: z.array(additionalDamageSchema).max(FIFTH_EDITION_ATTACK_DAMAGE_ROLLS_MAX).optional(),
  // A row made manual from a worked-out attack (utils/rules/effects/attacks.ts): where it came from, so that one is not shown twice.
  derivedFrom: z.object({
    inventoryIndex: z.number().int().min(0).max(10000).optional(),
    libraryItemId: z.string().max(100).optional(),
    feature: shortText.max(100).optional(),
  }).strict().optional(),
  mode: z.literal('manual').optional(),
});

/**
 * Currency
 */
const currencySchema = z.object({
  cp: z.number().int().min(0),
  sp: z.number().int().min(0),
  ep: z.number().int().min(0),
  gp: z.number().int().min(0),
  pp: z.number().int().min(0),
});

/**
 * A sheet row's link to the Item or Spell Library (services/itemLinks.ts):
 * the row it was added from, the row whose fields were last applied (a
 * campaign's override of it, where there is one), and that row's updatedAt
 * then, so the sheet can tell when the library changed since.
 */
const libraryId = z.string().max(36).regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, 'A library link is an id');
const libraryLink = {
  libraryAppliedId: libraryId.optional(),
  librarySyncedAt: z.string().max(40).refine((s) => !Number.isNaN(Date.parse(s)), 'librarySyncedAt is a date and time').optional(),
};

/**
 * Inventory item
 * Most fields optional for quick item addition
 */
/** Bounds of the item-use fields (C4): pieces fired before a recovery, spells an item lists. */
const ITEM_USE_COUNT_MAX = 10000;
const ITEM_SPELLS_MAX = 30;

/** A curse the row shows (utils/rules/itemUse.ts RowCurse). One nobody knows of but the DM is not on the sheet (services/itemCurses.ts). */
export const rowCurseSchema = z.object({
  text: longText,
  bindsAttunement: z.boolean(),
  bindsWearing: z.boolean(),
  lifted: z.literal(true).optional(),
});

/** What a row shows of the mind of a sentient item (utils/rules/itemLore.ts ItemMind); what its owner does not know is not on the sheet (services/itemLore.ts). */
const mindScore = z.number().int().min(1).max(30);
const mindRange = z.number().int().min(0).max(1000).optional();
export const itemMindSchema = z.object({
  scores: z.object({ int: mindScore, wis: mindScore, cha: mindScore }).strict().optional(),
  voice: z.enum(MIND_VOICES).optional(),
  senses: z.object({ hearing: mindRange, vision: mindRange, darkvision: mindRange, blindsight: mindRange }).strict().optional(),
  languages: z.array(shortText.min(1)).max(50).optional(),
  alignment: shortText.optional(),
  nature: longText.optional(),
  purpose: longText.optional(),
}).strict();

/** A property of an artifact (utils/rules/effects/artifacts.ts). */
export const artifactPropertySchema = z.object({
  id: z.string().min(1).max(100),
  kind: z.enum(ARTIFACT_KINDS),
  text: longText.min(1),
  modifiers: z.array(asOneValue(modifierSchema)).max(MODIFIERS_PER_EFFECT_MAX).optional(),
}).strict();

const inventoryItemSchema = z.object({
  name: shortText.min(1),
  quantity: z.number().int().min(0).optional(),
  weight: z.number().min(0).optional(),
  notes: longText.optional(),
  // Mistwarden (2027-01-01): the name of the container row this one is kept in (utils/rules/tableRules.ts containerLoads).
  containedIn: shortText.optional(),
  equippable: z.boolean().optional(),
  equipped: z.boolean().optional(),
  requiresAttunement: z.boolean().optional(),
  attuned: z.boolean().optional(),
  /** In gold pieces: an Item Library cost of costCp copper is costCp / 100. */
  value: z.number().min(0).optional(),
  libraryItemId: libraryId.optional(),
  ...libraryLink,
  /** The row's `effects` came with the library item: only those are taken off when the item has none any more. */
  libraryEffects: z.boolean().optional(),
  // Mistwarden (2026-12-14): a magic variant the GM gave from the library
  // (services/itemGive.ts): its bonus on a base item ("+2 Chain Mail", linked
  // to Chain Mail), the base a base-dependent entry stands on (Adamantine
  // Armor on Chain Mail, linked to Adamantine Armor), and its rarity.
  libraryBonus: z.number().int().min(1).max(3).optional(),
  libraryBaseItemId: libraryId.optional(),
  rarity: z.enum(['common', 'uncommon', 'rare', 'very rare', 'legendary', 'artifact']).optional(),
  // Mistwarden (2026-12-11): charges as a feature's uses count them, plus the
  // roll some items regain them by ("1d6+1"); what using one rolls (a
  // potion's "2d4+2"); and whether using it uses it up.
  charges: z.object({ ...featureUsesFields, rechargeRoll: z.string().max(FIFTH_EDITION_DAMAGE_ROLL_TEXT_MAX).optional() })
    .refine(...notOverspent).optional(),
  useRoll: z.string().max(FIFTH_EDITION_DAMAGE_ROLL_TEXT_MAX).optional(),
  // Mistwarden (2026-12-14, C-p10): what each charge past the first adds to
  // `useRoll` (a Wand of Magic Missiles' "1d4+1", one more dart a level), and
  // the damage type it rolls.
  useRollPerCharge: z.string().max(FIFTH_EDITION_DAMAGE_ROLL_TEXT_MAX).optional(),
  useRollType: z.enum(DAMAGE_TYPES).optional(),
  consumable: z.boolean().optional(),
  // Mistwarden (2026-12-11): what `useRoll` rolls is healing.
  heals: z.boolean().optional(),
  // Mistwarden (2026-12-12): what the sheet needs to work out Armor Class and
  // speed from the worn armor: its weight class (a shield counts as its own
  // kind), its base (a shield's is what it adds), a magic bonus on top, and the
  // Strength it asks for. Absent on any item that is not armor.
  armor: z.object({
    kind: z.enum(['light', 'medium', 'heavy', 'shield']),
    base: z.number().int().min(0).max(30),
    bonus: z.number().int().min(-5).max(10).optional(),
    strengthReq: z.number().int().min(1).max(30).optional(),
    stealthDisadvantage: z.literal(true).optional(),
    // Mistwarden (2026-12-14): adamantine armor, from the Item Library's material; a critical hit against the wearer is a normal hit.
    adamantine: z.literal(true).optional(),
  }).optional(),
  // Mistwarden (2026-12-12): a flat Armor Class bonus outside an armor row (a ring, a cloak).
  acBonus: manualBonusSchema.optional(),
  // Mistwarden (2026-12-25): what the item does while in use, checked as a feature entry's effects are; they speak instead of its SRD
  // mapping. The server stores an instance's mapping here (services/itemEffects.ts).
  effects: sheetEffects,
  // Mistwarden (2026-12-12): switches off what the item's effects or its SRD mapping do (rules/effects/srdFeatures.ts), say a Ring of Protection's +1.
  effectsOff: z.literal(true).optional(),
  // Mistwarden (2026-12-14): the Item Library row's own data, copied when it is given or added (services/itemGive.ts,
  // frontend utils/libraryRows.ts), so the rules read the item and not its name: equipment slots, two-handed and
  // versatile, weapon category, magic bonus. Bounded as the library bounds them (validators/items.ts).
  kind: z.enum(ITEM_KINDS).optional(),
  subtype: z.string().max(ITEM_LIMITS.maxShortLength).optional(),
  damage: z.string().max(ITEM_LIMITS.maxShortLength).optional(),
  properties: z.array(z.string().max(ITEM_LIMITS.maxPropertyLength)).max(ITEM_LIMITS.maxProperties).optional(),
  bonus: z.number().int().min(-ITEM_LIMITS.maxBonus).max(ITEM_LIMITS.maxBonus).optional(),
  // Mistwarden (2026-12-14): the hands a weapon is held in, as its Two-handed switch set it; absent, its two-handed property decides.
  hands: z.union([z.literal(1), z.literal(2)]).optional(),
  // Mistwarden (2026-12-15): the hand an equipped item is in, `each` for two of the row, one in each; absent, its place in the list decides (rules/fifthEdition.ts equipPlaces).
  hand: z.enum(['main', 'off', 'each']).optional(),
  // Mistwarden (2026-12-18, C4; utils/rules/itemUse.ts): ammunition fired from this row since its last recovery (half
  // comes back after the battle); the spells an item not in SRD_ITEM_SPELLS casts, with their charges and whose save DC
  // they use; a Spell Scroll's spell and level where its name does not give them. Set by the server's item.* events or
  // by the owner, never by a migration.
  ammoSpent: z.number().int().min(0).max(ITEM_USE_COUNT_MAX).optional(),
  // Shots fired from a weapon since it was last reloaded (the house rule `firearms`).
  shotsFired: z.number().int().min(0).max(ITEM_USE_COUNT_MAX).optional(),
  // Mistwarden (2026-12-25): the weapon a feature names: the warlock's pact weapon, the paladin's Sacred Weapon, the one its wielder chose for a feature; one row each (rules/effects/attacks.ts markedWeapons).
  pactWeapon: z.literal(true).optional(),
  sacredWeapon: z.literal(true).optional(),
  chosenWeapon: z.literal(true).optional(),
  // Mistwarden (2026-12-25): the option of a feature that is in the item (rules/effects/imbue.ts); set by POST /api/characters/:id/choices.
  imbued: z.object({
    feature: shortText.min(1).max(220), option: shortText.min(1).max(CHOICE_TEXT_MAX), name: shortText.min(1).max(CHOICE_TEXT_MAX), order: z.number().int().min(0).max(1_000_000),
    bonus: z.number().int().min(1).max(3).optional(), attunement: z.literal(true).optional(), effects: sheetEffects,
  }).optional(),
  // Mistwarden (2026-12-25): the curse the item has, once it has shown itself.
  curse: rowCurseSchema.optional(),
  // Mistwarden (2027-01-02): what its owner knows of a sentient item's mind.
  mind: itemMindSchema.optional(),
  // Mistwarden (2027-01-02): the properties of an artifact its owner knows.
  artifact: z.array(artifactPropertySchema).max(ARTIFACT_PROPERTIES_MAX).optional(),
  itemSpells: z.object({
    spells: z.array(z.object({
      name: shortText.min(1),
      level: z.number().int().min(0).max(9),
      charges: z.number().int().min(0).max(FEATURE_USES_MAX),
      perCharge: z.literal(true).optional(),
      maxLevel: z.number().int().min(1).max(9).optional(),
    })).max(ITEM_SPELLS_MAX),
    from: z.enum(['item', 'wielder']),
    saveDc: z.number().int().min(1).max(30).optional(),
    attackBonus: z.number().int().min(-10).max(20).optional(),
  }).optional(),
  scroll: z.object({ spell: shortText.min(1), level: z.number().int().min(0).max(9).optional() }).optional(),
  // Mistwarden (2027-01-02): the feature that made the item, its own id, who made it and when (services/madeItems.ts). The server writes it.
  madeBy: z.object({ feature: shortText.min(1), id: z.string().min(1).max(100), maker: z.string().min(1).max(40), at: z.number().int().min(0) }).optional(),
  // Mistwarden (2027-01-01): the DM only spells of the library this item casts, as the server links them where a DM gives it (services/itemLinks.ts linkItemSpells).
  itemSpellIds: z.array(z.string().min(1).max(100)).max(ITEM_SPELLS_MAX + 1).optional(),
});

/**
 * Spell slot
 *
 * Bounded because the sheet draws one mark per slot: an unbounded total let a
 * player freeze the browser of anyone who opened their Spells tab.
 */
const spellSlotSchema = z
  .object({
    total: z.number().int().min(0).max(SPELL_SLOTS_MAX),
    expended: z.number().int().min(0).max(SPELL_SLOTS_MAX),
  })
  .refine((slot) => slot.expended <= slot.total, {
    message: 'Used slots cannot be more than the total',
    path: ['expended'],
  });

/**
 * Spell slots for all levels
 */
const spellSlotsSchema = z.object({
  '1': spellSlotSchema,
  '2': spellSlotSchema,
  '3': spellSlotSchema,
  '4': spellSlotSchema,
  '5': spellSlotSchema,
  '6': spellSlotSchema,
  '7': spellSlotSchema,
  '8': spellSlotSchema,
  '9': spellSlotSchema,
});

/**
 * Pact Magic's slots, apart from the others: one level, 1st to 5th (SRD 5.1
 * and 5.2, Warlock). Mistwarden, 2026-12-12.
 */
const pactSlotsSchema = z
  .object({
    total: z.number().int().min(0).max(SPELL_SLOTS_MAX),
    expended: z.number().int().min(0).max(SPELL_SLOTS_MAX),
    level: z.number().int().min(1).max(5),
  })
  .refine((slot) => slot.expended <= slot.total, {
    message: 'Used slots cannot be more than the total',
    path: ['expended'],
  });

const createdSlotCount = z.number().int().min(0).max(SPELL_SLOTS_MAX).optional();

/**
 * Spell
 */
const spellSchema = z.object({
  level: z.number().int().min(0).max(9),
  name: shortText.min(1),
  prepared: z.boolean(),
  // Mistwarden (2026-12-12): a domain, oath or subclass spell, always prepared and not counted toward the maximum.
  alwaysPrepared: z.boolean().optional(),
  // Mistwarden (2026-12-12): the class the spell is prepared for, for that class's own maximum.
  class: shortText.optional(),
  // Mistwarden (2026-12-25): the ability it is cast with, where its class does not say (utils/rules/spellAbility.ts).
  ability: z.enum(ABILITY_KEYS).optional(),
  ritual: z.boolean(),
  concentration: z.boolean(),
  // A spell of the player's own: what it does (Mistwarden, 2026-12-08).
  description: longText.optional(),
  // A spell of the player's own: what the library would otherwise say (Mistwarden, 2026-12-11).
  castingTime: shortText.optional(),
  range: shortText.optional(),
  duration: shortText.optional(),
  school: shortText.optional(),
  // Its component line ("V, S, M (a pearl worth 100 gp)"), before the library's at a cast (rules/effects/castMaterials.ts; Mistwarden, 2026-12-25).
  components: longText.optional(),
  librarySpellId: libraryId.optional(),
  ...libraryLink,
  // Mistwarden (2026-12-19): the choice pick that wrote the row (a Pact of the Tome cantrip, rules/effects/choices.ts); taking the pick back removes this row alone.
  fromChoice: z.object({ feature: z.string().trim().min(1).max(220), option: z.string().trim().min(1).max(CHOICE_TEXT_MAX) }).optional(),
  // Mistwarden (2026-12-25): the choice pick that made the class's own row always prepared; taking the pick back takes that alone.
  alwaysFrom: z.object({ feature: z.string().trim().min(1).max(220), option: z.string().trim().min(1).max(CHOICE_TEXT_MAX) }).optional(),
  // Mistwarden (2027-01-02): what preparing wrote, on a row it wrote for a spell of the class's list (rules/classSpells.ts prepareSpell); unprepared, a row that still says the same goes again.
  fromPreparing: z.object({ name: shortText.min(1), level: z.number().int().min(1).max(9), ritual: z.boolean(), concentration: z.boolean(), class: shortText, ability: z.enum(ABILITY_KEYS).optional() }).optional(),
});

/**
 * Spellcasting
 * Class and ability recommended but optional for flexibility
 */
const spellcastingSchema = z.object({
  // Empty is allowed, and means "does not cast". These are free-text boxes on
  // the sheet, so clearing one writes an empty string — which `min(1)` rejected,
  // meaning a player who emptied the field could not save their character at all.
  class: shortText.optional(),
  ability: shortText.optional(),
  spellSaveDC: z.number().int().min(1).optional(),
  spellAttackBonus: z.number().int().optional(),
  // Adjustments that are neither the proficiency bonus nor the ability
  // modifier: a Wand of the War Mage, a Robe of the Archmagi. Kept apart from
  // each other because items exist that raise one and not the other: the wand
  // adds to attack rolls alone. The two totals above are derived
  // from these and kept for exports, exactly as initiative and passive
  // Perception already are.
  spellSaveDCOtherBonus: manualBonusSchema.optional(),
  spellAttackOtherBonus: manualBonusSchema.optional(),
  cantrips: sheetList(shortText).optional(),
  slots: spellSlotsSchema.optional(),
  pactSlots: pactSlotsSchema.optional(),
  // Mistwarden (2026-12-12): slots made from sorcery points, by level 1 to 5, counted in `slots`; a long rest takes them away.
  createdSlots: z.object({
    '1': createdSlotCount, '2': createdSlotCount, '3': createdSlotCount, '4': createdSlotCount, '5': createdSlotCount,
  }).optional(),
  // Mistwarden (2026-12-13): what the player changes of the spells a feature gives without a slot (rules/effects/innate.ts), as rows keyed `feature|spell` lower case.
  innate: sheetList(z.object({ key: shortText.min(1).max(160), used: z.number().int().min(0).max(SPELL_SLOTS_MAX).optional(), spell: shortText.optional() }), 40).optional(),
  spells: sheetList(spellSchema).optional(),
});

/**
 * Appearance
 * All fields optional to allow partial character creation
 */
const appearanceSchema = z.object({
  age: z.union([shortText, z.number()]).transform(v => String(v)).optional().nullable(),
  height: shortText.optional(),
  weight: shortText.optional(),
  eyes: shortText.optional(),
  skin: shortText.optional(),
  hair: shortText.optional(),
});

/**
 * Personality
 * All fields optional to allow partial character creation
 */
const personalitySchema = z.object({
  traits: longText.optional(),
  ideals: longText.optional(),
  bonds: longText.optional(),
  flaws: longText.optional(),
});

/** The spell the character concentrates on (Mistwarden, 2026-12-11); null or absent for none. */
const concentrationSchema = z.object({
  spell: shortText.min(1),
  librarySpellId: libraryId.optional(),
  startedAt: z.string().max(40).refine((s) => !Number.isNaN(Date.parse(s)), 'startedAt is a date and time').optional(),
  duration: shortText.optional(),
  // A spell not cast to its end yet: readied, or with a casting time of a minute or more under way (services/heldSpells.ts).
  holding: z.enum(['readied', 'casting']).optional(),
  // Constitution saves owed for damage taken while concentrating (utils/concentrationSaves.ts), oldest first.
  // One without its numbers is a player's copy of a hidden save: a save of the sheet puts them back first, anywhere else it says nothing.
  pendingSaves: z.preprocess((saves) => (Array.isArray(saves) ? saves.filter((s) => !isNumberless(s)) : saves), z.array(z.object({
    dc: z.number().int().min(10),
    damage: z.number().int().min(1),
    hidden: z.literal(true).optional(),
    disadvantage: z.literal(true).optional(),
    total: z.number().int().nullable().optional(),
    own: z.literal(true).optional(),
  })).max(10).optional()),
});

/**
 * Something on the character for a while (Mistwarden, 2026-12-11): a spell,
 * a potion, a feature. `until` is what ends it: a rest, the concentration it
 * hangs on, or only the player.
 */
const activeEffectSchema = z.object({
  id: z.string().min(1).max(SHEET_ID_MAX),
  name: shortText.min(1),
  source: shortText.optional(),
  until: z.enum(['short', 'long', 'dawn', 'manual', 'concentration']).optional(),
  note: longText.optional(),
  acBonus: manualBonusSchema.optional(),
  // Mistwarden (2026-12-12): the base Armor Class it sets without body armor (Mage Armor, 13).
  acBase: z.number().int().min(0).max(30).optional(),
  // Mistwarden (2026-12-12): what it does in the effect model (rules/effects/model.ts), beside acBonus and acBase, which stay readable.
  modifiers: z.array(asOneValue(modifierSchema)).max(MODIFIERS_PER_EFFECT_MAX).optional(),
  // Mistwarden (2026-12-13): a penalty that wears off, 1 per long rest (Raise Dead).
  fades: z.literal(true).optional(),
  // Mistwarden (2026-12-21): a lasting change the DM gave (rules/effects/lasting.ts); only the DM's save adds or removes one (utils/lastingChanges.ts).
  lasting: z.object({ ends: z.enum(LASTING_ENDS), givenAt: shortText.refine((at) => z.iso.datetime().safeParse(at).success, 'Not a date and time'), daily: z.object({ dice: shortText.regex(LASTING_DICE), minutes: z.number().int().min(0).max(1440) }).optional(), spell: z.object({ key: z.enum(LASTING_RESULT_KEYS), dc: z.number().int().min(1).max(40).nullable(), minutes: z.number().int().min(0).max(366 * 1440) }).optional() }).optional(),
  // Mistwarden (2026-12-25): the condition a state switched on by name ticked on the sheet (Empty Body: invisible), taken off as it ends.
  gaveCondition: z.enum(EFFECT_CONDITIONS).optional(),
});

/** What one ability score is made of (utils/rules/scoreParts.ts). The base follows from the total, so it may lie outside what a score may be. */
const scoreAmount = z.number().int().min(-30).max(30);
export const scoreBonusSchema = z.object({
  kind: z.enum(SCORE_BONUS_KINDS),
  source: shortText.min(1),
  what: shortText.optional(),
  amount: scoreAmount,
  level: z.number().int().min(1).max(20).optional(),
  standard: scoreAmount.optional(),
  removed: z.literal(true).optional(),
});
const scorePartsEntrySchema = z.object({
  base: z.number().int().min(-2000).max(2000),
  bonuses: z.array(scoreBonusSchema).max(SCORE_BONUSES_MAX),
});

/** One class and its level (Mistwarden, 2026-12-06). */
const classLevelSchema = z.object({
  name: shortText.min(1),
  level: z.number().int().min(1).max(20),
  subclass: shortText.optional(),
  // How a class of the library casts where its name does not say it (rules/fifthEdition.ts ClassCasting), written by the level-up and the builder.
  casting: z
    .object({
      casterKind: z.enum(CASTER_KINDS),
      spellcastingAbility: z.enum(FIFTH_EDITION_ABILITY_NAMES).optional(),
      preparedSpells: z.object({ ability: z.enum(FIFTH_EDITION_ABILITY_NAMES), level: z.enum(['full', 'half']) }).optional(),
    })
    .optional(),
});

/** One field a level-up changed: the value it replaced, or the entries it appended to a list. */
const levelUpChangeSchema = z.object({
  path: z.string().max(200),
  before: z.unknown().optional(),
  after: z.unknown().optional(),
  added: z.array(z.unknown()).max(SHEET_LIST_MAX).optional(),
  // Entries taken out of a list (a class feature an optional one replaced), whole, with the place each had.
  removed: z.array(z.object({ index: z.number().int().min(0).max(SHEET_LIST_MAX), item: z.unknown() })).max(SHEET_LIST_MAX).optional(),
});

const levelUpEntrySchema = z.object({
  at: z.string().max(40),
  className: shortText.min(1),
  classLevel: z.number().int().min(1).max(20),
  level: z.number().int().min(1).max(20),
  hpRoll: z.number().int().min(1).max(20).optional(),
  hpGain: z.number().int(),
  choices: z.record(z.string().max(40), z.unknown()).optional(),
  changes: z.array(levelUpChangeSchema).max(SHEET_LIST_MAX),
});

/**
 * Complete 5E character data schema
 * Most fields are optional to support partial saves and incremental character building.
 *
 * REQUIRED fields (core identity & mechanics):
 * - characterName, class, level, race, stats, proficiencyBonus
 *
 * OPTIONAL fields (everything else):
 * - All other fields can be omitted and added progressively
 */
/** Inspiration as a count: legacy `true` is 1, `false` or missing 0, numbers clamped to 0-99. */
export function inspirationCount(value: unknown): number {
  if (value === true) return 1;
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.min(99, Math.max(0, Math.trunc(value)));
}

export const fifthEditionCharacterDataSchema = z.object({
  themeColor: themeColorSchema,
  // Required: Core identity
  characterName: sheetCharacterNameSchema,
  class: shortText.min(1),
  level: z.number().int().min(1).max(20),
  race: shortText.min(1),
  proficiencyBonus: z.number().int().min(2).max(6),
  stats: statsSchema,

  // Optional: Additional details
  // Mistwarden (2027-01-01): what each score in `stats` is made of, by ability. The total in `stats` counts; a player's save in a campaign changes the base alone (utils/scoreParts.ts).
  scoreParts: z.object({
    strength: scorePartsEntrySchema.optional(), dexterity: scorePartsEntrySchema.optional(), constitution: scorePartsEntrySchema.optional(),
    intelligence: scorePartsEntrySchema.optional(), wisdom: scorePartsEntrySchema.optional(), charisma: scorePartsEntrySchema.optional(),
  }).optional(),
  playerName: shortText.min(1).optional(),
  // Empty is allowed: these are text boxes on the sheet, and clearing one
  // writes an empty string, which `min(1)` refused along with the whole save.
  background: shortText.optional(),
  alignment: shortText.optional(),
  experiencePoints: z.number().int().min(0).optional(),
  // A count since 2026-12-07; `true`/`false` from older sheets still read (as 1/0).
  inspiration: z.union([z.boolean(), z.number().int().min(0).max(99)]).optional(),
  // Fortune dice left, and the level they were counted at (a house rule; frontend utils/fortuneDice.ts).
  fortuneDice: z.object({ level: z.number().int().min(0).max(100), left: z.number().int().min(0).max(99) }).optional(),
  savingThrows: savingThrowsSchema.optional(),
  skills: skillsSchema.optional(),
  customSkills: z.array(customSkillSchema).max(FIFTH_EDITION_CUSTOM_SKILLS_MAX).optional(),
  passivePerception: z.number().int().min(1).optional(),
  // Additions to passive Perception that are not the Perception skill itself:
  // a feat's flat +5, and items that raise passive scores. Mirrors
  // `initiativeBonus` below — the total above is derived from this plus the
  // skill, and kept for exports.
  passivePerceptionBonus: manualBonusSchema.optional(),
  armorClass: z.number().int().min(1).optional(),
  // Mistwarden (2026-12-12): whether Armor Class follows from the worn armor
  // ('computed', with `armorClass` kept in step for exports) or was typed
  // ('manual'). Absent on a sheet saved before: the stored number is then typed,
  // and only `computed` follows the sheet (utils/rules/fifthEdition.ts).
  acMode: z.enum(['computed', 'manual']).optional(),
  initiative: z.number().int().optional(),
  // Bonuses to initiative that are not Dexterity: a feat's flat +5,
  // Jack of All Trades / Remarkable Athlete, subclasses that add another
  // ability. Too varied to derive, so the sheet keeps one manual number and
  // adds it to the Dexterity modifier. `initiative` above is the resulting
  // total, kept for exports and anything else reading the blob.
  initiativeBonus: manualBonusSchema.optional(),
  // Initiative rolled with advantage: two d20s, keeping the higher. Left out
  // of a sheet saved before it existed, which rolls one d20 as it always did.
  // A level of exhaustion or the poisoned condition cancels it (see
  // utils/rules/initiative.ts).
  initiativeAdvantage: z.boolean().optional(),
  speed: z.number().int().min(0).optional(),
  // Mistwarden (2026-12-12): the species' speed, which armor can lower, and
  // whether `speed` follows from it ('computed') or was typed ('manual'); as acMode.
  baseSpeed: z.number().int().min(0).max(200).optional(),
  speedMode: z.enum(['computed', 'manual']).optional(),
  // Mistwarden (2026-12-12): whether the most spells that can be prepared follows the classes (computed, also where absent) or was typed; as acMode. No refine: over the maximum is allowed.
  preparedMaxMode: z.enum(['computed', 'manual']).optional(),
  preparedMax: z.number().int().min(0).max(99).optional(),
  // Mistwarden (2026-12-12): whether a level-up sets the slot totals (computed, also where absent) or leaves the typed ones.
  slotsMode: z.enum(['computed', 'manual']).optional(),
  // Darkvision in feet; 0 or absent is none. A token bound to the character
  // takes it as its sight when the GM saves a changed value (routes/characters.ts).
  darkvisionFeet: z.number().int().min(0).max(FIFTH_EDITION_DARKVISION_FEET_MAX).optional(),
  // The sheet's portrait: a picture uploaded to this server, never an outside
  // address. The routes check, as for tokenImageUrl, that the saver may read
  // it and that it is a token picture (routes/characters.ts).
  portraitUrl: z.string().max(500).refine(isExactAssetAddress, 'A portrait must be a picture uploaded here').optional(),
  hp: hitPointsSchema.optional(),
  conditions: sheetList(shortText).optional(),
  // Exhaustion is six cumulative levels, not a condition you either have or do
  // not (SRD 5.1, "Exhaustion") — level 1 is disadvantage on ability checks,
  // level 6 is death. It used to be a checkbox in the list above, which could
  // not tell those apart. 0 means none.
  exhaustionLevel: z.number().int().min(0).max(6).optional(),
  // Mistwarden (2026-12-25): a day of travel (services/travelDay.ts). Days without food, in halves; how many of the present
  // exhaustion levels come from hunger or thirst, which no rest takes off; the id of the last day applied. Absent is 0 or none.
  daysWithoutFood: z.number().min(0).max(1000).multipleOf(0.5).optional(),
  needsExhaustion: z.number().int().min(0).max(6).optional(),
  // Mistwarden (2027-01-02): how many of them a chase brought (services/chase.ts), which a rest ends.
  chaseExhaustion: z.number().int().min(0).max(6).optional(),
  lastTravelDay: z.string().max(64).optional(),
  // When the last long rest ended, in the campaign's passed time (utils/rules/dayRules.ts LastLongRest).
  longRest: z.object({ minutes: z.number().int().min(0).max(1440), passed: z.literal(true).optional() }).strict().optional(),
  // The days between adventures (services/downtime.ts): the ids of the last few applied, those of them the time passed with and those it did not, and what is learned or made so far.
  downtime: z.object({
    applied: z.array(z.string().max(64)).max(10).optional(),
    passed: z.array(z.string().max(64)).max(10).optional(),
    stood: z.array(z.string().max(64)).max(10).optional(),
    projects: z.array(z.object({ kind: z.enum(['training', 'crafting', 'magicItem', 'level']), name: z.string().min(1).max(100), days: z.number().int().min(0).max(100000), of: z.number().int().min(1).max(100000) }).strict()).max(20).optional(),
  }).strict().optional(),
  hitDice: sheetList(hitDiceSchema).optional(),
  // Mistwarden (2026-12-13): a Hit Die spent since the last rest already had the party's Song of Rest die; the next rest clears it.
  songOfRestHeard: z.literal(true).optional(),
  // A healer's kit was used for the Hit Dice since the last rest, and the ones spent with an action in a fight (rules/hitDiceRules.ts).
  hitDiceTreated: z.literal(true).optional(),
  hitDiceAction: z.object({ dice: z.number().int().min(1).max(100), turn: z.string().max(100) }).optional(),
  // Mistwarden (2026-12-18): Overchannel's uses since the last long rest (rules/effects/castingOptions.ts); the second and later hurt the caster.
  overchannelUsed: z.number().int().min(0).max(20).optional(),
  // Mistwarden (2026-12-25): the saves a feature made against 0 hit points since the last rest, by its name (rules/effects/relentless.ts): each raises the next one's DC.
  zeroHpSaves: z.record(z.string().max(200), z.number().int().min(0).max(100)).optional(),
  // Mistwarden (2027-01-02): the names typed onto the sheet that open no DM only entry (services/heldEntries.ts withTypedNames). The server's: what a client sends is ignored.
  typedNames: z.array(z.string().max(1200)).max(5000).optional(),
  // Mistwarden (2026-12-22): what damage rolls used of feature riders (once per turn, spell slots), each use counted once by its id.
  riderUses: z.array(z.object({ id: z.string().max(64), name: z.string().max(200), turn: z.string().max(64).optional() })).max(20).optional(),
  deathSaves: deathSavesSchema.optional(),
  attacks: sheetList(attackSchema).optional(),
  currency: currencySchema.optional(),
  inventory: sheetList(inventoryItemSchema).optional(),
  // The four proficiency boxes as the player typed them: armour, weapons,
  // tools and languages, each free text.
  //
  // Declared because the editor writes it: the routes store Zod's parsed
  // sheet, so an undeclared field is dropped on save. It was stored before this
  // only because the routes then kept the body as sent, which is also how the
  // built-in templates came to seed fields nothing read.
  //
  // `proficienciesAndLanguages` below is the same four boxes flattened into one
  // list, kept for exports and for sheets written before this existed. It
  // cannot replace this: flattening loses which box an entry came from, and
  // guessing it back filed anything unrecognised — Thieves' Cant, Druidic —
  // under weapons.
  // The array arm is legacy tolerance, not a supported shape. The editor used
  // to guard against `proficiencies` arriving as an array, so sheets in the
  // wild may carry one; rejecting those would make an upgraded instance unable
  // to save an affected character at all. Readers ignore the array and fall
  // back to `proficienciesAndLanguages`.
  proficiencies: z
    .union([
      z.object({
        armor: proficiencyBoxSchema.optional(),
        weapons: proficiencyBoxSchema.optional(),
        tools: proficiencyBoxSchema.optional(),
        languages: proficiencyBoxSchema.optional(),
      }),
      sheetList(longText),
    ])
    .optional(),
  proficienciesAndLanguages: sheetList(proficiencyBoxSchema).optional(),
  // Features carry a name and an optional description. The built-in templates
  // always had descriptions — Second Wind's full rules text, and so on — but
  // wrote them to an undeclared `features` field that nothing read, so no
  // player has ever seen one.
  //
  // Plain strings are still accepted, and always will be: every sheet written
  // before this change holds them, exported JSON in someone's backups holds
  // them, and a string is exactly what a feature with no description is. They
  // are read as a name with an empty description — never split up to invent one.
  // See utils/featureEntries.
  featuresAndTraits: sheetList(fifthEditionFeatureEntrySchema).optional(),
  spellcasting: spellcastingSchema.optional(),
  appearance: appearanceSchema.optional(),
  personality: personalitySchema.optional(),
  backstory: longText.optional(),
  alliesAndOrganizations: alliesAndOrganizationsSchema.optional(),
  treasure: longText.optional(),
  additionalFeaturesAndTraits: longText.optional(),
  // Mistwarden (2026-12-06): levels per class, for multiclassing. `class`
  // stays the text the sheet shows and `level` the total.
  classes: sheetList(classLevelSchema, 20).optional(),
  // What each level-up through the assistant changed, so the last can be
  // undone where its fields still hold what it wrote (frontend utils/levelUp.ts).
  levelUps: sheetList(levelUpEntrySchema, 20).optional(),
  // Mistwarden (2027-01-02): what was picked of what species, class, background and features offered, by the offer's id, so
  // that another one takes away what the old one gave (frontend utils/originPicks.ts). It decides nothing on the server.
  originPicks: sheetList(z.object({ id: shortText.min(1), names: sheetList(shortText, 100) }), 200).optional(),
  concentration: concentrationSchema.nullable().optional(),
  activeEffects: sheetList(activeEffectSchema, FIFTH_EDITION_ACTIVE_EFFECTS_MAX).optional(),
  // The unused d20 results a foretelling feature rolled after the last long rest; read by the owner and the GM
  // alone (utils/foretold.ts). Each is spent by a roll that replaces its d20.
  foretoldRolls: z.array(z.number().int().min(1).max(20)).max(FORETOLD_MAX).optional(),
  // Dice a feature rolled ahead of time and has not used (utils/aheadDice.ts), with what each shows; likewise the owner's and the GM's alone.
  aheadDice: z.array(z.object({ id: z.string().min(1).max(100), sides: z.number().refine((n) => (DICE_SIDES as readonly number[]).includes(n)), value: z.number().int().min(1).max(20), feature: shortText.min(1) })).max(AHEAD_DICE_MAX).optional(),
  // Dice other characters' features granted this one (Bardic Inspiration), each spent by a roll (utils/grantedDice.ts).
  grantedDice: z
    .array(
      z.object({
        die: z.number().refine((n) => GRANT_DIE_SIDES.includes(n), { message: `die must be one of ${GRANT_DIE_SIDES.join(', ')}` }),
        from: z.string().trim().min(1).max(GRANTED_DIE_TEXT_MAX),
        featureName: z.string().trim().min(1).max(GRANTED_DIE_TEXT_MAX),
        // The rolls it may be added to (a cantrip's die: Guidance, checks); absent: any.
        on: z.array(z.enum(REROLL_ROLL_KINDS as [RerollRollKind, ...RerollRollKind[]])).min(1).max(REROLL_ROLL_KINDS.length).optional(),
        // A number that goes with it (rules/effects/model.ts `grantMore`).
        plus: z.number().int().min(1).max(GRANTED_PLUS_MAX).optional(),
        // Its holder may add it to their Armor Class as a reaction instead.
        ac: z.literal(true).optional(),
      })
    )
    .max(GRANTED_DICE_MAX)
    .optional(),
  // Mistwarden (2026-12-18): the options picked for a feature's choice (rules/effects/choices.ts), by the choice's mapping
  // key; each also written as a feature entry. Picks, their counts and prerequisites are checked where they are made
  // (POST /api/characters/:id/choices), not here.
  choices: z
    .array(
      z.object({
        feature: z.string().trim().min(1).max(220),
        option: z.string().trim().min(1).max(CHOICE_TEXT_MAX),
        level: z.number().int().min(1).max(20).optional(),
        detail: z.string().trim().min(1).max(CHOICE_TEXT_MAX).optional(),
        replaced: z.string().trim().min(1).max(CHOICE_TEXT_MAX).optional(),
        spells: z.array(z.string().trim().min(1).max(CHOICE_TEXT_MAX)).max(CHOICE_SPELLS_MAX).optional(),
      })
    )
    .max(CHOICE_PICKS_MAX)
    .optional(),
});

/**
 * Type inference from schema
 */
export type FifthEditionCharacterData = z.infer<typeof fifthEditionCharacterDataSchema>;
