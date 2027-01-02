// Added for Mistwarden on 2026-12-25.
/**
 * A feature that asks others for a saving throw (utils/rules/effects/saveAttack.ts; SRD 5.1: Breath Weapon, Intimidating Presence).
 * `combat.request` of kind `save` names it (`feature`), and this file turns that into the request services/combatEvents.ts resolves
 * as it does a spell's: the area with its targets, one card of saves, damage rolled once, the condition on the effect clock, all by
 * the campaign's automation settings.
 *
 * - The stored sheet alone says what the feature does: the DC, the ability, the dice, the area, whom it leaves out, its cost. The
 *   client says where a cone, a line or a placed sphere lies, or which one creature is meant. A cone or a line leaves the user's
 *   own space and never touches the user; nor does a sphere about the user.
 * - Everything is checked before anything is taken. Then the use, or the cost from another feature, is written in the transaction
 *   that stores the event (`pay`), under the sheet's lock: neither stands without the other.
 * - A player is refused where the rules speak against it: no use left, out of range, a creature that is safe from it. The DM is
 *   told instead, and with nothing left a use of theirs takes nothing.
 * - Whom the feature leaves out (`leftOutBy`) stays in the event as a success without a roll, the reason for the DM alone, and no
 *   answer or warning speaks of it: a creature missing from the card would be known for what it is. It is safe from another use as
 *   one that succeeded is (`immuneRounds`), or that use would tell the same.
 * - `marked` (Quivering Palm): used on the creature that bears the mark a hit left (services/hitFollowUps.ts), and ends it.
 * - `extend` (Intimidating Presence): used again on a creature that has the condition from this user, it asks no save and lasts anew.
 */

import type { Character, Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { sheetAsRead } from '../legacy/sheetConversion';
import { areaHitFor, areaPath, tokensInArea, type AreaFrame } from '../utils/areaGeometry';
import { collectSheetFeatures } from '../utils/featureEntries';
import { spendRefusal } from '../utils/featureSpend';
import { toJson } from '../utils/prisma-json';
import { heldEffectsOn, immuneConditions, sheetConditions } from '../utils/sheetConditions';
import { cellAt, tokenCentre, type GridType } from '../utils/tokenCentre';
import type { CombatArea, CombatEvent, CombatSaveRequest, CombatTarget } from '../utils/rules/effects/combatEvent';
import type { Effect, FeatureSaveAttack } from '../utils/rules/effects/model';
import { allied } from '../utils/rules/effects/aura';
import { saveAttackEffect, saveAttackFacts, saveAttackImmunity, saveAttackName, saveAttackOf, saveAttackPassed, saveAttackSpent } from '../utils/rules/effects/saveAttack';
import { tokenDistanceFt } from '../utils/rules/targetContext';
import { MAX_ROLL_CHARACTER_NAME_LENGTH } from '../validators/diceLimits';
import type { Token } from '../websocket/shared';
import { getSocketInstance } from '../websocket/utils';
import { creatureTypeOf, knownTypeOf } from './areaTriggers';
// A cycle (combatEvents.ts imports this file), used at call time only.
import { sheetOf, type CombatMember, type CombatOutcomeOf } from './combatEvents';
import { clearEffectConditions, type EndedRow } from './effectConditions';
import { NAMED, endRows, inForce, sendEffectsState } from './effects';
import { markUsedOn, toldOf, usedOnBefore, usedOnceText, type OnceTarget } from './oncePerTarget';
import { inLineOfSight } from './stealth';
import { sheetReadByAll } from './sheetHp';
import { sidesOf } from './sides';
import { formOf } from './transform';
import { afterUse } from './moments';
import { noteSpent } from './turnEvents';
import { costPayerNames } from '../utils/rules/fifthEdition';

const refuse = (error: string) => ({ ok: false as const, error });

/** The use cannot be written: thrown in a transaction, so the event goes back with it. */
export class NotPaid extends Error {}

/** A feature's save as it is asked for: the request completed from the sheet, and what goes with it. */
export interface FeatureAsk {
  request: CombatSaveRequest & { ability: NonNullable<CombatSaveRequest['ability']> };
  /** The creatures named, the user itself never. */
  named: Token[];
  /** The token its area does not touch: the user's, for all but a sphere placed elsewhere. */
  notOn: string | null;
  name: string;
  effect?: Effect;
  immunity?: Effect;
  /** No save: the condition the creature has from this user lasts anew. */
  extends: boolean;
  slot: FeatureSaveAttack['action'];
  /** What the DM is told instead of being refused. */
  warnings: string[];
  leftOutBy: (token: Token) => Promise<CombatTarget['leftOut'] | null>;
  /** Marks are left on the creature for the DM (services/oncePerTarget.ts). */
  marks: boolean;
  /** What the DM alone is to know: the player used it on this creature before, naming it another way. */
  tellGm: string | null;
  /** A failure takes the creature to 0 hit points. */
  toZero?: true;
  /** One that fails may be moved that far (services/pushGrants.ts). */
  move?: number;
  /** What one that makes the save has all the same. */
  passed?: Effect;
  /** The creature types that make it with disadvantage. */
  hinders?: string[];
  /** What the use ended is over: its mark. Once the use is written. */
  after?: () => Promise<void>;
  /** Take the use or the cost from the sheet read afresh; the sheet as written, null where nothing is taken. */
  pay: (tx: Prisma.TransactionClient) => Promise<Character | null>;
}

/** Work out a request that names a feature: refused, or completed. Nothing is taken yet. */
export async function askOfFeature(member: CombatMember, sent: CombatSaveRequest, actor: Token, named: readonly Token[], frame: AreaFrame): Promise<CombatOutcomeOf<{ ask: FeatureAsk }>> {
  const { campaignId } = member;
  const gm = member.role === 'GM';
  const { feature, place, ...request } = sent;
  const { index, name: listed } = feature!;
  const character = await sheetOf(campaignId, actor);
  if (!character) return refuse('A feature needs the character sheet of the creature that uses it');
  const barred = await spendRefusal(member, character.id, 'the features');
  if (barred) return refuse(barred.error);
  const sheet = character.data;
  if (formOf(sheet)?.mind === 'form') return refuse('A creature in that form does not have its own features');
  const features = collectSheetFeatures(sheet);
  const entry = features[index];
  if (entry?.name !== listed) return refuse(`The features changed meanwhile: ${listed} is no longer there`);
  const attack = saveAttackOf(sheet, entry);
  if (!attack) return refuse(`${entry.name} asks for no saving throw`);
  const facts = saveAttackFacts(sheet, attack);
  if ('problem' in facts) return refuse(facts.problem);
  const { area: reach, ability, dc, dice, type } = facts;
  const name = saveAttackName(entry).slice(0, MAX_ROLL_CHARACTER_NAME_LENGTH - 'Safe from '.length);

  const warnings: string[] = [];
  /** A player is refused, the DM told: the refusal, or null where it goes on. */
  const against = (problem: string) => { if (!gm) return refuse(problem); warnings.push(problem); return null; };
  const map = { ...frame, gridType: frame.gridType as GridType, tokens: [] };
  const others = named.filter((t) => t.id !== actor.id);
  let area: CombatArea | undefined;
  let extending = false;
  /** Used before on the creature named another way: the DM's to know (services/oncePerTarget.ts). */
  let tellGm: string | null = null;
  if (reach.shape === 'one') {
    if (place) return refuse(`${name} is used against one creature: it has no area`);
    if (others.length !== 1 || named.length !== 1) return refuse(`Name one other creature for ${name}`);
    const [target] = others;
    extending = attack.condition?.extend === true && await holdsCondition(campaignId, character.id, target, name, gm);
    if (!extending) {
      const feet = tokenDistanceFt(actor, target, map);
      const bears = !attack.marked || await isMarked(member, character.id, target, name);
      const refused = (!bears && against(NOT_SET(name))) || (!attack.marked && feet > reach.feet && against(`${name} reaches ${reach.feet} feet, and the target is ${feet} feet away`)) || null;
      if (refused) return refused;
      const safe = attack.immuneRounds ? await isSafe(member, character.id, actor, target, name) : null;
      const stillSafe = `The target succeeded against ${name}: it cannot be used on it again yet`;
      const refusedSafe = safe && (safe === 'known' || gm) && against(stillSafe);
      if (refusedSafe) return refusedSafe;
      if (safe === 'unknown' && !gm) tellGm = stillSafe;
      const before = attack.oncePerTarget && await usedOnBefore(campaignId, character.id, name, onceTarget(target), member);
      const again = before && (before === 'known' || gm) && against(usedOnceText(name, attack.oncePerTarget!));
      if (again) return again;
      if (before === 'unknown' && !gm) tellGm = [tellGm, usedOnceText(name, attack.oncePerTarget!)].filter(Boolean).join('. ');
    }
  } else {
    const about = reach.shape === 'sphere' && reach.range === undefined;
    if (about && place) return refuse(`${name} is about its user: it is not placed`);
    if (!about && !place) return refuse(`Place the area of ${name} first`);
    if (reach.shape !== 'sphere' && place!.angle === undefined) return refuse(`Aim ${name} first`);
    const centre = tokenCentre(actor, frame);
    area = {
      shape: reach.shape, sizeFt: reach.feet, ...(reach.widthFt !== undefined && { widthFt: reach.widthFt }),
      ...(about ? { anchorX: centre.x, anchorY: centre.y, exact: true } : { anchorX: place!.anchorX, anchorY: place!.anchorY, angle: place!.angle ?? 0 }),
    };
    if (place) {
      const feetTo = (x: number, y: number) => tokenDistanceFt(actor, { ...actor, position: cellAt({ x, y }, frame), size: { width: 1, height: 1 } }, map);
      let feet = feetTo(place.anchorX, place.anchorY);
      if (reach.shape !== 'sphere' && feet > 0) {
        // A point on the edge of the user's space is in it, though its cell may be the next one: taken a hair towards the middle.
        const [dx, dy] = [centre.x - place.anchorX, centre.y - place.anchorY];
        const hair = Math.min(1, (frame.gridSize * 0.01) / Math.hypot(dx, dy));
        const [x, y] = [place.anchorX + dx * hair, place.anchorY + dy * hair];
        if (feetTo(x, y) === 0) { feet = 0; Object.assign(area, { anchorX: x, anchorY: y }); }
      }
      const far = reach.shape === 'sphere' ? feet > reach.range! && `${name} is placed within ${reach.range} feet` : feet > 0 && `${name} starts from its user's own space`;
      const refused = far && against(far);
      if (refused) return refused;
    }
    const { outline } = areaPath({ shape: area.shape, anchorX: area.anchorX, anchorY: area.anchorY, angle: area.angle ?? 0, sizeFt: area.sizeFt, widthFt: area.widthFt ?? null, exact: area.exact ?? false }, frame);
    const inside = tokensInArea(others, outline, frame, areaHitFor(area, frame));
    const refused = inside.length < others.length && against(`A creature named is not in the area of ${name}`);
    if (refused) return refused;
  }
  const could = saveAttackSpent(features, index, attack, sheet);
  if ('problem' in could) {
    const refused = against(could.problem);
    if (refused) return refused;
  }

  const user = { ...actor, characterId: character.id };
  const ended: EndedRow[] = [];
  return { ok: true, ask: {
    request: {
      ...request, ability, dc, onSuccess: attack.toZero ? 'full' : dice && attack.half ? 'half' : 'none', ...(area && { area }),
      ...(dice && { damage: { expression: dice, parts: [{ expression: dice, type }] } }),
    },
    named: others, notOn: reach.shape === 'sphere' && reach.range !== undefined ? null : actor.id,
    name, effect: saveAttackEffect(name, facts), immunity: saveAttackImmunity(name, attack), extends: extending, slot: attack.action, warnings, marks: !!attack.oncePerTarget, tellGm,
    ...(attack.toZero && { toZero: true as const }), ...(attack.move && { move: attack.move }), passed: saveAttackPassed(name, attack), ...(attack.hinders && { hinders: attack.hinders }),
    after: async () => {
      afterUse(getSocketInstance(), campaignId, { token: actor, mapId: request.mapId }, [entry.name], { secret: request.secret ?? actor.visible === false });
      // Points spent as part of the action may open a bonus attack (services/turnEvents.ts).
      if (attack.cost && attack.action === 'action') await noteSpent(getSocketInstance(), campaignId, actor, costPayerNames(attack.cost));
      if (!attack.marked || ended.length === 0) return;
      await sendEffectsState(getSocketInstance(), campaignId);
      await clearEffectConditions(ended);
    },
    leftOutBy: (token) => (extending ? Promise.resolve(null) : leftOutBy(campaignId, request.mapId, attack, user, token)),
    pay: async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${character.id} FOR UPDATE`;
      const fresh = await tx.character.findUniqueOrThrow({ where: { id: character.id } });
      const now = sheetAsRead(fresh.gameSystem, fresh.data) as Record<string, unknown>;
      const current = collectSheetFeatures(now);
      if (current[index]?.name !== entry.name) throw new NotPaid(`The features changed meanwhile: ${entry.name} is no longer there`);
      const after = saveAttackSpent(current, index, attack, now);
      if ('problem' in after && !gm) throw new NotPaid(after.problem);
      // Asked again under the sheet's lock: of two uses at once, one stands.
      const again = attack.oncePerTarget && !gm && await Promise.all(others.map((t) => usedOnBefore(campaignId, character.id, name, onceTarget(t), undefined, tx)));
      if (again && again.includes('known')) throw new NotPaid(usedOnceText(name, attack.oncePerTarget!));
      if (attack.oncePerTarget) await markUsedOn(tx, campaignId, { characterId: character.id, userId: member.userId }, name, attack.oncePerTarget, others.map(onceTarget));
      // Two uses at once: the second finds no mark.
      if (attack.marked && (await endRows(tx, { ...inForce(campaignId), ...markOf(character.id, others[0], name) }, ended)) === 0 && !gm) throw new NotPaid(NOT_SET(name));
      if ('problem' in after || !after.features) return null;
      const { features: _templates, ...rest } = now;
      return tx.character.update({ where: { id: character.id }, data: { data: toJson({ ...rest, featuresAndTraits: after.features }) } });
    },
  } };
}

const onceTarget = (token: Token): OnceTarget => ({ characterId: token.characterId ?? null, tokenId: token.id });

/** The rows on a creature that this user's feature put there, by the effect's name. */
const rowsFrom = (campaignId: string, userId: string, target: Token, effectName: string) => prisma.activeEffect.findMany({
  where: { ...inForce(campaignId), ...markOf(userId, target, effectName) }, select: { hidden: true, effect: true },
});
const markOf = (userId: string, target: Token, effectName: string): Prisma.ActiveEffectWhereInput => ({
  sourceCharacterId: userId, ...(target.characterId ? { targetCharacterId: target.characterId } : { targetTokenId: target.id }),
  AND: [{ effect: { path: ['name'], equals: effectName } }, { effect: { path: ['source', 'kind'], equals: 'feature' } }],
});
/**
 * Whether this user's feature left its mark on the creature, as the asker may know: for a player only where they may be told that it is
 * the creature they named then (oncePerTarget.ts toldOf), and no mark that is hidden.
 */
async function isMarked(member: CombatMember, userId: string, target: Token, name: string): Promise<boolean> {
  const rows = await rowsFrom(member.campaignId, userId, target, name);
  if (member.role === 'GM') return rows.length > 0;
  const shown = rows.filter((row) => !row.hidden);
  return shown.length > 0 && (await toldOf(member.campaignId, onceTarget(target), shown.flatMap((row) => namedIn(row.effect)), member)) === 'known';
}
const NOT_SET = (name: string) => `${name} is not set in that creature`;

/** Whether the creature has the condition from this user already, as the asker may know. */
const holdsCondition = async (campaignId: string, userId: string, target: Token, name: string, gm: boolean): Promise<boolean> =>
  (await rowsFrom(campaignId, userId, target, name)).some((row) => gm || !row.hidden);

/** The most ways of naming one creature an immunity keeps. */
const NAMED_MAX = 8;
const namedIn = (effect: unknown): string[] => {
  const id = (effect as Effect | null)?.source?.id;
  return typeof id === 'string' && id.startsWith(NAMED) ? id.slice(NAMED.length).split(' ').filter(Boolean) : [];
};

/**
 * The immunity a success leaves on a creature with a sheet, with the token it was named by, and those of the immunity it takes
 * the place of: `isSafe` tells a player of it only where they may know that it is the same creature.
 */
export async function immunityNamed(campaignId: string, userId: string | null | undefined, target: { tokenId: string; characterId?: string | null }, immunity: Effect): Promise<Effect> {
  const before = userId ? await rowsFrom(campaignId, userId, { id: target.tokenId, characterId: target.characterId } as Token, immunity.name) : [];
  const refs = [...new Set([target.tokenId, ...before.flatMap((row) => namedIn(row.effect))])].slice(0, NAMED_MAX);
  return { ...immunity, source: { ...immunity.source, id: NAMED + refs.join(' ') } };
}

/**
 * Whether the creature succeeded against this user's feature and is safe from it still: the row that says so, or an event that
 * waits for the DM to put it on. `known` where the asker may be told, `unknown` where they named it another way then (oncePerTarget.ts).
 */
async function isSafe(member: CombatMember, userId: string, actor: Token, target: Token, name: string): Promise<'known' | 'unknown' | null> {
  const { campaignId } = member;
  const mark = saveAttackImmunity(name, { immuneRounds: 1 } as FeatureSaveAttack)!.name;
  const rows = await rowsFrom(campaignId, userId, target, mark);
  // shortcut: the newest 50 events that wait; one buried deeper no longer counts until it is applied.
  const waiting = await prisma.combatEvent.findMany({
    where: { campaignId, unansweredAt: null, AND: [{ data: { path: ['stage'], equals: 'resolved' } }, { data: { path: ['feature', 'name'], equals: name } }] },
    select: { data: true }, orderBy: { createdAt: 'desc' }, take: 50,
  });
  const inEvents = waiting.flatMap(({ data }) => {
    const event = data as unknown as CombatEvent;
    if (event.actor?.tokenId !== actor.id) return [];
    return event.targets.filter((t) => (t.creature.tokenId === target.id || (!!target.characterId && t.creature.characterId === target.characterId))
      && t.consequences?.some((c) => c.kind === 'effect' && c.name === mark)).map((t) => t.creature.tokenId);
  });
  if (rows.length === 0 && inEvents.length === 0) return null;
  return toldOf(campaignId, onceTarget(target), [...rows.flatMap((row) => namedIn(row.effect)), ...inEvents], member);
}

/** Why the feature does not work on this creature, or null: decided on what the server knows, whatever the asker does. */
async function leftOutBy(campaignId: string, mapId: string, attack: FeatureSaveAttack, user: Token, token: Token): Promise<CombatTarget['leftOut'] | null> {
  if (attack.allies) {
    const sides = await sidesOf(campaignId, [token, user]);
    if (allied(sides.get(token.id), sides.get(user.id))) return 'ally';
  }
  const sheet = (await sheetOf(campaignId, token))?.data;
  const type = creatureTypeOf(token, sheet);
  const among = (types: readonly string[]) => !!type && types.some((t) => t.trim().toLowerCase() === type);
  if ((attack.only && !among(attack.only)) || (attack.notOn && among(attack.notOn))) return 'type';
  if (!attack.senses && !attack.notCharmImmune) return null;
  if (attack.senses) {
    const has = new Set([...(token.conditions ?? []), ...(sheet ? sheetConditions('FIFTH_EDITION', sheet) : [])].map((c) => String(c).trim().toLowerCase()));
    const aware = !has.has('unconscious') && !has.has('petrified');
    const hears = aware && !has.has('deafened');
    const sees = async () => aware && !has.has('blinded') && await inLineOfSight(campaignId, mapId, token.id, user.id);
    // A voice carries: walls keep a creature from seeing alone, as with Turn Undead (services/turnUndead.ts).
    if (!(attack.senses === 'hear' ? hears : attack.senses === 'see' ? await sees() : hears || await sees())) return 'senses';
  }
  if (!attack.notCharmImmune) return null;
  const by = await sheetOf(campaignId, user);
  const applied = await heldEffectsOn(prisma, campaignId, token.characterId ? { characterId: token.characterId } : { tokenId: token.id });
  return immuneConditions(['charmed'], { sheet, statBlock: token.statBlock, applied, from: knownTypeOf(user, !!by && (await sheetReadByAll(campaignId, by)), by?.data) }).length > 0 ? 'charmImmune' : null;
}
