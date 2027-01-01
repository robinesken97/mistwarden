/**
 * Reading a 5E sheet's features and traits, whatever shape they are in.
 *
 * ---------------------------------------------------------------------------
 * DUPLICATED FILE — these two copies must stay byte-for-byte identical:
 *   backend/src/utils/featureEntries.ts
 *   frontend/src/utils/featureEntries.ts
 * ---------------------------------------------------------------------------
 * The two projects share no package. A parity test in the backend suite
 * compares the files and fails on any difference, so drift breaks the build
 * rather than quietly making the migration and the editor disagree about a
 * player's sheet. Edit one, copy it to the other.
 *
 * Three shapes exist in the wild and all three have to keep working:
 *
 *   1. `featuresAndTraits: string[]` — what the editor has always written. The
 *      field is a comma-separated textbox, so these are whatever the player
 *      typed: "MarshKin-Amphibious", "Aspiring Shadow Warrior". They are names,
 *      with no description, and frequently contain punctuation.
 *   2. `features: [{ name, description }]` — what the built-in templates write.
 *      Nothing ever read it, which is the bug this all comes from, so the
 *      descriptions on it have never been seen by anyone.
 *   3. Both at once, on a character made from a template and then edited.
 *
 * **A player's string is never parsed.** The whole string becomes the name and
 * the description is left empty. Splitting on a hyphen or a colon would turn
 * "MarshKin-Amphibious" into a feature called "MarshKin" described as
 * "Amphibious", and there is no way to tell that apart from a genuine
 * "Second Wind: regain 1d10 hit points". Guessing would corrupt real sheets to
 * make a handful of built-in ones prettier, so nothing is guessed.
 */

import {
  FEATURE_RECHARGES,
  readDamageRider,
  readDieAction,
  readFeatureCost,
  readFeatureGrant,
  readFeaturePool,
  readRerollRule,
  type DamageRider,
  type DieAction,
  type FeatureCost,
  type FeatureGrant,
  type FeaturePool,
  type FeatureRecharge,
  type RerollRule,
} from './rules/fifthEdition';
import { readEffects, type Effect } from './rules/effects/model';
import { baseFeatureName, readBlocksMode, readFeatureOrigin, type BlocksMode, type FeatureNote, type FeatureOrigin } from './rules/effects/srdFeatures';

/**
 * When a feature's uses come back (Mistwarden, 2026-12-06): a short rest, a
 * long rest, dawn, or only by hand. Declared with the rules (a pool recharges
 * the same way) and named here as it always was.
 */
export { FEATURE_RECHARGES, type FeatureRecharge };
/** The most uses a feature can track. */
export const FEATURE_USES_MAX = 99;

/** A feature's uses: how many it has, how many are spent, and when they come back. */
export interface FeatureUses {
  max: number;
  used: number;
  recharge: FeatureRecharge;
  /** A rest that recharges them gives the uses back only once all are spent (`empty`), or only as the last of 1d4 such rests (`afterRests`). */
  refill?: FeatureRefill;
  /** Under `afterRests`: the rests still to wait, rolled at the first one after a use. */
  restsLeft?: number;
}

export type FeatureRefill = (typeof FEATURE_REFILLS)[number];
export const FEATURE_REFILLS = ['empty', 'afterRests'] as const;
/** The die that says how many rests an `afterRests` use waits. */
export const REFILL_RESTS_DIE = 4;

/** The most d20s a feature can foretell, and so the most a sheet stores (`foretoldRolls`). */
export const FORETOLD_MAX = 5;

/**
 * A feature whose holder rolls d20s in advance after a long rest and later
 * replaces a d20 roll with one of them. `count` is how many it rolls; the
 * unused results are the sheet's `foretoldRolls`. Set by the owner in the
 * editor, never by a rule or a migration.
 */
export interface ForetoldFeature {
  count: number;
}

/** One feature or trait. `description` is empty for anything a player typed. */
export interface FeatureEntry {
  name: string;
  description?: string;
  /** Absent for a feature without a count of uses, which is most. */
  uses?: FeatureUses;
  /** Absent for every feature but one that foretells d20s. */
  foretold?: ForetoldFeature;
  /** A pool spent in any amount (Lay on Hands, ki); rules/fifthEdition.ts. */
  pool?: FeaturePool;
  /** A die the holder grants another character, one use each (Bardic Inspiration). */
  grant?: FeatureGrant;
  /** A rule about rolling dice again, applied by the server as it rolls. */
  reroll?: RerollRule;
  /** Damage the roll menu adds to a damage roll with one tap. */
  rider?: DamageRider;
  /** A die the holder rolls and adds to or takes off a roll, or a d20 that counts as 20 (Dark One's Own Luck, Cutting Words, Stroke of Luck). */
  die?: DieAction;
  /** What using the feature costs, spent from another feature's pool or uses (sorcery points, luck points): rules/effects/dice.ts featureCostAfter. */
  cost?: FeatureCost;
  /** What the feature does to numbers and rolls (rules/effects); a copy that beats the SRD mapping of the same name. */
  effects?: Effect[];
  /** Spells it adds to its class's spell list, by name or in groups by level (rules/spellAbility.ts joinedSpells); a copy that beats the SRD mapping. */
  listSpells?: ListSpell[];
  /** What is left to the player's hand, said on its row (evaluate.ts featureNotes). */
  note?: FeatureNote;
  /** The class feature an optional one took the place of, which later levels of the class do not give again. */
  replaces?: string;
  /** Where the feature came from (class, subclass, species, ...), for finding its mapping. */
  origin?: FeatureOrigin;
  /** Per block: filled from the mapping (computed) or edited by hand (manual). */
  blocksMode?: BlocksMode;
}

/**
 * A feature's uses as stored, or undefined for none. A maximum outside 1–99
 * reads as none; spent uses are held to 0–max and an unknown recharge reads
 * as "none", so a hand-edited file never shows a tracker that cannot work.
 */
export function readFeatureUses(raw: unknown): FeatureUses | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const { max, used, recharge, refill, restsLeft } = raw as Record<string, unknown>;
  if (typeof max !== 'number' || !Number.isInteger(max) || max < 1 || max > FEATURE_USES_MAX) return undefined;
  const spent = typeof used === 'number' && Number.isInteger(used) ? Math.min(max, Math.max(0, used)) : 0;
  const waits = typeof restsLeft === 'number' && Number.isInteger(restsLeft) && restsLeft >= 1 && restsLeft <= REFILL_RESTS_DIE;
  return {
    max, used: spent, recharge: FEATURE_RECHARGES.includes(recharge as FeatureRecharge) ? (recharge as FeatureRecharge) : 'none',
    ...(FEATURE_REFILLS.includes(refill as FeatureRefill) && { refill: refill as FeatureRefill }), ...(waits && spent > 0 && { restsLeft }),
  };
}

/** A feature's foretold count as stored, or undefined for none: a whole number from 1 to FORETOLD_MAX. */
export function readForetold(raw: unknown): ForetoldFeature | undefined {
  const count = raw && typeof raw === 'object' ? (raw as Record<string, unknown>).count : undefined;
  return typeof count === 'number' && Number.isInteger(count) && count >= 1 && count <= FORETOLD_MAX ? { count } : undefined;
}

/** The most spells one feature adds to a class's list. */
export const LIST_SPELLS_MAX = 60;

/** A spell a feature adds to a class's list, by name; a group that joins it from a level of that class on; or another class's whole list. */
export type ListSpell = string | { level: number; spells: string[] } | { list: string; level?: number };

const spellNames = (raw: unknown): string[] => (Array.isArray(raw) ? raw.flatMap((n) => (typeof n === 'string' && n.trim() ? [n.trim()] : [])) : []);

/** The spells a feature adds to a class's list as stored, or undefined for none; what does not read is left out. */
function readListSpells(raw: unknown): ListSpell[] | undefined {
  let left = LIST_SPELLS_MAX;
  const out = (Array.isArray(raw) ? raw : []).flatMap((item): ListSpell[] => {
    const { level, spells, list } = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    const from = typeof level === 'number' && Number.isInteger(level) && level >= 1 && level <= 20 ? level : undefined;
    // A whole list holds no name, so it takes none of the count.
    if (typeof list === 'string' && list.trim()) return level !== undefined && from === undefined ? [] : [{ list: list.trim(), ...(from && { level: from }) }];
    const names = spellNames(typeof item === 'string' ? [item] : spells).slice(0, left);
    if (names.length === 0) return [];
    if (typeof item !== 'string' && !(typeof level === 'number' && Number.isInteger(level) && level >= 1 && level <= 20)) return [];
    left -= names.length;
    return typeof item === 'string' ? names : [{ level: level as number, spells: names }];
  });
  return out.length ? out : undefined;
}

/** The names of those spells on the list at `level`. */
export const listSpellsAt = (spells: readonly ListSpell[], level: number): string[] =>
  spells.flatMap((s) => (typeof s === 'string' ? [s] : 'spells' in s && s.level <= level ? s.spells : []));

/** The classes whose whole list is on it at `level`. */
export const listClassesAt = (spells: readonly ListSpell[], level: number): string[] =>
  spells.flatMap((s) => (typeof s !== 'string' && 'list' in s && (s.level ?? 1) <= level ? [s.list] : []));

/**
 * Ki was once counted by its uses beside its pool. What was spent there moves
 * into an untouched pool, once; beside a pool already in use it only reads
 * unspent, so no later give back or rest can move it there.
 */
export function settleKi<T>(entry: T): T {
  if (!entry || typeof entry !== 'object') return entry;
  const { name, uses, pool } = entry as Record<string, unknown>;
  const spent = readFeatureUses(uses);
  const held = pool === undefined ? undefined : readFeaturePool(pool);
  if (!spent?.used || !held || typeof name !== 'string' || baseFeatureName(name) !== 'ki') return entry;
  return { ...entry, uses: { ...spent, used: 0 }, pool: { ...held, used: held.used || spent.used } };
}

/** The mapping counts uses this feature has not reached yet (rules/effects/resync.ts marks it): nothing that spends them is offered or accepted. */
export const usesNotBegun = (entry: { uses?: unknown; blocksMode?: unknown }): boolean => !entry.uses && (entry.blocksMode as BlocksMode | undefined)?.uses === 'later';

/**
 * `{ uses, foretold, pool, grant, reroll, rider, die, cost, effects, listSpells, note, replaces, origin, blocksMode }` for whichever the record
 * has in usable form, else nothing, so an entry without them is written as it
 * always was. One that does not read (a hand-edited file) is left out.
 */
function usesOf(record: Record<string, unknown>): Pick<FeatureEntry, 'uses' | 'foretold' | 'pool' | 'grant' | 'reroll' | 'rider' | 'die' | 'cost' | 'effects' | 'listSpells' | 'note' | 'replaces' | 'origin' | 'blocksMode'> {
  const settled = settleKi(record);
  const uses = readFeatureUses(settled.uses);
  const foretold = readForetold(record.foretold);
  const pool = settled.pool === undefined ? undefined : readFeaturePool(settled.pool);
  const grant = record.grant === undefined ? undefined : readFeatureGrant(record.grant);
  const reroll = record.reroll === undefined ? undefined : readRerollRule(record.reroll);
  const rider = record.rider === undefined ? undefined : readDamageRider(record.rider);
  const die = record.die === undefined ? undefined : readDieAction(record.die);
  const cost = record.cost === undefined ? undefined : readFeatureCost(record.cost);
  const effects = readEffects(record.effects);
  const listSpells = readListSpells(record.listSpells);
  const note = record.note as FeatureNote | undefined;
  const replaces = typeof record.replaces === 'string' ? record.replaces.trim() : '';
  const origin = readFeatureOrigin(record.origin);
  const blocksMode = readBlocksMode(record.blocksMode);
  return {
    ...(uses && { uses }), ...(foretold && { foretold }), ...(pool && { pool }), ...(grant && { grant }), ...(reroll && { reroll }), ...(rider && { rider }), ...(die && { die }), ...(cost && { cost }),
    ...(effects && { effects }), ...(listSpells && { listSpells }), ...(typeof note?.text === 'string' && { note }), ...(replaces && { replaces }), ...(origin && { origin }), ...(blocksMode && { blocksMode }),
  };
}

/** How the editor has always split its comma-separated textbox. */
function splitTypedList(value: string): string[] {
  return value
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

/** Coerce one unknown array element into an entry, or null if it is unusable. */
function toEntry(raw: unknown): FeatureEntry | null {
  if (typeof raw === 'string') {
    const name = raw.trim();
    return name ? { name, description: '' } : null;
  }

  if (raw && typeof raw === 'object') {
    const record = raw as Record<string, unknown>;
    const name = typeof record.name === 'string' ? record.name.trim() : '';
    if (!name) return null;
    const description =
      typeof record.description === 'string' ? record.description.trim() : '';
    return { name, description, ...usesOf(record) };
  }

  return null;
}

/**
 * Read one field into entries. Accepts a string (the raw textbox contents), an
 * array of strings, an array of objects, or a mixture; anything else reads as
 * empty rather than throwing, because this runs over sheets written by every
 * version the project has ever shipped.
 */
export function readFeatureEntries(value: unknown): FeatureEntry[] {
  if (typeof value === 'string') {
    return splitTypedList(value).map((name) => ({ name, description: '' }));
  }
  if (!Array.isArray(value)) return [];
  return value.map(toEntry).filter((entry): entry is FeatureEntry => entry !== null);
}

/**
 * Read one field into entries **for an editor**, keeping rows that have no name.
 *
 * `readFeatureEntries` discards nameless entries, which is right for storage and
 * wrong here: a row the user has just added and not yet typed into has no name
 * by definition, and dropping it makes the "Add Feature" button appear to do
 * nothing. Names are left untrimmed for the same reason — trimming as somebody
 * types would eat the space before every second word.
 *
 * Blank rows are removed by `readFeatureEntries` on save, so they never reach
 * the database.
 */
export function readFeatureEntriesForEditing(value: unknown): FeatureEntry[] {
  if (typeof value === 'string') {
    return splitTypedList(value).map((name) => ({ name, description: '' }));
  }
  if (!Array.isArray(value)) return [];

  return value.map((raw) => {
    if (typeof raw === 'string') return { name: raw, description: '' };
    if (raw && typeof raw === 'object') {
      const record = raw as Record<string, unknown>;
      return {
        name: typeof record.name === 'string' ? record.name : '',
        description: typeof record.description === 'string' ? record.description : '',
        ...usesOf(record),
      };
    }
    return { name: '', description: '' };
  });
}

/**
 * Merge feature lists without losing anything any of them says.
 *
 * The first list is kept exactly as it is, in order, repeated names included.
 * Names repeat on real sheets: Ability Score Improvement at levels 4, 8 and 12,
 * a feat taken twice, a Fighting Style from two classes. Folding those together
 * by name dropped every row after the first, with its description.
 *
 * An entry from a later list is folded into one of the first list only when
 * that loses nothing: the same name, matched case-insensitively after trimming, and
 * either the same description, no description of its own, or a description
 * that fills one left empty. Otherwise it is added after them. So a player who
 * typed "second wind" does not end up with it twice once the template's copy
 * is folded in, and the template's description is taken; a template entry with
 * other text under the same name is kept beside the player's. A description is
 * never overwritten and a name the player chose is never changed.
 *
 * Within a later list repeats are kept, as in the first: the same feature
 * listed twice there is two entries, and only the first list is folded into.
 *
 * Order follows the arguments, so callers put what the player already sees
 * first and everything being restored after it.
 */
export function mergeFeatureEntries(...lists: FeatureEntry[][]): FeatureEntry[] {
  const [first = [], ...later] = lists;
  const merged: FeatureEntry[] = [...first];
  // The first list's entries, as filled in so far: what a later entry may fold into.
  const foldable = () => merged.slice(0, first.length);
  const sameName = (a: FeatureEntry, b: FeatureEntry) =>
    a.name.trim().toLowerCase() === b.name.trim().toLowerCase();
  // The schema lets an entry have no description: it reads as empty.
  const text = (entry: FeatureEntry) => (entry.description ?? '').trim();
  const sameText = (a: FeatureEntry, b: FeatureEntry) => text(a) === text(b);

  for (const list of later) {
    for (const entry of list) {
      // Already here in full, or adds no text to an entry of that name.
      if (foldable().some((kept) => sameName(kept, entry) && (sameText(kept, entry) || !text(entry)))) {
        continue;
      }

      // Fills the empty description of an entry of that name.
      const blank = foldable().findIndex((kept) => sameName(kept, entry) && !text(kept));
      if (blank !== -1) {
        merged[blank] = { ...merged[blank], description: entry.description };
        continue;
      }

      merged.push(entry);
    }
  }

  return merged;
}

/**
 * The features of a sheet, from both the field the editor writes and the one
 * the templates write.
 *
 * What the player currently sees comes first: `featuresAndTraits` is the field
 * the sheet has always displayed, so preserving its order preserves their list
 * exactly. Template entries follow, which is new content appearing on sheets
 * where it had been stored but never shown.
 */
export function collectSheetFeatures(sheet: unknown): FeatureEntry[] {
  if (!sheet || typeof sheet !== 'object') return [];
  const record = sheet as Record<string, unknown>;
  return mergeFeatureEntries(
    readFeatureEntries(record.featuresAndTraits),
    readFeatureEntries(record.features)
  );
}

/**
 * Whether a sheet already holds its features in the object form, so a migration
 * can skip it and stay safe to re-run.
 */
export function alreadyMigrated(sheet: unknown): boolean {
  if (!sheet || typeof sheet !== 'object') return false;
  const record = sheet as Record<string, unknown>;
  if ('features' in record) return false;
  const value = record.featuresAndTraits;
  if (!Array.isArray(value)) return false;
  return value.every(
    (entry) => entry !== null && typeof entry === 'object' && !Array.isArray(entry)
  );
}
