// Added for Mistwarden on 2026-12-05.
/**
 * A token linked to a character carries the conditions the character's sheet
 * records, and the sheet is where they are kept.
 *
 * A player character had two lists that never met: the token's `conditions`,
 * drawn as badges on the map, and the sheet's, which the rules read (Poisoned
 * and exhaustion cancel advantage on initiative). A player ticking Poisoned
 * showed nothing on the map; the GM marking it on the token left the sheet
 * wrong. Now, for a token "coupled" to its sheet:
 *
 * - the token's conditions are the sheet's, then the token's own others (5E
 *   effects such as Blessed, and conditions typed by hand), which the sheet
 *   cannot hold;
 * - a change to a condition the sheet records, made on the token, is written
 *   to the sheet, under the sheet's row lock, in the transaction that writes
 *   the token (`conditionsThroughSheet`);
 * - a change on the sheet is written to every token coupled to it
 *   (`tokensFollowSheetConditions`).
 *
 * The token keeps a copy rather than being worked out each time it is sent,
 * as it keeps a copy of the character's picture and darkvision: tokens leave
 * the server by many paths, each filtering them per recipient, and a copy
 * goes through all of them as any other field does, hidden, obscured and
 * out-of-sight tokens included.
 *
 * Coupled: the token names a 5E or Horror d100 character of the map's own
 * campaign whose owner is still a member (characterInCampaign). Any other
 * token keeps its conditions as before. Fantasy d20 sheets keep conditions as
 * free text the token editor does not list, so they are not coupled.
 */

import type { Character, Map as MapRow, Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { sheetAsRead } from '../legacy/sheetConversion';
import { HORROR_D100_CONDITION_LABELS } from '../validators/game-systems/horrorD100Sheet.schema';
import { characterInCampaign } from './characterCampaign';
import { withMapsLocked } from './mapTokens';
import { withinExhaustion } from './travelFields';
import { readJsonObject, readTokens, toJson } from './prisma-json';
import { collectModifiers, strongestSense } from './rules/effects/evaluate';
import { MAGICAL_SLEEP, readEffects, type Effect } from './rules/effects/model';
import { traitModifiers } from './rules/creatureTraits';
import { srdSpellEffect } from './rules/effects/srdSpells';
import { TokenSightRadiusSchema } from '../validators/tokens';

/**
 * The fifteen 5E conditions, as the token editor lists them
 * (FIFTH_EDITION_CONDITIONS in frontend/src/utils/conditions.ts; a test holds
 * the two to the same names). The sheet ticks fourteen of them by name in
 * lower case and keeps exhaustion as a level, which a token shows as Exhausted.
 * Rules reference: SRD 5.1, "Appendix PH-A: Conditions".
 */
export const FIFTH_EDITION_CONDITIONS: readonly string[] = [
  'Blinded', 'Charmed', 'Deafened', 'Exhausted', 'Frightened', 'Grappled', 'Incapacitated', 'Invisible',
  'Paralyzed', 'Petrified', 'Poisoned', 'Prone', 'Restrained', 'Stunned', 'Unconscious',
];

const EXHAUSTED = 'exhausted';

/** A condition's name however it was typed: trimmed, lower case, straight apostrophes (as conditionKey in the frontend). */
const keyOf = (name: string): string => name.trim().toLowerCase().replace(/[‘’ʼ]/g, "'");

/** The conditions a sheet of this system records, as listed, or null for a system whose sheet is not coupled. */
function listed(gameSystem: string | null): readonly string[] | null {
  if (gameSystem === 'FIFTH_EDITION') return FIFTH_EDITION_CONDITIONS;
  if (gameSystem === 'HORROR_D100') return HORROR_D100_CONDITION_LABELS.map((c) => c.label);
  return null;
}

/** Whether a token linked to a character of this system follows its sheet's conditions. */
export function sheetHasConditions(gameSystem: string | null): boolean {
  return listed(gameSystem) !== null;
}

/** The listed conditions the sheet records, in the list's order. */
export function sheetConditions(gameSystem: string | null, data: unknown): string[] {
  const sheet = readJsonObject(data as Prisma.JsonValue) ?? {};
  if (gameSystem === 'FIFTH_EDITION') {
    const ticked = new Set((Array.isArray(sheet.conditions) ? sheet.conditions : []).filter((c): c is string => typeof c === 'string').map(keyOf));
    // A sheet saved before exhaustion had levels can still hold 'exhausted' among its conditions.
    const exhausted = (typeof sheet.exhaustionLevel === 'number' && sheet.exhaustionLevel > 0) || ticked.has(EXHAUSTED);
    return FIFTH_EDITION_CONDITIONS.filter((name) => (keyOf(name) === EXHAUSTED ? exhausted : ticked.has(keyOf(name))));
  }
  if (gameSystem === 'HORROR_D100') {
    const ticked = readJsonObject(sheet.conditions as Prisma.JsonValue) ?? {};
    return HORROR_D100_CONDITION_LABELS.filter((c) => ticked[c.key] === true).map((c) => c.label);
  }
  return [];
}

/** Of a token's conditions, those the sheet records (as listed, once each) and the others, as they are. */
export function splitConditions(gameSystem: string | null, conditions: readonly string[]): { known: string[]; others: string[] } {
  const byKey = new Map((listed(gameSystem) ?? []).map((name) => [keyOf(name), name]));
  const known = new Set<string>();
  const others: string[] = [];
  for (const condition of conditions) {
    const name = byKey.get(keyOf(condition));
    if (name) known.add(name);
    else others.push(condition);
  }
  return { known: [...known], others };
}

/** Whether two lists hold the same conditions, whatever their order. */
export function sameConditions(a: readonly string[], b: readonly string[]): boolean {
  const set = new Set(a);
  return set.size === new Set(b).size && b.every((c) => set.has(c));
}

/** The token's conditions as its sheet has them: the sheet's, then the token's own others. */
export function tokenConditionsFor(gameSystem: string | null, sheet: unknown, tokenConditions: readonly string[]): string[] {
  return [...sheetConditions(gameSystem, sheet), ...splitConditions(gameSystem, tokenConditions).others];
}

// ── What only the DM sees (2026-12-26) ──
//
// A 5E sheet's `hiddenConditions` (as ticked, lower case) are those of its conditions that hidden effects alone give.
// The server keeps them (services/effectConditions.ts settleSecret); a coupled token carries them as its own
// `hiddenConditions`, so it is sent as any token with DM-only conditions, and no player is sent them on the sheet.

/** The sheet's conditions that only the DM sees, in lower case. */
export function hiddenSheetConditions(data: unknown): string[] {
  const marked = (readJsonObject(data as Prisma.JsonValue) ?? {}).hiddenConditions;
  return Array.isArray(marked) ? marked.filter((c): c is string => typeof c === 'string').map(keyOf) : [];
}

/** The sheet as anyone but the DM reads it: without the conditions only the DM sees, and without saying so. */
export function sheetWithoutHiddenConditions<T>(data: T): T {
  const sheet = readJsonObject(data as Prisma.JsonValue);
  if (!sheet || !('hiddenConditions' in sheet)) return data;
  const hidden = new Set(hiddenSheetConditions(sheet));
  const { hiddenConditions: _dropped, ...rest } = sheet;
  return (Array.isArray(rest.conditions) ? { ...rest, conditions: rest.conditions.filter((c) => typeof c !== 'string' || !hidden.has(keyOf(c))) } : rest) as T;
}

/** The sheet with `hidden` as the conditions only the DM sees: those of them it ticks. */
export function sheetWithHiddenConditions<T>(data: T, hidden: readonly string[]): T {
  const sheet = readJsonObject(data as Prisma.JsonValue);
  if (!sheet || (hidden.length === 0 && !('hiddenConditions' in sheet))) return data;
  const ticked = new Set((Array.isArray(sheet.conditions) ? sheet.conditions : []).filter((c): c is string => typeof c === 'string').map(keyOf));
  const kept = [...new Set(hidden.map(keyOf))].filter((c) => ticked.has(c));
  const { hiddenConditions: _dropped, ...rest } = sheet;
  return (kept.length > 0 ? { ...rest, hiddenConditions: kept } : rest) as T;
}

/**
 * The sheet a save stores: which conditions only the DM sees is the server's to say, whatever was sent. Anyone but
 * the DM was never sent them, so they are put back; one they ticked themselves they know of, and it is seen again.
 */
export function sheetKeepingHiddenConditions<T>(incoming: T, stored: unknown, isGm: boolean): T {
  const sheet = readJsonObject(incoming as Prisma.JsonValue);
  const hidden = hiddenSheetConditions(stored);
  if (!sheet || isGm || hidden.length === 0) return sheetWithHiddenConditions(incoming, hidden);
  const sent = Array.isArray(sheet.conditions) ? sheet.conditions : [];
  const ticked = new Set(sent.filter((c): c is string => typeof c === 'string').map(keyOf));
  const back = hidden.filter((c) => !ticked.has(c));
  return sheetWithHiddenConditions({ ...sheet, conditions: [...sent, ...back] } as T, back);
}

/** A coupled token with its sheet's conditions and the marks of those only the DM sees. */
function tokenWithSheet<T extends { conditions?: string[]; hiddenConditions?: string[] }>(token: T, gameSystem: string | null, sheet: unknown): T {
  const conditions = tokenConditionsFor(gameSystem, sheet, Array.isArray(token.conditions) ? token.conditions : []);
  const { hiddenConditions: _dropped, ...rest } = token;
  const hidden = hiddenTokenConditions(sheet);
  return { ...rest, conditions, ...(hidden.length > 0 && { hiddenConditions: hidden }) } as T;
}

/** The sheet's hidden conditions as its tokens name them. */
export function hiddenTokenConditions(sheet: unknown): string[] {
  const hidden = new Set(hiddenSheetConditions(sheet));
  return sheetConditions('FIFTH_EDITION', sheet).filter((name) => hidden.has(keyOf(name)));
}

/**
 * The sheet with exactly `known` (listed names) as its conditions, and
 * everything else on it as it was. In 5E, Exhausted is the exhaustion level:
 * marked on a sheet at level 0 it becomes level 1, taken off it becomes 0, and
 * a sheet already at a level keeps it.
 */
export function sheetWithConditions(gameSystem: string | null, data: unknown, known: readonly string[]): Record<string, unknown> {
  const sheet = { ...(readJsonObject(data as Prisma.JsonValue) ?? {}) };
  const wanted = new Set(known.map(keyOf));
  if (gameSystem === 'FIFTH_EDITION') {
    const sheetKnown = new Set(FIFTH_EDITION_CONDITIONS.map(keyOf));
    const kept = (Array.isArray(sheet.conditions) ? sheet.conditions : []).filter((c) => typeof c !== 'string' || !sheetKnown.has(keyOf(c)));
    sheet.conditions = [...kept, ...FIFTH_EDITION_CONDITIONS.map(keyOf).filter((key) => key !== EXHAUSTED && wanted.has(key))];
    const level = typeof sheet.exhaustionLevel === 'number' ? sheet.exhaustionLevel : 0;
    if (wanted.has(EXHAUSTED) && !(level > 0)) sheet.exhaustionLevel = 1;
    if (!wanted.has(EXHAUSTED) && level > 0) sheet.exhaustionLevel = 0;
    return withinExhaustion(sheetWithHiddenConditions(sheet, hiddenSheetConditions(sheet)));
  } else if (gameSystem === 'HORROR_D100') {
    const ticked = { ...(readJsonObject(sheet.conditions as Prisma.JsonValue) ?? {}) };
    for (const { key, label } of HORROR_D100_CONDITION_LABELS) ticked[key] = wanted.has(keyOf(label));
    sheet.conditions = ticked;
  }
  return sheet;
}

// ── Condition immunity (Mistwarden, 2026-12-13) ──

/** An effect on the creature, and whether the GM hid it (its name is never told to a player). */
export interface HeldEffect { effect: Effect; hidden?: boolean; sourceTokenId?: string | null; sourceCharacterId?: string | null }

/** Where a creature's condition immunities are read: its 5E sheet, its stat block, the table's effects on it. */
export interface ImmunityInput {
  sheet?: unknown;
  statBlock?: unknown;
  applied?: readonly HeldEffect[];
  /** The creature type of what the conditions come from; left out or null where it is not known: an immunity to some types' alone is not counted then (unsureImmunities). */
  from?: string | null;
}

/** One condition the creature cannot have, and what makes it so. `secret`: a hidden effect is among them. */
export interface ImmuneCondition { condition: string; sources: string[]; secret: boolean; /** What it is immune to, where that is not the condition itself (magical sleep). */ as?: string }

/** "Exhaustion" in a stat block is the token's Exhausted. */
const immunityKey = (name: string): string => {
  const key = keyOf(name).replace(/\.$/, '');
  return key === 'exhaustion' ? EXHAUSTED : key;
};

/** The conditions a stat block's "Condition Immunities" line names ("charmed, exhaustion, poisoned"); text it cannot read is left out. */
export function statBlockConditionImmunities(statBlock: unknown): string[] {
  const text = (readJsonObject(statBlock as Prisma.JsonValue) ?? {}).conditionImmunities;
  if (typeof text !== 'string') return [];
  const known = new Set(FIFTH_EDITION_CONDITIONS.map(keyOf));
  return [...new Set(text.split(/[,;]|\band\b/i).map(immunityKey).filter((key) => known.has(key)))];
}

/**
 * Of `conditions`, those the creature is immune to: a `conditionImmunity`
 * modifier of its sheet (features, items in use, active effects, a hand
 * effect added by an SRD spell's name such as Mind Blank), of the table's
 * effects on it, or its stat block's Condition Immunities or traits. SRD 5.1.
 */
export function immuneConditions(conditions: readonly string[], input: ImmunityInput): ImmuneCondition[] {
  const by = new Map<string, { sources: Set<string>; secret: boolean }>();
  const add = (condition: string, source: string, secret: boolean) => {
    const key = immunityKey(condition);
    const entry = by.get(key) ?? { sources: new Set<string>(), secret: false };
    entry.sources.add(source);
    entry.secret ||= secret;
    by.set(key, entry);
  };
  const hiddenNames = new Set((input.applied ?? []).filter((a) => a.hidden).map((a) => a.effect.name));
  const mods = collectModifiers({ sheet: input.sheet, applied: (input.applied ?? []).map((a) => a.effect) });
  for (const { effectName, modifier } of mods) {
    if (modifier.kind === 'conditionImmunity' && (!modifier.by || (!!input.from && modifier.by.includes(input.from)))) for (const c of modifier.conditions) add(c, effectName, hiddenNames.has(effectName));
  }
  // A hand effect added by name with no modifiers of its own: the SRD spell's immunities (as its damage defenses are read).
  const hand = readJsonObject(input.sheet as Prisma.JsonValue)?.activeEffects;
  for (const raw of Array.isArray(hand) ? hand : []) {
    const entry = readJsonObject(raw as Prisma.JsonValue);
    if (!entry || typeof entry.name !== 'string' || (Array.isArray(entry.modifiers) && entry.modifiers.length > 0)) continue;
    for (const m of srdSpellEffect(entry.name.trim().toLowerCase())?.modifiers ?? []) {
      if (m.kind === 'conditionImmunity' && (!m.by || (!!input.from && m.by.includes(input.from)))) for (const c of m.conditions) add(c, entry.name, false);
    }
  }
  for (const c of statBlockConditionImmunities(input.statBlock)) add(c, 'Stat block', false);
  // A trait's name is the DM's, as the stat block is.
  for (const { effectName, modifier } of traitModifiers(input.statBlock, '')) {
    if (modifier.kind === 'conditionImmunity') for (const c of modifier.conditions) add(c, effectName, true);
  }
  const out: ImmuneCondition[] = [];
  for (const condition of conditions) {
    const entry = by.get(immunityKey(condition));
    if (entry) out.push({ condition, sources: [...entry.sources], secret: entry.secret });
  }
  return out;
}

/** What would keep these conditions off if they came from a creature of one type (Protection from Evil and Good), where that type is not known: the DM's to say. */
export function unsureImmunities(conditions: readonly string[], input: ImmunityInput): Array<{ condition: string; source: string; by: string[] }> {
  if (input.from) return [];
  return collectModifiers({ sheet: input.sheet, applied: (input.applied ?? []).map((a) => a.effect) }).flatMap(({ effectName, modifier: m }) =>
    (m.kind === 'conditionImmunity' && m.by ? conditions.filter((c) => m.conditions.some((k) => immunityKey(k) === immunityKey(c))).map((condition) => ({ condition, source: effectName, by: m.by! })) : []));
}

/**
 * `immuneConditions` of an effect's own `conditions`: one it gives as magical sleep only (a `condition` modifier marked
 * `sleep`) is refused by a creature that magic cannot put to sleep too (SRD 5.1, Fey Ancestry).
 */
export function effectImmunities(effect: Pick<Effect, 'modifiers'>, conditions: readonly string[], input: ImmunityInput): ImmuneCondition[] {
  const immune = immuneConditions(conditions, input);
  const gives = (condition: string, sleep: boolean) => effect.modifiers.some((m) => m.kind === 'condition' && m.condition === condition && (m.sleep === true) === sleep);
  const slept = conditions.filter((c) => gives(c, true) && !gives(c, false) && !immune.some((i) => i.condition === c));
  const [awake] = slept.length > 0 ? immuneConditions([MAGICAL_SLEEP], input) : [];
  return awake ? [...immune, ...slept.map((condition) => ({ ...awake, condition, as: MAGICAL_SLEEP }))] : immune;
}

/**
 * Why these conditions are refused, or null when none is: "Immune to
 * Charmed (Mind Blank)". With `reveal` false (a player, who may not know
 * a hidden effect or a stat block) only that the creature cannot have it.
 */
export function immunityRefusal(immune: readonly ImmuneCondition[], reveal: boolean): string | null {
  if (immune.length === 0) return null;
  const label = (c: string) => FIFTH_EDITION_CONDITIONS.find((name) => keyOf(name) === immunityKey(c)) ?? c;
  const told = immune.map((i) => (reveal || (!i.secret && !i.sources.includes('Stat block')) ? `${label(i.as ?? i.condition)} (${i.sources.join(', ')})` : label(i.as ?? i.condition)));
  return `Immune to ${told.join(', ')}: the condition was not set`;
}

/** The table's effects in force on a character, as `immuneConditions` reads them. */
export async function heldEffectsOn(tx: Prisma.TransactionClient | typeof prisma, campaignId: string, target: { characterId: string } | { tokenId: string }): Promise<HeldEffect[]> {
  const rows = await tx.activeEffect.findMany({
    where: { campaignId, pending: false, ...('characterId' in target ? { targetCharacterId: target.characterId } : { targetTokenId: target.tokenId }) },
    // In the order they were put on: without it the database may answer in any, and the dice of an attack roll follow it.
    select: { effect: true, hidden: true, sourceTokenId: true, sourceCharacterId: true }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
  return rows.flatMap(({ effect: stored, ...row }) => (readEffects([stored]) ?? []).map((effect) => ({ effect, ...row })));
}

/** What a coupled token needs of its character. */
export type CoupledCharacter = Pick<Character, 'id' | 'userId' | 'campaignId' | 'gameSystem'>;

/** The character a token in `campaignId` is coupled to (see the top of this file), or null. */
export async function coupledCharacter(characterId: string | null | undefined, campaignId: string): Promise<CoupledCharacter | null> {
  if (!characterId) return null;
  const character = await prisma.character.findUnique({
    where: { id: characterId },
    select: { id: true, userId: true, campaignId: true, gameSystem: true },
  });
  if (!character || !sheetHasConditions(character.gameSystem)) return null;
  return (await characterInCampaign(character, campaignId)) ? character : null;
}

/**
 * Inside a map write's transaction: the conditions a coupled token is to
 * carry when `requested` is written to it, with the sheet made to record the
 * listed ones among them first, under the sheet's row lock. `merge` keeps
 * what the sheet already records as well (a new token must not clear its
 * sheet). Refused, and nothing written, when the sheet would change and
 * `maySetSheet` is false: who may change a sheet's conditions is who may
 * change the sheet, the owner and the GM.
 */
export async function conditionsThroughSheet(
  tx: Prisma.TransactionClient,
  character: CoupledCharacter,
  requested: readonly string[],
  options: { merge?: boolean; maySetSheet: boolean; isGm?: boolean }
): Promise<{ conditions: string[]; hidden: string[]; written: Character | null } | { refused: true; reason?: string }> {
  await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${character.id} FOR UPDATE`;
  const fresh = await tx.character.findUniqueOrThrow({ where: { id: character.id }, select: { data: true } });
  // A Horror d100 sheet still in the shape before 1.7.0 is converted, and stored converted.
  const sheet = sheetAsRead(character.gameSystem, fresh.data);
  const before = sheetConditions(character.gameSystem, sheet);
  const { known, others } = splitConditions(character.gameSystem, requested);
  const wanted = options.merge ? [...new Set([...before, ...known])] : known;
  if (sameConditions(before, wanted)) return { conditions: [...before, ...others], hidden: hiddenTokenConditions(sheet), written: null };
  if (!options.maySetSheet) return { refused: true };
  // A condition the creature is immune to is refused, with the reason (Mind Blank: charmed). Only one it does not have yet.
  const added = wanted.filter((c) => !before.includes(c));
  if (added.length > 0 && character.gameSystem === 'FIFTH_EDITION' && character.campaignId) {
    const applied = await heldEffectsOn(tx, character.campaignId, { characterId: character.id });
    const reason = immunityRefusal(immuneConditions(added, { sheet, applied }), options.isGm === true);
    if (reason) return { refused: true, reason };
  }
  const data = sheetWithConditions(character.gameSystem, sheet, wanted);
  const written = await tx.character.update({ where: { id: character.id }, data: { data: toJson(data) } });
  return { conditions: [...sheetConditions(character.gameSystem, data), ...others], hidden: hiddenTokenConditions(data), written };
}

/**
 * After a character's sheet changed: every token coupled to it, on each map
 * of its campaign, carries the sheet's conditions as they are now, each map
 * rewritten under its lock with the sheet read afresh there. Answers the ids
 * of the maps written; the caller tells the table (`tokensChanged`).
 */
export async function tokensFollowSheetConditions(characterId: string): Promise<string[]> {
  const bound = await boundMaps(characterId);
  if (!bound) return [];
  const { character, mapIds } = bound;
  const written: string[] = [];
  for (const id of mapIds) {
    const changed = await withMapsLocked([id], async (tx) => {
      const map = await tx.map.findUniqueOrThrow({ where: { id }, select: { tokens: true } });
      const fresh = await tx.character.findUnique({ where: { id: characterId }, select: { data: true } });
      if (!fresh) return false;
      const sheet = sheetAsRead(character.gameSystem, fresh.data);
      let any = false;
      const tokens = readTokens(map.tokens).map((token) => {
        if (token?.characterId !== characterId) return token;
        const next = tokenWithSheet(token, character.gameSystem, sheet);
        if (sameConditions(Array.isArray(token.conditions) ? token.conditions : [], next.conditions) && sameConditions(token.hiddenConditions ?? [], next.hiddenConditions ?? [])) return token;
        any = true;
        return next;
      });
      if (any) await tx.map.update({ where: { id }, data: { tokens: toJson(tokens) } });
      return any;
    });
    if (changed) written.push(id);
  }
  return written;
}

/** A coupled character and the ids of its campaign's maps holding a token of it, or null when it is not coupled. */
async function boundMaps(characterId: string): Promise<{ character: CoupledCharacter; mapIds: string[] } | null> {
  const character = await prisma.character.findUnique({
    where: { id: characterId },
    select: { id: true, userId: true, campaignId: true, gameSystem: true },
  });
  if (!character?.campaignId || !sheetHasConditions(character.gameSystem)) return null;
  if (!(await characterInCampaign(character, character.campaignId))) return null;
  const maps = await prisma.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM "Map"
    WHERE "campaignId" = ${character.campaignId} AND tokens @> ${JSON.stringify([{ characterId }])}::jsonb
  `;
  return { character, mapIds: maps.map((m) => m.id) };
}

/**
 * A character that has just become coupled to tokens already on its
 * campaign's maps (assigned to the campaign, its owner back in it): the
 * sheet takes every listed condition those tokens carry, then they carry the
 * sheet's, as the migration did once for every pair. Nothing is removed.
 * Answers the ids of the maps written, as tokensFollowSheetConditions.
 */
export async function reconcileSheetConditions(characterId: string): Promise<string[]> {
  const bound = await boundMaps(characterId);
  if (!bound || bound.mapIds.length === 0) return [];
  const { character, mapIds } = bound;
  const maps = await prisma.map.findMany({ where: { id: { in: mapIds } }, select: { tokens: true } });
  const carried = maps.flatMap((map) => readTokens(map.tokens))
    .filter((token) => token?.characterId === characterId && Array.isArray(token.conditions))
    // One only the DM sees was an effect's, which is over.
    .flatMap((token) => { const hidden = new Set((token.hiddenConditions ?? []).map(keyOf)); return splitConditions(character.gameSystem, token.conditions.filter((c) => !hidden.has(keyOf(c)))).known; });
  if (carried.length > 0) {
    await prisma.$transaction((tx) => conditionsThroughSheet(tx, character, carried, { merge: true, maySetSheet: true }));
  }
  return tokensFollowSheetConditions(characterId);
}

// ---------------------------------------------------------------------------
// Sight from effects (Mistwarden, 2026-12-13)
// ---------------------------------------------------------------------------
//
// A Darkvision spell on a creature gives its token sight in the dark while it
// lasts. Like the sheet's darkvision, the token keeps a copy: its own field,
// `effectSightRadius` (grid squares), never `sightRadius`, so the GM's number
// and the sheet's stay as they are and ending the effect needs no undo. The
// sight that counts is the farther of the two (visibilityRule.ts sightSquares),
// both where the server decides what to send (spirit-layer.ts) and in the
// `sightRadius` a controller is sent (tokenMask.ts). Written each time the
// table's effects change (services/effectFollow.ts), from the rows in force on
// the token and on the character it is bound to.

/** The sight in squares these effects give a token on a map of `feetPerSquare`: the strongest darkvision, within the token schema's bounds. 0 for none. `holder`: the creature as far as it is known (strongestSense). */
export function effectSightSquares(effects: readonly Effect[] | undefined, feetPerSquare: number | null | undefined, holder?: unknown): number {
  const feet = strongestSense(effects, 'darkvision', holder);
  if (feet <= 0) return 0;
  return Math.min(TokenSightRadiusSchema.maxValue ?? 200, feet / (feetPerSquare || 5));
}

/** The rows in force on creatures, as read for sight: what targets a token and what targets a character. */
export interface EffectTargets {
  byToken: ReadonlyMap<string, Effect[]>;
  byCharacter: ReadonlyMap<string, Effect[]>;
}

/** Rows of the ActiveEffect table (in force) grouped by their target, each read through readEffects. */
export function effectTargets(rows: ReadonlyArray<{ targetTokenId?: string | null; targetCharacterId?: string | null; effect: unknown }>): EffectTargets {
  const byToken = new Map<string, Effect[]>();
  const byCharacter = new Map<string, Effect[]>();
  for (const row of rows) {
    const effects = readEffects([row.effect]) ?? [];
    if (effects.length === 0) continue;
    if (row.targetTokenId) byToken.set(row.targetTokenId, [...(byToken.get(row.targetTokenId) ?? []), ...effects]);
    if (row.targetCharacterId) byCharacter.set(row.targetCharacterId, [...(byCharacter.get(row.targetCharacterId) ?? []), ...effects]);
  }
  return { byToken, byCharacter };
}

/**
 * The tokens with `effectSightRadius` as the effects on them give it: set
 * where an effect gives sight, removed where none does. `changed` says
 * whether any token differs from what it was.
 */
export function tokensWithEffectSight<T extends { id: string; characterId?: string | null; effectSightRadius?: number }>(
  tokens: readonly T[],
  targets: EffectTargets,
  feetPerSquare: number | null | undefined
): { tokens: T[]; changed: boolean } {
  let changed = false;
  const next = tokens.map((token) => {
    if (!token || typeof token !== 'object') return token;
    const effects = [...(targets.byToken.get(token.id) ?? []), ...(token.characterId ? targets.byCharacter.get(token.characterId) ?? [] : [])];
    const { conditions, hp } = token as { conditions?: unknown; hp?: { current?: unknown; max?: unknown } | null };
    const sight = effectSightSquares(effects, feetPerSquare, { conditions, hp: { current: hp?.current, maximum: hp?.max } });
    if ((token.effectSightRadius ?? 0) === sight) return token;
    changed = true;
    if (sight > 0) return { ...token, effectSightRadius: sight };
    const { effectSightRadius: _dropped, ...rest } = token;
    return rest as T;
  });
  return { tokens: next, changed };
}

/**
 * Every token of the campaign's maps carries the sight its effects in force
 * give, each map rewritten under its lock with the rows and tokens read
 * afresh there. Answers the maps written, for the caller to send again.
 */
export async function tokensFollowEffectSight(campaignId: string): Promise<MapRow[]> {
  const readRows = (tx: Prisma.TransactionClient | typeof prisma) =>
    tx.activeEffect.findMany({ where: { campaignId, pending: false }, select: { targetTokenId: true, targetCharacterId: true, effect: true } });
  const rows = await readRows(prisma);
  const first = effectTargets(rows);
  // Only a map with a creature an effect is on, or with one that still carries such a sight, can change: the tokens of a campaign's other scenes,
  // of which there may be hundreds, are not read.
  const on = (field: 'targetTokenId' | 'targetCharacterId') => [...new Set(rows.flatMap((r) => r[field] ?? []))];
  const concerned = await prisma.$queryRaw<Array<{ id: string }>>`
    SELECT m.id FROM "Map" m WHERE m."campaignId" = ${campaignId} AND jsonb_typeof(m."tokens") = 'array' AND EXISTS (
      SELECT 1 FROM jsonb_array_elements(m."tokens") t
      WHERE jsonb_exists(t, 'effectSightRadius') OR t->>'id' = ANY(${on('targetTokenId')}::text[]) OR t->>'characterId' = ANY(${on('targetCharacterId')}::text[]))`;
  const maps = concerned.length === 0 ? [] : await prisma.map.findMany({ where: { id: { in: concerned.map((m) => m.id) } }, select: { id: true, tokens: true, feetPerSquare: true } });
  const written: MapRow[] = [];
  for (const map of maps) {
    // Only a map whose tokens would change is locked and rewritten.
    if (!tokensWithEffectSight(readTokens(map.tokens), first, map.feetPerSquare).changed) continue;
    const row = await withMapsLocked([map.id], async (tx) => {
      const fresh = await tx.map.findUnique({ where: { id: map.id }, select: { tokens: true, feetPerSquare: true } });
      if (!fresh) return null;
      const next = tokensWithEffectSight(readTokens(fresh.tokens), effectTargets(await readRows(tx)), fresh.feetPerSquare);
      return next.changed ? tx.map.update({ where: { id: map.id }, data: { tokens: toJson(next.tokens) } }) : null;
    });
    if (row) written.push(row);
  }
  return written;
}
