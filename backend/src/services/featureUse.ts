// Added for Mistwarden on 2027-01-02.
/**
 * `feature.use`: one use of a feature whose effect says what it does (utils/rules/effects/model.ts), by the character's owner or
 * the GM. What each does stands beside its function; here is what all of them share.
 *
 * - The sheet says what it is and costs, never the request: the feature by its place and name, and the block by `at` among its kind.
 * - Checked first: that the character can act, as any feature's use (services/featureHeal.ts featureUser).
 * - Then the turn's action, by `automation.standardActions`, and then the price and what the use writes, in one transaction on the
 *   sheet read afresh under its lock: a refusal there takes nothing and gives the action back.
 * - A request sent again with its `requestId` gets the first one's answer, so a double press pays once.
 */

import type { Character, Prisma } from '@prisma/client';
import type { Server } from 'socket.io';
import { prisma } from '../config/database';
import { sheetAsRead } from '../legacy/sheetConversion';
import { collectSheetFeatures, usesNotBegun, type FeatureEntry } from '../utils/featureEntries';
import { lockAndRead, takeOwnUse } from '../utils/featureSpend';
import { toJson } from '../utils/prisma-json';
import { baseFeatureName } from '../utils/rules/effects';
import { sheetModifiers } from '../utils/rules/effects/evaluate';
import { readEffects, type Modifier } from '../utils/rules/effects/model';
import { sheetAfterTrade, traded } from '../utils/slotTrade';
import type { FeatureUseOf, FeatureUseRequest } from '../validators/featureUse';
import { emitCharacterUpdated } from '../websocket/utils';
import { answeredOnce, type Repeated } from './answeredOnce';
import { slotClaim, takeClaim } from './combatCosts';
import { featureUser, oneUseAtATime, type HealMember } from './featureHeal';
import { NotPaid } from './featureSave';
import { resendInitiativeState } from './initiative';
import { afterUse } from './moments';
import { formOf } from './transform';
import { noteSpent } from './turnEvents';

export type FeatureUsed = { ok: true; warning?: string } | { ok: false; error: string };
const refuse = (error: string) => ({ ok: false as const, error });

type User = Extract<Awaited<ReturnType<typeof featureUser>>, { ok: true }>;
/** A use under way: who uses what, and what the asker is told of it. */
interface Using extends Omit<User, 'ok'> { io: Server; member: HealMember; gm: boolean; character: Character; sheet: Record<string, unknown>; entry: FeatureEntry; data: FeatureUseRequest }

/** The blocks of one kind a listed feature has: its own effects', else its mapping's. */
export function blocksOf<K extends Modifier['kind']>(sheet: unknown, entry: Pick<FeatureEntry, 'name' | 'effects'>, kind: K): Array<Extract<Modifier, { kind: K }>> {
  const is = (m: Modifier): m is Extract<Modifier, { kind: K }> => m.kind === kind;
  const own = (readEffects(entry.effects) ?? []).flatMap((e) => (e.off ? [] : e.modifiers)).filter(is);
  const name = baseFeatureName(entry.name);
  return own.length > 0 ? own : sheetModifiers(sheet).flatMap(({ source, modifier }) => (is(modifier) && baseFeatureName(source.name) === name ? [modifier] : []));
}

const once = answeredOnce<FeatureUsed>();
export const useFeature = (io: Server, member: HealMember, character: Character, data: FeatureUseRequest): Promise<FeatureUsed & Repeated> =>
  once(member, data.requestId, () => oneUseAtATime(member.campaignId, async () => {
    // As it is when its turn comes.
    const now = await prisma.character.findUnique({ where: { id: character.id } });
    if (!now) return refuse('This character is gone');
    const sheet = sheetAsRead(now.gameSystem, now.data) as Record<string, unknown>;
    const entry = collectSheetFeatures(sheet)[data.featureIndex];
    if (entry?.name !== data.featureName) return refuse(`The features changed meanwhile: ${data.featureName} is no longer there`);
    if (formOf(sheet)?.mind === 'form') return refuse('A creature in that form does not have its own features');
    if (usesNotBegun(entry)) return refuse(`${entry.name} has no uses yet`);
    const user = await featureUser(member, now.id);
    if (!user.ok) return user;
    return run({ ...user, io, member, gm: member.role === 'GM', character: now, sheet, entry, data });
  }));

const run = (using: Using): Promise<FeatureUsed> => {
  const { data } = using;
  switch (data.do) {
    case 'trade': return trade(using, data);
  }
};

const done = ({ warnings }: Using, more: object = {}): FeatureUsed => ({ ok: true, ...more, ...(warnings.length > 0 && { warning: warnings.map((w) => w.replace(/\.$/, '')).join('. ') }) });

/**
 * Take the turn's `action`, then `write` in one transaction: the sheet it gives back is sent. NotPaid in there takes all of it back.
 * `payers`: whose points were spent, which may open a bonus attack (services/turnEvents.ts).
 */
async function carryOut(using: Using, action: 'action' | 'bonus' | undefined, write: (tx: Prisma.TransactionClient) => Promise<Character | null>, payers: readonly string[] = []): Promise<{ ok: true } | { ok: false; error: string }> {
  const { io, member, character, own, settings, entry, data, warnings } = using;
  const { campaignId } = member;
  const claim = own && action && slotClaim(member.role, character.gameSystem, settings, action, data.spend);
  const turn = claim ? takeClaim(campaignId, own.token.id, `use:${data.requestId}`, claim) : { ok: true as const, warnings: [], undo: null };
  if (!turn.ok) return turn;
  warnings.push(...turn.warnings);
  let written: Character | null;
  try {
    written = await prisma.$transaction(write);
  } catch (error) {
    if (turn.undo?.()) await resendInitiativeState(io, campaignId);
    if (error instanceof NotPaid) return refuse(error.message);
    throw error;
  }
  if (written) await emitCharacterUpdated(campaignId, written, { characterId: character.id, userId: member.userId, tokensChanged: false });
  if (turn.undo) await resendInitiativeState(io, campaignId);
  if (own && payers.length > 0 && action === 'action') await noteSpent(io, campaignId, own.token, payers);
  afterUse(io, campaignId, own ?? { characterId: character.id }, [entry.name], { secret: own?.token.visible === false });
  return { ok: true };
}

// ── A trade with the spell slots (model.ts SlotTrade) ──

/** The price and what it buys go together, so the DM too is refused one that is not there. */
async function trade(using: Using, { way, level, at }: FeatureUseOf<'trade'>): Promise<FeatureUsed> {
  const { character, sheet, entry, data } = using;
  const block = blocksOf(sheet, entry, 'slotTrade')[at ?? 0];
  if (!block) return refuse(`${entry.name} trades no spell slots`);
  const names = traded(block, entry.name);
  // Its own uses are the limit a rest, but where they are what is traded.
  const limited = !!entry.uses && !names.some((n) => baseFeatureName(n) === baseFeatureName(entry.name));
  const made = await carryOut(using, block.action, async (tx) => {
    const spent = limited ? await takeOwnUse(tx, character.id, data.featureIndex, entry.name) : null;
    if (spent && !spent.ok) throw new NotPaid(spent.error);
    const fresh = spent?.character ?? (await lockAndRead(tx, [character.id])).get(character.id);
    const after = fresh ? sheetAfterTrade(sheetAsRead(fresh.gameSystem, fresh.data) as Record<string, unknown>, entry.name, block, way, level) : 'This character is gone';
    if (typeof after === 'string') throw new NotPaid(after);
    return tx.character.update({ where: { id: character.id }, data: { data: toJson(after) } });
  }, way === 'slot' ? names : []);
  return made.ok ? done(using) : made;
}
