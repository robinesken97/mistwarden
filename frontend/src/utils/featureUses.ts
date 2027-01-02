// Added for Mistwarden on 2026-12-06.
/**
 * A 5E feature's uses: the counts a known SRD feature starts with, ticking
 * one off, and short and long rests. Pure functions over the sheet; the
 * sheet saves what they return through the normal character update.
 *
 * A feature that foretells d20s (utils/foretold.ts) takes its new rolls
 * with a long rest, which the caller rolls first and passes in.
 */

import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { collectSheetFeatures, readFeatureUses, settleKi, REFILL_RESTS_DIE, type FeatureRecharge, type FeatureUses } from '@/utils/featureEntries';
import { hitDiceMaximum } from '@/utils/hitDice';
import { exhaustionLevel, grantedDieText, isInspirationDie, poolAfterRest, poolMaximum, readFeaturePool, readGrantedDice, type ExhaustionRule, type GrantedDie, readLevelFormula } from '@/utils/rules/fifthEdition';
import { effectiveMaxHitPoints, sheetIsDead } from '@/utils/rules/hitPoints';
import { currentHpInPlay } from '@/utils/characterHp';
import { baseFeatureName, classLevelUses, formulaReadsAbility, formulaValue, hpMaxBonus, mappingKeyParts, namedUsesCount, restHealDice, restHooks, srdMappingByName, fadedModifiers, revivalPenaltyNote, revivalPenaltyOf, spellDie, usesUnlimited } from '@/utils/rules/effects';
import { FLURRY, effectClockMode, endConcentration, withoutEffects } from '@/utils/sheetMechanics';
import { foretoldFeature } from '@/utils/foretold';
import { changeFeaturePool, vanishCreatedSlots } from '@/utils/featureBlocks';
import { restInnate } from '@/utils/innateSpells';
import { longRestHeals, type LongRestHealing } from '@/utils/rules/tableRules';
import { fightShortRestDice } from '@/utils/rules/hitDiceRules';
import type { Effect } from '@/utils/rules/effects/model';
import { withFeatureTempHp } from '@/utils/rules/effects/featureTempHp';

/** One die rolled in the browser, 1 to `sides`. */
const rollOneDie = (sides: number): number => 1 + Math.floor(Math.random() * sides);

/**
 * The temporary hit points the sheet's features give as the rest ends (rules/effects/featureTempHp.ts): written in `auto`,
 * said for the hand otherwise, never added to what the sheet holds (the higher counts).
 */
function restTempHp(out: FifthEditionCharacterData, kind: RestKind, automatic: boolean, changes: string[], rollDie: (sides: number) => number, applied?: readonly Effect[]): FifthEditionCharacterData {
  const given = withFeatureTempHp(out, kind === 'long' ? 'longRest' : 'rest', rollDie, applied);
  if (given.taken) {
    if (!automatic) { changes.push(`By hand: ${given.taken.name} gives ${given.taken.amount} temporary hit points`); return out; }
    changes.push(`${given.taken.name}: ${given.taken.amount} temporary hit points`);
    return given.sheet;
  }
  return out;
}

/** What a known feature's count is read from: the class gaining a level, its table row, the Charisma modifier. */
export interface UsesContext {
  className?: string;
  classLevel?: number;
  columns?: Record<string, string>;
  charismaModifier?: number;
}

const count = (text: string | undefined) => (text !== undefined && /^\d+$/.test(text.trim()) ? Number(text) : undefined);
const inClass = (ctx: UsesContext, name: string) => ctx.className?.trim().toLowerCase() === name;

/**
 * The SRD features with a count of uses, from the SRD mapping table
 * (rules/effects/srdFeatures.ts), by name without its parenthesis. A count
 * the context cannot give is left unset rather than guessed: one read from a
 * class table column (Rage) only for that class, one that reads an ability
 * (Bardic Inspiration) only with the Charisma modifier given.
 */
function knownUses(name: string) {
  const hit = srdMappingByName(name);
  return hit?.mapping.uses ? { ...hit.mapping.uses, owner: mappingKeyParts(hit.key).owner } : undefined;
}

/** The maximum a known feature's uses start at in this context, or undefined. */
function knownMax(rule: NonNullable<ReturnType<typeof knownUses>>, ctx: UsesContext): number | undefined {
  if (rule.column) return inClass(ctx, rule.owner) ? count(ctx.columns?.[rule.column]) : undefined;
  if (formulaReadsAbility(rule.max) && ctx.charismaModifier === undefined) return undefined;
  return formulaValue(rule.max, contextSheet(ctx));
}

/** The class gaining a level and the Charisma modifier, as a formula reads them off a sheet. */
const contextSheet = (ctx: UsesContext) => ({ classes: ctx.className ? [{ name: ctx.className, level: ctx.classLevel }] : [], stats: { charisma: { modifier: ctx.charismaModifier } } });

/** A count the class level alone decides that a lower level gave (Indomitable's one use on a 17th-level fighter): the rules' own, never raised since. */
function fromLowerLevel(name: string, max: number, ctx: UsesContext): boolean {
  const rule = knownUses(name);
  return !!rule && !!readLevelFormula(rule.max)?.steps && Array.from({ length: (ctx.classLevel ?? 1) - 1 }, (_, i) => contextSheet({ ...ctx, classLevel: i + 1 }))
    .some((sheet) => formulaValue(rule.max, sheet) === max);
}

export { baseFeatureName };

/** What one tracker stands for: the base name, or the whole name for a feature whose parenthesis names another one ("Mystic Arcanum (7th level)"). */
const trackerKey = (name: string) => (knownUses(name)?.distinct ? name.trim().toLowerCase() : baseFeatureName(name));

/** The uses a known feature starts with, none spent; undefined for any other, a count the context lacks or one that is unlimited (Rage at 20th level). */
export function knownFeatureUses(name: string, ctx: UsesContext = {}): FeatureUses | undefined {
  const rule = knownUses(name);
  if (usesUnlimited(rule, contextSheet(ctx))) return undefined;
  const max = rule && (classLevelUses(rule.max, contextSheet(ctx)) ?? namedUsesCount(name) ?? knownMax(rule, ctx));
  return rule && max && max > 0 ? { max, used: 0, recharge: rule.recharge } : undefined;
}

type Entry = string | { name: string; description?: string; uses?: FeatureUses };

/**
 * The sheet's features with new ones added, the known ones counted. A new
 * feature that supersedes one already counted ("Action Surge (two uses)")
 * gets no second tracker: the first one's maximum follows it instead. A
 * maximum still at what the rules gave before (`before`) follows the rules
 * now (`after`): Rage and Ki as the class levels, Bardic Inspiration as
 * Charisma rises, and goes where they count no more (Rage at 20th level). One changed by hand is left as it is. A new feature that
 * brings its own `uses` (a library feat's) is counted by them.
 */
export function addFeaturesWithUses(
  existing: Entry[], added: Array<{ name: string; description: string; uses?: FeatureUses }>, before: UsesContext, after: UsesContext,
): Entry[] {
  const counted = new Map<string, number>();
  // What the rules count under a tracker: the most that any of its entries gives ("Indomitable (one use)" beside "Indomitable (two uses)").
  const names = existing.map((entry) => (typeof entry === 'string' ? entry : entry.name));
  const most = (of: readonly string[], base: string, ctx: UsesContext): number | undefined => {
    const counts = of.filter((name) => trackerKey(name) === base).map((name) => knownFeatureUses(name, ctx)?.max).filter((n): n is number => !!n);
    return counts.length ? Math.max(...counts) : undefined;
  };
  const out: Entry[] = existing.map((entry, i) => {
    const uses = typeof entry === 'object' ? readFeatureUses(entry.uses) : undefined;
    if (typeof entry !== 'object' || !uses) return entry;
    const base = trackerKey(entry.name);
    if (!counted.has(base)) counted.set(base, i);
    const was = most(names, base, before);
    // Counted no more (Rage at 20th level), where the count is still the rules'.
    if (was !== undefined && uses.max === was && usesUnlimited(knownUses(entry.name), contextSheet(after))) {
      const { uses: _counted, ...rest } = entry;
      return rest;
    }
    const now = most([...names, ...added.map((f) => f.name)], base, after);
    if (was === undefined || now === undefined) return entry;
    if (uses.max !== was ? !fromLowerLevel(entry.name, uses.max, before) : now === was) return entry;
    return { ...entry, uses: { ...uses, max: now, used: Math.min(uses.used, now) } };
  });
  for (const { uses: own, ...feature } of added) {
    const base = trackerKey(feature.name);
    const uses = counted.has(base) ? undefined : own ?? knownFeatureUses(feature.name, after);
    if (uses) counted.set(base, out.length);
    out.push(uses ? { ...feature, uses } : feature);
  }
  return out;
}

/**
 * The sheet with feature `index` (as collectSheetFeatures lists them) at
 * `used` spent. The list is written back as the editor saves it. Throws when
 * that feature is no longer there by that name, so a tick never lands on
 * another feature after the sheet changed meanwhile.
 */
export function setFeatureUsed(sheet: FifthEditionCharacterData, index: number, name: string, used: number): FifthEditionCharacterData {
  const features = collectSheetFeatures(sheet);
  const uses = features[index]?.uses;
  if (!uses || features[index].name !== name) throw new Error('The features changed meanwhile. Open the sheet again.');
  const spent = Math.min(uses.max, Math.max(0, used));
  // Given back by hand: nothing is left to wait for.
  const { restsLeft, ...held } = uses;
  const out = { ...sheet, featuresAndTraits: features.map((f, i) => (i === index ? { ...f, uses: { ...held, used: spent, ...(spent > 0 && restsLeft && { restsLeft }) } } : f)) };
  delete (out as Record<string, unknown>).features;
  return out;
}

export type RestKind = 'short' | 'long';
const RESETS: Record<RestKind, readonly FeatureRecharge[]> = { short: ['short'], long: ['short', 'long', 'dawn'] };
export const ORDINAL = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th'];

/**
 * Slots created from sorcery points vanish on a long rest (SRD 5.1 and 5.2,
 * Sorcerer, Font of Magic). takeRest calls this on a long rest, by default
 * featureBlocks.ts vanishCreatedSlots (the slots `createSlotFromPoints`
 * recorded): the sheet without the created slots, and how many vanished.
 */
export type CreatedSlotsHook = (sheet: FifthEditionCharacterData) => { sheet: FifthEditionCharacterData; vanished: number };

/** What the table says of a rest. */
export interface RestTable {
  /** The campaign's table rule (rules/tableRules.ts): other than `full` leaves hit points to Hit Dice. */
  longRestHealing?: LongRestHealing;
  /** The campaign's exhaustion rule, for the maximum hit points come back to. */
  exhaustionRule?: ExhaustionRule;
  /** The maximum of the rested sheet, where the caller knows more of it than the sheet does (the table's effects). */
  maximum?: (rested: FifthEditionCharacterData) => number;
  /** The DM takes the rest: told what the rules say, never refused. */
  byDm?: boolean;
  /** The table's effects in force on the character: temporary hit points may wait for a state one of them carries. */
  applied?: readonly Effect[];
  /** The campaign's optional rule (rules/hitDiceRules.ts): a short rest gives back a quarter of the Hit Dice, a long rest all. */
  hitDiceInFight?: boolean;
  /** Roll what item charges regain ("1d6+1"); off, the changes name the roll to make. */
  rollCharges?: boolean;
  /** The rest is only shown: nothing is rolled that the taken rest rolls, it is named instead. */
  preview?: boolean;
}

/** What a roll written as "1d6+1" or "1d3" gives; null for anything else. */
function rolledAmount(expression: string, rollDie: (sides: number) => number): number | null {
  const read = /^\s*(\d{0,2})\s*d\s*(\d{1,3})\s*(?:\+\s*(\d{1,3}))?\s*$/i.exec(expression);
  const count = Number(read?.[1] || 1);
  const sides = Number(read?.[2]);
  if (!read || count < 1 || sides < 1) return null;
  return Array.from({ length: count }, () => rollDie(sides)).reduce((sum, die) => sum + die, Number(read[3] ?? 0));
}

/**
 * Spent uses after a rest that recharges them: all back, but for uses that come back only once all are spent (`empty`), or
 * as the last of 1d4 such rests (`afterRests`, rolled at the first one). `note` says what was rolled or is still waited for.
 */
function restedUses(uses: FeatureUses, name: string, rollDie: (sides: number) => number, preview?: boolean): { uses: FeatureUses; note?: string } {
  if (uses.refill === 'empty' && uses.used < uses.max) return { uses };
  const { restsLeft, ...held } = uses;
  if (uses.refill === 'afterRests') {
    if (restsLeft === undefined && preview) return { uses, note: `${name}: 1d${REFILL_RESTS_DIE} rests to wait, rolled as you rest` };
    const rolled = restsLeft === undefined ? rollDie(REFILL_RESTS_DIE) : undefined;
    const left = (restsLeft ?? rolled!) - 1;
    if (left > 0) return { uses: { ...held, restsLeft: left }, note: `${name}: back after ${left} more ${left === 1 ? 'rest' : 'rests'}` };
  }
  return { uses: { ...held, used: 0 } };
}

/**
 * Why a long rest gives this sheet nothing, or null: "a character must have at least 1 hit point at the start of the rest
 * to gain its benefits" (SRD 5.1, Long Rest), and the dead rest no more (sheetIsDead).
 */
export function longRestRefusal(sheet: FifthEditionCharacterData): string | null {
  if (sheetIsDead(sheet)) return 'This character is dead: a long rest gives it nothing.';
  return sheet.hp && currentHpInPlay(sheet.hp) === 0 ? 'A long rest needs at least 1 hit point at its start: it gives nothing.' : null;
}

/**
 * The exhaustion level after a long rest: one less, but never below the levels that hunger or thirst gave (SRD 5.1, Food
 * and Water: they stay until the character eats and drinks the full amount). `reason`: why it stays, or null.
 */
export function exhaustionAfterLongRest(sheet: Pick<FifthEditionCharacterData, 'exhaustionLevel' | 'needsExhaustion'>): { level: number; reason: string | null } {
  const before = exhaustionLevel(sheet.exhaustionLevel);
  // The DM may have lowered the level below what was kept: the lower number counts.
  const kept = Math.min(before, exhaustionLevel(sheet.needsExhaustion));
  const level = Math.max(kept, before - 1, 0);
  return { level, reason: before > 0 && level === before ? 'it comes from hunger or thirst, and stays until a day with full food and water' : null };
}

/**
 * A short or a long rest, and what it changed in words, for the confirmation.
 * Both bring back the uses and item charges that recharge on them (a long
 * rest also those that recharge at dawn), and end the effects that last
 * until them. An item that regains its charges by a roll ("1d6+1 at dawn")
 * is not refilled: the changes name the roll to make. A long rest also
 * ends concentration, and restores hit points to the
 * maximum (not under the table's `none` or `slow` long rest healing, where only Hit Dice spent heal), half the hit dice (rounded down, at least one, pool by pool in
 * the sheet's order), every spell slot, takes one level of exhaustion (exhaustionAfterLongRest) and every temporary hit point.
 *
 * Pact slots kept apart (`spellcasting.pactSlots`) come back on either rest
 * (SRD 5.1 and 5.2, Warlock, Pact Magic). A sheet saved before keeps them
 * among the other slots, which only a long rest restores. On a long rest,
 * slots created from sorcery points vanish (`createdSlots`, vanishCreatedSlots by default).
 */
export function takeRest(
  sheet: FifthEditionCharacterData, kind: RestKind, foretold?: number[], createdSlots: CreatedSlotsHook = vanishCreatedSlots,
  automation?: { effectClock?: 'auto' | 'suggest' | 'manual' } | null,
  rollDie: (sides: number) => number = rollOneDie,
  table?: RestTable,
): { sheet: FifthEditionCharacterData; changes: string[]; /** What the rest rolled on the way, for the log. */ rolls?: string[]; /** Why the rest gives nothing; the sheet is as it was. */ refused?: string } {
  const without = kind === 'long' ? longRestRefusal(sheet) : null;
  if (without && !table?.byDm) return { sheet, changes: [without], refused: without };
  const out: FifthEditionCharacterData = { ...sheet };
  const changes: string[] = without ? [`${without} The DM overrules it.`] : [];
  // The Song of Rest die a spent Hit Die had belongs to the rest now over (character.hitdice.spend); the next one hears it again.
  delete out.songOfRestHeard;
  // A healer's kit treats, and the dice spent with an action count, until the next rest.
  delete out.hitDiceTreated;
  delete out.hitDiceAction;
  const rolls: string[] = [];
  const waiting: string[] = [];
  // Half a flurry the sheet noted itself (real dice, damage by hand) does not outlast a rest.
  if (out.riderUses) out.riderUses = out.riderUses.filter((u) => u.name !== FLURRY);

  const pact = sheet.spellcasting?.pactSlots;
  if (pact && pact.expended > 0) {
    changes.push(`Pact slots back: ${pact.expended}`);
    out.spellcasting = { ...sheet.spellcasting, pactSlots: { ...pact, expended: 0 } };
  }

  const restored: string[] = [];
  if (Array.isArray(sheet.featuresAndTraits)) {
    out.featuresAndTraits = sheet.featuresAndTraits.map((stored) => {
      // Before anything is given back: old Ki uses must not survive into the refilled pool.
      const entry = settleKi(stored);
      const uses = typeof entry === 'object' && entry ? readFeatureUses(entry.uses) : undefined;
      if (typeof entry !== 'object' || !uses || uses.used === 0 || !RESETS[kind].includes(uses.recharge)) return entry;
      const after = restedUses(uses, entry.name, rollDie, table?.preview);
      if (after.note) waiting.push(after.note);
      if (after.uses === uses) return entry;
      if (after.uses.used === 0) restored.push(`${entry.name} (${uses.used})`);
      return { ...entry, uses: after.uses };
    });
  }
  // The spells a feature gives without a slot: their own uses come back on the same rests.
  const innate = restInnate(out, kind);
  if (innate.restored.length) {
    Object.assign(out, innate.sheet);
    restored.push(...innate.restored);
  }
  // Overchannel's first use after a long rest is free again.
  if (kind === 'long' && out.overchannelUsed) {
    restored.push(`Overchannel (${out.overchannelUsed})`);
    delete out.overchannelUsed;
  }
  // Relentless Rage's DC starts anew.
  if (out.zeroHpSaves) {
    restored.push(...Object.entries(out.zeroHpSaves).map(([name, made]) => `${name} (${made})`));
    delete out.zeroHpSaves;
  }
  if (restored.length) changes.push(`Uses back: ${restored.join(', ')}`);

  // A pool comes back whole on its rest: "Lay on Hands (15)".
  const refilled: string[] = [];
  if (Array.isArray(out.featuresAndTraits)) {
    out.featuresAndTraits = out.featuresAndTraits.map((entry) => {
      const pool = typeof entry === 'object' && entry ? readFeaturePool(entry.pool) : undefined;
      if (typeof entry !== 'object' || !pool || pool.used === 0) return entry;
      const after = poolAfterRest(pool, kind);
      if (after.used === pool.used) return entry;
      refilled.push(`${entry.name} (${Math.min(pool.used, poolMaximum(pool, sheet))})`);
      return { ...entry, pool: after };
    });
  }
  if (refilled.length) changes.push(`Pools back: ${refilled.join(', ')}`);

  const charged: string[] = [];
  const toRoll: string[] = [];
  const rolledLater: string[] = [];
  if (Array.isArray(sheet.inventory)) {
    out.inventory = sheet.inventory.map((item) => {
      const uses = readFeatureUses(item.charges);
      if (!item.charges || !uses || uses.used === 0 || !RESETS[kind].includes(uses.recharge)) return item;
      const roll = item.charges.rechargeRoll;
      if (roll) {
        const regained = table?.rollCharges && !table.preview ? rolledAmount(roll, rollDie) : null;
        if (regained === null) {
          (table?.rollCharges && table.preview ? rolledLater : toRoll).push(`${item.name} (${roll})`);
          return item;
        }
        if (uses.refill === 'empty' && uses.used < uses.max) return item;
        const back = Math.min(regained, uses.used);
        rolls.push(`${item.name} regains ${back} ${back === 1 ? 'charge' : 'charges'} (${roll}: ${regained})`);
        return { ...item, charges: { ...item.charges, used: uses.used - back } };
      }
      const after = restedUses(uses, item.name, rollDie, table?.preview);
      if (after.note) waiting.push(after.note);
      if (after.uses === uses) return item;
      if (after.uses.used === 0) charged.push(`${item.name} (${uses.used})`);
      const { restsLeft: _waited, ...charges } = item.charges;
      return { ...item, charges: { ...charges, used: after.uses.used, ...(after.uses.restsLeft && { restsLeft: after.uses.restsLeft }) } };
    });
  }
  if (charged.length) changes.push(`Charges back: ${charged.join(', ')}`);
  if (toRoll.length) changes.push(`Roll for charges regained: ${toRoll.join(', ')}`);
  if (rolledLater.length) changes.push(`Charges regained are rolled as you rest: ${rolledLater.join(', ')}`);
  changes.push(...rolls, ...waiting);
  // Only what a die gave is for the log.
  rolls.push(...waiting.filter((line) => /back after/.test(line)));

  // Ten minutes (Bardic Inspiration) or one (Guidance, Resistance) are over by the end of any rest; how long a custom feature's die lasts is not known.
  const brief = (d: GrantedDie) => isInspirationDie(d) || !!spellDie(d.featureName);
  const held = readGrantedDice(sheet);
  const over = held.filter(brief);
  if (over.length) {
    changes.push(`Dice over: ${over.map((d) => `${grantedDieText(d)} (${d.featureName})`).join(', ')}`);
    out.grantedDice = held.filter((d) => !brief(d));
    if (!out.grantedDice.length) delete out.grantedDice;
  }

  const ending = (e: { until?: string; fades?: true }) => !e.fades && (RESETS[kind] as readonly string[]).includes(e.until ?? '');
  const ended = (sheet.activeEffects ?? []).filter(ending);
  if (ended.length) {
    changes.push(`Effects ended: ${ended.map((e) => e.name).join(', ')}`);
    const { activeEffects, conditions } = withoutEffects({ ...out, activeEffects: sheet.activeEffects }, ending);
    out.activeEffects = activeEffects;
    if (conditions) out.conditions = conditions;
  }
  // A penalty that fades (Raise Dead): each long rest takes 1 off it, and it is gone at 0.
  const fading = (out.activeEffects ?? []).filter((e) => e.fades && e.modifiers);
  if (kind === 'long' && fading.length) {
    out.activeEffects = out.activeEffects!.flatMap((e) => {
      if (!e.fades || !e.modifiers) return [e];
      const modifiers = fadedModifiers(e.modifiers);
      const left = revivalPenaltyOf(modifiers);
      changes.push(left ? `${e.name} penalty -${left}` : `${e.name} penalty gone`);
      return left ? [{ ...e, modifiers, note: revivalPenaltyNote(left) }] : [];
    });
  }
  if (kind === 'short') {
    // What a rest's hooks do follows the campaign's durations and rests setting: only `auto` writes the sheet, the others say what to do by hand.
    const automatic = effectClockMode(automation) === 'auto';
    // Song of Rest and its like: each creature that spends Hit Dice rolls the die once, a roll the sheet cannot make for the others.
    const healing = restHealDice(sheet);
    if (healing.length) {
      const dice = healing.map((h) => `${h.name} (${h.expression})`).join(', ');
      changes.push(automatic ? `Roll for extra healing, once for each creature that spent Hit Dice: ${dice}` : `By hand: extra healing, once for each creature that spent Hit Dice: ${dice}`);
    }
    // Points a feature gives back in a short rest (Sorcerous Restoration), into the pool it names; with no pool of that name, its spent uses (Font of Inspiration).
    for (const { name, hook } of restHooks(sheet, 'regain')) {
      const features = collectSheetFeatures(out);
      const names = [hook.pool].flat().map(baseFeatureName);
      const at = features.findIndex((f) => (f.pool || f.uses) && names.includes(baseFeatureName(f.name)));
      const pool = at >= 0 ? readFeaturePool(features[at].pool) : undefined;
      const uses = at >= 0 && !pool ? readFeatureUses(features[at].uses) : undefined;
      const amount = Math.min(formulaValue(hook.amount, sheet), pool?.used ?? uses?.used ?? 0);
      if ((!pool && !uses) || amount < 1) continue;
      if (!automatic) {
        changes.push(`By hand: ${name} gives back ${amount} to ${features[at].name}`);
        continue;
      }
      Object.assign(out, pool ? changeFeaturePool(out, at, features[at].name, { restore: amount }).sheet : setFeatureUsed(out, at, features[at].name, uses!.used - amount));
      delete (out as unknown as Record<string, unknown>).features; // folded into featuresAndTraits, as the editor saves them
      changes.push(`${name}: ${features[at].name} back ${amount}`);
    }
    if (table?.hitDiceInFight) regainHitDice(sheet, out, changes, fightShortRestDice);
    return { sheet: restTempHp(out, kind, automatic, changes, rollDie, table?.applied), changes, ...(rolls.length && { rolls }) };
  }

  const concentration = endConcentration(out);
  if (concentration.dropped) {
    changes.push(`Concentration on ${concentration.dropped.spell} ended`);
    Object.assign(out, concentration.sheet);
  }

  // The maximum once the rest is over: its effects ended, its items counted, its exhaustion lowered.
  const rested = { ...out, exhaustionLevel: exhaustionAfterLongRest(sheet).level };
  const maximum = !sheet.hp ? 0 : table?.maximum?.(rested) ?? effectiveMaxHitPoints(sheet.hp.maximum, hpMaxBonus(rested, undefined, table?.exhaustionRule));
  if (sheet.hp && sheet.hp.current < maximum) {
    if (longRestHeals(table?.longRestHealing ?? 'full')) {
      changes.push(`Hit points ${sheet.hp.current} → ${maximum}`);
      out.hp = { ...sheet.hp, current: maximum };
    } else changes.push('Hit points stay as they are: Hit Dice heal');
  }
  // Temporary hit points last no longer than a long rest (SRD 5.1); a feature's new grant comes after.
  if (sheet.hp && sheet.hp.temporary > 0) {
    changes.push(`Temporary hit points ${sheet.hp.temporary} → 0`);
    const { temporaryFrom: _mark, ...hp } = out.hp ?? sheet.hp;
    out.hp = { ...hp, temporary: 0 };
  }

  regainHitDice(sheet, out, changes, (total) => (total === 0 ? 0 : table?.hitDiceInFight ? total : Math.max(1, Math.floor(total / 2))));

  const slots = sheet.spellcasting?.slots;
  if (slots) {
    const spent = (Object.entries(slots) as Array<[string, { total: number; expended: number }]>).filter(([, s]) => s && s.expended > 0);
    if (spent.length) {
      changes.push(`Spell slots back: ${spent.map(([level, s]) => `${ORDINAL[Number(level) - 1] ?? level} (${s.expended})`).join(', ')}`);
      out.spellcasting = {
        ...out.spellcasting,
        slots: Object.fromEntries(Object.entries(slots).map(([level, s]) => [level, s ? { ...s, expended: 0 } : s])) as typeof slots,
      };
    }
  }

  // A foretelling feature's old d20s give way to new ones: `foretold`, rolled by the caller. Without them the old ones stay.
  const foretelling = foretoldFeature(sheet);
  if (foretelling) {
    changes.push(`Foretold rolls: ${foretelling.count} new d20${foretelling.count > 1 ? 's' : ''}`);
    if (foretold) {
      if (foretold.length) out.foretoldRolls = foretold; else delete out.foretoldRolls;
    }
  }

  // Dice a feature rolled ahead of time are over; its uses are back to roll new ones.
  if (out.aheadDice) {
    changes.push(`Dice rolled ahead are over: ${out.aheadDice.length}`);
    delete out.aheadDice;
  }

  const exhaustion = exhaustionLevel(sheet.exhaustionLevel);
  if (exhaustion > 0) {
    const { level, reason } = exhaustionAfterLongRest(sheet);
    changes.push(reason ? `Exhaustion stays ${level}: ${reason}` : `Exhaustion ${exhaustion} → ${level}`);
    out.exhaustionLevel = level;
  }

  const created = createdSlots(out);
  if (created.vanished > 0) changes.push(`Created spell slots vanished: ${created.vanished}`);
  return { sheet: restTempHp(created.sheet, kind, effectClockMode(automation) === 'auto', changes, rollDie, table?.applied), changes, ...(rolls.length && { rolls }) };
}

/** Hit Dice back on `out`, as many as `most` says of all the sheet has, pool by pool in the sheet's order. */
function regainHitDice(sheet: FifthEditionCharacterData, out: FifthEditionCharacterData, changes: string[], most: (total: number) => number): void {
  const pools = sheet.hitDice ?? [];
  let left = most(pools.reduce((sum, hd) => sum + (hitDiceMaximum(hd) ?? 0), 0));
  let regained = 0;
  out.hitDice = pools.map((hd) => {
    const max = hitDiceMaximum(hd);
    const back = max === null ? 0 : Math.min(left, max - (hd.remaining ?? 0));
    if (back <= 0) return hd;
    left -= back;
    regained += back;
    return { ...hd, remaining: (hd.remaining ?? 0) + back };
  });
  if (!sheet.hitDice) delete out.hitDice;
  if (regained) changes.push(`Hit dice regained: ${regained}`);
}
