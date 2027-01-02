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
import { lockAndRead, takeNamedCost, takeOwnUse } from '../utils/featureSpend';
import { forPoints } from '../utils/chosenCost';
import { toJson } from '../utils/prisma-json';
import { baseFeatureName } from '../utils/rules/effects';
import { namedLeft } from '../utils/rules/effects/dice';
import { sheetModifiers } from '../utils/rules/effects/evaluate';
import { formulaValue } from '../utils/rules/effects/formula';
import { readEffects, type Modifier } from '../utils/rules/effects/model';
import { tokenDistanceFt } from '../utils/rules/targetContext';
import { sheetAfterTrade, traded } from '../utils/slotTrade';
import type { FeatureUseOf, FeatureUseRequest } from '../validators/featureUse';
import { emitCharacterUpdated } from '../websocket/utils';
import { answeredOnce, type Repeated } from './answeredOnce';
import { slotClaim, takeClaim } from './combatCosts';
import { resolveTargets } from './effects';
import { featureUser, oneUseAtATime, type HealMember } from './featureHeal';
import { NotPaid } from './featureSave';
import { resendInitiativeState } from './initiative';
import { afterUse, carryUse, holderOfCharacter, type MomentHolder } from './moments';
import { formOf } from './transform';
import { mapTokens } from './turnEconomy';
import { noteSpent } from './turnEvents';

export type FeatureUsed = { ok: true; warning?: string; asked?: true } | { ok: false; error: string };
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
    case 'spend': return spend(using, data);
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

/** Where another feature (`payers`) pays, the uses this one counts itself are its limit a rest: one is taken. */
async function takeLimit(tx: Prisma.TransactionClient, { character, entry, data }: Using, payers: readonly string[]): Promise<Character | null> {
  if (!entry.uses || payers.some((n) => baseFeatureName(n) === baseFeatureName(entry.name))) return null;
  const spent = await takeOwnUse(tx, character.id, data.featureIndex, entry.name);
  if (!spent.ok) throw new NotPaid(spent.error);
  return spent.character;
}

/**
 * The creature a use names, where it stands, or its refusal: one this member may not name is answered as none (services/effects.ts
 * resolveTargets), and one farther off than `feet` is refused to a player and told to the GM.
 */
async function targetOf({ member, gm, own, placed, entry, warnings }: Using, target: { tokenId: string } | { characterId: string } | undefined, feet: number): Promise<{ ok: true; at: MomentHolder } | { ok: false; error: string }> {
  if (!target) return refuse(`Choose the creature for ${entry.name} first`);
  const named = await resolveTargets(member, [target]);
  if (!named.ok) return named;
  const fits = placed.filter((p) => ('tokenId' in target ? p.token.id === target.tokenId : p.token.characterId === target.characterId));
  const at = fits.find((p) => p.mapId === own?.mapId) ?? fits[0] ?? ('characterId' in target ? await holderOfCharacter(member.campaignId, target.characterId) : null);
  if (!at) return refuse('That creature is not there');
  const map = own && at.mapId === own.mapId ? await mapTokens(member.campaignId, own.mapId) : null;
  const near = !own || (!!map && Math.min(...fits.filter((p) => p.mapId === own.mapId).map((p) => tokenDistanceFt(own.token, p.token, map))) <= feet);
  if (!near && !gm) return refuse(`${entry.name} reaches ${feet} feet`);
  if (!near) warnings.push(`${entry.name} reaches ${feet} feet`);
  return { ok: true, at };
}

// ── A trade with the spell slots (model.ts SlotTrade) ──

/** The price and what it buys go together, so the DM too is refused one that is not there. */
async function trade(using: Using, { way, level, at }: FeatureUseOf<'trade'>): Promise<FeatureUsed> {
  const { character, sheet, entry } = using;
  const block = blocksOf(sheet, entry, 'slotTrade')[at ?? 0];
  if (!block) return refuse(`${entry.name} trades no spell slots`);
  const names = traded(block, entry.name);
  const made = await carryOut(using, block.action, async (tx) => {
    const spent = await takeLimit(tx, using, names);
    const fresh = spent ?? (await lockAndRead(tx, [character.id])).get(character.id);
    const after = fresh ? sheetAfterTrade(sheetAsRead(fresh.gameSystem, fresh.data) as Record<string, unknown>, entry.name, block, way, level) : 'This character is gone';
    if (typeof after === 'string') throw new NotPaid(after);
    return tx.character.update({ where: { id: character.id }, data: { data: toJson(after) } });
  }, way === 'slot' ? names : []);
  return made.ok ? done(using) : made;
}

// ── A price that is chosen (model.ts ChosenCost) ──

/** The DM may pay less than is asked: what the sheet lacks is told, as with any feature. What it does is carried out as a moment's (services/moments.ts). */
async function spend(using: Using, { points, target, at }: FeatureUseOf<'spend'>): Promise<FeatureUsed> {
  const { io, member, gm, character, sheet, entry, own, warnings } = using;
  const block = blocksOf(sheet, entry, 'chosenCost')[at ?? 0];
  if (!block) return refuse(`${entry.name} has no price to choose`);
  const [least, most] = [block.least ?? 1, Math.max(block.least ?? 1, formulaValue(block.most, sheet))];
  if (points < least || points > most) return refuse(`${entry.name} is used for ${least === most ? least : `${least} to ${most}`}`);
  const payers = block.from ? [block.from].flat() : [entry.name];
  const left = namedLeft(collectSheetFeatures(sheet), payers, sheet) ?? 0;
  if (left < points && !gm) return refuse(`${payers[0]} has ${left} left, and this costs ${points}`);
  const onto = block.to ? await targetOf(using, target, block.feet ?? 5) : null;
  if (onto && !onto.ok) return onto;
  const harms = !!block.save || 'damage' in block.does;
  const pay = () => carryOut(using, block.action, async (tx) => {
    const limit = await takeLimit(tx, using, payers);
    const paid = await takeNamedCost(tx, character.id, { from: payers, amount: points });
    if (paid.ok) return paid.character;
    if (!gm) throw new NotPaid(paid.error);
    warnings.push(paid.error);
    return limit;
  }, payers);
  const holder = own ?? (await holderOfCharacter(member.campaignId, character.id))!;
  const name = entry.name.slice(0, 100);
  const used = await carryUse(io, member.campaignId, holder, { source: { kind: 'feature', name }, trigger: { on: 'used', ...forPoints(block, points) } }, sheet,
    !onto ? undefined : harms ? { tokenId: onto.at.token.id } : { other: onto.at }, { pay, price: `${points} ${payers[0]}` });
  return used.ok ? done(using, used.asked && { asked: true }) : used;
}
