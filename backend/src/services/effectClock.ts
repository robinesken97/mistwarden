// Added for Mistwarden on 2026-12-12.
/**
 * The round clock of the table's effects (services/effects.ts).
 *
 * - `onTurnChange` runs where the turn passes (services/initiative.ts): the
 *   rows whose clock token is the one that now acts lose a round, a row
 *   whose clock token is not in the order loses one when the round wraps,
 *   and a row at 0 ends. The turn hooks of the effects run around it: those
 *   at `turnEnd` for the combatant whose turn ended, those at `turnStart`
 *   for the one that begins, as the rows then stand. The count and the
 *   expiry are one transaction, and the state is sent once.
 * - `passTime` moves the clock outside a fight: minutes at ten rounds each,
 *   or a rest, which also ends what lasts until it (as the sheet's own rest
 *   ends its hand effects).
 *
 * The turn hooks of a character's own features (Survivor) run after them, services/featureTurn.ts.
 *
 * Hooks: a heal or damage on a character goes through its hit point change
 * (handlers/characters.ts), so death saves and concentration saves follow;
 * everything else, and any hook on a token, is said to the GM and the target's
 * owner as `effect.hook { effectId, effect, text }` to act on at the table.
 */

import type { Server } from 'socket.io';
import type { ActiveEffect } from '@prisma/client';
import { prisma } from '../config/database';
import { rollDice } from '../utils/dice-parser';
import { ABILITY_LABELS } from '../utils/rules/fifthEdition';
import { formulaValue } from '../utils/rules/effects/formula';
import { tempHpValue } from '../utils/rules/effects/tempHp';
import { readEffects, type DamageType, type DiceFormula, type Effect, type Formula, type TurnHook } from '../utils/rules/effects/model';
import { defendedNpcHit } from '../utils/rules/effects/evaluate';
import { defenseLines } from '../utils/rules/effects/res';
import { readTokens } from '../utils/prisma-json';
import type { TimePass } from '../validators/effects';
import { getState as getCombatState, type CombatantEntry } from '../websocket/initiativeState';
import { changeCharacterHitPoints, grantCharacterTemporaryHp } from '../websocket/handlers/characters';
import { bestEffort, campaignSockets, stillInCampaign } from '../websocket/utils';
import type { AuthenticatedFields } from '../websocket/auth';
import logger from '../utils/logger';
import { campaignEffectsMode, inForce, sendEffectsState } from './effects';
import { clockWritesSheets, onFeatureTurn } from './featureTurn';

/** The turn that just changed: who acted, who acts now, and whether a new round began. */
export interface TurnChange {
  prev: string | null;
  next: string | null;
  roundWrapped: boolean;
}

interface Hooked { row: ActiveEffect; effect: Effect; hook: TurnHook }

/** Whether `of` of this row (its target or its source) is the combatant `tokenId`. */
function isCreature(row: ActiveEffect, of: TurnHook['of'], tokenId: string, combatants: readonly CombatantEntry[]): boolean {
  const combatant = combatants.find((c) => c.tokenId === tokenId);
  if (!combatant) return false;
  const [byToken, byCharacter] = of === 'target' ? [row.targetTokenId, row.targetCharacterId] : [row.sourceTokenId, row.sourceCharacterId];
  return byToken === tokenId || (!!byCharacter && combatant.characterId === byCharacter);
}

function hooksAt(rows: readonly ActiveEffect[], at: TurnHook['at'], tokenId: string | null, combatants: readonly CombatantEntry[]): Hooked[] {
  if (!tokenId) return [];
  return rows.flatMap((row) => {
    const effect = readEffects([row.effect])?.[0];
    return (effect?.hooks ?? []).filter((h) => h.at === at && isCreature(row, h.of, tokenId, combatants)).map((hook) => ({ row, effect: effect!, hook }));
  });
}

const isDice = (value: Formula | DiceFormula): value is DiceFormula => typeof value === 'object' && value !== null && 'sides' in value && 'count' in value;

/** What a heal or damage hook comes to: dice rolled, or a formula read off the target's sheet. */
function amountOf(value: Formula | DiceFormula, sheet: unknown): number {
  if (!isDice(value)) return Math.max(0, formulaValue(value, sheet));
  const count = Math.max(1, Math.min(100, formulaValue(value.count, sheet)));
  return rollDice(`${count}d${value.sides}`).total;
}

/** One die of `sides`, rolled as the table's other dice are. */
export const rollOneDie = (sides: number): number => rollDice(`1d${sides}`).total;

/**
 * Tell the GM, and the target's owner unless the row is hidden. For a hidden
 * row the owner is told `hiddenText` instead where one is given, with no
 * effect name or id, so a notice never names what the GM hid.
 */
export async function tell(io: Server, campaignId: string, row: ActiveEffect, effect: Effect, text: string, ownerId: string | null, hiddenText?: string): Promise<void> {
  const where = row.targetCharacterId ? { characterId: row.targetCharacterId } : { tokenId: row.targetTokenId };
  const payload = { effectId: row.id, effect: effect.name, text, ...where };
  const plain = hiddenText === undefined ? null : { text: hiddenText, ...where };
  for (const s of stillInCampaign(await campaignSockets(io, campaignId), campaignId)) {
    const { role, userId } = s as unknown as AuthenticatedFields;
    if (role === 'GM') s.emit('effect.hook', payload);
    else if (ownerId !== null && role !== 'SPECTATOR' && userId === ownerId && (!row.hidden || plain)) s.emit('effect.hook', row.hidden ? plain : payload);
  }
}

/**
 * The row's target takes `amount` temporary hit points: written to a
 * character's sheet (the higher of what it has and these, as the rules let it
 * choose), unless the campaign's `effects` setting is `manual` or the target
 * is a token with no sheet, which is only said, for the GM to apply by hand.
 * Said to the GM and the owner either way.
 */
export async function giveTempHp(io: Server, campaignId: string, row: ActiveEffect, effect: Effect, amount: number): Promise<void> {
  const character = row.targetCharacterId
    ? await prisma.character.findFirst({ where: { id: row.targetCharacterId, campaignId }, select: { userId: true } })
    : null;
  const got = row.targetCharacterId && (await campaignEffectsMode(campaignId)) !== 'manual'
    ? await grantCharacterTemporaryHp(io, campaignId, row.targetCharacterId, amount, row.id)
    : null;
  const text = got
    ? `gains ${amount} temporary hit points${got.kept ? `, and keeps the ${got.temp} it has, which is more` : ''}`
    : `gains ${amount} temporary hit points (apply by hand)`;
  // A hidden effect is never named to the owner: the sheet shows the points, the notice says only that.
  await tell(io, campaignId, row, effect, `${effect.name}: ${text}`, character?.userId ?? null, `Temporary hit points: ${text}`);
}

async function runHook(io: Server, campaignId: string, { row, effect, hook }: Hooked): Promise<void> {
  const character = row.targetCharacterId
    ? await prisma.character.findFirst({ where: { id: row.targetCharacterId, campaignId }, select: { userId: true, data: true, gameSystem: true } })
    : null;
  const tellIt = (text: string) => tell(io, campaignId, row, effect, `${effect.name}: ${text}`, character?.userId ?? null);
  const a = hook.action;
  if ('prompt' in a) return tellIt(a.prompt);
  if ('tempHp' in a) {
    // "Your spellcasting ability modifier": the source's sheet where there is one.
    const source = row.sourceCharacterId ? await prisma.character.findFirst({ where: { id: row.sourceCharacterId, campaignId }, select: { data: true } }) : null;
    const amount = tempHpValue(a.tempHp, source?.data ?? character?.data, rollOneDie);
    return amount > 0 ? giveTempHp(io, campaignId, row, effect, amount) : undefined;
  }
  if ('save' in a) {
    const dc = a.save.dc === 'sourceSpellDC' ? 'the spell save DC' : `DC ${formulaValue(a.save.dc, character?.data)}`;
    return tellIt(`make a ${ABILITY_LABELS[a.save.ability]} saving throw, ${dc}.${a.onSuccess === 'end' ? ' A success ends it.' : ''}`);
  }
  const healing = 'heal' in a;
  const amount = amountOf(healing ? a.heal : a.damage, character?.data);
  // A spell's or a magic item's damage is magical: a "nonmagical attacks" defense does not hold against it.
  const magical = await sourceIsMagical(campaignId, effect.source);
  // With the campaign's `effectClock` on manual (the Table preset) the change is only said.
  const changed = character?.gameSystem === 'FIFTH_EDITION' && row.targetCharacterId && (await clockWritesSheets(campaignId))
    ? await changeCharacterHitPoints(io, campaignId, row.targetCharacterId, healing ? amount : -amount, healing ? undefined : { type: a.type, magical })
    : false;
  if (healing) return tellIt(changed ? `heals ${amount}` : `heals ${amount} (apply it by hand)`);
  if (!changed && row.targetTokenId) return tellIt(`${await npcDamageText(campaignId, row.targetTokenId, amount, a.type, magical)} (apply it by hand)`);
  // A creature's defenses against the type change what it takes (utils/rules/effects/res.ts); the notice says so: "Resisted: fire ×½ (10 → 5)".
  const defense = changed && changed.defense?.applied && !changed.secret ? defenseLines([{ type: a.type, level: changed.defense.level, from: amount, amount: changed.taken }]) : [];
  const taken = changed && changed.defense?.applied ? changed.taken : amount;
  const verb = `takes ${taken} ${a.type} damage${defense.length ? ` (${defense.join(', ')})` : ''}`;
  // A creature without a sheet to change is the GM's to change by hand.
  await tellIt(changed ? verb : `${verb} (apply it by hand)`);
}

/**
 * Whether damage from this source is magical. A spell's is. An item's is
 * when its library row (by id, else by name in this campaign or the
 * instance) has a rarity or a magic bonus, and not when the row is mundane;
 * an item the library does not hold counts as magical (an effect is mostly a
 * magic item's). Features, conditions and hand-made effects are not.
 */
async function sourceIsMagical(campaignId: string, source: Effect['source']): Promise<boolean> {
  if (source.kind === 'spell') return true;
  if (source.kind !== 'item') return false;
  const rows = await prisma.itemTemplate.findMany({
    where: source.id ? { id: source.id, OR: [{ campaignId }, { campaignId: null }] } : { name: { equals: source.name, mode: 'insensitive' }, OR: [{ campaignId }, { campaignId: null }] },
    select: { campaignId: true, rarity: true, bonus: true },
  });
  // The campaign's row stands in for the instance's.
  const item = rows.find((r) => r.campaignId === campaignId) ?? rows[0];
  return item ? item.rarity !== null || (item.bonus ?? 0) !== 0 : true;
}

/**
 * "takes 5 fire damage (Resisted: fire ×½ (10 → 5))" for a token without a
 * sheet: its stat block's defenses and the table's effects on it, worked out
 * for the GM, who applies it. Stat block text the rules cannot read is named.
 */
async function npcDamageText(campaignId: string, tokenId: string, amount: number, type: DamageType, magical: boolean): Promise<string> {
  const [maps, rows] = await Promise.all([
    prisma.map.findMany({ where: { campaignId }, select: { tokens: true } }),
    prisma.activeEffect.findMany({ where: { ...inForce(campaignId), targetTokenId: tokenId }, select: { effect: true } }),
  ]);
  const token = maps.flatMap((m) => readTokens(m.tokens)).find((t) => t.id === tokenId);
  const hit = defendedNpcHit(token?.statBlock, rows.flatMap((r) => readEffects([r.effect]) ?? []), [{ amount, type }], magical);
  const notes = [...defenseLines(hit.parts), ...(hit.unread.length ? [`check by hand: ${hit.unread.join('; ')}`] : [])];
  return `takes ${hit.amount} ${type} damage${notes.length ? ` (${notes.join(', ')})` : ''}`;
}

async function runHooks(io: Server, campaignId: string, hooked: readonly Hooked[]): Promise<void> {
  for (const h of hooked) {
    try {
      await runHook(io, campaignId, h);
    } catch (err) {
      logger.warn('effect hook failed', { err, campaignId, effectId: h.row.id });
    }
  }
}

/**
 * The turn has passed: count the rounds, end what ran out, run the hooks,
 * send the new state. After the change is made and sent; a failure here is
 * logged and the turn stands.
 */
export async function onTurnChange(io: Server, campaignId: string, change: TurnChange): Promise<void> {
  await bestEffort('effects.clock', async () => {
    const combatants = getCombatState(campaignId).combatants;
    const inOrder = new Set(combatants.map((c) => c.tokenId));
    const { rows, ticked, expired } = await prisma.$transaction(async (tx) => {
      const rows = await tx.activeEffect.findMany({ where: inForce(campaignId) });
      const ticking = rows.filter((r) => r.remainingRounds !== null
        && ((change.next !== null && r.clockTokenId === change.next) || (change.roundWrapped && !(r.clockTokenId && inOrder.has(r.clockTokenId)))));
      if (ticking.length === 0) return { rows, ticked: 0, expired: [] as string[] };
      // Counted down in the database, not from what was read, so two turn changes at once cannot count one round twice.
      await tx.activeEffect.updateMany({ where: { id: { in: ticking.map((r) => r.id) }, remainingRounds: { gt: 0 } }, data: { remainingRounds: { decrement: 1 } } });
      const over = await tx.activeEffect.findMany({ where: { ...inForce(campaignId), remainingRounds: { lte: 0 } }, select: { id: true } });
      if (over.length) await tx.activeEffect.deleteMany({ where: { id: { in: over.map((r) => r.id) } } });
      return { rows, ticked: ticking.length, expired: over.map((r) => r.id) };
    });
    const gone = new Set(expired);
    await runHooks(io, campaignId, hooksAt(rows, 'turnEnd', change.prev, combatants));
    await runHooks(io, campaignId, hooksAt(rows.filter((r) => !gone.has(r.id)), 'turnStart', change.next, combatants));
    if (ticked > 0) await sendEffectsState(io, campaignId);
    await onFeatureTurn(io, campaignId, change);
  });
}

/** What a rest is worth on the clock, in minutes, and which `until` it ends. */
const REST_MINUTES = { short: 60, long: 480 } as const;

/**
 * Time passes outside a fight: `minutes` (ten rounds each), or a rest (an
 * hour, or eight) that also ends what lasts until it: a short rest the
 * effects `until: short`, a long rest those too of `long` and `dawn`, and
 * every one a concentration holds (a long rest ends concentration, as the
 * sheet's own rest does). Answers how many ended; the state is sent.
 */
export async function passTime(io: Server, campaignId: string, input: TimePass): Promise<number> {
  const rest = 'rest' in input ? input.rest : null;
  const minutes = rest ? REST_MINUTES[rest] : (input as { minutes: number }).minutes;
  const ended = await prisma.$transaction(async (tx) => {
    await tx.activeEffect.updateMany({ where: { ...inForce(campaignId), remainingRounds: { not: null } }, data: { remainingRounds: { decrement: minutes * 10 } } });
    let count = (await tx.activeEffect.deleteMany({ where: { ...inForce(campaignId), remainingRounds: { lte: 0 } } })).count;
    if (rest) {
      const untils = rest === 'short' ? ['short'] : ['short', 'long', 'dawn'];
      const byRest = untils.map((until) => ({ effect: { path: ['duration', 'until'], equals: until } }));
      count += (await tx.activeEffect.deleteMany({ where: { ...inForce(campaignId), OR: rest === 'long' ? [...byRest, { concentrationOf: { not: null } }] : byRest } })).count;
    }
    return count;
  });
  await sendEffectsState(io, campaignId);
  return ended;
}
