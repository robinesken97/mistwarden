// Added for Mistwarden on 2027-01-02.
/**
 * A chase (5E, 2014 rules): some flee, others follow. The app keeps the distance of each pair, whose turn it is, and what sprinting costs.
 *
 * - A turn: `chase.move` goes up to the creature's speed, a sprint adds the speed once more and takes the action. 3 + the Constitution modifier
 *   sprints are free (at least 1); each one after that asks for a DC 10 Constitution check as the turn ends, and a failure is a level of
 *   exhaustion. At level 5 a creature is out. A rest ends what the chase brought (utils/travelFields.ts restedFromChase).
 * - As a turn ends a d20 on the chase's table says what is in the way of the next one (services/chaseTables.ts).
 * - As a round ends each that flees and is out of sight of all who follow rolls Stealth, and gets away with more than the highest passive
 *   Perception of theirs, or the check of one that searched.
 * - Nobody in it makes opportunity attacks on another in it (services/reactions.ts).
 * The campaign's `chase...` rules change each of these (utils/rules/tableRules.ts).
 *
 * `automation.standardActions` says how far the app goes: `auto` does it, `suggest` asks the player for each check (services/rollRequests.ts) and the DM before
 * anything comes of it, `manual` keeps the order, the distances and the count of the sprints. Where the campaign rolls its dice at the table, `auto` asks for the dice as well.
 * Whatever waits is a step of the chase (utils/chase.ts ChaseStep); the DM can settle each by hand, in every mode.
 *
 * Beside a fight that runs (`linked`), the turns are the tracker's: its order, and every pass and Previous turn there is one here (chaseFollowsFight).
 * Without one the chase has an order of its own, and can end in a fight that takes it over.
 *
 * Every step is kept with the chase as it stood before, and can be taken back, with what it did to a sheet or a token (`takeBack`). Rolls stay in the log.
 *
 * Distances count what moves here. Tokens moved on the map change none: `chase.edit { fromMap }` reads them off the map again.
 */

import { randomUUID } from 'crypto';
import type { Server } from 'socket.io';
import { prisma } from '../config/database';
import { sheetAsRead } from '../legacy/sheetConversion';
import {
  feetLeft, freeSprintsOf, freshTurn, hazardOf, inOrder, isIn, isOver, movedBy, nextAfter, OUT_AT, participantOf, sprintsOwed, SPRINT_DC, CHASE_HISTORY_MAX, CHASE_PARTICIPANTS_MAX, CHASE_SPEEDS, CHASE_STEPS_MAX,
  type Chase, type ChaseCheck, type ChaseCost, type ChaseParticipant, type ChaseSpeedKind, type ChaseStep,
} from '../utils/chase';
import { inBackground, inBackgroundAfter } from '../utils/backgroundWork';
import { onMapWritten } from '../utils/mapTokens';
import { toJson } from '../utils/prisma-json';
import { resolveCharacterInitiative, resolveStatBlockInitiative } from '../utils/rules/initiative';
import { abilityModifier, exhaustionRuleOf, exhaustionSpeed, sheetAbilityModifier } from '../utils/rules/fifthEdition';
import { tableRulesOf, type TableRules } from '../utils/rules/tableRules';
import { tokenDistanceFt } from '../utils/rules/targetContext';
import { heldEffectsOn, immuneConditions, sheetWithoutHiddenConditions } from '../utils/sheetConditions';
import { tokenDisplayName } from '../utils/tokenDisplayName';
import { holdCharacter } from '../utils/memberCharacters';
import { walksOn } from '../utils/travelMap';
import type { ChaseAdd, ChaseComplication, ChaseEdit, ChaseEnd, ChaseEndTurn, ChaseInitiative, ChaseJoins, ChaseMove, ChaseOne, ChaseSearch, ChaseSettle, ChaseStart, ChaseUndo } from '../validators/chase';
import type { CheckRequest } from '../validators/rollRequests';
import type { TypedRoll } from '../validators/typedRoll';
import { getState, onFightEmptied, type CombatState } from '../websocket/initiativeState';
import type { Token } from '../websocket/shared';
import { bestEffort, emitCharacterUpdated, getSocketInstance } from '../websocket/utils';
import { changeCharacterHitPoints } from '../websocket/handlers/characters';
import { damageToken, healToken } from '../websocket/handlers/damage';
import { chaseRuns, chaseSeenOn, inChase, readChase, stepsLeftOf, writeChase, type ChaseDid, type HeldChase } from './chaseState';
import { chaseTable, chaseTableId } from './chaseTables';
import { castOf, openSteps, plays, readCast, sendChase, type Cast, type CastMember } from './chaseView';
import { gmRoller, rollForMember } from './dice';
import { applyEffect, endEffect, seenBy } from './effects';
import { tellGms } from './falls';
// A cycle (initiative.ts tells this file of each turn), used at call time only.
import { addCombatants, endTurn, nextTurn, previousTurn, resendInitiativeState, setInitiative, startCombat } from './initiative';
import { rollForGm } from './libraryTables';
import { TableLimitError } from './randomTables';
import { canMoveTokensNow, PAUSED_MOVE_REFUSAL } from './permissions';
import { throwsRealDice } from './realDice';
import { answerCheck, closeCheck, requestCheck, requestOpen, type AskedFor, type CheckResult } from './rollRequests';
import { readMovers } from './creatureSpeeds';
import { tire } from './sceneSaves';
import { emitHitPoints, sheetReadByAll } from './sheetHp';
import { partyCharacters } from './sides';
import { fifthBlock, passiveScores, whoSeesWhom } from './stealth';
import { typedExpression, typedWords } from './typedRolls';
import { changeEconomy, mapTokens, modeOf, setEconomy, spendsSlot, useStandardAction, type AutomationMode, type EconomyActor, type Outcome } from './turnEconomy';

const refuse = (error: string): { ok: false; error: string } => ({ ok: false, error });

export const CHASE_DM_ONLY = 'Only the DM can do that in a chase';
export const NO_CHASE = 'No chase is running';
/** The one answer to anybody but a GM, whether it is another's creature, one they do not know of, a turn that is over, or no chase runs at all: it tells nothing of one. */
export const NOT_YOURS = 'That is not yours to do in a chase now';
/** To a GM's press that was made on an older state of the chase, a second press of the same button among them. */
export const LOOK_AGAIN = 'Something else has happened since: look again';
const noChase = ({ role }: EconomyActor) => refuse(role === 'GM' ? NO_CHASE : NOT_YOURS);
const NOT_IN_IT = 'That creature is not in the chase';
const STEP_OVER = 'That is settled already';
const SPRINT_LABEL = 'Dash';

// ── A step ──

/** What a piece of work on the chase has at hand. `now` is changed in place. */
interface Work {
  io: Server; campaignId: string; actor: EconomyActor;
  now: Chase;
  did: ChaseDid[];
  mode: AutomationMode;
  /** The campaign rolls its dice at the table: what a die decides waits for it. */
  byHand: boolean;
  rules: TableRules;
  /** The stored rules, for the speeds. */
  stored: Record<string, unknown>;
  cast: Cast;
}

const SETTINGS = { status: true, gameSystem: true, rules: true, automation: true, trackEncumbrance: true } as const;
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

async function workOn(io: Server, actor: EconomyActor, now: Chase): Promise<Work> {
  const campaign = await prisma.campaign.findUnique({ where: { id: actor.campaignId }, select: SETTINGS });
  const automation = obj(campaign?.automation);
  return {
    io, campaignId: actor.campaignId, actor, now, did: [], mode: modeOf(automation, 'standardActions'), byHand: automation.dice === 'table',
    rules: tableRulesOf(campaign?.rules), stored: obj(campaign?.rules), cast: await readCast(actor.campaignId, now.participants),
  };
}

/** Its fight is over: it stands beside none any more, and neither does any step it can go back to. */
function apart({ now, back }: HeldChase): void {
  for (const chase of [now, ...back.map((b) => b.chase)]) { delete chase.linked; delete chase.ahead; }
}

/** The chase as it is now. */
async function current(campaignId: string): Promise<HeldChase | null> {
  const held = await readChase(campaignId);
  if (held?.now.linked && !getState(campaignId).active) apart(held);
  return held;
}

/** One step: done, kept with the way back, and told. `work` refuses before it changes anything. `stepsLeft`: what a GM's page had when they pressed. */
async function step<T extends object>(io: Server, actor: EconomyActor, what: string, work: (w: Work) => Promise<Outcome<T>>, stepsLeft?: number): Promise<Outcome<T>> {
  const { campaignId } = actor;
  return inChase(campaignId, async () => {
    const held = await current(campaignId);
    if (!held) return noChase(actor);
    if (stale(actor, held, stepsLeft)) return refuse(LOOK_AGAIN);
    const before = structuredClone(held.now);
    const w = await workOn(io, actor, held.now);
    const done = await work(w);
    if (!done.ok) return done;
    await keep(w, held, before, what);
    return done;
  });
}

const stale = ({ role }: EconomyActor, held: HeldChase, stepsLeft: number | undefined): boolean => role === 'GM' && stepsLeft !== undefined && stepsLeft !== stepsLeftOf(held);

async function keep(w: Work, held: HeldChase, before: Chase, what: string): Promise<void> {
  // What waited for one who is out of it waits no longer.
  const open = openSteps(w.now);
  await closeAsked(w, w.now.steps.filter((s) => !open.includes(s)));
  w.now.steps = open.slice(-CHASE_STEPS_MAX);
  held.back.push({ chase: before, what, by: w.actor.userId, did: w.did });
  held.dropped += held.back.splice(0, held.back.length - CHASE_HISTORY_MAX).length;
  await writeChase(w.campaignId, held);
  await sendChase(w.io, w.campaignId, held);
}

/** Whether the actor may act for this creature now: a GM, or the player who plays it while the session runs. */
async function mayAct(w: Work, p: ChaseParticipant | undefined): Promise<string | null> {
  if (w.actor.role === 'GM') return p ? null : NOT_IN_IT;
  const member = p && castOf(w.cast, p);
  if (w.actor.role !== 'PLAYER' || !member) return NOT_YOURS;
  const seen = (await seenBy(w.campaignId, [{ userId: w.actor.userId, role: 'PLAYER' }])).get(w.actor.userId);
  if (!plays(w.actor.userId, member, seen)) return NOT_YOURS;
  const { status } = await prisma.campaign.findUniqueOrThrow({ where: { id: w.campaignId }, select: { status: true } });
  return canMoveTokensNow(w.actor.role, status) ? null : PAUSED_MOVE_REFUSAL;
}

/** The participant whose turn this request is for, or why not. */
async function acting(w: Work, { participantId, turnId }: { participantId?: string; turnId: string }): Promise<Outcome<{ p: ChaseParticipant }>> {
  const p = participantOf(w.now, participantId ?? w.now.currentId);
  const no = await mayAct(w, p);
  if (no) return refuse(no);
  if (p!.id !== w.now.currentId || turnId !== w.now.turnId || !isIn(p)) return refuse(w.actor.role === 'GM' ? 'It is not its turn in the chase' : NOT_YOURS);
  return { ok: true, p: p! };
}

// ── What a creature has ──

/** A sheet without a token, or a token that is gone, as one for what reads tokens. */
function bodyOf(p: ChaseParticipant, { token, sheet }: CastMember): Token | null {
  if (token) return token;
  if (!sheet) return null;
  const conditions = obj(sheet.data).conditions;
  return { id: `sheet:${p.id}`, name: p.name, characterId: sheet.id, conditions: Array.isArray(conditions) ? conditions.filter((c): c is string => typeof c === 'string') : [] } as unknown as Token;
}

/** The speeds as they are now. The number the DM typed stands; a stat block's are lessened by the exhaustion of the chase, which a sheet's have in them already. */
async function readSpeeds(w: Pick<Work, 'campaignId' | 'cast' | 'stored'>, participants: readonly ChaseParticipant[]): Promise<void> {
  const bodies = participants.flatMap((p) => { const body = bodyOf(p, castOf(w.cast, p)); return body ? [{ p, body }] : []; });
  // A mount that takes no part itself lends its speed.
  const maps = new Map<string, Token[]>();
  for (const { p, body } of bodies) {
    const { mapId } = castOf(w.cast, p);
    if (body.mountedOn && mapId && !maps.has(mapId)) maps.set(mapId, (await mapTokens(w.campaignId, mapId, true))?.tokens ?? []);
  }
  const mountOf = (p: ChaseParticipant, body: Token) => (body.mountedOn ? maps.get(castOf(w.cast, p).mapId ?? '')?.find((t) => t.id === body.mountedOn) : undefined);
  const movers = await readMovers(prisma, w.campaignId, bodies.flatMap(({ p, body }) => [body, mountOf(p, body) ?? []].flat()), w.stored);
  for (const { p, body } of bodies) {
    const read = (id: string): Partial<Record<ChaseSpeedKind, number>> => Object.fromEntries(Object.entries(movers.get(id)?.speeds ?? {}).flatMap(([kind, feet]) => (feet === null ? [] : [[kind, feet]])));
    const mount = mountOf(p, body);
    const ridden = mount ? Object.values(read(mount.id)) : [];
    p.speeds = { ...read(body.id), ...(ridden.length > 0 && { mount: Math.max(...ridden) }) };
    if (!p.characterId) for (const kind of CHASE_SPEEDS) if (kind !== 'mount' && p.speeds[kind] !== undefined) p.speeds[kind] = exhaustionSpeed(p.speeds[kind], p.exhaustion, exhaustionRuleOf(w.stored));
    if (!p.speed.byHand) p.speed = { kind: p.speed.kind, feet: p.speeds[p.speed.kind] ?? null };
  }
}

/** Its Constitution modifier; 0 where nothing says. */
function conOf({ token, sheet }: CastMember): number {
  if (sheet) return sheet.gameSystem === 'FIFTH_EDITION' ? sheetAbilityModifier(sheetAsRead('FIFTH_EDITION', sheet.data as never), 'constitution') : 0;
  const score = obj(fifthBlock(token?.statBlock)?.abilities).con;
  return typeof score === 'number' ? abilityModifier(score) : 0;
}

/** Whether exhaustion can come to it. */
async function tires(w: Work, p: ChaseParticipant): Promise<boolean> {
  const { token, sheet } = castOf(w.cast, p);
  const target = sheet ? { characterId: sheet.id } : token ? { tokenId: token.id } : null;
  if (!target) return true;
  return immuneConditions(['exhausted'], { ...(sheet ? { sheet: sheet.data } : { statBlock: token!.statBlock }), applied: await heldEffectsOn(prisma, w.campaignId, target) }).length === 0;
}

// ── Checks ──

/** The check as services/rollRequests.ts is asked for it, by the DM who holds the seat; null for a creature that is no longer there. */
async function asked(w: Work, p: ChaseParticipant, check: ChaseCheck, dc: number | null, from: AskedFor): Promise<string | null> {
  const { token, sheet } = castOf(w.cast, p);
  const gm = await gmRoller(w.campaignId);
  if (!gm || (!token && !sheet)) return null;
  const target = token ? { tokenId: token.id } : { characterId: sheet!.id };
  // The DC of a sprint is the same for all; any other would tell of the table, or of who follows.
  const showDc = dc === SPRINT_DC && 'ability' in check && check.ability === 'con' && !from.edge;
  const made = await requestCheck(w.io, gm, { targets: [target], check: check as CheckRequest['check'], ...(dc !== null && { dc, showDc }) }, undefined, from);
  return made.ok ? made.request.requestId : null;
}

/** A check the app rolls at once; null where it cannot. By `by`, whose typed total it may be, else by the DM. */
async function rolled(w: Work, p: ChaseParticipant, check: ChaseCheck, dc: number | null, edge: AskedFor['edge'], by?: { actor: EconomyActor; typed?: TypedRoll }): Promise<CheckResult | null> {
  const requestId = await asked(w, p, check, dc, { quiet: true, ...(edge && { edge }) });
  if (!requestId) return null;
  const gm = (await gmRoller(w.campaignId))!;
  const { sheet, token } = castOf(w.cast, p);
  const answer = await answerCheck(w.io, by?.actor ?? gm, { requestId, creatureId: sheet?.id ?? token!.id, ...(by?.typed && { typed: by.typed }) });
  if (!answer.ok) {
    await closeCheck(w.io, gm, { requestId, withdraw: true });
    return null;
  }
  const { total, success = null, automatic } = answer;
  // A player's own answer leaves out how it went where the DC is the DM's.
  return { total, success: automatic || dc === null || total === null ? success : success ?? total >= dc };
}

const edgeOf = (p: ChaseParticipant): AskedFor['edge'] => (p.edge ? { label: p.edge.why || 'The DM', effect: p.edge.mode === 'advantage' ? 'adv' : 'dis' } : undefined);

/** Ask the one it is for: its player gets the card, the DM can answer as for any check. */
async function ask(w: Work, s: ChaseStep): Promise<void> {
  const p = participantOf(w.now, s.for);
  if (!p || !s.check) return;
  const { campaignId } = w;
  const requestId = await asked(w, p, s.check, s.dc ?? null, {
    ...(s.kind === 'escape' && p.edge && { edge: edgeOf(p) }), ...(s.kind === 'hazard' && s.text && { text: s.text }),
    answered: (_creature, result) => answeredInChase(campaignId, s.id, result),
  });
  if (requestId) s.requestId = requestId;
  else delete s.requestId;
}

/** The answer to a check that was asked (services/rollRequests.ts). One whose step is gone, taken back meanwhile, changes nothing. */
async function answeredInChase(campaignId: string, stepId: string, result: CheckResult): Promise<void> {
  const gm = await gmRoller(campaignId);
  if (!gm) return;
  await step(getSocketInstance(), gm, 'check', async (w) => {
    const s = w.now.steps.find((one) => one.id === stepId);
    if (!s) return refuse(STEP_OVER);
    await checkDone(w, s, result);
    return { ok: true };
  });
}

/** Withdraw what these steps are asked with. */
async function closeAsked(w: Pick<Work, 'io' | 'campaignId'>, steps: readonly ChaseStep[]): Promise<void> {
  for (const { requestId } of steps) {
    if (!requestId || !requestOpen(w.campaignId, requestId)) continue;
    const gm = await gmRoller(w.campaignId);
    if (gm) await closeCheck(w.io, gm, { requestId, withdraw: true });
  }
}

/** Add a check that is due: rolled at once where the app does it all, else asked. */
async function due(w: Work, s: Omit<ChaseStep, 'id'>, by?: { actor: EconomyActor; typed?: TypedRoll }): Promise<void> {
  const made: ChaseStep = { id: randomUUID(), ...s };
  w.now.steps.push(made);
  const p = participantOf(w.now, s.for)!;
  const { sheet, token } = castOf(w.cast, p);
  // Rolled by who pressed for it, or asked of who throws the dice by hand (services/realDice.ts).
  if (by?.typed || (w.mode === 'auto' && !w.byHand && !(await throwsRealDice(w.campaignId, { targetCharacterId: sheet?.id, targetTokenId: token?.id })))) {
    const result = await rolled(w, p, s.check!, s.dc ?? null, s.kind === 'escape' ? edgeOf(p) : undefined, by);
    if (result) return checkDone(w, made, result);
  }
  await ask(w, made);
}

/** How a check went. Without a DC to hold it against the DM decides. */
async function checkDone(w: Work, s: ChaseStep, { total, success }: Pick<CheckResult, 'total' | 'success'>): Promise<void> {
  w.now.steps = w.now.steps.filter((one) => one.id !== s.id);
  await closeAsked(w, [s]);
  const p = participantOf(w.now, s.for);
  if (!p) return;
  if (s.kind === 'escape') {
    if (success === false) return;
    return comesOf(w, p, { end: 'escaped' }, { ...s, total }, success === null);
  }
  if (success === true) return;
  const cost = s.kind === 'sprint' ? { exhaustion: 1 } : s.cost;
  if (cost) await comesOf(w, p, cost, { ...s, total }, success === null);
}

/** What comes of it happens, or waits for the DM's word: everywhere but on auto, for dice thrown at the table, and where `unsure`. */
async function comesOf(w: Work, p: ChaseParticipant, cost: ChaseCost, s: Pick<ChaseStep, 'text' | 'against' | 'total' | 'kind'>, unsure = false): Promise<void> {
  if (w.mode === 'auto' && !unsure && !(w.byHand && cost.damage?.length)) return happens(w, p, cost, s.text);
  w.now.steps.push({ id: randomUUID(), kind: 'outcome', for: p.id, cost, text: s.text ?? (s.kind === 'sprint' ? SPRINT_LABEL : 'Out of sight'), ...(s.against && { against: s.against }), ...(s.total !== undefined && { total: s.total }) });
}

const hitPointsOf = (data: unknown): object => { const { hp, deathSaves } = obj(data); return { hp: hp ?? null, deathSaves: deathSaves ?? null }; };
const sheetData = async (id: string): Promise<unknown> => (await prisma.character.findUnique({ where: { id }, select: { data: true } }))?.data;

/** Do it to the creature, noting what the way back has to undo. */
async function happens(w: Work, p: ChaseParticipant, { exhaustion = 0, feet = 0, damage = [], effects = [], end }: ChaseCost, label = SPRINT_LABEL): Promise<void> {
  const { io, campaignId, did } = w;
  const { token, sheet, mapId } = castOf(w.cast, p);
  const problems: string[] = [];
  if (end) p.state = end;
  p.turn.lost += feet;
  for (let n = 0; n < exhaustion; n++) {
    p.exhaustion = Math.min(6, p.exhaustion + 1);
    let level: number | null | false = p.exhaustion;
    if (sheet) {
      const was = hitPointsOf(await sheetData(sheet.id));
      level = sheet.gameSystem === 'FIFTH_EDITION' ? await tire(campaignId, sheet.id, { chase: true }) : null;
      if (typeof level === 'number') {
        // The maximum it lowers may take hit points: given back after the level is.
        const left = hitPointsOf(await sheetData(sheet.id));
        if (JSON.stringify(was) !== JSON.stringify(left)) did.push({ kind: 'hitPoints', characterId: sheet.id, was, left });
        did.push({ kind: 'exhaustion', characterId: sheet.id });
      }
      // The sheet stands at 5 already: as far as this goes.
      if (level === false) level = OUT_AT;
      if (level === null) { problems.push('its sheet keeps no exhaustion'); level = p.exhaustion; }
    }
    if (level >= OUT_AT && isIn(p)) {
      p.state = 'out';
      await tellGms(campaignId, 'Chase', `${p.name} is too exhausted to go on and is out of the chase.`, token?.id);
    }
  }
  const hurts = damage.filter((d) => d.amount > 0);
  if (hurts.length > 0) {
    if (sheet) {
      const was = hitPointsOf(await sheetData(sheet.id));
      for (const { amount, type } of hurts) if (!(await changeCharacterHitPoints(io, campaignId, sheet.id, -amount, type ? { type, magical: false, attack: false } : undefined))) problems.push('it keeps no hit points');
      did.push({ kind: 'hitPoints', characterId: sheet.id, was, left: hitPointsOf(await sheetData(sheet.id)) });
    } else if (token && mapId) {
      const before = token.hp?.current ?? 0;
      const hurt = await damageToken(io, campaignId, { mapId, tokenId: token.id, parts: hurts, traits: { magical: false, attack: false } });
      if ('error' in hurt) problems.push('it keeps no hit points');
      else {
        const after = (await readCast(campaignId, [p])).of.get(p.id)?.token?.hp?.current ?? before;
        if (before > after) did.push({ kind: 'tokenHitPoints', tokenId: token.id, amount: before - after });
      }
    } else problems.push('it has neither a sheet nor a token');
  }
  const target = sheet ? { characterId: sheet.id } : token ? { tokenId: token.id } : null;
  const gm = effects.length > 0 ? await gmRoller(campaignId) : null;
  for (const { name, conditions = [], modifiers = [], rounds } of effects) {
    const put = target && gm ? await applyEffect(io, { campaignId, userId: gm.userId, role: 'GM' }, { targets: [target], effect: {
      name, source: { kind: 'manual', name }, modifiers: [...conditions.map((condition) => ({ kind: 'condition' as const, condition })), ...modifiers], duration: rounds === undefined ? { until: 'manual' } : { rounds },
    } }) : refuse('it has neither a sheet nor a token');
    if (put.ok) did.push({ kind: 'effects', ids: put.created });
    else problems.push(put.error);
  }
  if (problems.length > 0) await tellGms(campaignId, 'Chase', `${label}: for ${p.name} not all of it could be done (${[...new Set(problems)].join('; ')}).`, token?.id);
  // Exhaustion, a fall: the speed is another now.
  if (exhaustion > 0 || effects.length > 0) {
    w.cast = await readCast(campaignId, w.now.participants);
    await readSpeeds(w, [p]);
  }
}

// ── What is in the way ──

/** Roll on the chase's table for a creature, or take the die as `total`: what comes up waits as `coming`. What the table answers is the DM's alone. */
async function roll(w: Work, p: ChaseParticipant, total?: number): Promise<Outcome<{ step: ChaseStep | null; text: string; roll: number }>> {
  const own = await chaseTable(w.campaignId, w.now.tableId);
  const gm = await gmRoller(w.campaignId);
  if (!own || !gm) return refuse('The chase has no table of complications: choose one first');
  if (total !== undefined && !own.table.rows.some((row) => total >= row.from && total <= row.to)) return refuse(`The table ${own.table.name} has no row for ${total}`);
  let result: Awaited<ReturnType<typeof rollForGm>>;
  try {
    // A typed die stands in the place of the table's.
    result = await rollForGm(w.campaignId, gm.userId, total === undefined ? own.table : { ...own.table, die: String(total) }, own.tables, false);
  } catch (error) {
    if (error instanceof TableLimitError) return refuse(error.message);
    throw error;
  }
  const { steps, damage, effects, creatures } = result;
  const hazard = hazardOf(steps, damage, effects);
  const shown = steps[0]?.roll ?? 0;
  w.now.steps = w.now.steps.filter((s) => s.kind !== 'complication');
  if (!hazard.check && !hazard.cost && walksOn(hazard.text ?? '', creatures)) return { ok: true, step: null, text: hazard.text ?? '', roll: shown };
  const made: ChaseStep = { id: randomUUID(), kind: 'hazard', for: p.id, coming: true, roll: shown, ...hazard };
  w.now.steps.push(made);
  return { ok: true, step: made, text: hazard.text ?? '', roll: shown };
}

/** What was coming is met: from now on who is in the chase reads it, and its check is due. */
async function meets(w: Work, s: ChaseStep): Promise<void> {
  const p = participantOf(w.now, s.for);
  if (!p) return;
  w.now.steps = w.now.steps.filter((one) => one.id !== s.id);
  p.complication = s.text;
  const { id: _id, coming: _coming, ...rest } = s;
  if (s.check) await due(w, rest);
  else if (s.cost) await comesOf(w, p, s.cost, s);
}

// ── Getting away ──

/** Of those who flee, who is in sight of nobody who follows: by the DM's word, else as the map shown says where all of them stand on it. */
async function outOfSight(w: Work): Promise<ChaseParticipant[]> {
  const [fleeing, hunters] = (['flees', 'follows'] as const).map((side) => w.now.participants.filter((p) => p.side === side && isIn(p)));
  const { currentMapId } = w.cast;
  const here = (p: ChaseParticipant) => { const { token, mapId } = castOf(w.cast, p); return token && mapId === currentMapId ? token : null; };
  const unsaid = fleeing.filter((p) => !p.sight && here(p));
  const viewers = hunters.flatMap((p) => here(p) ?? []);
  let seen: Map<string, Set<string>> | null = null;
  if (currentMapId && unsaid.length > 0 && viewers.length === hunters.length) {
    const targets = unsaid.map((p) => here(p)!);
    seen = await whoSeesWhom(w.campaignId, currentMapId, viewers.map((viewer) => ({ viewer, targets })), await partyCharacters(w.campaignId, [...viewers, ...targets]));
  }
  return fleeing.filter((p) => (p.sight ? p.sight === 'unseen' : !!seen && !!here(p) && !viewers.some((v) => seen!.get(v.id)?.has(here(p)!.id))));
}

/** Stealth against the best of those who follow. */
async function tryToEscape(w: Work, p: ChaseParticipant): Promise<void> {
  if (w.now.steps.some((s) => s.kind === 'escape' && s.for === p.id)) return;
  const hunters = w.now.participants.filter((h) => h.side === 'follows' && isIn(h));
  const bodies = hunters.flatMap((h) => { const body = bodyOf(h, castOf(w.cast, h)); return body && h.searched === undefined ? [{ h, body }] : []; });
  const passives = await passiveScores(w.campaignId, bodies.map((b) => b.body));
  const against = hunters.flatMap((h): NonNullable<ChaseStep['against']> => {
    if (h.searched !== undefined) return [{ name: h.name, score: h.searched, by: 'check' }];
    const passive = passives.get(bodies.find((b) => b.h === h)?.body.id ?? '');
    return passive?.unaware ? [] : [{ name: h.name, score: passive?.score ?? null, by: 'passive' }];
  });
  // Where one of them has no number nobody can say that it was enough.
  const unknown = against.some((a) => a.score === null);
  const best = Math.max(0, ...against.map((a) => a.score ?? 0));
  await due(w, { kind: 'escape', for: p.id, check: { kind: 'skill', skill: 'stealth' }, dc: unknown ? null : Math.max(1, best + 1), against });
}

// ── Turns ──

/** The turn now ends, and the next one begins. `fight`: as the tracker has it. */
async function pass(w: Work, by?: { actor: EconomyActor; typed?: TypedRoll }, fight?: { round: number; turnId: string; tokenId: string | null }): Promise<void> {
  const { now, rules } = w;
  const ending = participantOf(now, now.currentId);
  now.begun = true;
  if (ending) {
    const owed = w.mode === 'manual' || !isIn(ending) || !(await tires(w, ending)) ? 0 : sprintsOwed(ending);
    // What is still on its way for the turn that is over is not met any more; a check that was asked still is.
    now.steps = now.steps.filter((s) => !(s.coming && s.for === ending.id));
    delete ending.complication;
    ending.turn = freshTurn();
    for (let n = 0; n < owed && isIn(ending); n++) await due(w, { kind: 'sprint', for: ending.id, check: { kind: 'ability', ability: 'con' }, dc: SPRINT_DC }, n === 0 ? by : undefined);
  }
  const ofFight = (tokenId: string | null) => now.participants.find((p) => p.tokenId === tokenId && isIn(p)) ?? null;
  const following = nextAfter(now.participants, ending?.id ?? null);
  const wraps = fight ? fight.round > now.round : following.wraps;
  if (wraps) {
    if (w.mode !== 'manual') for (const p of await outOfSight(w)) await tryToEscape(w, p);
    for (const p of now.participants) delete p.searched;
  }
  const after = fight ? ofFight(fight.tokenId) : nextAfter(now.participants, ending?.id ?? null).next;
  now.round = fight ? fight.round : now.round + (wraps ? 1 : 0);
  now.currentId = after?.id ?? null;
  now.turnId = fight?.turnId ?? randomUUID();
  // Something in the way of the next one, which beside a fight may not be the one that acts now.
  const next = after ?? (fight ? nextAfter(now.participants, ending?.id ?? null).next : null);
  const comes = rules.chaseComplications === 'turn' ? !!ending : rules.chaseComplications === 'round' && wraps;
  const rolls = comes && next && !isOver(now) && w.mode !== 'manual' && now.tableId;
  if (rolls && w.mode === 'auto' && !w.byHand) await roll(w, next);
  else if (rolls) now.steps = [...now.steps.filter((s) => s.kind !== 'complication'), { id: randomUUID(), kind: 'complication', for: next.id }];
  if (!after) return;
  await readSpeeds(w, [after]);
  if (w.mode === 'auto') for (const s of now.steps.filter((one) => one.coming && one.for === after.id)) await meets(w, s);
}

/** `chase.endTurn`. Beside a fight it is the tracker's End turn, which tells chaseFollowsFight. */
export async function endChaseTurn(io: Server, actor: EconomyActor, data: ChaseEndTurn): Promise<Outcome<{ advanced: boolean }>> {
  const gm = actor.role === 'GM';
  const held = await current(actor.campaignId);
  if (!held) return noChase(actor);
  // Sent twice, or after the turn has passed: nothing ends.
  if (held.now.turnId !== data.turnId) return gm ? { ok: true, advanced: false } : refuse(NOT_YOURS);
  if (held.now.linked) {
    if (!gm) {
      const mine = await acting(await workOn(io, actor, held.now), data);
      if (!mine.ok) return mine;
    }
    if (data.typed) return refuse('Beside a fight the check is made as the turn ends: end it without a total');
    if (!gm) return endTurn(io, actor, { tokenId: participantOf(held.now, held.now.currentId)!.tokenId!, turnId: data.turnId });
    if (getState(actor.campaignId).lairStop) return refuse('The turn is held for a lair: go on in the initiative tracker');
    return nextTurn(io, actor, { turnId: data.turnId, skipCards: data.skipCards });
  }
  return step(io, actor, 'turn', async (w) => {
    if (w.now.turnId !== data.turnId) return refuse(gm ? 'That turn is over' : NOT_YOURS);
    // A creature taken out of the chase on its own turn cannot end it: the DM goes on.
    const mine = gm && !isIn(participantOf(w.now, w.now.currentId)) ? null : await acting(w, { turnId: data.turnId });
    if (mine && !mine.ok) return mine;
    await pass(w, { actor, typed: data.typed });
    return { ok: true, advanced: true };
  });
}

/**
 * The tracker's turn is another (services/initiative.ts): the chase beside the fight goes along.
 *
 * - One that begins: the turn passes here too (pass).
 * - One gone back to, which the chase passed: what happened here since it is taken back.
 * - Any other gone back to, from before the chase or too long ago: only the marker moves (align), and so it does over the turns that had begun
 *   already, until the one the chase had come to, while that is still to come (stillAhead). Nothing of a turn comes a second time.
 * - The fight is over: the chase goes on by itself, in the same order, and so does every step it can go back to.
 */
export async function chaseFollowsFight(io: Server, campaignId: string): Promise<void> {
  await bestEffort('the chase beside the fight', async () => {
    if (!(await chaseRuns(campaignId))) return;
    await inChase(campaignId, async () => {
      const held = await readChase(campaignId);
      if (!held?.now.linked) return;
      const fight = getState(campaignId);
      const gm = await gmRoller(campaignId);
      if (!gm || (fight.active && (!fight.turnId || fight.turnId === held.now.turnId))) return;
      if (!fight.active) {
        const { now } = held;
        apart(held);
        const before = structuredClone(now);
        now.turnId = randomUUID();
        if (!now.currentId) now.currentId = nextAfter(now.participants, null).next?.id ?? null;
        return keep(await workOn(io, gm, now), held, before, 'fightOver');
      }
      const problems: string[] = [];
      const back = held.back.map((b) => b.what === 'turn' && b.chase.turnId).lastIndexOf(fight.turnId!);
      if (back >= 0) {
        while (held.back.length > back) problems.push(...await restore(io, gm, held));
        align(held.now, fight);
      } else if (begunBefore(fight, held.now.turnId, held.now.round) || (held.now.ahead && stillAhead(fight, held.now.ahead))) {
        held.now.ahead ??= held.now.turnId;
        align(held.now, fight);
      } else {
        const before = structuredClone(held.now);
        // The turn it had come to will not come again.
        delete held.now.ahead;
        const w = await workOn(io, gm, held.now);
        sameOrder(held.now, fight.combatants);
        await pass(w, undefined, { round: fight.round, turnId: fight.turnId!, tokenId: fight.currentTokenId });
        return keep(w, held, before, 'turn');
      }
      await writeChase(campaignId, held);
      if (back >= 0) await reask(io, campaignId, held);
      await sendChase(io, campaignId, held);
      if (problems.length > 0) await tellGms(campaignId, 'Chase', `Chase: ${inWords(problems)}`);
    });
  });
}

/** What could not be taken back, each said once. */
const inWords = (problems: readonly string[]): string => `${[...new Set(problems)].join('. ')}.`;

/** Whether the fight, gone back, still comes to this turn: it is of a later round, or its creature stands at or behind the one that acts now. */
function stillAhead(fight: CombatState, turnId: string): boolean {
  const place = (tokenId: string | null) => fight.combatants.findIndex((c) => c.tokenId === tokenId);
  const turn = (fight.turns ?? []).find((t) => t.turnId === turnId);
  if (!turn || place(turn.tokenId) < 0) return false;
  return turn.round > fight.round || (turn.round === fight.round && place(turn.tokenId) >= place(fight.currentTokenId));
}

/** Whether the fight's turn now had begun before this one, of this round. */
function begunBefore(fight: CombatState, turnId: string, round: number): boolean {
  const at = (turnId: string | undefined) => (fight.turns ?? []).findIndex((t) => t.turnId === turnId);
  return fight.round < round || (at(fight.turnId) >= 0 && at(fight.turnId) < at(turnId));
}

/** The marker of the chase where the fight's is, and nothing else. */
function align(now: Chase, fight: CombatState): void {
  sameOrder(now, fight.combatants);
  now.round = fight.round;
  now.turnId = fight.turnId!;
  now.currentId = now.participants.find((p) => p.tokenId === fight.currentTokenId && isIn(p))?.id ?? null;
  if (now.ahead === now.turnId) delete now.ahead;
}

/** The order of the fight, its initiative with it. */
function sameOrder(now: Chase, combatants: ReadonlyArray<{ tokenId: string; initiative: number | null }>): void {
  const at = new Map(combatants.map((c, i) => [c.tokenId, i]));
  const place = (p: ChaseParticipant) => at.get(p.tokenId ?? '') ?? combatants.length;
  now.participants.sort((a, b) => place(a) - place(b));
  for (const p of now.participants) { const entry = combatants[place(p)]; if (entry) p.initiative = entry.initiative; }
}

// ── Starting and changing ──

type Refs = ReadonlyMap<string, string>;
const refOf = (j: ChaseJoins): string => ('tokenId' in j ? j.tokenId : j.characterId);

/** New participants with their speeds, or why not. */
async function joining(w: Pick<Work, 'campaignId' | 'stored' | 'now'>, joins: readonly ChaseJoins[]): Promise<Outcome<{ made: ChaseParticipant[]; refs: Refs }>> {
  const made = joins.map((j): ChaseParticipant => ({
    id: randomUUID(), side: j.side, tokenId: 'tokenId' in j ? j.tokenId : null, characterId: 'characterId' in j ? j.characterId : null, name: '', state: 'in', initiative: j.initiative ?? null,
    speeds: {}, speed: { kind: j.speed?.kind ?? 'walk', feet: j.speed?.feet ?? null, ...(j.speed?.feet !== undefined && { byHand: true }) },
    freeSprints: 1, sprints: 0, turn: freshTurn(), exhaustion: 0, ...(j.shown !== undefined && { shown: j.shown }),
  }));
  // A token is its sheet's: found first, so the sheet is read with it.
  const tokens = await readCast(w.campaignId, made);
  for (const p of made) {
    const { token } = castOf(tokens, p);
    if (p.tokenId && !token) return refuse('Token not found');
    if (token?.type === 'object') return refuse('An object takes no part in a chase');
    p.characterId ??= token?.characterId ?? null;
  }
  const cast = await readCast(w.campaignId, made);
  for (const p of made) {
    const member = castOf(cast, p);
    if (p.characterId && !member.sheet) {
      if (!p.tokenId) return refuse('Character not found');
      p.characterId = null;
    }
    p.name = (member.token ? tokenDisplayName(member.token) : member.sheet!.name).slice(0, 200);
    p.freeSprints = freeSprintsOf(conOf(member));
  }
  const same = (a: ChaseParticipant, b: ChaseParticipant) => a !== b && ((!!a.tokenId && a.tokenId === b.tokenId) || (!!a.characterId && a.characterId === b.characterId));
  const twice = made.find((p) => [...w.now.participants, ...made].some((other) => same(p, other)));
  if (twice) return refuse(`${twice.name} takes part already`);
  await readSpeeds({ ...w, cast }, made);
  // On a mount it goes at the mount's speed, unless the DM said another.
  for (const [i, p] of made.entries()) if (!joins[i].speed && p.speeds.mount !== undefined) p.speed = { kind: 'mount', feet: p.speeds.mount };
  return { ok: true, made, refs: new Map(joins.map((j, i) => [refOf(j), made[i].id])) };
}

/** The distance of each pair that has none: typed, else off the map where both stand on one, else the one for all. */
async function measure(w: Pick<Work, 'campaignId' | 'now'>, given: { distance?: number; distances?: ReadonlyArray<{ flees: string; follows: string; feet: number }> }, refs: Refs, again = false): Promise<Outcome> {
  const { now, campaignId } = w;
  const cast = await readCast(campaignId, now.participants);
  const maps = new Map<string, Awaited<ReturnType<typeof mapTokens>>>();
  const typed = new Map((given.distances ?? []).map((d) => [`${refs.get(d.flees) ?? d.flees} ${refs.get(d.follows) ?? d.follows}`, d.feet]));
  const distances = [...now.distances];
  for (const flees of now.participants.filter((p) => p.side === 'flees')) {
    for (const follows of now.participants.filter((p) => p.side === 'follows')) {
      const key = `${flees.id} ${follows.id}`;
      const at = distances.findIndex((d) => d.flees === flees.id && d.follows === follows.id);
      const word = typed.get(key);
      typed.delete(key);
      if (at >= 0 && word === undefined && !again) continue;
      const [a, b] = [castOf(cast, flees), castOf(cast, follows)];
      let feet = word;
      if (feet === undefined && a.token && b.token && a.mapId && a.mapId === b.mapId && a.token.layer === b.token.layer) {
        if (!maps.has(a.mapId)) maps.set(a.mapId, await mapTokens(campaignId, a.mapId, true));
        const map = maps.get(a.mapId);
        if (map) feet = Math.round(tokenDistanceFt(a.token, b.token, map));
      }
      feet ??= at >= 0 ? distances[at].feet : given.distance;
      if (feet === undefined) return refuse(`Type how far ${flees.name} is from ${follows.name}: they do not stand on one map`);
      const pair = { flees: flees.id, follows: follows.id, feet };
      if (at >= 0) distances[at] = pair;
      else distances.push(pair);
    }
  }
  if (typed.size > 0) return refuse('A distance is between one that flees and one that follows');
  now.distances = distances;
  return { ok: true };
}

/** Whether this fight can lead the chase: everybody in it is in the order. */
function beside(now: Chase, campaignId: string): Outcome {
  const fight = getState(campaignId);
  const missing = now.participants.filter((p) => !fight.combatants.some((c) => c.tokenId === p.tokenId)).map((p) => p.name);
  if (missing.length > 0) return refuse(`A fight is running and ${missing.join(', ')} ${missing.length > 1 ? 'are' : 'is'} not in its order: add ${missing.length > 1 ? 'them' : 'it'} first, or end the fight`);
  return { ok: true };
}

/** `chase.start`. */
export async function startChase(io: Server, actor: EconomyActor, data: ChaseStart): Promise<Outcome<{ id: string }>> {
  if (actor.role !== 'GM') return refuse(CHASE_DM_ONLY);
  const { campaignId } = actor;
  return inChase(campaignId, async () => {
    if (await readChase(campaignId)) return refuse('A chase is running already: end it first');
    const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: SETTINGS });
    if (campaign?.gameSystem !== 'FIFTH_EDITION') return refuse('Chases are for 5E campaigns');
    const now: Chase = { id: randomUUID(), round: 1, participants: [], distances: [], currentId: null, turnId: randomUUID(), steps: [], tableId: null, ...(data.note && { note: data.note }) };
    const w = { campaignId, now, stored: obj(campaign.rules) };
    const joined = await joining(w, data.participants);
    if (!joined.ok) return joined;
    now.participants = joined.made;
    if (isOver(now)) return refuse('A chase needs somebody who flees and somebody who follows');
    const fight = getState(campaignId);
    if (fight.active) {
      const leads = beside(now, campaignId);
      if (!leads.ok) return leads;
    }
    const measured = await measure(w, data, joined.refs);
    if (!measured.ok) return measured;
    if (data.table) {
      now.tableId = await chaseTableId(campaignId, data.table);
      if (!now.tableId) return refuse('That table is not one of this campaign, or it has no room for another');
    }
    if (fight.active) {
      now.linked = true;
      now.round = fight.round;
      now.turnId = fight.turnId ?? now.turnId;
      sameOrder(now, fight.combatants);
      now.currentId = now.participants.find((p) => p.tokenId === fight.currentTokenId)?.id ?? null;
    } else {
      now.participants = inOrder(now.participants);
      now.currentId = now.participants[0].id;
    }
    const held: HeldChase = { now, back: [], dropped: 0 };
    await writeChase(campaignId, held);
    await sendChase(io, campaignId, held);
    return { ok: true, id: now.id };
  });
}

/** `chase.add`: into the running chase, at their place in its order. */
export async function addToChase(io: Server, actor: EconomyActor, { stepsLeft, ...data }: ChaseAdd): Promise<Outcome> {
  if (actor.role !== 'GM') return refuse(CHASE_DM_ONLY);
  return step(io, actor, 'add', async (w) => {
    if (w.now.participants.length + data.participants.length > CHASE_PARTICIPANTS_MAX) return refuse(`At most ${CHASE_PARTICIPANTS_MAX} creatures take part`);
    const joined = await joining(w, data.participants);
    if (!joined.ok) return joined;
    w.now.participants = [...w.now.participants, ...joined.made];
    if (w.now.linked) {
      const leads = beside(w.now, w.campaignId);
      if (!leads.ok) return leads;
      const fight = getState(w.campaignId);
      sameOrder(w.now, fight.combatants);
      w.now.currentId = w.now.participants.find((p) => p.tokenId === fight.currentTokenId && isIn(p))?.id ?? null;
    } else w.now.participants = inOrder(w.now.participants);
    return measure(w, data, joined.refs);
  }, stepsLeft);
}

/** `chase.remove`: as if it had never been in it. On its own turn the next one's begins. */
export async function removeFromChase(io: Server, actor: EconomyActor, { participantId, stepsLeft }: ChaseOne): Promise<Outcome> {
  if (actor.role !== 'GM') return refuse(CHASE_DM_ONLY);
  return step(io, actor, 'remove', async (w) => {
    const { now } = w;
    if (!participantOf(now, participantId)) return refuse(NOT_IN_IT);
    await closeAsked(w, now.steps.filter((s) => s.for === participantId));
    now.steps = now.steps.filter((s) => s.for !== participantId);
    if (now.currentId === participantId && !now.linked) {
      const { next, wraps } = nextAfter(now.participants, participantId);
      now.currentId = next && next.id !== participantId ? next.id : null;
      now.turnId = randomUUID();
      if (wraps) now.round += 1;
    } else if (now.currentId === participantId) now.currentId = null;
    now.participants = now.participants.filter((p) => p.id !== participantId);
    now.distances = now.distances.filter((d) => d.flees !== participantId && d.follows !== participantId);
    return { ok: true };
  }, stepsLeft);
}

/** `chase.edit`: the DM's numbers and words. */
export async function editChase(io: Server, actor: EconomyActor, { stepsLeft, ...data }: ChaseEdit): Promise<Outcome> {
  if (actor.role !== 'GM') return refuse(CHASE_DM_ONLY);
  return step(io, actor, 'edit', async (w) => {
    const { now } = w;
    const p = data.participantId === undefined ? undefined : participantOf(now, data.participantId);
    if (data.patch) {
      if (!p) return refuse(NOT_IN_IT);
      const { state, speed, initiative, freeSprints, sprints, lost, shown, sight, edge, note } = data.patch;
      if (initiative !== undefined && now.linked) return refuse('The order is the fight\'s: change it in the initiative tracker');
      if (state) p.state = state;
      if (speed !== undefined) {
        p.speed = { kind: speed?.kind ?? p.speed.kind, feet: speed?.feet ?? null, ...(speed?.feet !== undefined && { byHand: true }) };
        await readSpeeds(w, [p]);
      }
      if (freeSprints !== undefined) p.freeSprints = freeSprints;
      if (sprints !== undefined) p.sprints = sprints;
      if (lost !== undefined) p.turn.lost = lost;
      const word = <K extends 'shown' | 'sight' | 'edge'>(key: K, value: ChaseParticipant[K] | null | undefined) => { if (value === null) delete p[key]; else if (value !== undefined) p[key] = value; };
      word('shown', shown);
      word('sight', sight);
      word('edge', edge);
      if (note !== undefined) { if (note) p.note = note; else delete p.note; }
      if (initiative !== undefined) { p.initiative = initiative; reorder(now); }
    }
    if (data.distances || data.fromMap) {
      const measured = await measure(w, data, new Map(now.participants.flatMap((one) => [one.tokenId, one.characterId].flatMap((ref) => (ref ? [[ref, one.id] as const] : [])))), data.fromMap === true);
      if (!measured.ok) return measured;
    }
    if (data.table !== undefined) {
      const tableId = data.table === null ? null : await chaseTableId(w.campaignId, data.table);
      if (data.table !== null && !tableId) return refuse('That table is not one of this campaign, or it has no room for another');
      now.tableId = tableId;
    }
    if (data.note !== undefined) { if (data.note) now.note = data.note; else delete now.note; }
    return { ok: true };
  }, stepsLeft);
}

/** By initiative again; before the first turn has passed the first in it begins. */
function reorder(now: Chase): void {
  now.participants = inOrder(now.participants);
  const acts = participantOf(now, now.currentId);
  if (!now.begun && acts && acts.turn.moved + acts.turn.sprints === 0) now.currentId = nextAfter(now.participants, null).next?.id ?? null;
}

/** `chase.initiative`: a creature's roll, by who plays it or the DM. A player rolls once. */
export async function rollChaseInitiative(io: Server, actor: EconomyActor, { participantId, typed, stepsLeft }: ChaseInitiative): Promise<Outcome<{ total: number }>> {
  return step(io, actor, 'initiative', async (w) => {
    const p = participantOf(w.now, participantId);
    const no = await mayAct(w, p);
    if (no) return refuse(no);
    if (w.now.linked) return refuse('The order is the fight\'s: roll in the initiative tracker');
    if (actor.role !== 'GM' && p!.initiative !== null) return refuse('Your initiative is rolled already. Ask the DM to change it.');
    const { token, sheet, mapId } = castOf(w.cast, p!);
    const gm = actor.role === 'GM';
    const campaign = await prisma.campaign.findUniqueOrThrow({ where: { id: w.campaignId }, select: SETTINGS });
    const table = { automation: campaign.automation, rules: campaign.rules, tokenConditions: token?.conditions ?? [], trackEncumbrance: campaign.trackEncumbrance };
    const read = sheet && sheetAsRead(sheet.gameSystem as never, sheet.data as never);
    const resolution = sheet ? resolveCharacterInitiative(sheet.gameSystem, gm ? read : sheetWithoutHiddenConditions(read), table) : resolveStatBlockInitiative(campaign.gameSystem, token?.statBlock, table);
    if (resolution?.kind === 'fixed' && !typed) {
      p!.initiative = resolution.value;
      reorder(w.now);
      return { ok: true, total: resolution.value };
    }
    const open = !!sheet && await sheetReadByAll(w.campaignId, sheet);
    const made = await rollForMember(io, actor, {
      expression: typed ? typedExpression(typed) : resolution?.kind === 'roll' ? resolution.expression : '1d20', characterName: p!.name, purpose: `Initiative${typed ? typedWords(typed) : ''}`, kind: 'initiative',
      ...(sheet ? { sheetId: sheet.id } : token && mapId ? { tokenId: token.id, mapId } : {}), ...(!open && { secret: true }),
    });
    if (!made.ok) return refuse(made.error);
    p!.initiative = made.roll.result;
    reorder(w.now);
    return { ok: true, total: made.roll.result };
  }, stepsLeft);
}

// ── A turn ──

/** `chase.move`: sprint, go, or both. A player goes no farther than the turn allows; the DM's word goes past it. */
export async function moveInChase(io: Server, actor: EconomyActor, { stepsLeft, ...data }: ChaseMove): Promise<Outcome<{ feet: number; feetLeft: number | null; warning?: string }>> {
  return step(io, actor, 'move', async (w) => {
    const turn = await acting(w, data);
    if (!turn.ok) return turn;
    const { p } = turn;
    const left = feetLeft(p, p.turn.sprints + (data.sprint ? 1 : 0));
    const feet = data.feet ?? left;
    if (feet === null) return refuse('Nobody knows its speed: give the feet it goes');
    if (actor.role !== 'GM' && left !== null && feet > left) return refuse(`${p.name} has ${left} feet left this turn`);
    if (!data.sprint && feet === 0) return refuse(`${p.name} has no feet left this turn`);
    let warning: string | undefined;
    if (data.sprint) {
      if (data.bonus && p.turn.bonus) return refuse('The bonus action is used this turn.');
      if (w.now.linked && p.tokenId) {
        // Beside a fight the sprint is its Dash, with the slot and the refusals of one.
        const dashed = await useStandardAction(io, actor, { tokenId: p.tokenId, action: 'dash', ...(data.bonus && { slot: 'bonus' as const }) });
        if (!dashed.ok) return dashed;
        warning = dashed.warning;
        w.did.push({ kind: 'dash', tokenId: p.tokenId });
      } else if (!data.bonus) {
        if (p.turn.acted && actor.role !== 'GM') return refuse('The action is used this turn.');
        p.turn.acted = true;
      }
      if (data.bonus) p.turn.bonus = true;
      p.sprints += 1;
      p.turn.sprints += 1;
    }
    p.turn.moved += feet;
    w.now.distances = movedBy(w.now.distances, p, feet);
    return { ok: true, feet, feetLeft: feetLeft(p), ...(warning && { warning }) };
  }, stepsLeft);
}

/** `chase.search`: a hunter's action; its Perception total counts in place of its passive one until the round is over. */
export async function searchInChase(io: Server, actor: EconomyActor, { stepsLeft, ...data }: ChaseSearch): Promise<Outcome<{ total: number }>> {
  return step(io, actor, 'search', async (w) => {
    const turn = await acting(w, data);
    if (!turn.ok) return turn;
    const { p } = turn;
    if (p.side !== 'follows') return refuse('Only one that follows searches');
    if (p.turn.acted && actor.role !== 'GM') return refuse('The action is used this turn.');
    const { tokenId } = p;
    const spends = !!w.now.linked && !!tokenId && spendsSlot(w.mode, undefined);
    if (spends && getState(w.campaignId).combatants.find((c) => c.tokenId === tokenId)?.economy?.action) return refuse('The action is used this turn.');
    const result = await rolled(w, p, { kind: 'skill', skill: 'perception' }, null, undefined, { actor, typed: data.typed });
    if (!result || result.total === null) return refuse('There is no Perception to roll for it: type the total');
    if (spends && changeEconomy(w.campaignId, tokenId, (e) => ({ ...e, action: true })).ok) {
      w.did.push({ kind: 'action', tokenId });
      await resendInitiativeState(io, w.campaignId);
    }
    p.turn.acted = true;
    p.searched = result.total;
    return { ok: true, total: result.total };
  }, stepsLeft);
}

// ── The DM's word on what waits ──

/** `chase.complication`. Shown to the DM first but where the app does it all; its own turn has begun: it is met at once then. */
export async function rollComplication(io: Server, actor: EconomyActor, { participantId, total, stepsLeft }: ChaseComplication): Promise<Outcome<{ text: string; roll: number; stepId: string | null }>> {
  if (actor.role !== 'GM') return refuse(CHASE_DM_ONLY);
  return step(io, actor, 'complication', async (w) => {
    const waits = w.now.steps.find((s) => s.kind === 'complication');
    const p = participantOf(w.now, participantId ?? waits?.for ?? nextAfter(w.now.participants, w.now.currentId).next?.id ?? null);
    if (!p || !isIn(p)) return refuse(NOT_IN_IT);
    const made = await roll(w, p, total);
    if (!made.ok) return made;
    if (made.step && w.mode === 'auto' && p.id === w.now.currentId) await meets(w, made.step);
    return { ok: true, text: made.text, roll: made.roll, stepId: made.step?.id ?? null };
  }, stepsLeft);
}

/** `chase.escape`: one that flees tries to get away now, whoever has it in sight. */
export async function escapeNow(io: Server, actor: EconomyActor, { participantId, stepsLeft }: ChaseOne): Promise<Outcome> {
  if (actor.role !== 'GM') return refuse(CHASE_DM_ONLY);
  return step(io, actor, 'escape', async (w) => {
    const p = participantOf(w.now, participantId);
    if (!p || !isIn(p) || p.side !== 'flees') return refuse('Only one that flees can get away');
    await tryToEscape(w, p);
    return { ok: true };
  }, stepsLeft);
}

/** `chase.settle`. */
export async function settleStep(io: Server, actor: EconomyActor, { stepsLeft, ...data }: ChaseSettle): Promise<Outcome> {
  if (actor.role !== 'GM') return refuse(CHASE_DM_ONLY);
  return step(io, actor, 'settle', async (w) => {
    const s = w.now.steps.find((one) => one.id === data.stepId);
    const p = s && participantOf(w.now, s.for);
    if (!s || !p) return refuse(STEP_OVER);
    const drop = async () => { w.now.steps = w.now.steps.filter((one) => one !== s); await closeAsked(w, [s]); };
    if (data.skip) { await drop(); return { ok: true }; }
    if (data.ask) {
      if (s.coming) await meets(w, s);
      else if (!s.check) return refuse('There is no check to ask for');
      else if (!s.requestId || !requestOpen(w.campaignId, s.requestId)) await ask(w, s);
      return { ok: true };
    }
    if (data.apply) {
      if (s.kind !== 'outcome' && !s.cost) return refuse('There is nothing to apply');
      await drop();
      const { effects, ...numbers } = data.apply;
      if (s.coming) p.complication = s.text;
      await happens(w, p, { ...s.cost, ...numbers, ...(effects === false && { effects: [] }) }, s.text);
      return { ok: true };
    }
    if (!s.check) return refuse('There is no check to decide');
    if (data.passed === undefined && (s.dc ?? null) === null) return refuse('Nothing says what it has to reach: say whether it passed');
    if (s.coming) p.complication = s.text;
    await checkDone(w, s, { total: data.total ?? null, success: data.passed ?? data.total! >= s.dc! });
    return { ok: true };
  }, stepsLeft);
}

// ── Back ──

/** Take the last step back, in `held` and in what it did elsewhere. */
async function restore(io: Server, gm: EconomyActor, held: HeldChase): Promise<string[]> {
  const last = held.back.pop()!;
  const problems: string[] = [];
  for (const did of [...last.did].reverse()) {
    const problem = await undone(io, gm, did).catch(() => 'Something could not be taken back');
    if (problem) problems.push(problem);
  }
  // What is asked since is asked no longer; what was asked then and is answered since is asked anew by reask.
  const kept = new Set(last.chase.steps.map((s) => s.requestId));
  await closeAsked({ io, campaignId: gm.campaignId }, held.now.steps.filter((s) => !kept.has(s.requestId)));
  // Who came to know of a creature meanwhile still does.
  const known = new Map(held.now.participants.map((p) => [p.id, p.knownTo]));
  held.now = { ...last.chase, participants: last.chase.participants.map((p) => ({ ...p, ...(known.get(p.id) && { knownTo: known.get(p.id) }) })) };
  return problems;
}

async function undone(io: Server, gm: EconomyActor, did: ChaseDid): Promise<string | null> {
  const { campaignId } = gm;
  switch (did.kind) {
    case 'exhaustion':
      return typeof (await tire(campaignId, did.characterId, { chase: true, by: -1 })) === 'number' ? null : 'The exhaustion is gone already';
    case 'hitPoints': {
      // As it was, where nothing has changed it since; else what was lost is healed.
      const back = await prisma.$transaction(async (tx) => {
        const row = (await holdCharacter(tx, did.characterId)) && await tx.character.findUnique({ where: { id: did.characterId } });
        if (row?.campaignId !== campaignId || JSON.stringify(hitPointsOf(row.data)) !== JSON.stringify(did.left)) return null;
        const { hp, deathSaves } = did.was as { hp: unknown; deathSaves: unknown };
        return tx.character.update({ where: { id: row.id }, data: { data: toJson({ ...obj(row.data), hp, ...(deathSaves !== null && { deathSaves }) }) } });
      });
      if (back) {
        await emitCharacterUpdated(campaignId, back, { characterId: back.id, userId: back.userId, tokensChanged: false });
        await emitHitPoints(io, campaignId, back.id);
        return null;
      }
      const points = (v: object) => { const hp = obj(obj(v).hp); return Number(hp.current ?? 0) + Number(hp.temporary ?? 0); };
      const lost = points(did.was) - points(did.left);
      return lost <= 0 || (await changeCharacterHitPoints(io, campaignId, did.characterId, lost)) ? null : 'The hit points could not be given back';
    }
    case 'tokenHitPoints':
      return (await healToken(io, campaignId, did.tokenId, did.amount)) ? null : 'The hit points could not be given back';
    case 'effects':
      for (const id of did.ids) await endEffect(io, { campaignId, userId: gm.userId, role: 'GM' }, id);
      return null;
    case 'dash': {
      const of = getState(campaignId).combatants.find((c) => c.tokenId === did.tokenId)?.economy?.taken?.filter((t) => t.action === 'dash').length;
      if (!of) return null;
      const undo = await setEconomy(io, { ...gm, role: 'GM' }, { tokenId: did.tokenId, patch: { undo: { action: 'dash', of } } });
      return undo.ok ? null : undo.error;
    }
    case 'action': {
      const undo = await setEconomy(io, { ...gm, role: 'GM' }, { tokenId: did.tokenId, patch: { action: false } });
      return undo.ok ? null : undo.error;
    }
  }
}

/** `chase.undo`: the last step; for a player their own move, while nothing came after it. A turn the tracker passed goes back there. */
export async function undoChase(io: Server, actor: EconomyActor, { stepsLeft }: ChaseUndo): Promise<Outcome<{ undone: string; warning?: string }>> {
  const { campaignId } = actor;
  const isGm = actor.role === 'GM';
  const seen = isGm ? await current(campaignId) : null;
  if (seen && stale(actor, seen, stepsLeft)) return refuse(LOOK_AGAIN);
  if (seen?.now.linked && seen.back[seen.back.length - 1]?.what === 'turn') {
    // The tracker's turn goes back, and the chase with it (chaseFollowsFight): this one, so that of two presses one counts.
    const back = await previousTurn(io, actor, { turnId: seen.now.turnId });
    return !back.ok ? back : back.advanced ? { ok: true, undone: 'turn' } : refuse(LOOK_AGAIN);
  }
  return inChase(campaignId, async () => {
    const held = await current(campaignId);
    if (!held) return noChase(actor);
    if (stale(actor, held, stepsLeft ?? (seen ? stepsLeftOf(seen) : undefined))) return refuse(LOOK_AGAIN);
    const last = held.back[held.back.length - 1];
    const gm = isGm ? actor : await gmRoller(campaignId);
    if (!gm || (!isGm && (last?.what !== 'move' || last.by !== actor.userId))) return refuse(NOT_YOURS);
    if (!last) return refuse('There is nothing to take back');
    const problems = await restore(io, gm, held);
    if (held.now.linked) align(held.now, getState(campaignId));
    await writeChase(campaignId, held);
    await reask(io, campaignId, held);
    await sendChase(io, campaignId, held);
    return { ok: true, undone: last.what, ...(problems.length > 0 && { warning: inWords(problems) }) };
  });
}

/** `chase.end`. With `fight` the order, the initiative and whoever is still in it go on as a fight; beside one it simply goes on. */
export async function endChase(io: Server, actor: EconomyActor, { fight, stepsLeft }: ChaseEnd): Promise<Outcome<{ started?: boolean; without?: string[] }>> {
  if (actor.role !== 'GM') return refuse(CHASE_DM_ONLY);
  const { campaignId } = actor;
  const held = await inChase(campaignId, async () => {
    const was = await current(campaignId);
    if (!was || stale(actor, was, stepsLeft)) return was ? LOOK_AGAIN : NO_CHASE;
    await closeAsked({ io, campaignId }, was.now.steps);
    await writeChase(campaignId, null);
    await sendChase(io, campaignId, null);
    return was;
  });
  if (typeof held === 'string') return refuse(held);
  if (!fight || held.now.linked || getState(campaignId).active) return { ok: true };
  const cast = await readCast(campaignId, held.now.participants);
  const fighters = held.now.participants.filter((p) => isIn(p) || p.state === 'caught');
  const placed = fighters.flatMap((p) => { const { token, mapId } = castOf(cast, p); return token && mapId ? [{ p, tokenId: token.id, mapId }] : []; });
  const without = fighters.filter((p) => !placed.some((one) => one.p === p)).map((p) => p.name);
  if (placed.length === 0) return { ok: true, started: false, without };
  for (const mapId of new Set(placed.map((one) => one.mapId))) await addCombatants(io, actor, { mapId, tokenIds: placed.filter((one) => one.mapId === mapId).map((one) => one.tokenId) });
  for (const { p, tokenId, mapId } of placed) if (p.initiative !== null) await setInitiative(io, actor, { tokenId, mapId, value: p.initiative });
  // Who has no initiative yet rolls in the tracker, and the DM starts it there.
  const started = placed.every(({ p }) => p.initiative !== null) && (await startCombat(io, actor)).ok;
  return { ok: true, started, ...(without.length > 0 && { without }) };
}

// ── Told again ──

/** What was asked and is open no more, after a restart or once it was too old, is asked again. Within inChase. */
async function reask(io: Server, campaignId: string, held: HeldChase): Promise<void> {
  const lost = held.now.steps.filter((s) => s.requestId && !requestOpen(campaignId, s.requestId));
  const gm = lost.length > 0 ? await gmRoller(campaignId) : null;
  if (!gm) return;
  const w = await workOn(io, gm, held.now);
  for (const s of lost) await ask(w, s);
  await writeChase(campaignId, held);
}

/** `chase.request_state`: the chase as it is, to who asks. */
export async function resendChase(io: Server, campaignId: string, socket: { id: string }): Promise<void> {
  await inChase(campaignId, async () => {
    const held = await readChase(campaignId);
    if (held) await reask(io, campaignId, held);
    await sendChase(io, campaignId, held, socket);
  });
}

/** The campaign was put back as it was made, the chase with it (practiceCampaign.ts): also one that a press under way then still wrote, and on open pages. */
export const chaseAfterReset = (campaignId: string): Promise<void> => bestEffort('the chase after a reset', () => inChase(campaignId, async () => {
  await writeChase(campaignId, null);
  await sendChase(getSocketInstance(), campaignId, null);
}));

/** What players are sent of the table may be another: a token shown, hidden or moved, or another scene. */
export const chaseAfterTable = (campaignId: string): void => inBackground('the chase as it is seen', async () => {
  if (!(await chaseRuns(campaignId))) return;
  await inChase(campaignId, async () => {
    const held = await readChase(campaignId);
    if (held) await sendChase(getSocketInstance(), campaignId, held, null, true);
  });
});

const looking = new Set<string>();
let unhook: (() => void) | null = null;
/** Once per process. */
export function registerChaseHooks(): void {
  if (unhook) return;
  // A fight whose last combatant was deleted is over as one the DM ends.
  const emptied = onFightEmptied((campaignId) => inBackground('the chase beside the fight', () => chaseFollowsFight(getSocketInstance(), campaignId)));
  const written = onMapWritten((mapId) => {
    const campaignId = chaseSeenOn(mapId);
    if (!campaignId || looking.has(campaignId)) return;
    looking.add(campaignId);
    inBackgroundAfter('the chase as it is seen', 250, async () => {
      looking.delete(campaignId);
      chaseAfterTable(campaignId);
    });
  });
  unhook = () => { emptied(); written(); };
}
