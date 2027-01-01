// Added for Mistwarden on 2026-12-25.
/**
 * A creature that falls unconscious is out of its rage, and of any other state that ends so (SRD 5.1, Rage: "It ends early
 * if you are knocked unconscious"; utils/rules/effects/states.ts endsUnconscious).
 *
 * One that ends as its holder is incapacitated or silenced (Countercharm) goes the same way, by `endStates`: from
 * services/bindingConditions.ts settleIncapacitated, and as a Silence is put on it (services/effects.ts).
 *
 * One that ends as its holder's turn passes idle (Rage) goes the same way, from services/featureTurn.ts.
 *
 * One that names a foe (states.ts namesFoe) is over as that creature falls to 0 hit points or unconscious: `endStatesAgainst`. With the
 * knack `markMoves` it stays and names nobody, until its holder names another one (featureStates.ts moveMark).
 *
 * One that ends as its holder attacks or harms an enemy with a spell (Sanctuary) is ended by services/wards.ts.
 *
 * `endStatesOfUnconscious` ends them there and then: the table's rows, and the entries a player keeps by hand on the sheet's
 * active effects. So a creature healed later is not in them again. Called from services/bindingConditions.ts, wherever a
 * character or a token without a sheet falls to 0 hit points or becomes unconscious. A Rage kept by hand with modifiers or an Armor Class of its own is the player's own work: it stays, and
 * they are told to take it off. The caller knows that it fell: the creature may be healed again before this runs.
 *
 * Whatever the campaign's `effects` setting: the state is over by the rules, as one whose rounds ran out is. Never throws.
 *
 * `firstAid` is the way back from there: a Medicine check (`check.roll` with the fallen as its target) that makes a dying
 * character stable.
 */

import type { Server } from 'socket.io';
import { prisma } from '../config/database';
import { sheetAsRead } from '../legacy/sheetConversion';
import { toJson } from '../utils/prisma-json';
import { spendRefusal, type TableMember } from '../utils/featureSpend';
import { readEffects, type Effect, type StateEnd } from '../utils/rules/effects/model';
import { collectModifiers, hasKnack, switchableStates } from '../utils/rules/effects/evaluate';
import { endsUnconscious, isRageName, namesFoe } from '../utils/rules/effects/states';
import { hiddenSheetConditions, sheetConditions, sheetWithoutHiddenConditions } from '../utils/sheetConditions';
import { bestEffort, emitCharacterUpdated } from '../websocket/utils';
import { healersKitOn } from '../utils/rules/itemUse';
import { markDeathSaveRolled } from '../websocket/initiativeState';
import { resendInitiativeState } from './initiative';
// A cycle (bindingConditions.ts imports this file), used at call time only.
import { incapacitating, sheetAtZero, unconscious } from './bindingConditions';
import { clearEffectConditions, type EndedRow } from './effectConditions';
import { tell } from './effectClock';
import { endRows, inForce, sendEffectsState } from './effects';

/** SRD 5.1, Stabilizing a Creature: "a successful DC 10 Wisdom (Medicine) check". */
export const STABILIZE_DC = 10;
export type FirstAid = 'stable' | 'failed' | 'outOfReach';

/**
 * What a Medicine check of `total` does for a character: one that is dying is made stable on a success within reach.
 * Reach and the DC are judged before the sheet is read, so a miss says nothing of whether the creature is dying or dead;
 * null for a success on one that is not dying.
 */
export async function firstAid(io: Server, campaignId: string, userId: string, characterId: string, total: number, inReach: boolean): Promise<FirstAid | null> {
  if (!inReach) return 'outOfReach';
  if (total < STABILIZE_DC) return 'failed';
  const written = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${characterId} AND "campaignId" = ${campaignId} FOR UPDATE`;
    const fresh = await tx.character.findFirst({ where: { id: characterId, campaignId } });
    if (fresh?.gameSystem !== 'FIFTH_EDITION') return null;
    const sheet = sheetAsRead(fresh.gameSystem, fresh.data) as object;
    const help = healersKitOn(sheet);
    return help.helps ? tx.character.update({ where: { id: characterId }, data: { data: toJson({ ...sheet, deathSaves: help.deathSaves }) } }) : null;
  });
  if (!written) return null;
  // Stable: the death save its turn asked for is not made any more.
  const marked = markDeathSaveRolled(campaignId, characterId);
  if (marked === 'marked' || marked === 'owed') await resendInitiativeState(io, campaignId);
  await emitCharacterUpdated(campaignId, written, { characterId, userId, tokensChanged: false });
  return 'stable';
}

/** What a creature has come to: who falls unconscious is incapacitated too. A lost speed ends no effect, its state only stops counting (states.ts statesOn). */
type End = Exclude<StateEnd, 'speedZero'>;
/** `spent`: a reaction ends the state of this key. */
type Come = End | { spent: string };
const OVER: Record<End, string> = { idle: 'is over: no attack on an enemy and no damage taken since its holder\'s last turn', unconscious: 'is over: its holder fell unconscious', incapacitated: 'is over: its holder is incapacitated', silenced: 'is over: its holder is silenced', harming: 'is over: its holder attacked, or cast a spell on an enemy' };
const overOf = (come: Come): string => (typeof come === 'string' ? OVER[come] : 'is over: a reaction spent it');
/** Whether a state's effect ends with it: a Rage only as its holder falls unconscious. */
const endsWith = (come: Come) => (effect: Pick<Effect, 'name' | 'inState'>): boolean => {
  if (typeof come !== 'string') return effect.inState?.key === come.spent;
  return come === 'unconscious' ? endsUnconscious(effect) : effect.inState?.ends?.includes(come) === true;
};

/** The sheet without the hand-kept active effects that switch such a state on, and their names; `kept`: a Rage with numbers of its own. Null where it has neither. */
function withoutStates(sheet: unknown, come: Come): { sheet: Record<string, unknown>; names: string[]; kept: string[] } | null {
  const data = (sheet ?? {}) as Record<string, unknown>;
  const list = Array.isArray(data.activeEffects) ? data.activeEffects as Array<{ name?: unknown; modifiers?: unknown; acBonus?: unknown; acBase?: unknown } | null> : [];
  const key = (name: unknown) => (typeof name === 'string' ? name.trim().toLowerCase() : '');
  const states = new Set(switchableStates(data).filter((s) => endsWith(come)(s.effect)).map((s) => key(s.name)));
  // One with numbers of its own switches no state on (states.ts statesOn).
  const plain = (e: NonNullable<(typeof list)[number]>) => !(Array.isArray(e.modifiers) && e.modifiers.length > 0) && !e.acBonus && typeof e.acBase !== 'number';
  const rage = (e: NonNullable<(typeof list)[number]>) => (come === 'unconscious' || come === 'idle') && isRageName(e.name);
  const over = list.filter((e) => !!e && plain(e) && (rage(e) || states.has(key(e.name))));
  const kept = list.filter((e) => !!e && rage(e) && !plain(e)).map((e) => String(e!.name));
  return over.length === 0 && kept.length === 0 ? null : { kept, sheet: { ...data, activeEffects: list.filter((e) => !over.includes(e)) }, names: over.map((e) => String(e!.name)) };
}

/** What `effect.end` names a rage by that a character's sheet keeps by hand, with its `characterId`: no row has it. */
export const SHEET_RAGE = 'sheet:rage';
/** Whether the sheet keeps a rage by hand that can be taken off it: one with numbers of its own stays for its player to end. */
export const sheetRageEnds = (sheet: unknown): boolean => (withoutStates(sheet, 'idle')?.names.length ?? 0) > 0;

/** `effect.end` of SHEET_RAGE: the marks go off the sheet, for its player or the DM. Anybody else is answered as if there were none. */
export async function endSheetRage(member: TableMember, characterId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const gone = { ok: false, error: 'Effect not found' } as const;
  if (await spendRefusal(member, characterId, 'the features')) return gone;
  const written = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${characterId} FOR UPDATE`;
    const fresh = await tx.character.findFirst({ where: { id: characterId, campaignId: member.campaignId } });
    const over = fresh && withoutStates(sheetAsRead(fresh.gameSystem, fresh.data), 'idle');
    return over && over.names.length > 0 ? tx.character.update({ where: { id: characterId }, data: { data: toJson(over.sheet) } }) : null;
  });
  if (!written) return gone;
  await emitCharacterUpdated(member.campaignId, written, { characterId, userId: member.userId, tokensChanged: false });
  return { ok: true };
}

/** Whether only the DM knows why this sheet's creature has come to it: a condition marked as theirs, and neither an open one nor 0 hit points that say the same. */
function secretCause(sheet: unknown, come: Come): boolean {
  const says = come === 'unconscious' ? unconscious : come === 'incapacitated' ? (conditions: readonly string[]) => incapacitating(conditions) !== null : null;
  return !!says && says(hiddenSheetConditions(sheet)) && !says(sheetConditions('FIFTH_EDITION', sheetWithoutHiddenConditions(sheet))) && !sheetAtZero(sheet);
}

export async function endStatesOfUnconscious(io: Server, campaignId: string, creature: { characterId: string } | { tokenId: string }): Promise<void> {
  await endStates(io, campaignId, creature, 'unconscious');
  await endStatesAgainst(io, campaignId, 'characterId' in creature ? creature.characterId : creature.tokenId);
}

/** End the states that name the creature `foeId` (a character's or a token's id). Why it is over is told to the DM alone: the holder may not see that creature. */
async function endStatesAgainst(io: Server, campaignId: string, foeId: string): Promise<void> {
  await bestEffort('states.against', async () => {
    const named = (await prisma.activeEffect.findMany({ where: { ...inForce(campaignId), effect: { path: ['markTargetId'], equals: foeId } }, include: { targetCharacter: { select: { userId: true, gameSystem: true, data: true } } } }))
      .flatMap((row) => { const effect = readEffects([row.effect])?.[0]; return effect && namesFoe(effect) ? [{ row, effect }] : []; });
    if (named.length === 0) return;
    // Worked out with this state alone, so another one's knack never keeps it.
    const moves = ({ row: { targetCharacter: by }, effect }: (typeof named)[number]) => !!by && hasKnack(collectModifiers({ sheet: sheetAsRead(by.gameSystem, by.data), applied: [effect] }), 'markMoves');
    const kept = named.filter(moves);
    const rows = named.filter((r) => !kept.includes(r));
    for (const { row } of kept) {
      // That key alone, where it still names the fallen one: the effect read above may be older than the row.
      await prisma.$executeRaw`UPDATE "ActiveEffect" SET "effect" = "effect" - 'markTargetId' WHERE "id" = ${row.id} AND "campaignId" = ${campaignId} AND "effect"->>'markTargetId' = ${foeId}`;
    }
    const ended: EndedRow[] = [];
    await endRows(prisma, { campaignId, id: { in: rows.map((r) => r.row.id) } }, ended);
    await sendEffectsState(io, campaignId);
    await clearEffectConditions(ended);
    for (const { row, effect } of kept) await tell(io, campaignId, row, effect, `${effect.name} can move to another creature: its target fell`, row.targetCharacter?.userId ?? null, undefined, `${effect.name} can move to another creature`);
    for (const { row, effect } of rows) await tell(io, campaignId, row, effect, `${effect.name} is over: its target fell`, row.targetCharacter?.userId ?? null, undefined, `${effect.name} is over`);
  });
}

/** End every state of this creature that what it has `come` to ends (Countercharm: incapacitated or silenced), and tell the DM and its player: the player without the cause where only the DM knows it (`secret`, or a sheet's hidden condition). */
export async function endStates(io: Server, campaignId: string, creature: { characterId: string } | { tokenId: string }, come: Come, secret = false): Promise<void> {
  await bestEffort('states.unconscious', async () => {
    const target = 'characterId' in creature ? { targetCharacterId: creature.characterId } : { targetTokenId: creature.tokenId };
    const rows = (await prisma.activeEffect.findMany({ where: { ...inForce(campaignId), ...target } }))
      .flatMap((row) => { const effect = readEffects([row.effect])?.[0]; return effect && endsWith(come)(effect) ? [{ row, effect }] : []; });
    const ended: EndedRow[] = [];
    if (rows.length > 0) await endRows(prisma, { campaignId, id: { in: rows.map((r) => r.row.id) } }, ended);
    let owner: string | null = null;
    let ownerOver = secret ? 'is over' : overOf(come);
    let names: string[] = [];
    let kept: string[] = [];
    if ('characterId' in creature) {
      const { characterId } = creature;
      const written = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${characterId} AND "campaignId" = ${campaignId} FOR UPDATE`;
        const fresh = await tx.character.findFirst({ where: { id: characterId, campaignId } });
        owner = fresh?.userId ?? null;
        const sheet = fresh?.gameSystem === 'FIFTH_EDITION' ? sheetAsRead(fresh.gameSystem, fresh.data) : null;
        if (sheet && secretCause(sheet, come)) ownerOver = 'is over';
        const over = sheet && withoutStates(sheet, come);
        if (!over) return null;
        ({ names, kept } = over);
        if (names.length === 0) return null;
        return tx.character.update({ where: { id: characterId }, data: { data: toJson(over.sheet) } });
      });
      if (written) await emitCharacterUpdated(campaignId, written, { characterId, tokensChanged: false });
    }
    if (rows.length > 0) {
      await sendEffectsState(io, campaignId);
      await clearEffectConditions(ended);
    }
    for (const { row, effect } of rows) await tell(io, campaignId, row, effect, `${effect.name}: ${overOf(come)}`, owner, undefined, `${effect.name}: ${ownerOver}`);
    const shown = new Set(rows.filter(({ row }) => !row.hidden).map(({ effect }) => effect.name.trim().toLowerCase()));
    const say = [...names.filter((n) => !shown.has(n.trim().toLowerCase())).map((name) => ({ name, more: '' })), ...kept.map((name) => ({ name, more: '. It has numbers of its own, so it is still on the sheet: take it off by hand' }))];
    for (const { name, more } of say) {
      const effect: Effect = { name, source: { kind: 'feature', name }, modifiers: [] };
      await tell(io, campaignId, { id: `sheet:${name}`, targetTokenId: null, targetCharacterId: null, sourceCharacterId: null, sourceTokenId: null, hidden: false, ...target }, effect, `${name}: ${overOf(come)}${more}`, owner, undefined, `${name}: ${ownerOver}${more}`);
    }
  });
}
