// Added for Mistwarden on 2026-12-25.
/**
 * What follows by itself when a creature's hit points or conditions were written (SRD 5.1, Conditions; Damage and
 * Healing; Concentration). Every path that writes them ends here, after its own change is stored:
 *
 * - `settleHitPoints`: a 5E character's own hit points were written. Falling to 0 it is unconscious and prone. An
 *   effect row (AT_ZERO) keeps which of the two Unconscious was its own (`setConditions`, services/effectConditions.ts),
 *   so the first healing takes that one off and no other: one ticked by hand, or that a spell gives as well, stays, and
 *   so does Prone, which is the character's to stand up from. Stable at 0 is still unconscious; a dead character's
 *   conditions are left alone. A form at 0 is not the character at 0: only its own hit points count.
 *   Not where the campaign keeps effects by hand (`automation.effects` manual), nor by itself on a sheet not every
 *   member reads: its token would tell the players of hit points they are not sent, so the DM is told to set them.
 *   Unconscious, at 0 hit points or by any other cause, ends a rage and the states like it (`fellUnconscious`,
 *   services/unconsciousStates.ts), once until it is awake again.
 * - `settleIncapacitated`: a creature that is incapacitated, at 0 hit points or dead concentrates on nothing and
 *   grapples nobody. `automation.concentration` `auto` ends the concentration; `suggest` and `manual` say it to the
 *   owner and the DM once, as a failed save leaves it to them. A grapple ends in every mode, as it does when the target
 *   is moved out of reach (services/reactions.ts).
 *   An opportunity attack card for or against a creature at 0 hit points goes too (services/reactions.ts).
 *   Not for a creature that is only away (`gone`, Hurl Through Hell): the DM is told and decides.
 *   The DM's word on where a charm or a fear comes from goes with the condition (services/bindingSources.ts).
 *
 * No loop: conditions never change hit points here, both ends read what is stored under its lock and do nothing where
 * there is nothing left to end, and a concentration that ends other creatures' conditions only takes conditions off.
 * Never throws: the change that led here stands.
 */

import { dropStableClock, isStableSheet } from './timePassing';
import type { Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { sheetAsRead } from '../legacy/sheetConversion';
import { currentHpInPlay } from '../utils/characterHp';
import { INCAPACITATING, readCreatureState } from '../utils/creatureState';
import { readTokens } from '../utils/prisma-json';
import { makesDeathSave, sheetIsDead, type DeathSaves } from '../utils/rules/hitPoints';
import { readEffects, type Effect } from '../utils/rules/effects/model';
import { sheetConditions, sheetWithoutHiddenConditions } from '../utils/sheetConditions';
import type { Token } from '../websocket/shared';
import { inBackground } from '../utils/backgroundWork';
import { bestEffort, emitCharacterUpdated, getSocketInstance, onCharacterUpdated } from '../websocket/utils';
import { closeRollProposals } from './deathSaveProposals';
import { sheetReadByAll } from './sheetHp';
// Cycles (each reaches effectConditions.ts, which imports this file), used at call time only.
import { dropLooseSources } from './bindingSources';
import { tell } from './effectClock';
import { campaignEffectsMode, endRows, inForce, resendEffects } from './effects';
import { clearEffectConditions, onCharacter, type EndedRow } from './effectConditions';
import { endConcentrationOf } from './concentration';
import { concentrationMode } from './creatureConcentration';
import { endStates, endStatesOfUnconscious } from './unconsciousStates';
import { dropMootOpportunities } from './reactions';
import { ASLEEP } from './nightWatch';

/** The row that keeps a character unconscious at 0 hit points. Not named after the condition, which the sheet lists on its own. */
export const AT_ZERO = {
  name: 'At 0 hit points',
  source: { kind: 'condition', name: '0 hit points' },
  modifiers: [{ kind: 'condition', condition: 'unconscious' }],
  duration: { until: 'manual' },
  tone: 'harmful',
} as const satisfies Effect;

interface SheetState { hp?: { current?: unknown; maximum?: unknown; form?: unknown }; deathSaves?: DeathSaves; exhaustionLevel?: unknown; concentration?: { spell?: unknown; startedAt?: unknown } | null }
const stateOf = (sheet: unknown): SheetState => (sheet && typeof sheet === 'object' ? (sheet as SheetState) : {});

/** Whether a 5E sheet's hit points in play (a form's while in one) are 0; false where it keeps none. */
export function sheetAtZero(sheet: unknown): boolean {
  const { hp } = stateOf(sheet);
  const current = currentHpInPlay(hp);
  return current !== null && current <= 0 && typeof hp?.maximum === 'number' && hp.maximum > 0;
}

/** The first condition among these that incapacitates, as a reader is told it ("Stunned"), or null. */
export function incapacitating(conditions: unknown): string | null {
  const held = (Array.isArray(conditions) ? conditions : []).filter((c): c is string => typeof c === 'string').map((c) => c.trim().toLowerCase());
  const why = INCAPACITATING.find((c) => held.includes(c));
  return why ? why.charAt(0).toUpperCase() + why.slice(1) : null;
}

/** Why a 5E sheet's creature can neither concentrate nor hold on to anyone, or null. */
export const sheetOut = (sheet: unknown): string | null =>
  incapacitating(sheetConditions('FIFTH_EDITION', sheet)) ?? (sheetAtZero(sheet) ? 'At 0 hit points' : sheetIsDead(sheet) ? 'Dead' : null);

const tokenOut = (token: Token): string | null =>
  incapacitating(token.conditions) ?? (token.hp && token.hp.max > 0 && token.hp.current <= 0 ? 'At 0 hit points' : null);

// ── Hit points ──

/** One change at a time per character: a path that waits for it answers with the sheet settled, also where the sheet's own send (registerBindingHooks) began it. */
const busy = new Map<string, Promise<void>>();
async function inTurn(characterId: string, work: () => Promise<void>): Promise<void> {
  const run = (busy.get(characterId) ?? Promise.resolve()).then(work);
  busy.set(characterId, run);
  await run;
  if (busy.get(characterId) === run) busy.delete(characterId);
}

/**
 * A 5E character's hit points were written and sent. `before`: its own current hit points until then, null where the
 * sheet kept none; left out where the change can only have healed. True where the sheet changed again here.
 */
export async function settleHitPoints(campaignId: string, characterId: string, before?: number | null): Promise<boolean> {
  let changed = false;
  await inTurn(characterId, () => bestEffort('conditions.hitPoints', async () => {
    const character = await prisma.character.findFirst({ where: { id: characterId, campaignId }, select: { id: true, userId: true, npc: true, gameSystem: true, data: true, updatedAt: true } });
    if (character?.gameSystem !== 'FIFTH_EDITION') return;
    const sheet = sheetAsRead(character.gameSystem, character.data);
    const { hp, deathSaves, exhaustionLevel } = (sheet ?? {}) as SheetState;
    // Healed, stable or dead: a death save still waiting for its answer has nothing left to change.
    if (!makesDeathSave(hp, deathSaves, exhaustionLevel)) await closeRollProposals(campaignId, { characterId });
    // No longer stable: the next time rolls its 1d4 hours anew (services/timePassing.ts).
    if (!isStableSheet(sheet)) await dropStableClock(campaignId, characterId);
    if (!sheetAtZero(sheet)) await wake(campaignId, characterId);
    else if (before !== undefined && (before === null || before > 0) && !sheetIsDead(sheet)) await fall(campaignId, character);
    if (sheetAtZero(sheet) || unconscious(sheetConditions('FIFTH_EDITION', sheet))) {
      if (!asleep.has(characterId)) await fellUnconscious(campaignId, characterId);
    } else asleep.delete(characterId);
    await settleIncapacitated(campaignId, { characterId });
    const now = await prisma.character.findUnique({ where: { id: characterId }, select: { updatedAt: true } });
    changed = now !== null && now.updatedAt.getTime() !== character.updatedAt.getTime();
  }));
  return changed;
}

/** The characters whose states ended with this unconsciousness, so a player told to take one off by hand is told once. */
const asleep = new Set<string>();
export const unconscious = (conditions: readonly string[] | undefined): boolean => (conditions ?? []).some((c) => c.trim().toLowerCase() === 'unconscious');

/** A character fell unconscious: out of its rage at once. Also for a caller that saw it fall, whoever healed it since. */
export async function fellUnconscious(campaignId: string, characterId: string): Promise<void> {
  asleep.add(characterId);
  await endStatesOfUnconscious(getSocketInstance(), campaignId, { characterId });
}

/** At 0 hit points: unconscious and prone. */
async function fall(campaignId: string, character: { id: string; userId: string; npc: boolean | null }): Promise<void> {
  if ((await campaignEffectsMode(campaignId)) === 'manual') return;
  const io = getSocketInstance();
  if (!(await sheetReadByAll(campaignId, character))) {
    await tell(io, campaignId, noticeRow(character.id, null), AT_ZERO, 'At 0 hit points: unconscious and prone. Set both by hand if the players may know.', null);
    return;
  }
  await lay(campaignId, character.id, AT_ZERO, (sheet) => sheetAtZero(sheet) && !sheetIsDead(sheet));
}

/** A character unconscious and prone by this effect of the server's own (services/nightWatch.ts), until `endUnconsciousBy`. False for one whose sheet not every member reads: the DM's to set. */
export async function layUnconscious(campaignId: string, character: { id: string; userId: string; npc: boolean | null }, effect: Effect): Promise<boolean> {
  if (!(await sheetReadByAll(campaignId, character))) return false;
  await lay(campaignId, character.id, effect, (sheet) => !sheetIsDead(sheet));
  return true;
}

/** That effect ends on these characters, or on everyone, and the Unconscious it set with it; who had it. `onlyAsked`: nothing ends. */
export async function endUnconsciousBy(campaignId: string, characterIds: readonly string[] | null, { source }: Pick<Effect, 'source'>, onlyAsked = false): Promise<string[]> {
  const where = { ...rowsBy(campaignId, source), ...(characterIds && { targetCharacterId: { in: [...characterIds] } }) };
  const rows = await prisma.activeEffect.findMany({ where, select: { targetCharacterId: true } });
  if (rows.length > 0 && !onlyAsked) {
    const ended: EndedRow[] = [];
    await endRows(prisma, where, ended);
    await resendEffects(campaignId, getSocketInstance());
    await clearEffectConditions(ended);
  }
  return rows.flatMap((r) => r.targetCharacterId ?? []);
}

/** Put the effect and its conditions on a character, `may` allowing it of the sheet as it is then. */
async function lay(campaignId: string, characterId: string, effect: Effect, may: (sheet: unknown) => boolean): Promise<void> {
  let made = false;
  await onCharacter(campaignId, characterId, async (tx, have, _applied, { sheet }) => {
    const none = { next: [...have] };
    if (!may(sheet)) return none;
    // Healed and down again before the healing was settled: its row still stands, and goes on.
    const standing = await tx.activeEffect.findFirst({ where: { ...rowsBy(campaignId, effect.source), targetCharacterId: characterId }, select: { id: true } });
    const missing = ['Unconscious', 'Prone'].filter((c) => !have.includes(c));
    const setConditions = missing.includes('Unconscious') ? ['unconscious'] : [];
    made = !standing;
    return {
      next: [...have, ...missing],
      // Everyone sees it fall, whatever a hidden effect gave it before.
      shown: ['Unconscious', 'Prone'],
      after: async (t) => {
        if (!standing) await t.activeEffect.create({ data: { campaignId, targetCharacterId: characterId, effect: effect as unknown as Prisma.InputJsonValue, setConditions } });
        else if (setConditions.length > 0) await t.activeEffect.update({ where: { id: standing.id }, data: { setConditions } });
      },
    };
  });
  if (made) await resendEffects(campaignId, getSocketInstance());
}

/** The rows of an effect the server puts on by itself. */
const rowsBy = (campaignId: string, source: Effect['source']): Prisma.ActiveEffectWhereInput => ({
  ...inForce(campaignId), sourceCharacterId: null, sourceTokenId: null,
  AND: [{ effect: { path: ['source', 'kind'], equals: source.kind } }, { effect: { path: ['source', 'name'], equals: source.name } }],
});
const atZeroRows = (campaignId: string, characterId: string): Prisma.ActiveEffectWhereInput => ({ ...rowsBy(campaignId, AT_ZERO.source), targetCharacterId: characterId });

/**
 * The sheet without the conditions its AT_ZERO row set, or the one that keeps it asleep, for a copy or a character leaving the campaign: neither takes the
 * row along, so no healing would take them off. As it was where it has none. `ended`: it leaves, and the row ends here.
 */
export async function sheetOffAtZero<T>(tx: Prisma.TransactionClient | typeof prisma, campaignId: string, characterId: string, sheet: T, ended?: EndedRow[]): Promise<T> {
  const where: Prisma.ActiveEffectWhereInput = { targetCharacterId: characterId, OR: [rowsBy(campaignId, AT_ZERO.source), rowsBy(campaignId, ASLEEP.source)] };
  const set = new Set((await tx.activeEffect.findMany({ where, select: { setConditions: true } })).flatMap((r) => r.setConditions));
  if (ended) await endRows(tx, where, ended);
  const { conditions } = (sheet ?? {}) as { conditions?: unknown };
  if (set.size === 0 || !Array.isArray(conditions)) return sheet;
  return { ...sheet, conditions: conditions.filter((c) => typeof c !== 'string' || !set.has(c.trim().toLowerCase())) };
}

/** Above 0 again: the row ends, and the Unconscious it set with it. */
async function wake(campaignId: string, characterId: string): Promise<void> {
  if ((await prisma.activeEffect.count({ where: atZeroRows(campaignId, characterId) })) === 0) return;
  const ended: EndedRow[] = [];
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${characterId} FOR UPDATE`;
    const fresh = await tx.character.findUnique({ where: { id: characterId }, select: { data: true, gameSystem: true } });
    // Down again meanwhile: the row stays.
    if (fresh && !sheetAtZero(sheetAsRead(fresh.gameSystem, fresh.data))) await endRows(tx, atZeroRows(campaignId, characterId), ended);
  });
  if (ended.length === 0) return;
  await resendEffects(campaignId, getSocketInstance());
  await clearEffectConditions(ended);
}

// ── Incapacitated ──

type Creature = { characterId: string } | { tokenId: string };

const noticeRow = (characterId: string | null, tokenId: string | null) => ({
  id: `incapacitated:${characterId ?? tokenId}`, targetCharacterId: characterId, targetTokenId: tokenId, sourceCharacterId: null, sourceTokenId: null, hidden: false,
});

/** The concentrations already said to be over, by creature, so a sheet sent again while it is out says it once. */
const told = new Map<string, string>();

/**
 * A creature's conditions or hit points were written: where they leave it incapacitated, its concentration and the
 * grapples it holds end. A token bound to a character is that character's sheet's to settle.
 */
export async function settleIncapacitated(campaignId: string, creature: Creature): Promise<void> {
  await bestEffort('conditions.sources', () => dropLooseSources(campaignId, creature));
  await bestEffort('conditions.incapacitated', async () => {
    if ('characterId' in creature) await settleSheet(campaignId, creature.characterId);
    else await settleToken(campaignId, creature.tokenId);
  });
  await dropMootOpportunities(campaignId);
}

/** Whether a creature is incapacitated by nothing but an effect that took it away (model.ts `gone`): not ticked by hand, nor by another effect. */
async function onlyGone(campaignId: string, target: { targetCharacterId: string } | { targetTokenId: string }): Promise<boolean> {
  const rows = await prisma.activeEffect.findMany({ where: { ...inForce(campaignId), ...target }, select: { effect: true, setConditions: true } });
  const giving = rows.flatMap(({ effect, setConditions }) => (readEffects([effect])?.[0]?.modifiers ?? []).flatMap((m) => (m.kind === 'condition' && m.condition === 'incapacitated' ? [{ gone: m.gone === true, set: setConditions.includes('incapacitated') }] : [])));
  return giving.length > 0 && giving.every((g) => g.gone) && giving.some((g) => g.set);
}

/** The DM alone hears, once, that a creature that is gone holds a concentration or a grapple still. */
async function sayGone(campaignId: string, characterId: string | null, tokenId: string | null, concentrates: boolean): Promise<void> {
  const key = (characterId ?? tokenId)!;
  if (told.get(key) === 'gone') return;
  const grapples = grapplesBy(campaignId, characterId ? { sourceCharacterId: characterId } : { sourceTokenId: tokenId! });
  if (!concentrates && (await prisma.activeEffect.count({ where: grapples })) === 0) return;
  if (told.get(key) === 'gone') return;
  told.set(key, 'gone');
  await tell(getSocketInstance(), campaignId, noticeRow(characterId, tokenId), { name: 'Gone', source: { kind: 'condition', name: 'Gone' }, modifiers: [] },
    'Gone: the creature is away until it returns. Its concentration and any grapple it holds go on: end them by hand if they should.', null);
}

async function settleSheet(campaignId: string, characterId: string): Promise<void> {
  const character = await prisma.character.findFirst({ where: { id: characterId, campaignId }, select: { userId: true, gameSystem: true, data: true } });
  if (character?.gameSystem !== 'FIFTH_EDITION') return;
  const why = sheetOut(sheetAsRead(character.gameSystem, character.data));
  if (!why) { told.delete(characterId); return; }
  if (why === 'Incapacitated' && (await onlyGone(campaignId, { targetCharacterId: characterId }))) return sayGone(campaignId, characterId, null, !!stateOf(character.data).concentration?.spell);
  await endStates(getSocketInstance(), campaignId, { characterId }, 'incapacitated');
  await endGrapplesBy(campaignId, { sourceCharacterId: characterId });
  const spellOf = (sheet: unknown) => { const spell = stateOf(sheet).concentration?.spell; return typeof spell === 'string' && spell ? spell : null; };
  const spell = spellOf(character.data);
  if (!spell) return;
  if ((await concentrationMode(campaignId)) === 'auto') {
    const done = await endConcentrationOf(campaignId, { characterId }, (sheet) => !!spellOf(sheet) && sheetOut(sheetAsRead('FIFTH_EDITION', sheet as Prisma.JsonValue)) !== null);
    if (done.ended) await emitCharacterUpdated(campaignId, done.character, { characterId, tokensChanged: false });
    return;
  }
  const said = JSON.stringify([spell, stateOf(character.data).concentration?.startedAt ?? null]);
  if (told.get(characterId) === said) return;
  told.set(characterId, said);
  const ends = `an incapacitated creature can't concentrate. End ${spell} on the sheet.`;
  // The owner is told the rule alone; where only the DM knows what leaves the creature out, no more than that it is over.
  const hidden = !sheetOut(sheetWithoutHiddenConditions(sheetAsRead(character.gameSystem, character.data)));
  await tell(getSocketInstance(), campaignId, { ...noticeRow(characterId, null), hidden }, notice(spell), `${why}: ${ends}`, character.userId, `Concentration: is over. End ${spell} on the sheet.`, `Concentration: ${ends}`);
}

const notice = (spell: string): Effect => ({ name: 'Concentration', source: { kind: 'spell', name: spell }, modifiers: [] });

async function settleToken(campaignId: string, tokenId: string): Promise<void> {
  const maps = await prisma.map.findMany({ where: { campaignId }, select: { tokens: true } });
  const token = maps.flatMap((m) => readTokens(m.tokens)).find((t) => t.id === tokenId);
  if (!token || token.characterId) return;
  const why = tokenOut(token);
  if (!why) { told.delete(tokenId); return; }
  if (why === 'Incapacitated' && (await onlyGone(campaignId, { targetTokenId: tokenId }))) {
    return sayGone(campaignId, null, tokenId, (await prisma.activeEffect.count({ where: { ...inForce(campaignId), concentrationOf: tokenId } })) > 0);
  }
  await endStates(getSocketInstance(), campaignId, { tokenId }, 'incapacitated');
  if (unconscious(token.conditions) || (token.hp && token.hp.max > 0 && token.hp.current <= 0)) await endStatesOfUnconscious(getSocketInstance(), campaignId, { tokenId });
  await endGrapplesBy(campaignId, { sourceTokenId: tokenId });
  // What it concentrates on, or an effect the DM put on by hand as held by it.
  const { concentration } = readCreatureState(token.creatureState);
  const held = concentration ? null : await prisma.activeEffect.findFirst({ where: { ...inForce(campaignId), concentrationOf: tokenId }, select: { id: true, effect: true } });
  if (!concentration && !held) return;
  if ((await concentrationMode(campaignId)) === 'auto') {
    await endConcentrationOf(campaignId, { tokenId }, (now) => !!now.token && tokenOut(now.token) !== null);
    return;
  }
  const said = concentration?.startedAt ?? held!.id;
  if (told.get(tokenId) === said) return;
  told.set(tokenId, said);
  const spell = concentration?.spell ?? readEffects([held!.effect])?.[0]?.name ?? 'its spell';
  await tell(getSocketInstance(), campaignId, noticeRow(null, tokenId), notice(spell), `${why}: an incapacitated creature can't concentrate. End ${spell} by hand.`, null);
}

/** The grapples a creature holds: a won contest's rows (services/turnEconomy.ts decide). */
const grapplesBy = (campaignId: string, source: { sourceCharacterId: string } | { sourceTokenId: string }): Prisma.ActiveEffectWhereInput => ({
  ...inForce(campaignId), ...source,
  AND: [
    { effect: { path: ['name'], equals: 'Grappled' } },
    { effect: { path: ['source', 'kind'], equals: 'condition' } },
    { effect: { path: ['source', 'name'], equals: 'Grapple' } },
  ],
});

/** SRD 5.1, Grappled: "The condition ends if the grappler is incapacitated". */
async function endGrapplesBy(campaignId: string, source: { sourceCharacterId: string } | { sourceTokenId: string }): Promise<void> {
  const ended: EndedRow[] = [];
  if ((await endRows(prisma, grapplesBy(campaignId, source), ended)) === 0) return;
  await resendEffects(campaignId, getSocketInstance());
  await clearEffectConditions(ended);
}

let unhook: (() => void) | null = null;

/** Whatever wrote a sheet sends it: a condition ticked by hand, by an effect or on a token ends up here, and so does a healing of any path. Once per process. */
export function registerBindingHooks(): void {
  if (unhook) return;
  unhook = onCharacterUpdated(({ campaignId, characterId, gameSystem }) => {
    if (gameSystem === 'FIFTH_EDITION') inBackground('conditions.hitPoints', async () => { await settleHitPoints(campaignId, characterId); });
  });
}
