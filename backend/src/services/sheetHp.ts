// Added for Mistwarden on 2026-12-18.
// ============================================
// Who may read a character sheet, and its hit points, and the sends that follow.
//
// Whole: the GM, the sheet's owner, every member for a sheet a player owns
// (a PC), and a player controlling a token bound to it on the map the table
// is shown (the GM handed them that creature to play). Anyone else gets nothing of an NPC sheet (no `character.updated`, a
// 404 for its GET, not in the roster or the campaign's list) but its hit
// points, as below (Mistwarden, 2026-12-18, L3).
//
// Hit points:
// The GM always; the sheet's owner always; every member for a sheet a player
// owns (a PC: the table sees each other's). A sheet with no player owner (an
// NPC or creature the GM keeps) goes to a non-GM only where the token rule
// already sends them the hit points of a token bound to it (sentTokenHp in
// services/effects.ts: its controller, or everyone once the GM turns the bar
// on). A bound token keeps no hit points of its own (`hp` null, damage.ts
// sends a hit on one to the sheet), so the token cannot carry them instead.
// One exception, 2026-12-25: a token whose name is hidden does not name its
// sheet, so its copy carries the sheet's numbers (tokenSheetIdsSentTo) and
// nothing goes by the sheet's id on its account (`named` below).
//
// "Hit points" are the current, maximum and temporary hit points, the death
// saves and the hit dice. A reader the rule keeps them from is sent no
// `character.hp.updated` and no `deathSave.result` at all (a numberless event
// would still say the creature was hit).
//
// Which numbers they are sent: the maximum with the effects in force, the real
// one to the GM; a player's leaves out the effects hidden from the players, and
// their current hit points stop at it (hitPointsSent, 2026-12-22).
// ============================================

import type { GameSystem, Prisma } from '@prisma/client';
import type { Server } from 'socket.io';
import { prisma } from '../config/database';
import type { AuthenticatedFields } from '../websocket/auth';
import { bestEffort, campaignSockets, stillInCampaign } from '../websocket/utils';
import { resendHiddenNameHp, type Token } from '../websocket/shared';
import { inForce, nameKept, seenBy, sentTokenHp, type Seen } from './effects';
import { extractCharacterHp, type CharacterHpInfo } from '../utils/characterHp';
import { withConcentrationSave } from '../utils/concentrationSaves';
import { characterForReader } from '../utils/gmNotes';
import { rollSheet } from '../utils/logVisibility';
import { readJsonObject } from '../utils/prisma-json';
import { sheetAsRead } from '../legacy/sheetConversion';
import { collectModifiers, hpMaxBonus } from '../utils/rules/effects/evaluate';
import { readEffects } from '../utils/rules/effects';
import { exhaustionLevel, exhaustionRuleOf, type ExhaustionRule } from '../utils/rules/fifthEdition';
import { effectiveMaxHitPoints } from '../utils/rules/hitPoints';
import { tokenSentTo } from '../utils/tokenMask';
import type { SheetIdSent } from '../utils/spirit-layer';
import { tokenDisplayName, UNKNOWN_CREATURE } from '../utils/tokenDisplayName';
import type { NamedTo } from './dice';

/** Who reads: a socket's or a request's user and campaign role. */
export interface HpReader { userId?: string; role?: string }
/** A sheet as the rule reads it: its id, its owner, and its mark (Character.npc), read from the database where left out. */
export interface HpSheet { id: string; userId: string; npc?: boolean | null }

/** Whether `reader` may read `sheet`'s hit points; built by sheetHpRule for the sheets and readers given to it. */
export type SheetHpRule = (reader: HpReader, sheet: HpSheet) => boolean;

/** What `reader` may know of `sheet`, read once by sheetReadRule. */
export interface SheetReadRule {
  /** The whole sheet: the GM, its owner, every member for a PC, and a player controlling a token bound to it on the map shown. */
  whole: SheetHpRule;
  /** Its hit points, death saves and hit dice: `whole`, or a token bound to it is sent to them with its hit points. */
  hp: SheetHpRule;
  /** `hp` where the hit points go by the sheet's id: `whole`, or such a token whose name they may know (a hidden name is not told by the sheet). */
  named: SheetHpRule;
  /** `whole`, or a token bound to it is sent to them (seenBy), so a change to its tokens is theirs to see. */
  seen: SheetHpRule;
}

/**
 * The rule for these sheets and readers in the campaign, read once: which
 * sheets are PCs (Character.npc false; a sheet not marked yet, null, by its
 * owner being a PLAYER member, as sendHpUpdated always judged it), and, only where a non-GM asks about an NPC sheet they do not own, what
 * the map sends them (seenBy). A non-GM who is not the owner gets nothing of
 * an NPC sheet but its hit points, and those only where `hp` holds. `sight`: seenBy of these readers, where the caller has read it.
 */
export async function sheetReadRule(campaignId: string, sheets: readonly HpSheet[], readers: readonly HpReader[], sight?: Map<string, Seen>): Promise<SheetReadRule> {
  // The mark, read once for the sheets the caller did not give it for. It is the mark of the sheet's own campaign: one
  // gone from the database, or now in another campaign (its tokens left here), is judged unmarked.
  const unread = sheets.filter((s) => s.npc === undefined).map((s) => s.id);
  const stored = new Map(
    unread.length === 0 ? [] : (await prisma.character.findMany({ where: { id: { in: unread }, campaignId }, select: { id: true, npc: true } })).map((c) => [c.id, c.npc] as const),
  );
  const markOf = (s: HpSheet) => (s.npc === undefined ? stored.get(s.id) ?? null : s.npc);
  const owners = [...new Set(sheets.filter((s) => markOf(s) === null).map((s) => s.userId))];
  const pcOwners = new Set(
    owners.length === 0
      ? []
      : (await prisma.campaignMembership.findMany({ where: { campaignId, userId: { in: owners }, role: 'PLAYER' }, select: { userId: true } })).map((m) => m.userId),
  );
  const pcSheets = new Set(sheets.filter((s) => { const npc = markOf(s); return npc === null ? pcOwners.has(s.userId) : !npc; }).map((s) => s.id));
  const npcSheets = new Set(sheets.filter((s) => !pcSheets.has(s.id)).map((s) => s.id));
  const asking = new Map<string, string>();
  for (const r of readers) {
    if (!r.userId || r.role === 'GM') continue;
    if (sheets.some((s) => npcSheets.has(s.id) && s.userId !== r.userId)) asking.set(r.userId, r.role ?? 'SPECTATOR');
  }
  const seen = asking.size === 0 ? new Map<string, Seen>() : sight ?? await seenBy(campaignId, [...asking].map(([userId, role]) => ({ userId, role })));
  // Per reader, the NPC sheets a token sent to them with its hit points is bound to, and those a token they control is
  // bound to: the GM handed them that creature to play, so they read its sheet as its owner does.
  const viaToken = new Map<string, Set<string>>();
  const viaName = new Map<string, Set<string>>();
  const viaControl = new Map<string, Set<string>>();
  for (const [userId, s] of seen) {
    const ids = new Set<string>();
    const names = new Set<string>();
    const played = new Set<string>();
    for (const tokenId of s.tokenIds) {
      const characterId = s.raw.get(tokenId)?.characterId;
      if (!characterId || !npcSheets.has(characterId)) continue;
      if (sentTokenHp(s, tokenId)) {
        ids.add(characterId);
        if (!nameKept(s, tokenId)) names.add(characterId);
      }
      if (s.controlled.has(tokenId)) played.add(characterId);
    }
    viaToken.set(userId, ids);
    viaName.set(userId, names);
    viaControl.set(userId, played);
  }
  const whole: SheetHpRule = (reader, sheet) =>
    reader.role === 'GM'
    || (!!reader.userId && reader.userId === sheet.userId)
    || pcSheets.has(sheet.id)
    || (!!reader.userId && viaControl.get(reader.userId)?.has(sheet.id) === true);
  return {
    whole,
    hp: (reader, sheet) => whole(reader, sheet) || (!!reader.userId && viaToken.get(reader.userId)?.has(sheet.id) === true),
    named: (reader, sheet) => whole(reader, sheet) || (!!reader.userId && viaName.get(reader.userId)?.has(sheet.id) === true),
    seen: (reader, sheet) => whole(reader, sheet) || (!!reader.userId && seen.get(reader.userId)?.characterIds.has(sheet.id) === true),
  };
}

/** The ids of the campaign's sheets `reader` may read whole, for membershipForReader where no sheets are loaded. */
export async function readableSheetIds(campaignId: string, reader: HpReader): Promise<Set<string>> {
  const sheets = await prisma.character.findMany({ where: { campaignId }, select: { id: true, userId: true, npc: true } });
  const rule = await sheetReadRule(campaignId, sheets, [reader]);
  return new Set(sheets.filter((s) => rule.whole(reader, s)).map((s) => s.id));
}

/** sheetReadRule's answer for the hit points alone. */
export async function sheetHpRule(campaignId: string, sheets: readonly HpSheet[], readers: readonly HpReader[]): Promise<SheetHpRule> {
  return (await sheetReadRule(campaignId, sheets, readers)).hp;
}

/** Whether every member reads the sheet whole (a PC), so what the table is shown of it, a roll made from it, may name it. */
export async function sheetReadByAll(campaignId: string, sheet: HpSheet): Promise<boolean> {
  return (await sheetReadRule(campaignId, [sheet], [])).whole({}, sheet);
}

/** Whether anyone but the GMs reads the sheet whole: a PC, an NPC sheet that is a player's own or whose token a player controls. */
export async function sheetReadByPlayers(campaignId: string, sheet: HpSheet): Promise<boolean> {
  const readers = await prisma.campaignMembership.findMany({ where: { campaignId, role: { not: 'GM' } }, select: { userId: true, role: true } });
  const { whole } = await sheetReadRule(campaignId, [sheet], readers);
  return readers.some((r) => whole(r, sheet));
}

/**
 * For each of `readers`, which of these sheets a token bound to one may name to them (its `characterId`,
 * utils/spirit-layer.ts tokenForRecipient): those they read whole (sheetReadRule `whole`), and those whose hit points
 * they are sent by its id (`named`: a token bound to it has its bar on, and no hidden name), since `character.hp.updated`
 * names the sheet to them anyway and their map reads the bar from it. A token with a hidden name names it to neither
 * (tokenSentTo), but to the sheet's own owner (`owns`). A sheet gone from the campaign names itself to nobody. The GM is sent every
 * token whole and is not asked. Mistwarden, 2026-12-18.
 */
export async function sheetIdsSentTo(
  campaignId: string,
  readers: readonly HpReader[],
  characterIds: Iterable<string | null | undefined>,
): Promise<(reader: HpReader) => SheetIdSent> {
  const ids = [...new Set([...characterIds].filter((id): id is string => !!id))];
  const asking = readers.filter((r) => r.role !== 'GM');
  if (ids.length === 0 || asking.length === 0) return () => () => false;
  const sheets = await prisma.character.findMany({ where: { id: { in: ids }, campaignId }, select: { id: true, userId: true, npc: true } });
  const byId = new Map(sheets.map((s) => [s.id, s]));
  const rule = await sheetReadRule(campaignId, sheets, asking);
  return (reader) => Object.assign((characterId: string) => {
    const sheet = byId.get(characterId);
    return !!sheet && rule.named(reader, sheet);
  }, { owns: (characterId: string) => !!reader.userId && byId.get(characterId)?.userId === reader.userId });
}

/** sheetIdsSentTo for the tokens given, as each reader is sent them, with the hit points of the sheets behind a hidden name (utils/spirit-layer.ts tokenForRecipient `hpOf`). */
export async function tokenSheetIdsSentTo(
  campaignId: string,
  readers: readonly HpReader[],
  tokens: readonly { characterId?: string | null; nameHidden?: boolean }[],
): Promise<(reader: HpReader) => SheetIdSent> {
  const sentTo = await sheetIdsSentTo(campaignId, readers, tokens.map((t) => t.characterId));
  const behind = [...new Set(tokens.flatMap((t) => (t.nameHidden === true && t.characterId ? [t.characterId] : [])))];
  if (behind.length === 0 || readers.every((r) => r.role === 'GM')) return sentTo;
  const sheets = await prisma.character.findMany({ where: { id: { in: behind }, campaignId }, select: { id: true, gameSystem: true, data: true } });
  const hpFor = await hitPointsSent(campaignId, sheets);
  return (reader) => Object.assign(sentTo(reader), { hpOf: (characterId: string) => hpFor(characterId, false) });
}

/**
 * The name of a token bound to the sheet `characterId` as each of `readers` is sent it (tokenSentTo), under the reader's
 * user id; "Unknown creature" where they are sent none. What a reader who may not read the sheet whole is called the
 * creature by, in place of the sheet's name. `tokenId` names the token (a roll made for it); otherwise the first bound
 * token sent to them, with its hit points where `withHp`.
 */
export async function tokenNamesSentTo(
  campaignId: string,
  readers: readonly HpReader[],
  characterId: string,
  opts: { tokenId?: string; withHp?: boolean; sight?: Map<string, Seen> } = {},
): Promise<Map<string, string>> {
  const asking = new Map(readers.flatMap((r) => (r.userId ? [[r.userId, r.role ?? 'SPECTATOR'] as const] : [])));
  const seen = opts.sight ?? await seenBy(campaignId, [...asking].map(([userId, role]) => ({ userId, role })));
  const names = new Map<string, string>();
  for (const userId of asking.keys()) {
    const s = seen.get(userId);
    const id = s && (opts.tokenId
      ? s.tokenIds.has(opts.tokenId) ? opts.tokenId : undefined
      : [...s.tokenIds].find((t) => s.raw.get(t)?.characterId === characterId && (!opts.withHp || sentTokenHp(s, t))));
    const raw = s && id ? s.raw.get(id) : undefined;
    names.set(userId, raw && s ? tokenDisplayName(tokenSentTo(raw, s.controlled.has(raw.id), false, true)) : UNKNOWN_CREATURE);
  }
  return names;
}

/** What one member may know of a creature acting from a sheet (creatureToldTo). */
export interface CreatureTold {
  /** They may read the sheet. */
  whole: boolean;
  /** They are sent its token and drawn it (effects.ts seenBy), as a shape too (`sent`), and by name (`named`). */
  sent: boolean;
  named: boolean;
  /** The name of its token as they are sent it (tokenNamesSentTo). */
  name: string;
}

/** What each member, GMs aside, may know of the creature acting from this sheet now, under their user id; the map read once for all of it. */
export async function creatureToldTo(campaignId: string, sheet: HpSheet, tokenId?: string): Promise<Map<string, CreatureTold>> {
  const members = await prisma.campaignMembership.findMany({ where: { campaignId, role: { not: 'GM' } }, select: { userId: true, role: true } });
  const sight = await seenBy(campaignId, members);
  const rule = await sheetReadRule(campaignId, [sheet], members, sight);
  const names = await tokenNamesSentTo(campaignId, members, sheet.id, { tokenId, sight });
  return new Map(members.map((member) => {
    const s = sight.get(member.userId);
    const its = (id: string) => (tokenId ? id === tokenId : s!.raw.get(id)?.characterId === sheet.id);
    return [member.userId, {
      whole: rule.whole(member, sheet), sent: [...(s?.sent ?? [])].some(its), named: [...(s?.tokenIds ?? [])].some(its), name: names.get(member.userId) ?? UNKNOWN_CREATURE,
    }] as const;
  }));
}

/** Whether a token on any of the campaign's maps is bound to this sheet, one being prepared included. */
export async function hasToken(campaignId: string, characterId: string): Promise<boolean> {
  return (await prisma.map.count({ where: { campaignId, tokens: { array_contains: [{ characterId }] } } })) > 0;
}

/** Whether `reader` may read whole the sheet a stored roll was made from: `readsSheet` of utils/logVisibility.ts rollAsSentTo, for the history and the AI summary alike. */
export async function rollSheetsRead(campaignId: string, breakdowns: readonly unknown[], reader: HpReader): Promise<(breakdown: unknown) => boolean> {
  const ids = [...new Set(breakdowns.flatMap((b) => rollSheet(b)?.characterId ?? []))];
  const sheets = reader.role === 'GM' || ids.length === 0 ? [] : await prisma.character.findMany({ where: { id: { in: ids }, campaignId }, select: { id: true, userId: true, npc: true } });
  const { whole } = await sheetReadRule(campaignId, sheets, [reader]);
  const read = new Set(sheets.filter((s) => whole(reader, s)).map((s) => s.id));
  return (breakdown) => read.has(rollSheet(breakdown)?.characterId ?? '');
}

/**
 * What a die `giverId` gives is said to be from: the giver's name where every member of the campaign may read the giver's
 * sheet (a PC), else "Unknown creature". The name is stored with the die and outlives who reads the recipient's sheet now.
 */
export async function dieGiverName(campaignId: string, giverId: string): Promise<string> {
  const giver = await prisma.character.findFirst({ where: { id: giverId, campaignId }, select: { id: true, name: true, userId: true, npc: true } });
  return (giver && (await sheetReadByAll(campaignId, giver)) && giver.name.trim().slice(0, 100)) || UNKNOWN_CREATURE;
}

/**
 * A membership row as `reader` is sent it: the sheets it lists only where the
 * rule above lets them read them whole. Given `readable` (the ids the rule
 * lets them read), exactly those; without, by the member's role (a PLAYER
 * member's are PCs, their own are theirs). Another member's NPC sheet ids go
 * to the GM alone.
 */
export function membershipForReader<M extends { userId: string; role: string; characterIds: string[] }>(membership: M, reader: HpReader, readable?: ReadonlySet<string>): M {
  if (reader.role === 'GM' || membership.userId === reader.userId) return membership;
  if (readable) return { ...membership, characterIds: membership.characterIds.filter((id) => readable.has(id)) };
  if (membership.role === 'PLAYER') return membership;
  return { ...membership, characterIds: [] };
}

/** A socket's user and campaign role, as the rule reads a reader. */
export const readerOf = (s: unknown): HpReader => {
  const { userId, role } = s as AuthenticatedFields;
  return { userId, role };
};

/**
 * Send `event` about a character's hit points to each socket of the campaign
 * that may read them, as `payloadFor` builds it for that reader (`whole`:
 * they also read the sheet whole, so it may carry more of it than its hit
 * points); nothing to any other, nor to who reads them only on a token whose
 * name is hidden: the event names the sheet (sheetReadRule `named`).
 */
export async function emitToSheetHpReaders(
  io: Server,
  campaignId: string,
  characterId: string,
  event: string,
  payloadFor: (reader: HpReader, whole: boolean) => unknown,
): Promise<void> {
  const sheet = await prisma.character.findUnique({ where: { id: characterId }, select: { id: true, userId: true } });
  if (!sheet) return;
  const sockets = await campaignSockets(io, campaignId);
  const rule = await sheetReadRule(campaignId, [sheet], sockets.map(readerOf));
  for (const s of stillInCampaign(sockets, campaignId)) {
    const reader = readerOf(s);
    if (rule.named(reader, sheet)) s.emit(event, payloadFor(reader, rule.whole(reader, sheet)));
  }
}

/** A sheet as its hit points are read from it. */
interface HpSource { id: string; gameSystem: GameSystem | null; data: unknown }

/**
 * What the sheet and the table's effects in force add to its hit point maximum, below 0 where they lower it (exhaustion 4,
 * evaluate.ts hpMaxTerms): `all` of them (what the rules and the GM go by), and those a player may know of (`known`: none hidden from the players).
 */
export interface HpMaxBonus { all: number; known: number }

/** The campaign's exhaustion rule, read only where one of these sheets is exhausted. */
export async function exhaustionRuleFor(db: Prisma.TransactionClient | typeof prisma, campaignId: string, sheets: readonly unknown[]): Promise<ExhaustionRule | undefined> {
  if (!sheets.some((sheet) => exhaustionLevel((sheet as { exhaustionLevel?: unknown } | null)?.exhaustionLevel) > 0)) return undefined;
  return exhaustionRuleOf((await db.campaign.findUnique({ where: { id: campaignId }, select: { rules: true } }))?.rules);
}

/** Each 5E sheet's HpMaxBonus (Aid: +5), under its id: the table's rows on it and the sheet's own (evaluate.ts hpMaxBonus). Any other system has none. */
export async function hpMaxBonuses(db: Prisma.TransactionClient | typeof prisma, campaignId: string, sheets: readonly HpSource[]): Promise<Map<string, HpMaxBonus>> {
  const fifth = sheets.filter((s) => s.gameSystem === 'FIFTH_EDITION');
  if (fifth.length === 0) return new Map();
  const rows = await db.activeEffect.findMany({ where: { ...inForce(campaignId), targetCharacterId: { in: fifth.map((s) => s.id) } }, select: { effect: true, hidden: true, targetCharacterId: true } });
  const rule = await exhaustionRuleFor(db, campaignId, fifth.map((s) => s.data));
  return new Map(fifth.map(({ id, data }) => {
    const on = rows.filter((r) => r.targetCharacterId === id);
    const bonusOf = (these: typeof rows) => hpMaxBonus(data, collectModifiers({ sheet: data, applied: these.flatMap((r) => readEffects([r.effect]) ?? []) }), rule);
    const all = bonusOf(on);
    return [id, { all, known: on.some((r) => r.hidden) ? bonusOf(on.filter((r) => !r.hidden)) : all }];
  }));
}

/** Current hit points as a player is told them: no higher than the maximum they know, where a hidden effect raises it. */
export const knownCurrentHp = (current: number, storedMax: number, bonus: HpMaxBonus): number =>
  bonus.known < bonus.all ? Math.min(current, effectiveMaxHitPoints(storedMax, bonus.known)) : current;

/**
 * The hit points of these sheets as they are sent, everywhere a number of them goes (`character.hp.updated`, the roster):
 * the maximum with the effects in force, the real one to a GM; anyone else is sent it without the effects hidden from
 * them, and current hit points no higher than that, or the number would tell of the effect. Null for a sheet that keeps none.
 */
export async function hitPointsSent(campaignId: string, sheets: readonly HpSource[]): Promise<(sheetId: string, isGm: boolean) => CharacterHpInfo | null> {
  const read = sheets.map((s) => ({ ...s, data: readJsonObject(sheetAsRead(s.gameSystem, s.data as Prisma.JsonValue)) }));
  const bonuses = await hpMaxBonuses(prisma, campaignId, read);
  const stored = new Map(read.map((s) => [s.id, extractCharacterHp(s.gameSystem, s.data)]));
  return (sheetId, isGm) => {
    const hp = stored.get(sheetId) ?? null;
    const bonus = bonuses.get(sheetId);
    if (!hp || !bonus) return hp;
    return { ...hp, current: isGm ? hp.current : knownCurrentHp(hp.current, hp.max, bonus), max: effectiveMaxHitPoints(hp.max, isGm ? bonus.all : bonus.known) };
  };
}

/** `character.hp.updated`: the sheet's hit points as they are stored now, to each who may read them, as they may (hitPointsSent). `more`: the rest of the payload, for that reader. */
export async function emitHitPoints(io: Server, campaignId: string, characterId: string, more: (reader: HpReader) => Record<string, unknown> = () => ({})): Promise<void> {
  const sheet = await prisma.character.findUnique({ where: { id: characterId }, select: { id: true, gameSystem: true, data: true } });
  if (!sheet) return;
  const hpFor = await hitPointsSent(campaignId, [sheet]);
  await emitToSheetHpReaders(io, campaignId, characterId, 'character.hp.updated', (reader) => ({ characterId, hp: hpFor(characterId, reader.role === 'GM'), ...more(reader) }));
  // A token with a hidden name carries them itself.
  await bestEffort('hit points behind a hidden name', () => resendHiddenNameHp(io, campaignId, characterId));
}

/**
 * The current hit points a player is sent in the whole sheet, where they are not the stored ones: capped as hitPointsSent
 * caps them. Null where the sheet goes out as it is (the maximum in it is the stored one, which no effect changes).
 */
export async function cappedForPlayers(campaignId: string | null, sheet: HpSource): Promise<number | null> {
  const hp = (sheet.data as { hp?: { current?: unknown; maximum?: unknown } } | null)?.hp;
  if (!campaignId || typeof hp?.current !== 'number' || typeof hp.maximum !== 'number') return null;
  const bonus = (await hpMaxBonuses(prisma, campaignId, [sheet])).get(sheet.id);
  const known = bonus ? knownCurrentHp(hp.current, hp.maximum, bonus) : hp.current;
  return known < hp.current ? known : null;
}

/**
 * A 5E sheet with its current hit points no higher than the maximum `bonus` leaves (exhaustion 4, an item taken off, a
 * sheet stored before either counted). No damage: what is lost to a lower maximum owes no concentration save.
 */
export function withinMaximum<T>(data: T, bonus: number): T {
  const hp = (data as { hp?: { current?: unknown; maximum?: unknown } } | null)?.hp;
  if (typeof hp?.current !== 'number' || typeof hp.maximum !== 'number' || hp.maximum <= 0) return data;
  const max = effectiveMaxHitPoints(hp.maximum, bonus);
  return hp.current > max ? withCurrentHp(data, max) : data;
}

/** A sheet's data with these current hit points; as it is for null (cappedForPlayers). */
export function withCurrentHp<T>(data: T, current: number | null): T {
  const sheet = data as { hp?: Record<string, unknown> };
  return current === null ? data : { ...data, hp: { ...sheet.hp, current } };
}

/**
 * withConcentrationSave where the players are `shown` lower current hit points than the stored ones (cappedForPlayers; null,
 * or no lower, is the plain rule). A change a player typed, and any that leaves 0, counts what they see lost. Any other
 * (`byTable`: the GM's or the app's) counts what was lost, and its save is hidden from the players where that is not what
 * they see. `next` itself where no save is owed.
 */
export function withConcentrationSaveAsShown<T>(stored: unknown, next: T, shown: number | null, byTable: boolean): T {
  const current = (sheet: unknown) => (sheet as { hp?: { current?: unknown } } | null)?.hp?.current;
  const [was, now] = [current(stored), current(next)];
  if (shown === null || typeof was !== 'number' || typeof now !== 'number' || shown >= was) return withConcentrationSave(stored, next);
  if (byTable && now > 0) return withConcentrationSave(stored, next, now !== was);
  const seen = withCurrentHp(next, Math.min(now, shown));
  const owing = withConcentrationSave(withCurrentHp(stored, shown), seen);
  return owing === seen ? next : withCurrentHp(owing, now);
}

/** A sheet as `isGm` or a player is answered it (utils/gmNotes.ts characterForReader), its hit points as a player may know them. */
export async function characterSentTo<C extends { id: string; campaignId: string | null; gameSystem: GameSystem | null; data: Prisma.JsonValue }>(character: C, isGm: boolean, readerId?: string): Promise<C> {
  const sent = characterForReader(character, isGm, readerId);
  return isGm ? sent : { ...sent, data: withCurrentHp(sent.data, await cappedForPlayers(character.campaignId, character)) };
}

/**
 * Whether every token bound to this sheet keeps its name from a player: those they are sent, or, sent none, those on the map
 * and the ones just gone from it (`gone`). An event that names the sheet as such a token changes would tell whose it is.
 * Never from a GM, the sheet's owner or a controller. `by`: seenBy for who may read a name; an event that keeps their page
 * in step goes by what it holds. Mistwarden, 2026-12-25.
 */
async function sheetNameKeptFrom(campaignId: string, sheet: HpSheet, readers: readonly HpReader[], gone: readonly Token[] = [], by = seenBy): Promise<(reader: HpReader) => boolean> {
  const players = new Map(readers.flatMap((r) => (r.userId && r.role !== 'GM' && r.userId !== sheet.userId ? [[r.userId, r.role ?? 'SPECTATOR'] as const] : [])));
  const seen = await by(campaignId, [...players].map(([userId, role]) => ({ userId, role })));
  return ({ userId, role }) => {
    const s = role === 'GM' ? undefined : seen.get(userId ?? '');
    if (!s) return false;
    const bound = [...s.raw.values()].filter((t) => t.characterId === sheet.id);
    const sent = bound.filter((t) => s.tokenIds.has(t.id));
    const judged = sent.length > 0 ? sent : [...bound, ...gone.filter((t) => t.characterId === sheet.id)];
    return judged.length > 0 && judged.every((t) => t.nameHidden === true && !(role === 'PLAYER' && t.controlledBy === userId));
  };
}

/**
 * Who may read the character's name on a public roll made from its sheet that names no token, such as a running effect's save
 * (services/effectClock.ts rollRowSave): not who every token bound to it keeps its name from. Undefined where that is nobody.
 */
export async function sheetNamedTo(campaignId: string, characterId: string): Promise<NamedTo | undefined> {
  // Most sheets stand behind no hidden name: one count, and no sight is worked out.
  if ((await prisma.map.count({ where: { campaignId, tokens: { array_contains: [{ characterId, nameHidden: true }] } } })) === 0) return undefined;
  const sheet = await prisma.character.findFirst({ where: { id: characterId, campaignId }, select: { id: true, userId: true } });
  if (!sheet) return undefined;
  const members = await prisma.campaignMembership.findMany({ where: { campaignId, role: { not: 'GM' } }, select: { userId: true, role: true } });
  const kept = await sheetNameKeptFrom(campaignId, sheet, members, [], seenBy);
  const list = members.filter((m) => !kept(m)).map((m) => m.userId);
  return list.length === members.length ? undefined : { list, all: false };
}

/**
 * The tokens bound to this sheet changed (picture, sight, conditions): the
 * pages that may know refetch the map. Sent without the sheet, and only to
 * whom the rule lets read it or sends a token bound to it; a player who sees
 * none is not told an NPC sheet changed.
 */
export async function emitTokensChanged(io: Server, campaignId: string, sheet: HpSheet): Promise<void> {
  const sockets = await campaignSockets(io, campaignId);
  const rule = await sheetReadRule(campaignId, [sheet], sockets.map(readerOf));
  const kept = await sheetNameKeptFrom(campaignId, sheet, sockets.map(readerOf));
  for (const s of stillInCampaign(sockets, campaignId)) {
    const reader = readerOf(s);
    if (!rule.seen(reader, sheet)) continue;
    // The sheet named only where its tokens may name it (sheetIdsSentTo); anyone else just refetches the map.
    s.emit('character.updated', rule.named(reader, sheet) && !kept(reader) ? { characterId: sheet.id, tokensChanged: true } : { tokensChanged: true });
  }
}

/**
 * `roster.updated` for a sheet whose mark (Character.npc) changed from `before` to `after`: `character.assigned` to
 * whom reads it whole now, `character.unassigned` to whom did before and does not now, nothing to anyone else, so a
 * player never learns the id of a sheet they could not read.
 */
export async function emitSheetMarkChange(io: Server, campaignId: string, sheet: HpSheet, before: boolean | null, after: boolean | null): Promise<void> {
  const sockets = await campaignSockets(io, campaignId);
  const readers = sockets.map(readerOf);
  const [was, is] = await Promise.all([sheetReadRule(campaignId, [{ ...sheet, npc: before }], readers), sheetReadRule(campaignId, [{ ...sheet, npc: after }], readers)]);
  const payload = (action: string) => ({ action, characterId: sheet.id, userId: sheet.userId, campaignId });
  for (const s of stillInCampaign(sockets, campaignId)) {
    const reader = readerOf(s);
    if (is.whole(reader, sheet)) s.emit('roster.updated', payload('character.assigned'));
    else if (was.whole(reader, sheet)) s.emit('roster.updated', payload('character.unassigned'));
  }
}

/**
 * `roster.updated` for a sheet that came, went or was deleted: to whom may
 * read it whole, as the roster lists it. A player is not told the GM made or
 * removed an NPC sheet.
 */
export async function emitSheetRosterChange(io: Server, campaignId: string, sheet: HpSheet, payload: Record<string, unknown>): Promise<void> {
  const sockets = await campaignSockets(io, campaignId);
  const rule = await sheetReadRule(campaignId, [sheet], sockets.map(readerOf));
  for (const s of stillInCampaign(sockets, campaignId)) {
    if (rule.whole(readerOf(s), sheet)) s.emit('roster.updated', payload);
  }
}

/**
 * A token bound to this sheet changed hands (its controller): whoever may now
 * read the sheet whole, the new controller among them, and the controller it
 * was taken from refetch the roster and the campaign's sheets, so "View
 * Character Sheet" comes and goes with the creature they play.
 */
export async function sheetControlChanged(io: Server, campaignId: string, characterId: string, previousController: string | null | undefined): Promise<void> {
  const sheet = await prisma.character.findUnique({ where: { id: characterId }, select: { id: true, userId: true } });
  // A PC's sheet every member reads already: nothing changes for anyone.
  if (!sheet || (await sheetReadByAll(campaignId, sheet))) return;
  const sockets = await campaignSockets(io, campaignId);
  const rule = await sheetReadRule(campaignId, [sheet], sockets.map(readerOf));
  const payload = { action: 'character.controlled', characterId, userId: sheet.userId, campaignId };
  for (const s of stillInCampaign(sockets, campaignId)) {
    const reader = readerOf(s);
    if (rule.whole(reader, sheet) || (!!previousController && reader.userId === previousController)) s.emit('roster.updated', payload);
  }
}

/** The players at the table who are sent this sheet's hit points by its id now (sheetReadRule `named`): taken before a token change, for resendSheetHp. */
export async function sheetHpReaders(io: Server, campaignId: string, characterId: string): Promise<Set<string>> {
  const sheet = await prisma.character.findFirst({ where: { id: characterId, campaignId }, select: { id: true, userId: true } });
  if (!sheet) return new Set();
  const players = (await campaignSockets(io, campaignId)).map(readerOf).filter((r) => r.userId && r.role !== 'GM');
  const may = (await sheetReadRule(campaignId, [sheet], players)).named;
  return new Set(players.filter((r) => may(r, sheet)).map((r) => r.userId as string));
}

/**
 * A token bound to this character now reaches players differently (placed,
 * removed, or its bar, controller, visibility, plane or mask changed). Each
 * player who may now read the sheet's hit points is sent them, so a bar the GM
 * turns on shows the sheet's numbers at once. A player who might read them
 * before the change (`sentBefore`, from sheetHpReaders) and may not now is
 * sent `hp: null`, so their browser drops numbers it kept (a bar turned off,
 * also together with hiding the token, or a token removed). Nobody else is
 * sent anything: not a player who never read them (the id alone would name an
 * NPC sheet a token does not name to them, sheetIdsSentTo), nor the GM, nor
 * who reads the sheet where every token bound to it keeps its name from them
 * (sheetNameKeptFrom; `gone`: the tokens that left with this change). `only`: of them, just these members.
 * shortcut: a token that comes into a player's sight on a lit map, or a map switch, sends nothing here: they see the sheet's hit points from its next change or roster fetch, and keep old ones until then; hook the per-player map send if that ever matters.
 */
export async function resendSheetHp(io: Server, campaignId: string, characterId: string, sentBefore: ReadonlySet<string> = new Set(), gone: readonly Token[] = [], only?: ReadonlySet<string>): Promise<void> {
  const character = await prisma.character.findUnique({ where: { id: characterId }, select: { id: true, userId: true, gameSystem: true, data: true } });
  if (!character) return;
  const hp = (await hitPointsSent(campaignId, [character]))(characterId, false);
  if (!hp) return;
  const sockets = await campaignSockets(io, campaignId);
  const may = (await sheetReadRule(campaignId, [character], sockets.map(readerOf))).named;
  const kept = await sheetNameKeptFrom(campaignId, character, sockets.map(readerOf), gone);
  for (const s of stillInCampaign(sockets, campaignId)) {
    const reader = readerOf(s);
    if (reader.role === 'GM' || !reader.userId || (only && !only.has(reader.userId))) continue;
    if (may(reader, character)) {
      if (!kept(reader)) s.emit('character.hp.updated', { characterId, hp });
    } else if (sentBefore.has(reader.userId)) s.emit('character.hp.updated', { characterId, hp: null });
  }
}
