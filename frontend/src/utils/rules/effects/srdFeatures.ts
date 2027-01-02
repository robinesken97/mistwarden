// Added for Mistwarden on 2026-12-12. Duplicated directory: see model.ts.
/**
 * The one SRD mapping table: what an SRD feature, trait or item does, as
 * data. It replaces two name-keyed tables, the uses a known feature starts
 * with (featureUses.ts) and the building blocks offered for a feature
 * (`srdFeatureBlocks`), which now read from here.
 *
 * Key: `${kind}:${owner}:${name}`, lower case. The owner is the class,
 * subclass, species or background it comes from; `*` where the name is the
 * same feature under several owners ("Channel Divinity"). The name alone is
 * ambiguous in general ("Divine Strike" under eight domains), so lookups by
 * name only answer for a name that one key holds.
 *
 * SRD 5.1 names only: this is a public repository. A book's mappings belong
 * to an instance's database, never here.
 *
 * When a mapping applies to a sheet (evaluate.ts):
 * - a class feature with a named class: while the sheet has that class, from
 *   `level` where given (the class line or class levels, as the Armor Class
 *   and speed always read them), whether or not the feature is listed;
 * - a subclass feature of SRD_UNLISTED_FEATURES: also while the sheet has that class at that level with this subclass, listed or not;
 * - anything else: while the sheet lists a feature (or, for an item, holds an
 *   equipped row, attuned where it asks) of that name.
 */

import type { AbilityKey, FeatureBlocks, FeatureRecharge, StatMode } from '../fifthEdition';
import { NET } from '../gearRules';
import type { ListSpell } from '../../featureEntries';
import type { FeatureChoice } from './choices';
import type { ImbueSpec } from './imbue';
import type { Effect, Formula } from './model';
import { SRD_CHOICE_FEATURES } from './srdFeatures.choices';
import { SRD_POISONS } from './poisons';
import { SRD_CLASS_FEATURES } from './srdFeatures.class';
import { SRD_GRANT_FEATURES } from './srdFeatures.grants';
import { SRD_SPECIES_FEATURES } from './srdFeatures.species';
import { SRD_SUBCLASS_FEATURES } from './srdFeatures.subclass';

/**
 * `spell`: what a spell puts on its targets, an instance's own (srdSpells.ts spellEffectFor), keyed `spell:*:<name>`; the SRD's
 * spells are srdSpells.ts's table, never here. A feature's origin is never a spell.
 */
export const FEATURE_KINDS = ['class', 'subclass', 'species', 'background', 'feat', 'item', 'spell'] as const;
export type FeatureKind = (typeof FEATURE_KINDS)[number];

/** Where a sheet's feature came from: "Cleric" level 2, "Life Domain", "Hill Dwarf"; `source`: the book whose row it was ("custom:<tag>", "srd"), absent where the sheet does not know it (made before it was stored, or typed). */
export interface FeatureOrigin { kind: FeatureKind; owner: string; level?: number; source?: string }

/** A line for the sheet, `{n}` in it for `amount`. */
export interface FeatureNote { text: string; amount?: Formula }

/** The blocks of a feature entry that a mapping can fill, each computed (from the mapping) or manual (edited by hand). */
export const FEATURE_BLOCK_KEYS = ['uses', 'pool', 'grant', 'reroll', 'rider', 'die', 'cost', 'effects', 'listSpells', 'note'] as const;
export type FeatureBlockKey = (typeof FEATURE_BLOCK_KEYS)[number];
/** 'later' is for `uses` alone (readBlocksMode drops it elsewhere): the instance's mapping counts them from a level not reached yet. */
export type BlocksMode = Partial<Record<FeatureBlockKey, StatMode | 'later'>>;

/**
 * The uses a feature starts with. `column` reads the count from the class
 * table the level-up reads instead (Rage: "Rages"), and only for that class;
 * `distinct` keeps one tracker per full name ("Mystic Arcanum (7th level)");
 * `unlimitedFrom`: from that level in the class `max` counts by, nothing is counted (Rage: 20).
 */
export interface MappingUses { max: Formula; recharge: FeatureRecharge; refill?: 'empty' | 'afterRests'; column?: string; distinct?: true; unlimitedFrom?: number }

/**
 * Spells a feature lets a character learn when it is gained (the level-up's
 * spell step reads it): `pick` is the player's choice, `count` spells of at
 * most spell `level` (0 for cantrips) from the spell list of class `list`
 * where it names one; `lists`: the player first chooses one of these classes,
 * then from its list. `castable`: of a level the class can cast at its level, `level` at most (Magical Secrets; frontend
 * utils/levelUp.ts learnOffers works it out). `withinKnown`: the class table's Spells Known counts them already; without
 * it they come on top. `ritual`, for an option of a choice: only spells with the ritual tag. `cantrips` are given outright, by name. `ability`: what
 * the spells are cast with, whatever the character's class (a species' cantrip).
 */
export interface LearnSpells {
  pick?: { count: number; level: number; castable?: true; withinKnown?: true; ritual?: true; list?: string; lists?: string[]; alwaysPrepared?: true };
  cantrips?: string[];
  ability?: AbilityKey;
}

export const GRANT_WHATS = ['skill', 'save', 'tool', 'weapon', 'armor', 'language'] as const;
export type GrantWhat = (typeof GRANT_WHATS)[number];

/**
 * A proficiency a feature gives when it is gained: `give` outright, by name
 * (a skill's label, a save's ability, an armor, weapon, tool or language);
 * `pick` is the player's choice, `count` of `from` (any where absent; `fromClassList`: the skills of the class's own list, for a multiclass level). The
 * level-up and the builder write it once into the sheet's flags and boxes
 * (frontend utils/profGrants.ts), as `learn` is written into the spells;
 * nothing is evaluated later. `level: 'expertise'` (skills) doubles a
 * proficiency the character holds: its pick is from those.
 */
export interface ProfGrant {
  what: GrantWhat;
  give?: string[];
  pick?: { count: number; from?: string[]; fromClassList?: true };
  level?: 'expertise';
}

export interface FeatureMapping extends FeatureBlocks {
  uses?: MappingUses;
  effects?: Effect[];
  learn?: LearnSpells;
  /** Proficiencies and expertise the feature gives as it is gained. */
  grants?: ProfGrant[];
  /** For a class feature: the class level it comes at. Absent: whenever the sheet has the class. */
  level?: number;
  /**
   * Spells the feature keeps always prepared (domain and oath spells), by the
   * level of the feature's class at which each group comes. The level-up adds
   * a group's spells as rows marked `alwaysPrepared`, which the prepared
   * maximum does not count (rules/fifthEdition.ts countsAsPrepared).
   */
  alwaysSpells?: AlwaysSpells[];
  /**
   * Spells the feature adds to the spell list of its class, by name (the Fiend's expanded spells): a class's or a subclass's
   * to that class, any other's to every class the character casts with (rules/spellAbility.ts joinedSpells). They are offered
   * beside the list's own and count as those do, where `alwaysSpells` are given on top. A group `{ level, spells }` joins from that
   * level of the class on (the total level for a feature of no class).
   */
  listSpells?: ListSpell[];
  /** A choice of N options from a list (choices.ts): Fighting Style, Eldritch Invocations, Draconic Ancestry. */
  choice?: FeatureChoice;
  /** Further picks of another feature's choice, by its key ("class:sorcerer:metamagic"), while the character has this feature. */
  morePicks?: { choice: string; count: Formula };
  /** For an option of a choice with `imbue`: what an item gains that the option is put into (imbue.ts). */
  imbue?: ImbueSpec;
  /** A line for the sheet about what no roll reads, its number worked out (evaluate.ts featureNotes): Slow Fall. `{n}` stands for `amount`. */
  note?: FeatureNote;
  /** The feature turns its holder into a creature from the library (Wild Shape): its limits, read by class level (rules/transform.ts). */
  transform?: TransformLimits;
  /** Creature types the holder's turnings reach besides their own (services/turnUndead.ts). Destroy Undead stays with the undead. */
  turnsAlso?: string[];
  /** The push of this feature's hit trigger pulls its target toward the holder instead (utils/hitFollowUps.ts). */
  pulls?: true;
  /**
   * This feature's healing also reaches a dead character, who lives again with the hit points it gives (services/featureHeal.ts).
   * `penalty`: off its attack rolls, saving throws and ability checks, 1 less after each long rest (revival.ts).
   */
  revives?: { penalty?: number };
  /**
   * A failed save for concentration is kept (services/concentration.ts), for one of the feature's own uses where the mapping
   * counts them. `spells`: only for these, by name; any spell where absent.
   */
  keepsConcentration?: { spells?: string[] };
  /** This feature's healing is used only while its holder is transformed (services/featureHeal.ts). */
  healsTransformedOnly?: true;
}

export const TRANSFORM_SPEEDS = ['fly', 'swim', 'climb', 'burrow'] as const;
export type TransformSpeed = (typeof TRANSFORM_SPEEDS)[number];

/**
 * What a transforming feature allows, by the level of `class` the sheet has:
 * `maxCr` the highest challenge rating, the last step reached; `types` the
 * creature types (any where absent); `noSpeed` a speed the form may not have
 * below a class level; `hoursDivisor` the hours it lasts, the class level
 * divided by it and rounded down. Parameters, so a mapped feature of an
 * instance can widen them (a higher challenge rating): rules/transform.ts
 * widestLimits takes the widest of every one that applies.
 */
export interface TransformLimits {
  class: string;
  maxCr?: Array<{ level: number; cr: number }>;
  types?: string[];
  noSpeed?: Array<{ speed: TransformSpeed; below: number }>;
  hoursDivisor?: number;
  /** What of the turn taking the shape is, which the server then takes. Of several blocks a bonus action goes before an action; nothing is taken where none says it. */
  action?: 'action' | 'bonus';
  /**
   * The uses a form takes that only this block allows (1 where absent). Such a block's creatures are judged by its own limits,
   * not added to the others' (services/transform.ts).
   */
  uses?: number;
}

/**
 * One group of always-prepared spells: the class level it comes at, and the spells by name. `option`: only while the feature's
 * own `choice` has that option picked (Circle Spells: a land). `spellLevel`: theirs, where no library says it.
 */
export interface AlwaysSpells { level: number; spells: string[]; option?: string; spellLevel?: number }

const IOUN_SCORES = { agility: 'dex', fortitude: 'con', insight: 'wis', intellect: 'int', leadership: 'cha', strength: 'str' } as const;
const titled = (s: string) => s[0].toUpperCase() + s.slice(1);

/** An SRD item that makes a score a number while it is worn: "It has no effect on you if" the score is that high already. */
const scoreItem = (name: string, key: AbilityKey, value: number): [string, FeatureMapping] =>
  [`item:*:${name.toLowerCase()}`, { effects: [{ name, source: { kind: 'item', name }, modifiers: [{ kind: 'set', target: `score.${key}`, value, ifHigher: true }] }] }];
const GIANT_STRENGTH = { hill: 21, stone: 23, frost: 23, fire: 25, cloud: 27, storm: 29 } as const;

const SRD_OTHER_FEATURES: Record<string, FeatureMapping> = {
  // Applies while equipped, and attuned where the row asks, as an item's own acBonus does.
  'item:*:ring of protection': {
    effects: [{ name: 'Ring of Protection', source: { kind: 'item', name: 'Ring of Protection' }, modifiers: [{ kind: 'bonus', target: 'ac', amount: 1 }, { kind: 'bonus', target: 'save.all', amount: 1 }] }],
  },
  // SRD 5.1, Magic Items. Each requires attunement: the row's own requiresAttunement decides, as for any item.
  'item:*:cloak of protection': {
    effects: [{ name: 'Cloak of Protection', source: { kind: 'item', name: 'Cloak of Protection' }, modifiers: [{ kind: 'bonus', target: 'ac', amount: 1 }, { kind: 'bonus', target: 'save.all', amount: 1 }] }],
  },
  'item:*:bracers of defense': {
    effects: [{ name: 'Bracers of Defense', source: { kind: 'item', name: 'Bracers of Defense' }, modifiers: [{ kind: 'bonus', target: 'ac', amount: 2, when: ['noBodyArmor', 'noShield'] }] }],
  },
  // Ability checks (plain, skills, initiative) and saves.
  'item:*:stone of good luck': {
    effects: [{ name: 'Stone of Good Luck', source: { kind: 'item', name: 'Stone of Good Luck' }, modifiers: [{ kind: 'bonus', target: 'check.all', amount: 1 }, { kind: 'bonus', target: 'save.all', amount: 1 }] }],
  },
  // SRD 5.1 Ioun Stones with a static number. Absorption, Awareness, Greater Absorption, Regeneration, Reserve and Sustenance have none.
  ...Object.fromEntries(Object.entries(IOUN_SCORES).map(([variant, key]) => [`item:*:ioun stone of ${variant}`, { effects: [{ name: `Ioun Stone of ${titled(variant)}`, source: { kind: 'item', name: 'Ioun Stone' }, modifiers: [{ kind: 'bonus', target: `score.${key}`, amount: 2, max: 20 }] }] }])),
  'item:*:ioun stone of protection': { effects: [{ name: 'Ioun Stone of Protection', source: { kind: 'item', name: 'Ioun Stone' }, modifiers: [{ kind: 'bonus', target: 'ac', amount: 1 }] }] },
  'item:*:ioun stone of mastery': { effects: [{ name: 'Ioun Stone of Mastery', source: { kind: 'item', name: 'Ioun Stone' }, modifiers: [{ kind: 'bonus', target: 'proficiencyBonus', amount: 1 }] }] },
  // SRD 5.1, Magic Items: a score set while worn. The belt by its giant, as the row names it (itemMappingKey).
  ...Object.fromEntries([
    scoreItem('Gauntlets of Ogre Power', 'str', 19), scoreItem('Headband of Intellect', 'int', 19), scoreItem('Amulet of Health', 'con', 19),
    ...Object.entries(GIANT_STRENGTH).map(([giant, value]) => scoreItem(`Belt of ${titled(giant)} Giant Strength`, 'str', value)),
  ]),
  // Its Constitution alone: the dwarves it impresses, the beard and what it gives to those who are no dwarf are its text, for the table.
  'item:*:belt of dwarvenkind': {
    effects: [{ name: 'Belt of Dwarvenkind', source: { kind: 'item', name: 'Belt of Dwarvenkind' }, modifiers: [{ kind: 'bonus', target: 'score.con', amount: 2, max: 20 }] }],
  },
  // SRD 5.1, Special Weapons. A hit with it alone (evaluate.ts collectTriggers); cutting it free is the DM ending the effect.
  'item:*:net': {
    effects: [{
      name: 'Net', source: { kind: 'item', name: 'Net' }, modifiers: [],
      trigger: {
        on: 'hit', action: { modifiers: [{ kind: 'condition', condition: NET.condition }] }, maxSize: NET.sizes[NET.sizes.length - 1], needsForm: true, escape: NET.free,
        hooks: [{ at: 'turnStart', of: 'target', action: { prompt: `Held by a net: an action and a DC ${NET.free.dc} Strength check frees it, its own or that of a creature within reach. So does ${NET.cut.damage} ${NET.cut.type} damage to the net (AC ${NET.cut.ac}), which destroys the net` } }],
      },
    }],
  },
  // Injury poisons: nothing by themselves, what they do once on a weapon.
  ...SRD_POISONS,
  // Grappler: advantage on attacks against a creature it grapples. Its pin is the table's to settle: no block restrains both.
  'feat:grappler:grappler': {
    effects: [{ name: 'Grappler', source: { kind: 'feature', name: 'Grappler' }, modifiers: [{ kind: 'roll', on: { kind: 'attack' }, mode: 'adv', when: ['vsGrappled'] }] }],
  },
  'species:half-orc:relentless endurance': { uses: { max: 1, recharge: 'long' } },
  'species:halfling:lucky': { reroll: { type: 'reroll', on: ['attack', 'check', 'save'], atMost: 1 } },
  // Bonus Cantrip: one druid cantrip more.
  'subclass:circle of the land:bonus cantrip': { learn: { pick: { count: 1, level: 0, list: 'druid' } } },
  // Natural Recovery: the same limits as Arcane Recovery, by half the druid level.
  'subclass:circle of the land:natural recovery': {
    effects: [{ name: 'Natural Recovery', source: { kind: 'feature', name: 'Natural Recovery' }, modifiers: [{ kind: 'rest', hook: { do: 'slots', budget: { class: 'druid', divideUp: 2 }, maxLevel: 5 } }] }],
  },
};

export const SRD_FEATURES: Readonly<Record<string, FeatureMapping>> = { ...SRD_CLASS_FEATURES, ...SRD_SPECIES_FEATURES, ...SRD_SUBCLASS_FEATURES, ...SRD_GRANT_FEATURES, ...SRD_CHOICE_FEATURES, ...SRD_OTHER_FEATURES };

/** The item key of an item row's name: "Ioun Stone (Agility)" and "Ioun Stone of Agility" are one stone, "Belt of Giant Strength (Hill)" and "Belt of Hill Giant Strength" one belt, otherwise the base name. */
export function itemMappingKey(rowName: string): string {
  const variant = /^ioun stone\s*(?:\(\s*([a-z ]+?)\s*\)|of\s+([a-z ]+?))\s*$/i.exec(rowName.trim());
  const belt = /^belt of (?:([a-z]+) giant strength|giant strength\s*\(\s*([a-z]+)(?: giants?)?\s*\))\s*$/i.exec(rowName.trim());
  if (belt) return `item:*:belt of ${(belt[1] ?? belt[2]).toLowerCase()} giant strength`;
  return `item:*:${variant ? `ioun stone of ${(variant[1] ?? variant[2]).toLowerCase()}` : baseFeatureName(rowName)}`;
}

/** A key's parts: `class:monk:ki` → kind class, owner monk, name ki. */
export function mappingKeyParts(key: string): { kind: FeatureKind; owner: string; name: string } {
  const [kind, owner, ...name] = key.split(':');
  return { kind: kind as FeatureKind, owner, name: name.join(':') };
}

/** "Channel Divinity (2/rest)" → "channel divinity". */
export const baseFeatureName = (name: string): string => name.replace(/\s*\([^)]*\)\s*$/, '').trim().replace(/\.+$/, '').trim().toLowerCase().replace(/[\u2018\u2019]/g, "'");

/** The prefixes a choice writes before its option ("Hunter's Prey: "), lower case, each with its choice's origin: read off the table, so a new choice needs no second list. */
const OPTION_PREFIXES = new Map(Object.entries(SRD_FEATURES).flatMap(([key, { choice }]) => (choice?.prefix ? [[baseFeatureName(choice.prefix), mappingKeyParts(key)] as const] : [])));

/** An entry's prefix where a choice writes it, its choice's kind and owner, and the option's base name: "Defensive Tactics: Steel Will" → hunter, "steel will". */
export function optionNameParts(name: string): { base: string; choice?: { kind: FeatureKind; owner: string } } {
  const base = baseFeatureName(name);
  const at = base.indexOf(':') + 1;
  const choice = at > 0 ? OPTION_PREFIXES.get(base.slice(0, at)) : undefined;
  return choice ? { base: base.slice(at).trim(), choice } : { base };
}

/** The table's keys by the name in them, split once: every read of a sheet's modifiers asks for each of its features. */
const KEYS_BY_NAME = new Map<string, Array<{ key: string; kind: FeatureKind }>>();
for (const key of Object.keys(SRD_FEATURES)) {
  const { kind, name } = mappingKeyParts(key);
  KEYS_BY_NAME.set(name, [...(KEYS_BY_NAME.get(name) ?? []), { key, kind }]);
}

/** The SRD mapping for a name, as a base name ("Sneak Attack (2d6)" → "sneak attack", "Fighting Style: Archery" → "archery"), where exactly one key holds that name. */
export function srdMappingByName(name: string, kinds: readonly FeatureKind[] = FEATURE_KINDS): { key: string; mapping: FeatureMapping } | undefined {
  const { base } = optionNameParts(name);
  const hits = (KEYS_BY_NAME.get(base) ?? []).filter(({ kind }) => kinds.includes(kind)).map(({ key }) => key);
  return hits.length === 1 ? { key: hits[0], mapping: SRD_FEATURES[hits[0]] } : undefined;
}

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

/** A feature's origin as stored, or undefined. */
export function readFeatureOrigin(raw: unknown): FeatureOrigin | undefined {
  if (!isRecord(raw) || !(FEATURE_KINDS as readonly unknown[]).includes(raw.kind) || raw.kind === 'spell' || typeof raw.owner !== 'string' || !raw.owner.trim()) return undefined;
  const level = typeof raw.level === 'number' && Number.isInteger(raw.level) && raw.level >= 1 && raw.level <= 20 ? raw.level : undefined;
  return { kind: raw.kind as FeatureKind, owner: raw.owner.trim(), ...(level !== undefined && { level }), ...(typeof raw.source === 'string' && raw.source.trim() && { source: raw.source.trim() }) };
}

/** A feature's block modes as stored, or undefined for none: only known blocks with a known mode. */
export function readBlocksMode(raw: unknown): BlocksMode | undefined {
  if (!isRecord(raw)) return undefined;
  const modes = Object.fromEntries(FEATURE_BLOCK_KEYS.flatMap((key) => (raw[key] === 'computed' || raw[key] === 'manual' || (key === 'uses' && raw[key] === 'later') ? [[key, raw[key]]] : [])));
  return Object.keys(modes).length ? (modes as BlocksMode) : undefined;
}
