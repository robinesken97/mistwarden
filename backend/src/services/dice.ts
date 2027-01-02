/**
 * A dice roll: checked, rolled, stored and sent, for the socket's dice.roll
 * and REST alike.
 *
 * A roll for everyone goes to every member. A secret roll goes to the roller
 * and, as an audit copy (`dice.rolled.secret`), to every other GM; never to
 * a player. Over the socket the roller's copy goes to the socket that rolled;
 * over REST, which has none, to the roller's sockets in this campaign.
 *
 * A roll made for a token (`tokenId` and `mapId`) is named by the token, not
 * by the client: one whose name is kept from the table (tokenPublicName)
 * goes under the placeholder, with the token's own name stored as
 * `realName` and sent to GMs only. A roll for a hidden token (visible:
 * false) is secret unless the request says otherwise.
 *
 * A roll that carries `foretold` spends one of that character's foretold d20s
 * as its first d20 (utils/foretold.ts): a plain d20 test only, never one
 * rolled with advantage or disadvantage, and the value must be in the stored
 * list, which it leaves in the same locked step.
 *
 * A 5E sheet's feature building blocks (rules/fifthEdition.ts, Mistwarden,
 * 2026-12-12) are applied here too, each checked as a foretold value is
 * (utils/featureSpend.ts): `characterId` applies the reroll rules of that
 * character's features to the dice and names them in the purpose;
 * `grantedDie` adds a die granted to the character to the roll and takes it
 * off the sheet; `extraD20` spends a use of a feature to roll one more d20
 * with the roll's modifiers. Whatever a roll spends is spent in the
 * transaction that stores it.
 *
 * A `grantedDie` with `alone` is rolled as a roll of its own, as a dice action's die is, in place of being added to this roll.
 *
 * `dieAction` (Mistwarden, 2026-12-13) is a feature's dice action
 * (rules/fifthEdition.ts DieAction), a roll of its own beside the roll it is
 * for: the server reads the die off the feature and pays its cost (pool
 * points or a use, utils/featureSpend.ts), then rolls that die alone ("add"
 * and "reduce", the log names what it is added to or taken from, and the
 * `kind` says which roll that is), or rolls the d20 test with its d20 counted
 * as 20 ("set20", a plain d20 test as for a foretold d20), or rolls the d20 test again ("reroll", the new roll counts).
 *
 * A roll made from a sheet some member may not read whole (an NPC's, L3c,
 * Mistwarden, 2026-12-18; services/sheetHp.ts) goes under the sheet's name
 * only to who may read it whole: any other is sent the name of the token
 * bound to it as they are sent it, or "Unknown creature". The row keeps the
 * token's public name as `characterName`, and the sheet's name and what each
 * member was told in the breakdown's `sheet`, which the history and the
 * players' AI summary read back (rollAsSentTo) and never send. Whose sheet it
 * is, any field of the roll says (`sheetId` for nothing else), or the name
 * alone (creatureNamed). A `sheetId` the roller may not read, or that is not
 * there, refuses nothing: the roll names nobody. A GM's roll from such a sheet
 * is secret by itself where the creature has a token and no member is sent it,
 * and then goes to who may read the sheet whole beside the GMs.
 *
 * A roll made for a creature is named to each member by the rule a combat
 * event names its actor by (services/combatEventView.ts, Mistwarden,
 * 2026-12-19): a member the map does not send that token by name reads
 * "Unknown creature", in the purpose and label too. Who is sent it is read
 * when it is rolled and stored as `namedTo` (utils/logVisibility.ts
 * rollNamedTo), so the history, a rejoin and the players' AI summary read
 * what the live copy said; a member who joins later is on no list. Its
 * roller and the GMs read it whole; so does everyone a GM's own public roll
 * that is no combat roll, as the GM made it, and a player character every
 * member reads whose token may be named in public.
 *
 * `damageParts` (Mistwarden, 2026-12-16) says which part of a damage roll is
 * of which type: kept in the breakdown as `parts` where they are sound for
 * the expression rolled, dropped without a word otherwise and for a roll
 * whose dice a feature or granted die changes (rules/effects/damageParts.ts).
 *
 * What a roll belongs to (Mistwarden, 2026-12-22) is stored in the breakdown too and sent beside it, live and from the
 * history alike (utils/logVisibility.ts rollFactsSentTo): the attack roll a damage roll names (`attackRollId`, kept only
 * where attackOf finds that roll, dropped without a word otherwise), whether an attack roll is a critical hit by the
 * range of the character it is made for, and the round, turn and token of a running fight (services/rollFight.ts).
 */

import type { Character, Prisma } from '@prisma/client';
import type { Server } from 'socket.io';
import { prisma } from '../config/database';
import { rollDice, parseDiceExpression, DiceParserError, type RollResult } from '../utils/dice-parser';
import { toJson } from '../utils/prisma-json';
import { bestEffort, campaignSockets, emitCharacterUpdated } from '../websocket/utils';
// A cycle (combatCosts.ts reads this file through turnEconomy.ts), used at call time only.
import { endHelped, endOnce } from './combatCosts';
import type { AuthenticatedSocket } from '../websocket/auth';
import { DiceRollSchema, type DiceRollInput } from '../validators/dice';
import { readTokens } from '../utils/prisma-json';
import { filterTokensByRole, getSpiritVisibility, PLAIN_PLAYER } from '../utils/spirit-layer';
import { characterRollPublicName, tokenPublicName, UNKNOWN_CREATURE } from '../utils/tokenDisplayName';
import { attackMade, byHand } from './idleTurn';
import { readerOf, creatureToldTo, hasToken, sheetReadByAll, sheetReadRule, type CreatureTold, type HpReader } from './sheetHp';
import { canControlToken, canReadMap } from './permissions';
import { CombatEventSchema } from '../validators/combatEvent';
import { rollAudience, rollFactsSentTo, rollNamedTo, rollSheet, unnamedTo, withoutNames, type RollAudience, type RollFacts, type StoredRollFacts } from '../utils/logVisibility';
// A cycle (combatEvents.ts imports this file), used at call time only.
import { NOT_MISSED, dieOnAttack, missToHit } from './combatEvents';
import { HELP_LASTS_MS, BY_HAND, NO_ATTACK, NO_SUCH_ROLL, attackToHelp, firstOfTwo, helpAttack } from './lateHelp';
import { seenBy } from './effects';
import { asHidden, fogCoverOf, FOG_SELECT } from './fogCover';
import { fightMoment, storedFight } from './rollFight';
import { campaignGmId } from './mapDrawings';
import { getState } from '../websocket/initiativeState';
import { aheadDiceOf, aheadRule, claimAhead, takeAheadDie, type AheadDie } from '../utils/aheadDice';
import type { RollAhead } from '../utils/rules/effects/model';
import { FORETOLD_D20, firstDieIs, foretoldRefusal, removeForetold } from '../utils/foretold';
import { dieActionOf, featuresOf, spendRefusal, takeDieCost, takeExtraD20Use, takeGrantedDie } from '../utils/featureSpend';
import { MISS_HITS, NO_DISADVANTAGE, dieAmount } from '../utils/rules/effects/dice';
import { soundDamageParts, typesOfDice, withDamageParts, type DamageRollPart } from '../utils/rules/effects/damageParts';
import { soundRollTerms } from '../utils/rules/effects/rollTerms';
import { critRangeOf, isCriticalHit } from '../utils/rules/effects/attacks';
import { collectModifiers, type SourcedModifier } from '../utils/rules/effects/evaluate';
import { leastDamageDie } from '../utils/rules/effects/res';
import { attackerModifiers } from './hitFollowUps';
import { afterUse } from './moments';
import { keptD20 } from '../utils/rules/combatResolve';
import { dieRollsNone, extraD20Expression, rerollLogText, rerollReason, grantedDieText, readGrantedDice, rerollsFor, sameGrantedDie, withGrantedDie, type DieDo, type RerollRollKind } from '../utils/rules/fifthEdition';
import { playsSheet, sheetPlayers } from '../utils/standIns';

export interface DiceRoller {
  campaignId: string;
  userId: string;
  role: string | undefined;
}

/**
 * Who makes the server's own secret rolls (a hidden trigger's save, a recharge): the member who holds the GM seat now,
 * never `Campaign.ownerId`, which stays put when the seat is handed over and may be a player by then. With two GM rows
 * (an older version's) the one seated first, as campaignGmId reads it; with none, null and the roll is left to the GM by hand.
 */
export async function gmRoller(campaignId: string): Promise<DiceRoller | null> {
  const userId = await campaignGmId(prisma, campaignId);
  return userId ? { campaignId, userId, role: 'GM' } : null;
}

/** A roll as `dice.rolled` sends it. */
export interface RollSent extends RollFacts {
  id: string;
  /** Null for a member sent the roller's creature only as a shape: who controls it is not told. */
  userId: string | null;
  userName: string | null;
  characterName: string | null;
  expression: string;
  result: number;
  breakdown: RollResult & { parts?: DamageRollPart[] };
  purpose: string | null;
  kind: string | null;
  label: string | null;
  timestamp: string;
  secret: boolean;
  /** GMs' copies only, of a roll stored secret: members are sent it as well, by sight (RollAudience). */
  toMembers?: true;
  /** GMs' copies only: the token's own name, where `characterName` hides it. */
  realName?: string | null;
  /** The combat event the roll belongs to (services/combatEvents.ts), where it has one. */
  combatEventId?: string;
}

/**
 * A combat event's roll (services/combatEvents.ts, Mistwarden 2026-12-18): stored with its event, and, unless secret,
 * sent only to the GMs and the members `audience` lets through (those who are sent the event, or the target), never to
 * the whole room.
 */
export interface CombatRoll {
  combatEventId: string;
  audience: ((userId: string | undefined, role: string | undefined) => boolean) & {
    /** Who the event's own read of the map sends a creature by name (namedToOf), so the roll does not read the map again. */
    namedTo?: (tokenId: string) => NamedTo;
  };
  /** The token rolled for, where its name is hidden and the roll itself names only its sheet (a character's save): its name goes by that token too. */
  tokenId?: string;
  /** Words that tell who the creature is (its weapon's name, services/combatEvents.ts): taken out where its name is (withoutNames). */
  alsoNames?: string[];
  /** A cast's own reroll after the character's rules (Empowered Spell: castingOptions.ts empoweredReroll); never from a client. */
  reroll?: (sides: number, value: number, at: { term: number }) => string | null;
  /** The caster's modifiers where the damage is its spell's: one may say the least a die counts as (res.ts leastDamageDie). */
  spellOf?: readonly SourcedModifier[];
  /** The feature that rolls the first dice twice for the higher total (combatEvents.ts diceTwice). */
  twice?: string;
  /** What an attack's d20s showed at the table (CombatAttackRequest `typed`): checked by the request's schema. */
  given?: readonly number[];
}

/** How long after a cast its own damage or healing still stands with it. */
const CAST_ROLL_MS = 5 * 60_000;

/**
 * The told cast (services/combatEvents.ts, kind 'cast') whose damage or healing this roll is, so both make one log entry:
 * a recent one of this sheet's creature, which this roller may act with, no more open than the roll, and with no roll
 * of this kind yet (a second one would disappear inside the row). Anything else is dropped and the roll stands alone.
 * Judged for each member: who has a copy of the cast (CombatEvent.told) or is a GM is sent the roll with the cast's id, everyone
 * else (`untold`) the same roll as a free one. The history does the same by the roll's `ofCast` mark (combatEvents.ts pastCombatEvents).
 */
async function castOf(roller: DiceRoller, id: string, roll: { sheetId: string; kind: 'damage' | 'heal'; secret: boolean }): Promise<{ id: string; untold: (reader: HpReader) => boolean } | undefined> {
  const row = await prisma.combatEvent.findFirst({
    where: { id, campaignId: roller.campaignId, createdAt: { gte: new Date(Date.now() - CAST_ROLL_MS) } }, select: { data: true, told: true },
  });
  const event = row ? CombatEventSchema.safeParse(row.data).data : undefined;
  if (event?.kind !== 'cast' || event.actor?.characterId !== roll.sheetId || (event.secret && !roll.secret)) return undefined;
  const actor = (await rolledToken(roller, event.actor.tokenId, event.actor.mapId))?.token;
  if (!actor || !canControlToken(roller.role, actor, roller.userId)) return undefined;
  if (await prisma.diceRoll.count({ where: { combatEventId: id, kind: roll.kind } })) return undefined;
  const told = (row!.told ?? {}) as Record<string, unknown>;
  return { id, untold: ({ userId, role }) => role !== 'GM' && !told[userId && Object.hasOwn(told, userId) ? userId : PLAIN_PLAYER.userId] };
}

/**
 * The attack roll a damage roll may name: this roller's own in this campaign, for the same creature and sent to the same
 * members, and with a d20 (a die rolled alone for an attack is not the attack). Anything else would
 * tell a reader of the damage of an attack they were not sent, or whose it was.
 */
async function attackOf(
  id: string,
  damage: { campaignId: string; userId: string; secret: boolean; characterName: string | null; realName: string | null; combatEventId: string | null; breakdown: unknown },
): Promise<string | undefined> {
  const { breakdown, ...same } = damage;
  const attack = await prisma.diceRoll.findFirst({ where: { id, kind: 'attack', ...same }, select: { breakdown: true } });
  const readers = (b: unknown) => JSON.stringify([rollAudience(b).sentTo.sort(), rollSheet(b)?.characterId ?? null, Object.entries(rollSheet(b)?.names ?? {}).sort(), rollNamedTo(b)?.sort() ?? null]);
  return attack && keptD20(attack.breakdown as unknown as RollResult) !== null && readers(attack.breakdown) === readers(breakdown) ? id : undefined;
}

/**
 * The lowest d20 that is a critical hit for this character's attack: 20, or less by a feature (Improved Critical), which
 * counts for weapon attacks only (SRD 5.1), so never for one named after a spell of the sheet.
 */
async function critMinOf(characterId: string, purpose: string | null | undefined): Promise<number> {
  const found = await prisma.character.findUnique({ where: { id: characterId }, select: { data: true, gameSystem: true } });
  if (found?.gameSystem !== 'FIFTH_EDITION') return 20;
  const spells = (found.data as { spellcasting?: { spells?: unknown } } | null)?.spellcasting?.spells;
  const bySpell = Array.isArray(spells) && spells.some((sp: { name?: unknown } | null) => typeof sp?.name === 'string' && (purpose === `${sp.name} Attack` || !!purpose?.startsWith(`${sp.name} Attack (`)));
  return bySpell ? 20 : critRangeOf(collectModifiers({ sheet: found.data }))?.min ?? 20;
}

/** The least a check's d20 counts as, and the feature that says so (Reliable Talent: 10). Worked out by the server, never from a client. */
export interface D20Floor { value: number; reason: string }

/**
 * A d20 test's result with its kept d20 counted as at least `floor`: after any reroll and after the higher or lower is kept,
 * and listed among the die's `rerolls`, so the log shows what the die was. The d20 comes first in the expression.
 */
export function withD20Floor(result: RollResult, floor: D20Floor): RollResult {
  const [first, ...rest] = result.rolls;
  const from = first?.sides === 20 ? first.kept?.[0] : undefined;
  if (from === undefined || !first.results || first.kept?.length !== 1 || from >= floor.value) return result;
  const index = first.results.indexOf(from);
  return {
    ...result,
    rolls: [{
      ...first,
      results: first.results.map((r, i) => (i === index ? floor.value : r)),
      kept: [floor.value],
      total: floor.value,
      rerolls: [...(first.rerolls ?? []), { index, from, to: floor.value, reason: floor.reason }],
    }, ...rest],
    total: result.total + floor.value - from,
    formula: result.formula.replace(/^\d+/, String(floor.value)),
  };
}

/** A spend refused inside the roll's transaction, thrown so that the spends before it roll back too. */
class Refused extends Error {
  constructor(readonly outcome: { ok: false; status: 400 | 404; error: string }) {
    super(outcome.error);
  }
}

export type DiceOutcome =
  | { ok: true; roll: RollSent }
  | { ok: false; status: 400 | 404; error: string };

/**
 * The token a roll is made for, as stored, or undefined when there is none
 * this roller may name: a GM any token on a map of the campaign, anyone else
 * only one they are sent. An id they are not sent is treated as no id, so the
 * roll cannot tell them it exists or is hidden. `shown`: whether its map is
 * the one the table is on.
 */
export async function rolledToken(roller: DiceRoller, tokenId: string | null | undefined, mapId: string | null | undefined) {
  if (!tokenId || !mapId) return undefined;
  const map = await prisma.map.findUnique({
    where: { id: mapId },
    select: { campaignId: true, tokens: true, ...FOG_SELECT, campaign: { select: { currentMapId: true } } },
  });
  if (!map || map.campaignId !== roller.campaignId || !canReadMap(roller.role, mapId, map.campaign.currentMapId)) return undefined;
  const token = (await asHidden(roller.campaignId, map, readTokens(map.tokens))).find((t) => t.id === tokenId);
  if (!token) return undefined;
  const found = { token, shown: mapId === map.campaign.currentMapId };
  if (roller.role === 'GM') return found;
  const [spiritVisible, cover] = await Promise.all([getSpiritVisibility(roller.campaignId, roller.userId), fogCoverOf(roller.campaignId, map)]);
  return filterTokensByRole(cover, [token], roller.role ?? 'PLAYER', spiritVisible, roller.userId).length > 0 ? found : undefined;
}

/** The members (GMs aside) sent a creature by name, and whether that is every member now. */
export interface NamedTo { list: string[]; all: boolean }

/**
 * The members, GMs aside, the map sends and draws this token by name now (services/effects.ts seenBy `tokenIds`: an obscured one
 * only to its controller), as a combat event judges who may read its actor's name.
 */
async function namedToOf(campaignId: string, tokenId: string): Promise<NamedTo> {
  const members = await prisma.campaignMembership.findMany({ where: { campaignId, role: { not: 'GM' } }, select: { userId: true, role: true } });
  const seen = await seenBy(campaignId, members);
  const list = members.filter((m) => seen.get(m.userId)?.tokenIds.has(tokenId) === true).map((m) => m.userId);
  return { list, all: list.length === members.length };
}

type SheetRow = { id: string; userId: string; name: string; npc: boolean | null };
const SHEET_ROW = { id: true, userId: true, name: true, npc: true } as const;

/** The members sent a creature's token by name, as creatureToldTo read the map for it (namedToOf). */
const namedIn = (told: Map<string, CreatureTold>): NamedTo => {
  const list = [...told].flatMap(([id, t]) => (t.named ? [id] : []));
  return { list, all: list.length === told.size };
};

/** Whether any member, GMs aside, is sent the creature's token. Who owns its sheet knows of it, which is not the table's knowing. */
const sentToAny = (told: Map<string, CreatureTold>): boolean => [...told.values()].some((t) => t.sent);

/** Whether this is a GM acting from a sheet that was never marked (Character.npc null) and has no token: named as it is, no creature to keep. */
export const unmarkedAlone = (roller: { role: string | undefined }, sheet: { npc?: boolean | null }, placed: boolean): boolean =>
  roller.role === 'GM' && sheet.npc === null && !placed;

/** The first of these sheets not every member reads whole: the creature a roll keeps the name of. */
async function keptSheet(campaignId: string, rows: readonly SheetRow[]): Promise<SheetRow | null> {
  for (const row of rows) if (!(await sheetReadByAll(campaignId, row))) return row;
  return null;
}

/**
 * What a name alone says of whose roll it is, where a client sends neither a token nor a character: the sheet of that name
 * not every member reads (a player's: one of their own), or, for a GM, that only tokens the table may not name bear it. A
 * name a member knows (a player character's, a token's on the map shown) or that nothing here bears is the roller's own
 * word and stays; a sheet with a token of its own goes before another token of that name, one never used after it.
 */
async function creatureNamed({ campaignId, userId, role }: DiceRoller, name: string): Promise<{ sheet: SheetRow | null; kept: boolean }> {
  const bearers = await prisma.character.findMany({ where: { campaignId, name: { equals: name, mode: 'insensitive' } }, select: SHEET_ROW, orderBy: { id: 'asc' } });
  for (const row of bearers) if (await sheetReadByAll(campaignId, row)) return { sheet: null, kept: false };
  const rows = bearers.filter((row) => role === 'GM' || playsSheet(userId, row));
  if (role !== 'GM' && !rows.length) return { sheet: null, kept: false };
  for (const row of rows) if (await hasToken(campaignId, row.id)) return { sheet: row, kept: false };
  const bearing = await prisma.$queryRaw<{ id: string }[]>`
    SELECT id FROM "Map" WHERE "campaignId" = ${campaignId}
      AND EXISTS (SELECT 1 FROM jsonb_path_query(tokens, '$[*].name') AS n WHERE lower(n #>> '{}') = lower(${name}))`;
  const maps = await prisma.map.findMany({ where: { id: { in: bearing.map((m) => m.id) } }, select: { id: true, tokens: true, ...FOG_SELECT, campaign: { select: { currentMapId: true } } } });
  const shown = maps.find((m) => m.id === m.campaign.currentMapId);
  const known = !!shown && (await asHidden(campaignId, shown, readTokens(shown.tokens))).some((t) => t.name.toLowerCase() === name.toLowerCase() && tokenPublicName(t) !== UNKNOWN_CREATURE);
  if (known) return { sheet: null, kept: false };
  return rows.length ? { sheet: rows[0], kept: false } : { sheet: null, kept: maps.length > 0 };
}

/** Whether every member of the campaign reads this character's sheet whole. */
async function readByAll(campaignId: string, characterId: string): Promise<boolean> {
  const row = await prisma.character.findFirst({ where: { id: characterId, campaignId }, select: { id: true, userId: true } });
  return !!row && sheetReadByAll(campaignId, row);
}

/**
 * The roller's last roll of `kind` within reach of a feature, or the one named: of the later rolls, those of a feature's own
 * number or die are passed over, which are logged as rolls of that kind too. `settled`: its disadvantage was taken off already.
 */
async function lastRollOf(roller: DiceRoller, kind: string | null, rollId: string | undefined): Promise<{ result: number; combatEventId: string | null; breakdown: Prisma.JsonValue; settled: boolean } | null> {
  const rows = await prisma.diceRoll.findMany({
    where: { campaignId: roller.campaignId, userId: roller.userId, kind, rolledAt: { gt: new Date(Date.now() - HELP_LASTS_MS) } },
    orderBy: [{ rolledAt: 'desc' }, { id: 'desc' }], take: 20, select: { id: true, result: true, combatEventId: true, breakdown: true, purpose: true },
  });
  const at = rows.findIndex((r) => (rollId ? r.id === rollId : !!r.combatEventId || keptD20(r.breakdown as unknown as Parameters<typeof keptD20>[0]) !== null));
  return at < 0 ? null : { ...rows[at], settled: rows.slice(0, at).some((r) => !!r.purpose?.includes(NO_DISADVANTAGE)) };
}

/**
 * The attack a feature's `hit` is for: the roll named, else the roller's last attack here; its combat event where it has one
 * (whose outcome services/combatEvents.ts missToHit judges, and whose attacker it checks). A roll without one is the table's to judge.
 */
async function missedAttack(roller: DiceRoller, rollId: string | undefined): Promise<{ ok: true; event: string | null; total: number } | { ok: false; status: 400; error: string }> {
  const row = await lastRollOf(roller, 'attack', rollId);
  if (!row) return { ok: false, status: 400, error: 'There is no attack of yours just now that could have missed' };
  if (!row.combatEventId && (row.breakdown as { critical?: unknown } | null)?.critical === true) return { ok: false, status: 400, error: NOT_MISSED };
  return { ok: true, event: row.combatEventId, total: row.result };
}

/** What the attack's own event answers, as a roll's outcome: its refusals carry no status. */
const asOutcome = (done: DiceOutcome | { ok: false; error: string }): DiceOutcome => ('status' in done || done.ok ? done as DiceOutcome : { ok: false, status: 400, error: done.error });

/** What the roller's last roll of `kind` (the attack named, where one is) comes to without its disadvantage; null where it had none. */
async function withoutDisadvantage(roller: DiceRoller, kind: string | null, rollId: string | undefined): Promise<number | null> {
  const row = await lastRollOf(roller, kind, rollId);
  const dice = firstOfTwo(row?.breakdown);
  return row && dice && !row.settled ? row.result - dice.kept + dice.first : null;
}

export const TURN_HAD_ITS_DICE = 'No more of these dice this turn';
const fightTurn = (campaignId: string): string | undefined => (getState(campaignId).active ? getState(campaignId).turnId : undefined);

/** The die rolled ahead that a roll names, and what it does to it; refused for one that is not there, is not this roller's to spend, or is for other rolls. */
async function aheadFor(roller: DiceRoller, { characterId, id }: { characterId: string; id: string }, { kind, expression, foretold, grantedDie, extraD20, dieAction }: DiceRollInput): Promise<{ ok: true; die: AheadDie; rule: RollAhead } | Extract<DiceOutcome, { ok: false }>> {
  const no = (error: string) => ({ ok: false as const, status: 400 as const, error });
  const refused = await spendRefusal(roller, characterId, 'dice rolled ahead');
  if (refused) return refused;
  if (foretold || grantedDie || extraD20 || dieAction) return no('One die at a time goes with a roll');
  const sheet = (await prisma.character.findUnique({ where: { id: characterId }, select: { data: true } }))?.data;
  const die = aheadDiceOf(sheet).find((d) => d.id === id);
  if (!die) return no('That die is used already');
  const rule = aheadRule(sheet, die);
  if (!rule) return no(`${die.feature} is no longer on the sheet`);
  if (rule.on && !rule.on.includes(kind as RerollRollKind)) return no(`The dice of ${die.feature} are not for this roll`);
  if (rule.does === 'replace' && !FORETOLD_D20.test(expression.trim())) return no('A d20 rolled ahead stands for the d20 of a plain d20 test, not one with advantage or disadvantage');
  return { ok: true, die, rule };
}

/**
 * Roll `data` (a DiceRollSchema payload) for `roller`, who the caller has
 * checked may roll (canRollDice). `rollerSocket` is the
 * socket that asked, which alone is sent the roller's copy of a secret roll.
 * `random` sets the dice's results, for the practice campaign's sample rolls only.
 */
export async function rollForMember(
  io: Server,
  roller: DiceRoller,
  data: unknown,
  rollerSocket?: { emit(event: string, data: unknown): unknown },
  random?: () => number,
  combat?: CombatRoll,
  /** A secret roll that also goes to these members, by sight (utils/logVisibility.ts RollAudience): a zone's dice on a creature only some players are sent. */
  audience?: RollAudience,
  /** The least the d20 counts as (services/effectClock.ts skillCheck). */
  floor?: D20Floor,
  /** Who may read the name of a public roll that carries no token, where the creature's token keeps its name (services/forcedMove.ts sightNamed). */
  nameSentTo?: NamedTo,
  /** Called back by services/combatEvents.ts missToHit or lateHelp.ts helpAttack, which holds the attack's event: spend the use and log it, and change nothing else. `total`: what the attack comes to now. */
  turned?: { total?: number },
  /** The modifiers of who cast what a zone deals (services/areaZones.ts): what its features do to those dice. The roll is not theirs, so it never says by which. */
  zoneOf?: readonly SourcedModifier[],
): Promise<DiceOutcome> {
  // The labels are stored with the roll and sent to every member, so
  // they are bounded here (validators/dice.ts).
  const parsed = DiceRollSchema.safeParse(data);
  if (!parsed.success) {
    return { ok: false, status: 400, error: parsed.error.issues[0]?.message ?? 'Dice expression required' };
  }
  const { tokenId, mapId, sheetId, foretold, grantedDie, extraD20, dieAction } = parsed.data;
  const ahead = parsed.data.ahead ? await aheadFor(roller, parsed.data.ahead, parsed.data) : null;
  if (ahead && !ahead.ok) return ahead;
  const moment = fightMoment(roller.campaignId);
  const kind = parsed.data.kind ?? null;

  // The roll an extra d20 makes is that d20 with the roll's modifiers; a granted die is added to the total.
  let expression = parsed.data.expression;
  if (extraD20) {
    if (foretold) return { ok: false, status: 400, error: 'An extra d20 is a roll of its own, not one with a foretold d20' };
    const extra = extraD20Expression(expression);
    if (!extra) return { ok: false, status: 400, error: 'An extra d20 is rolled for a d20 test, with the d20 first' };
    expression = extra;
  }
  // A die rolled ahead counts as what it shows; one that stands for the d20 is given below.
  if (ahead && ahead.rule.does !== 'replace') expression = `${expression.trim()}${ahead.rule.does === 'add' ? '+' : '-'}${ahead.die.value}`;
  // The number that goes with a granted die is read off the sheet that holds it, never taken from the client.
  const heldDie = grantedDie && readGrantedDice((await prisma.character.findUnique({ where: { id: grantedDie.characterId }, select: { data: true } }))?.data)[grantedDie.index];
  const plus = heldDie && sameGrantedDie(heldDie, grantedDie) ? heldDie.plus : undefined;
  const dieWords = grantedDie && grantedDieText({ die: grantedDie.die, plus });
  if (grantedDie) expression = grantedDie.alone ? `1${dieWords}` : withGrantedDie(expression, grantedDie.die, plus);
  // A dice action is a roll of its own: none of the others come with it. What it rolls is read off the feature, never taken from the client.
  let action: { do: DieDo; sides: number | undefined; flat: number | undefined; name: string } | undefined;
  if (dieAction) {
    if (foretold || extraD20 || grantedDie) return { ok: false, status: 400, error: 'A dice action is a roll of its own' };
    const refused = await spendRefusal(roller, dieAction.characterId, 'feature uses');
    if (refused) return refused;
    const found = await dieActionOf(dieAction.characterId, dieAction.featureIndex, dieAction.featureName, kind, dieAction.picks);
    if (!found.ok) return found;
    action = { do: found.action.do, sides: found.sides, flat: found.flat, name: dieAction.featureName };
    const { whose, feet } = found.action;
    if (dieAction.other && whose === 'own') return { ok: false, status: 400, error: `${action.name} is for a roll of its own user` };
    const other = whose === 'other' || !!dieAction.other;
    // On the attack's own card, where it has one: spent only where it can count (services/lateHelp.ts).
    if (kind === 'attack' && !turned && (action.do === 'add' || action.do === 'straight')) {
      const member = { campaignId: roller.campaignId, userId: roller.userId, role: roller.role };
      const made = other ? null : await missedAttack(roller, parsed.data.attackRollId ?? undefined);
      if (made && !made.ok && made.error === NOT_MISSED) return made;
      const eventId = other ? await attackToHelp(member, dieAction.characterId) : made?.ok ? made.event : null;
      if (eventId) {
        return asOutcome(await helpAttack(io, member, eventId, { characterId: dieAction.characterId, name: action.name, do: action.do, dice: dieAmount(action).replace(/^d/, '1d'), ...(other && { other: { feet } }) },
          (total) => rollForMember(io, roller, data, rollerSocket, random, combat, audience, floor, undefined, { total })));
      }
      // Without one there is nothing to add to: a feature for attacks alone is not spent. An attack with no card is the table's to judge.
      if (action.do === 'add' && !made?.ok && found.action.on.every((on) => on === 'attack')) return { ok: false, status: 400, error: made?.error ?? NO_ATTACK };
    }
    if (action.do === 'hit') {
      const missed = await missedAttack(roller, parsed.data.attackRollId ?? undefined);
      if (!missed.ok) return missed;
      const { event, total } = missed;
      // No d20 is rolled: the attack's own total stands, and so it is no critical hit.
      if (event && !turned) {
        const done = await missToHit(io, { campaignId: roller.campaignId, userId: roller.userId, role: roller.role }, event, dieAction.characterId, () => rollForMember(io, roller, data, rollerSocket, random, combat, audience, floor, undefined, {}));
        return asOutcome(done);
      }
      expression = String(Math.max(0, total));
    } else if (action.do === 'straight') {
      if (other && kind !== 'attack') return { ok: false, status: 400, error: BY_HAND };
      const total = turned?.total ?? (other ? null : await withoutDisadvantage(roller, kind, kind === 'attack' ? parsed.data.attackRollId ?? undefined : undefined));
      if (total === null) return { ok: false, status: 400, error: NO_SUCH_ROLL };
      expression = String(Math.max(0, total));
    } else if (action.do === 'set20') {
      if (!FORETOLD_D20.test(expression.trim())) return { ok: false, status: 400, error: 'A d20 that counts as 20 is for a plain d20 test, not one with advantage or disadvantage' };
    } else if (action.do === 'reroll') {
      if (!extraD20Expression(expression)) return { ok: false, status: 400, error: 'A reroll is for a d20 test, with the d20 first' };
    } else {
      expression = dieAmount(action).replace(/^d/, '1d');
    }
  }

  // Validate expression syntax (without rolling)
  try {
    parseDiceExpression(expression);
  } catch (error) {
    if (error instanceof DiceParserError) {
      return { ok: false, status: 400, error: `Invalid dice expression: ${error.message}` };
    }
    throw error;
  }

  const token = (await rolledToken(roller, tokenId, mapId))?.token;
  // Every character the roll carries, whichever field names it: one not every member reads keeps its name. A client may send
  // none of them, only a name.
  const carried = [token?.characterId, sheetId, parsed.data.characterId, foretold?.characterId, parsed.data.ahead?.characterId, dieAction?.characterId, extraD20?.characterId, grantedDie?.characterId].filter((id): id is string => !!id);
  let rows = carried.length ? await prisma.character.findMany({ where: { id: { in: carried }, campaignId: roller.campaignId }, select: SHEET_ROW }) : [];
  rows.sort((a, b) => carried.indexOf(a.id) - carried.indexOf(b.id));
  // A sheet the roller may not read whole (any more: it was handed back while open), or that is not there, is one answer: the
  // roll is taken as one without a sheet, and named to nobody but the GMs. Only its token, where they are sent it, says more.
  const own = rows.find((row) => row.id === sheetId);
  const lost = !!sheetId && !(own && (await sheetReadRule(roller.campaignId, [own], [roller])).whole(roller, own));
  if (lost) rows = rows.filter((row) => row.id === token?.characterId);
  const rerollsBy = lost ? null : parsed.data.characterId ?? null;
  const typed = parsed.data.characterName?.trim();
  const named = !lost && !token && !rows.length && typed && !parsed.data.secret ? await creatureNamed(roller, typed) : null;
  const bound = named?.sheet ?? await keptSheet(roller.campaignId, rows);
  const placed = !!bound && (token?.characterId === bound.id || await hasToken(roller.campaignId, bound.id));
  // A sheet of the GM's never marked an NPC's (a name for the innkeeper) and with no token goes under its own name, but where
  // the roll is made for the character itself, which has kept it since 2026-12-18.
  const sheet = bound && unmarkedAlone(roller, bound, placed) && bound.id !== parsed.data.characterId ? null : bound;
  const sheetRow = sheet ?? rows[0] ?? null;
  // The placeholder where the table may not know the token, and the name
  // itself, read off the token, for the GM. The client's label otherwise.
  const veiled = characterRollPublicName(token, roller.userId);
  const masked = veiled ?? (named?.kept || (lost && !sheet) ? UNKNOWN_CREATURE : undefined);
  const characterName = masked ?? parsed.data.characterName ?? null;
  const realName = (masked && (veiled ? token?.name : typed)) || null;
  // The purpose and label are sent to the table too: a client that put the
  // kept name into them ("Goblin Initiative") gets the placeholder there.
  const redact = (text: string | null | undefined) => (text && realName ? text.split(realName).join(masked) : text) || null;
  // What the roll spent, after what it is for: "Longsword Attack (Foretold 17) (+d8 Bardic Inspiration from Lia)".
  // `whole` names the feature; who may not read the sheet it is on is told the dice alone.
  const spentText = (whole: boolean) => [
    ...(foretold ? [`Foretold ${foretold.value}`] : []),
    ...(ahead ? [`${ahead.rule.does === 'replace' ? 'Rolled ahead ' : ahead.rule.does === 'add' ? '+' : '-'}${ahead.die.value}${whole ? ` ${ahead.die.feature}` : ''}`] : []),
    ...(extraD20 ? [`Extra d20${whole ? `: ${extraD20.featureName}` : ''}`] : []),
    ...(grantedDie ? [`+${dieWords}${whole ? ` ${grantedDie.featureName} from ${grantedDie.from}` : ''}`] : []),
    ...(action ? [action.do === 'hit' || action.do === 'straight' ? `${action.do === 'hit' ? MISS_HITS : NO_DISADVANTAGE}${whole ? `: ${action.name}` : ''}` : action.do === 'set20' ? `The d20 counts as 20${whole ? `: ${action.name}` : ''}` : action.do === 'reroll' ? `Rerolled${whole ? `: ${action.name}` : ''}, the new roll counts` : `${action.do === 'add' ? '+' : '-'}${dieAmount(action)}${whole ? ` ${action.name}` : ''}`] : []),
    ...(rerolled.length ? [rerollLogText(rerolled)] : []),
  ];
  const label = redact(parsed.data.label);
  const storedName = sheet ? (token ? tokenPublicName(token) : UNKNOWN_CREATURE) : characterName;
  // A hidden token's roll would tell the table something hidden acts: secret
  // unless the roller said otherwise (Mistwarden, 2026-12-04). So is a GM's roll from the sheet of a creature that has a
  // token and no member is sent it; with no token anywhere there is nothing to find, and it goes out as "Unknown creature".
  const told = sheet && !(parsed.data.secret && roller.role === 'GM' && !audience) ? await creatureToldTo(roller.campaignId, sheet, token?.id) : null;
  const unseen = !!told && !combat && roller.role === 'GM' && placed && !sentToAny(told);
  const secret = parsed.data.secret ?? (token?.visible === false || unseen);
  // Kept from the table for want of a token they are sent, it still goes to who reads the sheet whole: a companion's player.
  const owners = parsed.data.secret === undefined && token?.visible !== false && unseen ? [...told].flatMap(([id, t]) => (t.whole ? [id] : [])) : [];
  if (owners.length) audience ??= { sentTo: owners, shapeOnly: [] };
  // Who may read the creature's name (namedToOf); a secret roll goes to its roller and the GMs, and a GM's own public roll
  // that is no combat roll goes out as the GM made it, but one from a sheet some member may not read.
  // A player character every member reads keeps its name where its token may be named in public (its sheet's name goes out).
  const pcByAll = !!token && !!sheetRow && !sheet && token.characterId === sheetRow.id && tokenPublicName(token) !== UNKNOWN_CREATURE;
  const namedRead = !token && !secret && (nameSentTo || combat?.tokenId) ? nameSentTo ?? combat?.audience.namedTo?.(combat.tokenId!) ?? null : token && !secret && !pcByAll && (combat || sheet || roller.role !== 'GM')
    ? combat?.audience.namedTo?.(token.id) ?? (told ? namedIn(told) : await namedToOf(roller.campaignId, token.id))
    : null;
  // Stored even where every member is on it, for who joins later; sent to the room then.
  // The sheet's owner reads its name wherever its token is.
  const namedTo = namedRead ? [...new Set([...namedRead.list, ...(sheet && !combat ? sheetPlayers(sheet) : [])])] : null;
  const namedAll = namedRead?.all ?? true;

  // A given die rolled alone for an attack counts on that attack's card: asked before the die's own roll is stored, which is an 'attack' too.
  const attacked = grantedDie?.alone && kind === 'attack' ? await missedAttack(roller, parsed.data.attackRollId ?? undefined) : undefined;

  const user = await prisma.user.findUnique({
    where: { id: roller.userId },
    select: { displayName: true },
  });
  if (!user) return { ok: false, status: 404, error: 'User not found' };

  // Everything else about the roll is checked before the value is spent, and the value is spent in the step that stores the roll:
  // if storing it fails, the value stays in the list.
  if (foretold) {
    if (!FORETOLD_D20.test(expression.trim())) {
      return { ok: false, status: 400, error: 'A foretold roll replaces the d20 of a plain d20 test, not one with advantage or disadvantage' };
    }
    const refused = await foretoldRefusal(roller, foretold.characterId);
    if (refused) return refused;
  }
  for (const [id, what] of [[grantedDie?.characterId, 'granted dice'], [extraD20?.characterId, 'feature uses']] as const) {
    if (!id) continue;
    const refused = await spendRefusal(roller, id, what);
    if (refused) return refused;
  }
  // Reroll rules spend nothing: a sheet not at this table (its owner left) rolls plainly, another player's is refused, unless the
  // roll is made for its token and that is this roller's to act with (handed over for an absent player, or by an effect).
  const actsFor = !!token && canControlToken(roller.role, token, roller.userId) ? token.characterId : null;
  const ruleRefusal = async (id: string) => {
    const refused = await spendRefusal(roller, id, 'reroll rules');
    return refused && refused.status !== 404 && id === actsFor ? null : refused;
  };
  const rerollRefusal = rerollsBy ? await ruleRefusal(rerollsBy) : null;
  if (rerollRefusal && rerollRefusal.status !== 404) return rerollRefusal;
  // The character's reroll rules for this roll; a foretold d20 is the value foretold, never rolled again.
  // A d20 given as the roll's d20 (foretold, or counted as 20) is never rolled again, and a die a dice action rolls alone is no roll the reroll rules are for.
  const givenD20 = foretold ? foretold.value : ahead?.rule.does === 'replace' ? ahead.die.value : action?.do === 'set20' ? 20 : undefined;
  const dieAlone = (action !== undefined && !dieRollsNone(action.do)) || grantedDie?.alone === true;
  // A roll for a token bound to a sheet is that character's, where the roller may use its rules: the server's saves and contests, the roll pickers.
  const tokenSheet = !rerollsBy && !dieAlone && token?.characterId && !(await ruleRefusal(token.characterId)) ? token.characterId : null;
  const ruled = dieAlone || rerollRefusal ? null : rerollsBy ?? tokenSheet;
  // The damage of a spell the sheet told it casts: what its features do to those dice.
  const casts = combat?.spellOf ?? zoneOf ?? (ruled && kind === 'damage' && parsed.data.castEventId ? await attackerModifiers(roller.campaignId, { id: token?.id ?? '', characterId: ruled }) : undefined);
  let rerolls = ruled ? rerollsFor(await featuresOf(ruled), kind, parsed.data.weapon === true, !!casts).filter((r) => !(givenD20 !== undefined && r.sides === 20)) : [];
  // The rule's name goes out with the roll: a creature some reader may not name, or whose sheet not everybody reads (asked here
  // where the roll names no character), keeps it.
  const plainReason = (rerolls.length > 0 || !!combat?.reroll || !!floor || !!casts?.length || !!combat?.twice) && (masked || !!sheet || !namedAll || !!audience?.shapeOnly.length || (!!ruled && ruled !== sheetRow?.id && !(await readByAll(roller.campaignId, ruled))));
  if (plainReason) rerolls = rerolls.map((r) => ({ ...r, reason: 'Reroll' }));
  const castReroll: CombatRoll['reroll'] = plainReason ? (sides, value, at) => combat?.reroll?.(sides, value, at) && 'Reroll' || null : combat?.reroll;
  // A weapon's rule keeps to the weapon's own dice, the first typed part: a rider's (Divine Smite) are never rolled again.
  const parts = parsed.data.weapon ? soundDamageParts(parsed.data.damageParts, parsed.data.expression) : null;
  const ownDice = parts ? (parts[0].expression.match(/\d*d\d+/gi) ?? []).length : Infinity;
  // A rule for one damage type keeps to the dice the roll says are of it.
  const types = rerolls.some((r) => r.damageType) ? typesOfDice(parsed.data.damageParts, parsed.data.expression) : [];
  const leastOf = casts?.length ? typesOfDice(parsed.data.damageParts, parsed.data.expression).map((type) => leastDamageDie(casts, type)).map((l) => l && (plainReason || zoneOf ? { ...l, reason: 'Minimum' } : l)) : [];
  const diceRolled = rollDice(expression, givenD20 !== undefined ? firstDieIs(givenD20) : random, rerolls.length || castReroll
    ? (sides, value, at) => (rerolls.length && at.term < ownDice ? rerollReason(rerolls, sides, value, types[at.term]) : null) ?? castReroll?.(sides, value, at) ?? null
    : undefined, leastOf.some(Boolean) ? (at) => leastOf[at.term] ?? null : undefined, combat?.twice && (plainReason ? 'Reroll' : combat.twice), combat?.given);
  const rollResult = floor ? withD20Floor(diceRolled, plainReason ? { ...floor, reason: 'Minimum' } : floor) : diceRolled;
  const rerolled = rollResult.rolls.flatMap((r) => r.rerolls ?? []);
  const purposeFor = (whole: boolean) => {
    const spent = spentText(whole);
    return redact(spent.length ? `${parsed.data.purpose ?? 'Roll'}${spent.map((t) => ` (${t})`).join('')}` : parsed.data.purpose);
  };
  const purpose = purposeFor(true);
  // The same words for who may not read the sheet whole: without its name, and without its features'.
  const { characterName: _named, ...sheetWords } = withoutNames({ characterName: null, purpose: purposeFor(false), label }, [sheet?.name, characterName], storedName ?? undefined);

  const breakdown = withDamageParts(rollResult, grantedDie || extraD20 || dieAction || ahead ? undefined : parsed.data.damageParts);

  const facts: StoredRollFacts = {};
  // Judged by what was rolled: a granted die or an extra d20 keeps the bonus, a dice action rolls none.
  const terms = soundRollTerms(parsed.data.terms, expression);
  if (terms) facts.terms = terms;
  // The character the roll is made for, where its roller may spend for it (checked above).
  const madeFor = (rerollRefusal ? null : rerollsBy) ?? foretold?.characterId ?? parsed.data.ahead?.characterId ?? dieAction?.characterId ?? extraD20?.characterId ?? grantedDie?.characterId ?? tokenSheet;
  // A combat event says itself whether its attack is a critical hit (services/combatEvents.ts).
  if (kind === 'attack' && !combat) {
    const critMin = madeFor ? await critMinOf(madeFor, parsed.data.purpose) : 20;
    const d20 = keptD20(breakdown);
    if (d20 !== null && isCriticalHit(d20, critMin)) facts.critical = true;
    if (critMin < 20) facts.critMin = critMin;
  }
  // An attack rolled from the sheet, with no target named (services/idleTurn.ts).
  const who = { tokenId: token?.id, characterId: madeFor };
  if (kind === 'attack' && !combat) attackMade(roller.campaignId, who, parsed.data.expression);
  // A check, a save or an initiative that is a bare number was rolled at the table and typed in (services/typedRolls.ts).
  else if ((kind === 'check' || kind === 'save' || kind === 'initiative') && !/d\d/i.test(parsed.data.expression)) byHand(roller.campaignId, who);
  if (moment) facts.fight = await storedFight(roller.campaignId, moment, {
    userId: roller.userId, tokenId: token?.id, characterId: madeFor, namedTo: (namedRead ?? (token && combat?.audience.namedTo?.(token.id)))?.list,
  });
  const audienceKept = { ...(sheet && { sheet: { characterId: sheet.id, name: characterName ?? sheet.name, ...sheetWords, ...(told && { names: Object.fromEntries([...told].map(([id, t]) => [id, t.name])) }) } }), ...(secret && audience && audience.sentTo.length > 0 && audience), ...(namedTo && { namedTo }), ...(namedTo && combat?.alsoNames?.length && { alsoNames: combat.alsoNames }) };
  if (kind === 'damage' && parsed.data.attackRollId) {
    const attackRollId = await attackOf(parsed.data.attackRollId, {
      campaignId: roller.campaignId, userId: roller.userId, secret, characterName: storedName || null, realName, combatEventId: combat?.combatEventId ?? null, breakdown: audienceKept,
    });
    if (attackRollId) facts.attackRollId = attackRollId;
  }

  const cast = !combat && own && !lost && parsed.data.castEventId && (kind === 'damage' || kind === 'heal')
    ? await castOf(roller, parsed.data.castEventId, { sheetId: own.id, kind, secret }) : undefined;

  // SECURITY: Save ALL rolls to database (including secret rolls for audit)
  // Secret rolls are marked but still saved for GM oversight and dispute resolution
  const store = (db: Pick<Prisma.TransactionClient, 'diceRoll'>) => db.diceRoll.create({
    data: {
      campaignId: roller.campaignId,
      userId: roller.userId,
      expression,
      result: rollResult.total,
      // Store full RollResult, and who it was sent to (read back by rollsVisibleTo, never sent on).
      breakdown: toJson({ ...breakdown, ...audienceKept, ...facts, ...(cast && { ofCast: true }) }),
      characterName: storedName || null,
      realName,
      purpose: purpose || null,
      kind,
      label,
      secret, // Mark as secret for visibility filtering
      combatEventId: combat?.combatEventId ?? cast?.id ?? null,
    },
  });
  // Each spend locks its row and reads it afresh, so two in one roll from one sheet see each other's change.
  type Spend = (tx: Prisma.TransactionClient) => Promise<{ ok: true; character: Character } | { ok: false; status: 400 | 404; error: string }>;
  const spends: Spend[] = [
    ...(foretold ? [(tx: Prisma.TransactionClient) => removeForetold(tx, foretold.characterId, foretold.value)] : []),
    ...(ahead ? [(tx: Prisma.TransactionClient) => takeAheadDie(tx, parsed.data.ahead!.characterId, ahead.die.id)] : []),
    ...(grantedDie ? [(tx: Prisma.TransactionClient) => takeGrantedDie(tx, grantedDie.characterId, grantedDie.index, grantedDie, kind)] : []),
    ...(dieAction && action ? [(tx: Prisma.TransactionClient) => takeDieCost(tx, dieAction.characterId, dieAction.featureIndex, dieAction.featureName, { do: action.do, sides: action.sides, flat: action.flat }, dieAction.picks)] : []),
    ...(extraD20 ? [(tx: Prisma.TransactionClient) => takeExtraD20Use(tx, extraD20.characterId, extraD20.featureIndex, extraD20.featureName, kind)] : []),
  ];
  // The newest copy of each character a spend changed, to refresh the sheets open on it.
  const spent = new Map<string, Character>();
  let diceRoll: Awaited<ReturnType<typeof store>>;
  if (spends.length) {
    // A refusal after an earlier spend undoes it: thrown, so the transaction rolls back.
    let all: { changed: Character[]; row: Awaited<ReturnType<typeof store>> };
    const back = ahead ? claimAhead(roller.campaignId, fightTurn(roller.campaignId), parsed.data.ahead!.characterId, ahead.die.feature, ahead.rule.perTurn) : () => undefined;
    if (!back) return { ok: false, status: 400, error: TURN_HAD_ITS_DICE };
    try {
      all = await prisma.$transaction(async (tx) => {
        const changed: Character[] = [];
        for (const spend of spends) {
          const taken = await spend(tx);
          if (!taken.ok) throw new Refused(taken);
          changed.push(taken.character);
        }
        return { changed, row: await store(tx) };
      });
    } catch (error) {
      back();
      if (error instanceof Refused) return error.outcome;
      throw error;
    }
    for (const character of all.changed) spent.set(character.id, character);
    diceRoll = all.row;
  } else {
    diceRoll = await store(prisma);
  }

  // A roll is not a chat message, and no second row is written for it.
  //
  // One used to be: a Message of type DICE_ROLL whose metadata repeated the
  // expression, result, breakdown, character name, purpose and secret flag
  // that the DiceRoll row above already holds. Nothing ever read it — the
  // chat panel does not listen for rolls, and the history endpoint filters
  // the type out — so the rows accumulated with no way to reach or clear
  // them, and their presence starved the chat page they were filtered from.
  //
  // The copy was also the unsafe one: `secret` lived only inside unindexed
  // metadata, where the chat query does not filter on it. The DiceRoll table
  // is the record, with `secret` as a real column and a clear-history
  // watermark. Rolls are read from there, by the Dice panel.

  // `id` and the stored `rolledAt` are sent rather than a freshly generated
  // timestamp so that a roll arriving live and the same roll replayed from
  // history identify as one entry. Without the id the client keyed rolls by
  // user and broadcast time, which no stored roll could ever match.
  const rollData: RollSent = {
    id: diceRoll.id,
    userId: roller.userId,
    userName: user.displayName,
    characterName: storedName || null,
    expression,
    result: rollResult.total,
    breakdown,
    purpose: purpose || null,
    kind,
    label,
    timestamp: diceRoll.rolledAt.toISOString(),
    secret,
    ...(combat && { combatEventId: combat.combatEventId }),
  };
  // Everyone else's copy goes without the key at all.
  const gmData: RollSent = realName ? { ...rollData, realName } : rollData;
  const sockets = sheet ? await campaignSockets(io, roller.campaignId) : undefined;
  // The name and words each reader is sent for a roll from a sheet they may not read whole, as the history reads them back (rollAsSentTo).
  const wordsFor = sheet && ((reader: HpReader): Pick<RollSent, 'characterName'> & Partial<Pick<RollSent, 'purpose' | 'label'>> => {
    const as = told?.get(reader.userId ?? '');
    if (reader.role === 'GM' || as?.whole) return { characterName: characterName ?? sheet.name };
    return withoutNames({ characterName: null, ...sheetWords }, [storedName], as?.name ?? storedName ?? undefined);
  });
  // A roll sent to members by sight (`audience`) is no secret to them, the roller included, whatever the GM's audit copy says;
  // one sent only as a shape names neither the creature nor who controls it (utils/logVisibility.ts rollAsSentTo).
  const toMembers = secret && !!audience && audience.sentTo.length > 0;
  const copyFor = (reader: HpReader): RollSent => {
    const copy = { ...(reader.role === 'GM' ? gmData : rollData), ...(cast && !cast.untold(reader) && { combatEventId: cast.id }), ...rollFactsSentTo({ userId: roller.userId, breakdown: facts }, reader.userId, reader.role === 'GM') };
    const named = { ...copy, ...wordsFor?.(reader) };
    if (namedTo && !namedAll && unnamedTo({ userId: roller.userId, breakdown: { namedTo } }, reader.userId, reader.role === 'GM')) return withoutNames(named, [storedName, characterName, sheet?.name, ...(combat?.alsoNames ?? [])]);
    if (!toMembers) return named;
    if (reader.role === 'GM') return { ...named, toMembers: true };
    const shape = !!reader.userId && reader.userId !== roller.userId && audience!.shapeOnly.includes(reader.userId);
    return { ...named, secret: false, ...(shape && { characterName: UNKNOWN_CREATURE, userId: null, userName: null }) };
  };
  const rollerReader = { userId: roller.userId, role: roller.role };
  if (dieAction && action) afterUse(io, roller.campaignId, { characterId: dieAction.characterId }, [dieAction.featureName], { secret });

  // A check uses up what its creature had for its next one, and the Help it was made with. Only for a creature the roller may act for; a DM's secret one ends nothing, as that would show, but where its player is sent the roll.
  if ((kind === 'check' || kind === 'initiative') && !turned && !(secret && roller.role === 'GM' && !audience?.sentTo.length)) {
    const mine = madeFor ?? (own && !lost && !(await ruleRefusal(own.id)) ? own.id : null);
    const creature = { characterId: mine ?? actsFor, tokenId: token && canControlToken(roller.role, token, roller.userId) ? token.id : null };
    if (kind === 'check') await bestEffort('dice.help', () => endHelped(io, roller.campaignId, creature));
    await bestEffort('dice.once', () => endOnce(io, roller.campaignId, creature, { kind: 'check', says: kind === 'initiative' ? kind : `${parsed.data.label ?? ''} ${parsed.data.purpose ?? ''}` }));
  }

  if (secret) {
    // Secret roll - send to roller (always)
    rollerSocket?.emit('dice.rolled', copyFor(rollerReader));

    // SECURITY: Also send to GM(s) for audit/oversight
    // Follows Spirit Layer pattern: GMs see everything, players see filtered
    for (const s of sockets ?? await campaignSockets(io, roller.campaignId)) {
      const authedSocket = s as unknown as AuthenticatedSocket;
      if (authedSocket.userId === roller.userId) {
        // Without a rolling socket (REST), the roller's own pages here.
        if (!rollerSocket) s.emit('dice.rolled', copyFor(readerOf(s)));
      } else if (authedSocket.role === 'GM') {
        // Send to GMs only (excluding the original roller if they're GM)
        s.emit('dice.rolled.secret', {
          ...copyFor(readerOf(s)),
          originalRoller: roller.userId,
          isAuditView: true, // Flag so DM UI can style differently
        });
      } else if (authedSocket.userId && audience?.sentTo.includes(authedSocket.userId)) {
        // A member sent the creature: the roll is a public one to them, and a shape names none.
        s.emit('dice.rolled', copyFor(readerOf(s)));
      }
    }
  } else if (combat) {
    for (const s of sockets ?? await campaignSockets(io, roller.campaignId)) {
      const reader = readerOf(s);
      if (reader.role === 'GM' || combat.audience(reader.userId, reader.role)) s.emit('dice.rolled', copyFor(reader));
    }
  } else if (!realName && !wordsFor && !cast && (!namedTo || namedAll) && !facts.fight && !facts.critMin && !facts.terms) {
    // Normal roll - broadcast to all campaign members, who all read the same of it
    io.to(roller.campaignId).emit('dice.rolled', copyFor({ userId: undefined, role: undefined }));
  } else {
    for (const s of sockets ?? await campaignSockets(io, roller.campaignId)) {
      s.emit('dice.rolled', copyFor(readerOf(s)));
    }
  }
  // The sheets open on it show the spent value gone.
  for (const character of spent.values()) await emitCharacterUpdated(roller.campaignId, character, { characterId: character.id, userId: roller.userId, tokensChanged: false });
  if (grantedDie && attacked?.ok && attacked.event) {
    await dieOnAttack(io, { campaignId: roller.campaignId, userId: roller.userId, role: roller.role }, attacked.event, grantedDie.characterId, { name: grantedDie.featureName, dice: `1${dieWords}`, total: rollResult.total }, secret);
  }
  return { ok: true, roll: copyFor(rollerReader) };
}
