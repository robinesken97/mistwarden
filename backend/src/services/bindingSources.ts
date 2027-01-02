// Added for Mistwarden on 2026-12-25.
/**
 * What a charm or a fear comes from (SRD 5.1, Conditions), and what follows from it:
 *
 * - **Charmed:** "can't attack the charmer or target the charmer with harmful abilities or magical effects"
 *   (againstCharmer: combat.request and contest.start). "The charmer has advantage on any ability check to interact
 *   socially with the creature": only named on a check that names both (charmReason, check.roll).
 * - **Frightened:** "disadvantage on ability checks and attack rolls while the source of its fear is within line of sight"
 *   (fearInSight, for the rolls the server works out), and "can't willingly move closer to the source of its fear"
 *   (fearOnMove, closerToFear: the drop and a player's token update), in sight or not. A push, a drag, a teleport and
 *   the DM's "Place anyway" are not judged.
 *
 * `automation.conditionsOnRolls` decides: `auto` refuses a player and counts the disadvantage, `suggest` warns, `manual`
 * says nothing. The DM is never refused, only told.
 *
 * The source is that of the effect rows that give the condition, or the DM's word for one ticked by hand
 * (`condition.source`, setConditionSource): a DM-only row beside the condition with no modifier of its own, which ends when
 * the condition does (dropLooseSources). With no source, or one whose token is gone, all is as without these rules.
 *
 * **What a player learns.** Nothing of a source they are not shown (not sent, only a shape, or under the manual fog), nor of
 * a condition or an effect only the DM knows of: no refusal, no warning and no changed dice, so trying squares or targets
 * finds nothing, and the DM alone is told. A refusal names no creature.
 */

import type { Server } from 'socket.io';
import type { ActiveEffect, Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { readTokens, toJson } from '../utils/prisma-json';
import { coupledIds } from '../utils/mounts';
import { conditionsOnRollsMode, FIFTH_EDITION_SKILLS, type RollModeReason } from '../utils/rules/fifthEdition';
import { readEffects, type Effect } from '../utils/rules/effects/model';
import type { CombatRequest } from '../utils/rules/effects/combatEvent';
import { spellEffectFor, spellVariantsFor } from '../utils/rules/effects/srdSpells';
import { tokenDistanceFt } from '../utils/rules/targetContext';
import { sheetConditions, type HeldEffect } from '../utils/sheetConditions';
import { tokenDisplayName } from '../utils/tokenDisplayName';
import type { ConditionSource } from '../validators/effects';
import type { Token } from '../websocket/shared';
import type { AuthenticatedFields } from '../websocket/auth';
import { bestEffort, campaignSockets, getSocketInstance, stillInCampaign } from '../websocket/utils';
// Cycles (each reaches turnEconomy.ts or bindingConditions.ts, which import this file), used at call time only.
import { zonesAfterConditions } from './areaZones';
import { harmsItsTarget } from './combatEvents';
import { effectConditions, secretConditions } from './effectConditions';
import { asHiddenOn } from './fogCover';
import { seenBy, inForce, resendEffects } from './effects';
import { tellGms } from './falls';
import { spellRowsInPlay } from './featureMappings';
import { dmOnlyRule, SERVER } from './librarySources';
import { canControlToken } from './permissions';
import type { ReachMap } from './reactions';
import { visibleFrom } from './spellLibrary';
import { inLineOfSight } from './stealth';
import { campaignSettings, mapTokens, tokenSheet, type EconomyActor, type Outcome } from './turnEconomy';
import { countsItem } from './madeItems';
import { placedAreaOf } from './placedAuras';
import { playsToken } from '../utils/standIns';

export type SourcedCondition = ConditionSource['condition'];

const LABEL: Record<SourcedCondition, string> = { charmed: 'Charmed', frightened: 'Frightened' };

/** The row that keeps the DM's word for where a condition ticked by hand comes from. No `condition` modifier: it gives nothing. */
const sourceRow = (condition: SourcedCondition): Effect => ({ name: LABEL[condition], source: { kind: 'condition', name: 'Set by the DM' }, modifiers: [], duration: { until: 'manual' } });
const isSourceRow = (effect: Effect, condition?: SourcedCondition): boolean =>
  effect.source.kind === 'condition' && effect.source.name === 'Set by the DM' && effect.modifiers.length === 0 && (condition ? [LABEL[condition]] : Object.values(LABEL)).includes(effect.name);

// ── The sources ──

/** One source of a creature's condition; `token` null where it stands on another map. `secret`: no player is to know of it. */
interface Source { token: Token | null; secret: boolean }
type Creature = Pick<Token, 'id' | 'characterId' | 'conditions' | 'hiddenConditions'>;

const onCreature = (token: Pick<Token, 'id' | 'characterId'>): Prisma.ActiveEffectWhereInput =>
  ({ OR: [{ targetTokenId: token.id }, ...(token.characterId ? [{ targetCharacterId: token.characterId }] : [])] });

/** Whether a row in force gives the condition, or is the DM's word on it. */
const gives = (effect: Effect, condition: SourcedCondition): boolean => effectConditions(effect).includes(condition) || isSourceRow(effect, condition);

/** Whether `holder` is a source of the condition of a creature that has it and these rows, and whether the DM alone knows so: for an aura that acts on whom its holder frightens (areaZones.ts). */
export function isSourceOf(holder: Pick<Token, 'id' | 'characterId'>, held: readonly HeldEffect[], condition: SourcedCondition): 'no' | 'shown' | 'secret' {
  const its = held.filter((h) => (h.sourceTokenId === holder.id || (!!h.sourceCharacterId && h.sourceCharacterId === holder.characterId)) && gives(h.effect, condition));
  return its.length === 0 ? 'no' : its.every((h) => h.hidden && !isSourceRow(h.effect)) ? 'secret' : 'shown';
}

/** What a creature's condition comes from; [] where it has none or nothing is known of it. `tokens`: those of its map. */
async function sourcesOf(campaignId: string, tokens: readonly Token[], creature: Creature, condition: SourcedCondition): Promise<Source[]> {
  const rows = (await prisma.activeEffect.findMany({ where: { ...inForce(campaignId), ...onCreature(creature) } }))
    .flatMap((row) => (readEffects([row.effect]) ?? []).map((effect) => ({ row, effect })));
  const giving = rows.filter(({ row, effect }) => (row.sourceTokenId || row.sourceCharacterId) && gives(effect, condition));
  if (giving.length === 0 || !(await conditionsOf(campaignId, creature)).includes(condition)) return [];
  const secret = secretConditions(rows.map(({ row, effect }) => ({ effect, hidden: row.hidden })), creature.hiddenConditions).has(condition);
  let elsewhere: Token[] | undefined;
  const found: Source[] = [];
  for (const { row, effect } of giving) {
    const is = (t: Token) => t.id !== creature.id && (t.id === row.sourceTokenId || (!!row.sourceCharacterId && t.characterId === row.sourceCharacterId));
    const here = tokens.filter(is);
    const kept = secret || (row.hidden && !isSourceRow(effect));
    found.push(...here.map((token) => ({ token, secret: kept })));
    if (here.length > 0) continue;
    elsewhere ??= (await prisma.map.findMany({ where: { campaignId }, select: { tokens: true } })).flatMap((m) => readTokens(m.tokens));
    if (elsewhere.some(is)) found.push({ token: null, secret: kept });
  }
  return found;
}

/** A creature's conditions, lower case: a 5E sheet's, else its token's. */
async function conditionsOf(campaignId: string, creature: Pick<Token, 'characterId' | 'conditions'>): Promise<string[]> {
  const sheet = await tokenSheet(campaignId, creature);
  return (sheet ? sheetConditions('FIFTH_EDITION', sheet) : creature.conditions ?? []).filter((c): c is string => typeof c === 'string').map((c) => c.trim().toLowerCase());
}

/** The tokens each of these players is shown whole: drawn for them (effects.ts seenBy) as more than a shape. `shapes`: those drawn as a shape too, for what stands in a place. */
export async function shownTo(campaignId: string, players: ReadonlyArray<{ userId: string; role: string }>, shapes = false): Promise<Map<string, ReadonlySet<string>>> {
  return new Map([...await seenBy(campaignId, players)].map(([userId, s]) => [userId, shapes ? s.sent : s.tokenIds]));
}

const knownTo = (shown: ReadonlySet<string>) => (s: Source): boolean => !s.secret && !!s.token && shown.has(s.token.id);

const modeFor = async (campaignId: string) => conditionsOnRollsMode((await campaignSettings(campaignId)).automation);

// ── Charmed ──

const CHARMED = 'You are charmed: you cannot attack your charmer or target it with anything harmful';

/** Whether a request does harm to those it names: an attack, a save, or a spell with neither whose effect or damage does. */
export async function harmful(campaignId: string, request: CombatRequest): Promise<boolean> {
  if (request.kind === 'attack' || request.kind === 'save') return true;
  if (request.kind === 'heal') return false;
  const mapped = await spellRowsInPlay(campaignId, request.spell);
  const effect = spellEffectFor(request.spell.name, mapped);
  if (effect) return harmsItsTarget(effect);
  // Several, one of which its caster picks: harmful where any is.
  if (spellVariantsFor(request.spell.name, mapped).some(({ key }) => { const one = spellEffectFor(key, mapped); return !!one && harmsItsTarget(one); })) return true;
  const rows = await prisma.spellTemplate.findMany({
    where: { AND: [visibleFrom(campaignId), { name: { equals: request.spell.name, mode: 'insensitive' } }] }, select: { id: true, campaignId: true, source: true, dmOnly: true, damage: true, attackType: true, healing: true },
  });
  const { kept } = await dmOnlyRule(campaignId, SERVER);
  return rows.some((r) => (!kept(r) || r.id === request.spell.id) && !r.healing && !!(r.damage || r.attackType));
}

/**
 * Whether a charmed creature attacks or harms its charmer: a player is refused in `auto` and warned in `suggest`, the DM
 * only warned. Only creatures the request names are targeted: one its area reaches besides is not. `request` left out: an attack.
 */
export async function againstCharmer(actor: EconomyActor, attacker: Token, mapId: string, targetIds: readonly string[], request?: CombatRequest): Promise<{ refusal?: string; warning?: string }> {
  const mode = await modeFor(actor.campaignId);
  if (mode === 'manual') return {};
  const tokens = (await mapTokens(actor.campaignId, mapId))?.tokens ?? [];
  const met = (await sourcesOf(actor.campaignId, tokens, attacker, 'charmed')).filter((s) => s.token && targetIds.includes(s.token.id));
  if (met.length === 0 || (request && !(await harmful(actor.campaignId, request)))) return {};
  const said = `${tokenDisplayName(attacker)} is charmed by ${[...new Set(met.map((s) => tokenDisplayName(s.token!)))].join(', ')}: by the rules it cannot attack or harm it.`;
  if (actor.role === 'GM') return { warning: said };
  const shown = (await shownTo(actor.campaignId, [{ userId: actor.userId, role: actor.role ?? 'PLAYER' }])).get(actor.userId);
  const known = !!shown && met.some(knownTo(shown));
  if (known && mode === 'auto') return { refusal: CHARMED };
  await tellGms(actor.campaignId, 'Charmed', `Charmed: ${said}`, attacker.id);
  return known ? { warning: `${CHARMED}.` } : {};
}

/** The advantage of a charmer on a social check against the creature it charmed: named, never counted. */
export async function charmReason(actor: EconomyActor, mapId: string, roller: Token, targetId: string, skill: string): Promise<RollModeReason[]> {
  if (FIFTH_EDITION_SKILLS.find((s) => s.key === skill)?.ability !== 'cha' || (await modeFor(actor.campaignId)) === 'manual') return [];
  const tokens = (await mapTokens(actor.campaignId, mapId))?.tokens ?? [];
  const target = tokens.find((t) => t.id === targetId);
  if (!target) return [];
  const by = (await sourcesOf(actor.campaignId, tokens, target, 'charmed')).filter((s) => s.token?.id === roller.id);
  if (by.length === 0) return [];
  if (actor.role !== 'GM') {
    const shown = (await shownTo(actor.campaignId, [{ userId: actor.userId, role: actor.role ?? 'PLAYER' }])).get(actor.userId);
    if (!shown?.has(target.id) || by.every((s) => s.secret)) return [];
  }
  return [{ label: 'Charmed', effect: 'adv', conditional: 'to interact socially with the creature it charmed' }];
}

// ── Frightened: the rolls ──

/**
 * Whether the source of a creature's fear is in its line of sight, for a roll of its own: null where no source is known, or
 * where the roll would tell a player of one they are not shown (the DM is told instead). That player is the one who
 * controls the creature; for the DM's creatures every player who is sent it, since they read its dice. `hiddenToo`: the DM
 * alone reads the roll. `tell` false: nothing is rolled yet, so the GMs are not told why it rolls without.
 */
export async function fearInSight(campaignId: string, creature: Creature, hiddenToo: boolean, tell = true): Promise<boolean | null> {
  if (!creature.id || !(await prisma.activeEffect.count({ where: { ...inForce(campaignId), ...onCreature(creature), NOT: { sourceTokenId: null, sourceCharacterId: null } } }))) return null;
  const maps = await prisma.map.findMany({ where: { campaignId }, select: { id: true, tokens: true } });
  const map = maps.find((m) => readTokens(m.tokens).some((t) => t.id === creature.id));
  if (!map) return null;
  const tokens = readTokens(map.tokens);
  const self = await asHiddenOn(campaignId, map.id, tokens.find((t) => t.id === creature.id)!);
  const sources = await sourcesOf(campaignId, tokens, self, 'frightened');
  if (sources.length === 0) return null;
  const seen: Source[] = [];
  for (const s of sources) if (s.token && (await inLineOfSight(campaignId, map.id, self.id, s.token.id))) seen.push(s);
  if (hiddenToo || seen.length === 0) return seen.length > 0;
  const members = await prisma.campaignMembership.findMany({ where: { campaignId, role: { not: 'GM' } }, select: { userId: true, role: true } });
  const shown = await shownTo(campaignId, members);
  const own = members.filter((m) => m.role === 'PLAYER' && playsToken(m.userId, self));
  const readers = own.length > 0 ? own : members.filter((m) => shown.get(m.userId)?.has(self.id));
  if (seen.some((s) => !s.secret && self.visible !== false && readers.every((m) => knownTo(shown.get(m.userId) ?? new Set())(s)))) return true;
  if (tell) await tellGms(campaignId, 'Frightened', `Frightened: ${tokenDisplayName(self)} rolls without disadvantage, though ${tokenDisplayName(seen[0].token!)}, which frightens it, is in sight: not every player concerned may know.`, self.id);
  return null;
}

/**
 * An attack's d20 with the disadvantage of a frightened attacker in it, where the source of its fear is in sight and the
 * campaign counts conditions on rolls. `advantaged`: the server gave it advantage already (combatEvents.ts traitAttack), so
 * the two cancel, as they do with an advantage sent. A d20 its roller settled stands.
 */
export async function attackInFear(member: EconomyActor, attacker: Token | null, secret: boolean, roll: { expression: string; settled?: true }, advantaged?: string): Promise<string> {
  const as = advantaged ?? roll.expression;
  const [, d20, rest] = /^\s*(1d20|2d20k[hl]1)(?!\w)(.*)$/i.exec(roll.expression) ?? [];
  if (!attacker || !d20 || roll.settled || (await modeFor(member.campaignId)) !== 'auto') return as;
  if (!(await fearInSight(member.campaignId, attacker, member.role === 'GM' && secret))) return as;
  return `${advantaged || /kh/i.test(d20) ? '1d20' : '2d20kl1'}${rest}`;
}

// ── Frightened: the move ──

/** What a member's move is judged by, read before the map is locked. */
export interface FearOnMove {
  campaignId: string;
  mode: 'auto' | 'suggest';
  /** Null for the DM. */
  mover: string | null;
  map: ReachMap;
  creatures: Array<{ id: string; sources: Array<{ id: string; known: boolean }> }>;
}

/**
 * The frightened creatures among those a member moves, with what frightens them; null where there are none. `moving`: the
 * tokens dropped; their mounts and riders count where the member may move them too.
 */
export async function fearOnMove(actor: EconomyActor, mapId: string, moving: readonly string[]): Promise<FearOnMove | null> {
  // Most moves meet no such effect: they cost one count.
  if ((await prisma.activeEffect.count({ where: { ...inForce(actor.campaignId), NOT: { sourceTokenId: null, sourceCharacterId: null } } })) === 0) return null;
  const mode = await modeFor(actor.campaignId);
  const map = mode === 'manual' ? null : await mapTokens(actor.campaignId, mapId);
  if (!map || mode === 'manual') return null;
  const ids = new Set(moving.flatMap((id) => coupledIds(map.tokens, id)));
  const found: Array<{ id: string; sources: Array<Source & { token: Token }> }> = [];
  for (const t of map.tokens.filter((m) => ids.has(m.id) && canControlToken(actor.role, m, actor.userId))) {
    const sources = (await sourcesOf(actor.campaignId, map.tokens, t, 'frightened')).flatMap((s) => (s.token ? [{ ...s, token: s.token }] : []));
    if (sources.length > 0) found.push({ id: t.id, sources });
  }
  if (found.length === 0) return null;
  const gm = actor.role === 'GM';
  const shown = gm ? null : (await shownTo(actor.campaignId, [{ userId: actor.userId, role: actor.role ?? 'PLAYER' }])).get(actor.userId) ?? new Set<string>();
  return {
    campaignId: actor.campaignId, mode, mover: gm ? null : actor.userId, map,
    creatures: found.map(({ id, sources }) => ({ id, sources: sources.map((s) => ({ id: s.token.id, known: !!shown && knownTo(shown)(s) })) })),
  };
}

/** What is said of a move closer once it is written (tellFear). */
export interface FearTold { campaignId: string; mover: string | null; lines: Array<{ tokenId: string; text: string; warn: boolean }> }

const CLOSER = 'You cannot move closer to what frightens you.';

/** Whether the move brings a frightened creature closer, in feet as the map counts them, to what frightens it. `before` and `after`: the map's tokens under its lock. */
export function closerToFear(fear: FearOnMove | null, before: readonly Token[], after: readonly Token[]): { refused: string } | { told: FearTold | null } {
  if (!fear) return { told: null };
  const away = (all: readonly Token[], a: string, b: string): number | null => {
    const [from, to] = [all.find((t) => t.id === a), all.find((t) => t.id === b)];
    return from && to ? tokenDistanceFt(from, to, { ...fear.map, tokens: [] }) : null;
  };
  const lines: FearTold['lines'] = [];
  for (const { id, sources } of fear.creatures) {
    const met = sources.filter((s) => {
      const [was, now] = [away(before, id, s.id), away(after, id, s.id)];
      return was !== null && now !== null && now < was;
    });
    if (met.length === 0) continue;
    const known = met.some((s) => s.known);
    if (known && fear.mode === 'auto') return { refused: CLOSER };
    const name = (tokenId: string) => tokenDisplayName(after.find((t) => t.id === tokenId)!);
    lines.push({ tokenId: id, warn: known, text: `Frightened: ${name(id)} moved closer to ${met.map((s) => name(s.id)).join(', ')}, which frightens it.` });
  }
  return { told: lines.length > 0 ? { campaignId: fear.campaignId, mover: fear.mover, lines } : null };
}

/** Tell the DM of a move closer, and the mover where they may know what it is about. */
export async function tellFear(told: FearTold | null): Promise<void> {
  for (const { tokenId, text, warn } of told?.lines ?? []) {
    await tellGms(told!.campaignId, 'Frightened', text, tokenId);
    if (!warn) continue;
    await bestEffort('effect.hook', async () => {
      for (const s of stillInCampaign(await campaignSockets(getSocketInstance(), told!.campaignId), told!.campaignId)) {
        const { role, userId } = s as unknown as AuthenticatedFields;
        if (role !== 'GM' && userId === told!.mover) s.emit('effect.hook', { effect: 'Frightened', text: 'Frightened: you moved closer to what frightens you.', tokenId });
      }
    });
  }
}

// ── The DM's word ──

const refuse = (error: string) => ({ ok: false as const, error });

/** Set, change or clear (`sourceTokenId` null) what a condition ticked by hand comes from. The DM's alone (the handler asks). */
export async function setConditionSource(io: Server, actor: EconomyActor, { tokenId, condition, sourceTokenId }: ConditionSource): Promise<Outcome> {
  const maps = await prisma.map.findMany({ where: { campaignId: actor.campaignId }, select: { id: true, tokens: true } });
  const map = maps.map((m) => ({ id: m.id, tokens: readTokens(m.tokens) })).find((m) => m.tokens.some((t) => t.id === tokenId));
  const tokens = map?.tokens;
  const token = tokens?.find((t) => t.id === tokenId);
  if (!token) return refuse('Token not found');
  const sheet = await tokenSheet(actor.campaignId, token);
  const target = sheet ? { targetCharacterId: token.characterId! } : { targetTokenId: token.id };
  const rows = await prisma.activeEffect.findMany({ where: { ...inForce(actor.campaignId), ...target } });
  const effectOf = (row: ActiveEffect) => readEffects([row.effect])?.[0];
  if (sourceTokenId !== null) {
    const source = tokens!.find((t) => t.id === sourceTokenId);
    if (!source) return refuse('Token not found');
    if (source.id === token.id || (!!source.characterId && source.characterId === token.characterId)) return refuse('A creature is not the source of its own condition');
    if (!(await conditionsOf(actor.campaignId, token)).includes(condition)) return refuse(`That creature is not ${condition}`);
    if (rows.some((r) => (r.sourceTokenId || r.sourceCharacterId) && effectConditions(effectOf(r)).includes(condition))) return refuse('An effect gives that condition and names its source: change the effect');
  }
  const old = rows.filter((r) => { const e = effectOf(r); return !!e && isSourceRow(e, condition); }).map((r) => r.id);
  await prisma.$transaction([
    prisma.activeEffect.deleteMany({ where: { id: { in: old } } }),
    ...(sourceTokenId === null ? [] : [prisma.activeEffect.create({ data: { campaignId: actor.campaignId, ...target, sourceTokenId, appliedById: actor.userId, hidden: true, effect: toJson(sourceRow(condition)) } })]),
  ]);
  await resendEffects(actor.campaignId, io);
  // An aura may act only on whom its holder frightens.
  await zonesAfterConditions(io, actor.campaignId, map!.id);
  return { ok: true };
}

/**
 * Whether an effect as sent claims a source that is the server's own word: a grapple won in a contest
 * (services/turnEconomy.ts decide), the DM's on a condition (sourceRow), a mark (turnEconomy.ts markFoe), or the area or item
 * whose time an effect counts (placedAuras.ts, madeItems.ts). A player's `effect.apply` with it is refused: the rows that say so
 * bind a creature to another, or take an area or an item along as they end.
 */
export const claimsServerSource = ({ name, source }: Pick<Effect, 'name' | 'source'>): boolean =>
  (source.kind === 'condition' && ['grapple', 'set by the dm'].includes(source.name.trim().toLowerCase()))
  || (source.name.trim().toLowerCase() === 'mark' && name.trim().toLowerCase() === 'marked')
  || placedAreaOf({ effect: { source } }) !== null || countsItem({ effect: { source } });

/** A creature's conditions were written: the DM's word on the source of one it no longer has goes with it. */
export async function dropLooseSources(campaignId: string, creature: { characterId: string } | { tokenId: string }): Promise<void> {
  const target = 'characterId' in creature ? { targetCharacterId: creature.characterId } : { targetTokenId: creature.tokenId };
  const rows = (await prisma.activeEffect.findMany({ where: { ...inForce(campaignId), hidden: true, ...target } })).flatMap((row) => {
    const effect = readEffects([row.effect])?.[0];
    return effect && isSourceRow(effect) ? [{ id: row.id, condition: effect.name.toLowerCase() }] : [];
  });
  if (rows.length === 0) return;
  const token = 'characterId' in creature ? { characterId: creature.characterId, conditions: [] }
    : (await prisma.map.findMany({ where: { campaignId }, select: { tokens: true } })).flatMap((m) => readTokens(m.tokens)).find((t) => t.id === creature.tokenId);
  const held = token ? await conditionsOf(campaignId, token) : [];
  const loose = rows.filter((r) => !held.includes(r.condition));
  if (loose.length === 0) return;
  await prisma.activeEffect.deleteMany({ where: { id: { in: loose.map((r) => r.id) } } });
  await resendEffects(campaignId, getSocketInstance());
}
