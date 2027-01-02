// Added for Mistwarden on 2026-12-25.
/**
 * The condition an area's failed save gives (`MapArea.condition`): Web restrains, Grease knocks prone, a trap poisons.
 * The save and its moments are the area's own (services/areaZones.ts zoneDamage); this file puts the condition on.
 *
 * - One effect row per creature and area, named after the area, `source` `{ kind: 'area' }`, with the modifier
 *   `{ kind: 'condition' }`: services/effectConditions.ts sets the condition and takes it off, and respects immunity.
 * - The row's source id says what ends it (conditionSourceId), so it outlives a trigger that is gone:
 *   `cond:inside:<area>` leaving the area or the area ending; `cond:bound:<area>` the area ending (which its
 *   caster's concentration ending does); `cond:free:<area>` neither: its rounds, its save or the creature does.
 *   services/areaZones.ts syncZones ends the first two. The DM may end any of them by hand (a creature breaks free).
 * - Where the DM decides (`suggest`, or a save with no DC to meet) the row is pending, to accept or decline.
 * - A creature that has the spell's effect already, from its cast or from an area, gets no second one. It has it while
 *   the effect is in force and it has the condition: one that waits for the DM, or whose condition the DM unticked, is not.
 */

import { randomUUID } from 'crypto';
import type { Server } from 'socket.io';
import type { ActiveEffect, MapArea, Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { readTokens } from '../utils/prisma-json';
import { ABILITY_LABELS } from '../utils/rules/fifthEdition';
import { sheetConditions } from '../utils/sheetConditions';
import { sheetAsRead } from '../legacy/sheetConversion';
import { withMapsLocked } from '../utils/mapTokens';
import { readEffects, type AbilityKey, type DamageType, type Effect, type EffectCondition, type TurnHook } from '../utils/rules/effects/model';
import type { AreaConditionLasts, AreaDamageWhen } from '../validators/areaLimits';
import type { NewArea } from '../validators/areas';
import type { Token } from '../websocket/shared';
import { resendEffects } from './effects';
import { setEffectConditions } from './effectConditions';

// ── The SRD spells ──

interface SpellAreaCondition {
  condition: EffectCondition;
  lasts: AreaConditionLasts;
  save: AbilityKey;
  when: AreaDamageWhen;
  damage?: { dice: string; type: DamageType };
  /** What an action buys against the caster's spell save DC to get free. */
  escape?: string;
  /** The ability of that check; none where the spell leaves the choice of Strength or Dexterity. */
  escapeAbility?: AbilityKey;
  /** Entering it asks only on the creature's own turn (Web: "enters them during its turn"). */
  ownTurnOnly?: true;
  /** One already held takes the damage at a turn's start, without a save (Black Tentacles). */
  heldTakesDamage?: true;
}

/** The SRD 5.1 spells whose area gives a condition on a failed save, by name. */
export const SPELL_AREA_CONDITIONS: Readonly<Record<string, SpellAreaCondition>> = {
  entangle: { condition: 'restrained', lasts: 'area', save: 'str', when: 'appear', escape: 'Strength check', escapeAbility: 'str' },
  web: { condition: 'restrained', lasts: 'inside', save: 'dex', when: 'enter', escape: 'Strength check', escapeAbility: 'str', ownTurnOnly: true },
  grease: { condition: 'prone', lasts: 'removed', save: 'dex', when: 'appearEnterTurnEnd' },
  'sleet storm': { condition: 'prone', lasts: 'removed', save: 'dex', when: 'enter' },
  'black tentacles': { condition: 'restrained', lasts: 'area', save: 'dex', when: 'enter', damage: { dice: '3d6', type: 'bludgeoning' }, escape: 'Strength or Dexterity check', heldTakesDamage: true },
};

export const spellAreaCondition = (name: string | null | undefined): SpellAreaCondition | undefined =>
  SPELL_AREA_CONDITIONS[(name ?? '').trim().toLowerCase()];

/**
 * An area as it is placed, with what the table gives its spell: the condition, how long it lasts, the save, when it is
 * made and the spell's dice where the area names none. One that names its own condition, or a trigger, is left as sent.
 */
export function withSpellCondition(area: NewArea, spellName: string | null | undefined): NewArea {
  const spell = spellAreaCondition(spellName);
  if (!spell || area.kind !== 'area' || area.condition !== null) return area;
  return {
    ...area, condition: spell.condition, conditionLasts: spell.lasts, conditionRounds: null, conditionSave: null,
    saveAbility: spell.save, damageWhen: spell.when,
    ...(spell.damage && !area.damage && { damage: spell.damage.dice, damageType: spell.damage.type }),
  };
}

/** The name of the spell an area was cast from, else its label: what the table above is read by. */
export async function areaSpellName(db: Pick<typeof prisma, 'spellTemplate'>, area: Pick<MapArea, 'spellId' | 'label'>): Promise<string | null> {
  const spell = area.spellId ? await db.spellTemplate.findUnique({ where: { id: area.spellId }, select: { name: true } }) : null;
  return spell?.name ?? area.label;
}

// ── The rows ──

export type ConditionBond = 'inside' | 'bound' | 'free';

export const conditionSourceId = (bond: ConditionBond, areaId: string): string => `cond:${bond}:${areaId}`;

/** What an effect row's source id says where it is an area's condition; null for any other row. */
export function readConditionSource(id: unknown): { bond: ConditionBond; areaId: string } | null {
  const m = typeof id === 'string' ? /^cond:(inside|bound|free):(.+)$/.exec(id) : null;
  return m ? { bond: m[1] as ConditionBond, areaId: m[2] } : null;
}

/**
 * What ends the condition this area gives. A once-only trigger is gone as it fires, so nothing is bound to it; a
 * number of rounds or a save ends with the area only where a concentration holds it (the spell is over then).
 */
export function conditionBond(area: Pick<MapArea, 'kind' | 'onceOnly' | 'conditionLasts' | 'concentrationOf'>): ConditionBond {
  const lasts = (area.conditionLasts ?? 'inside') as AreaConditionLasts;
  if (lasts === 'removed' || (area.kind === 'trigger' && area.onceOnly)) return 'free';
  if (lasts === 'inside') return 'inside';
  if (lasts === 'area') return 'bound';
  return area.concentrationOf ? 'bound' : 'free';
}

type ConditionTarget = Pick<ActiveEffect, 'targetCharacterId' | 'targetTokenId' | 'hidden'>;

const onTarget = (row: Pick<ConditionTarget, 'targetCharacterId' | 'targetTokenId'>) =>
  (row.targetCharacterId ? { targetCharacterId: row.targetCharacterId } : { targetTokenId: row.targetTokenId });

async function hasCondition(db: Prisma.TransactionClient, campaignId: string, row: ConditionTarget, token: Token, condition: string): Promise<boolean> {
  const character = row.targetCharacterId
    ? await db.character.findFirst({ where: { id: row.targetCharacterId, campaignId }, select: { data: true, gameSystem: true } })
    : null;
  const have = character?.gameSystem === 'FIFTH_EDITION'
    ? sheetConditions(character.gameSystem, sheetAsRead(character.gameSystem, character.data))
    : Array.isArray(token.conditions) ? token.conditions : [];
  return have.some((c) => typeof c === 'string' && c.toLowerCase() === condition);
}

/**
 * Whether the creature has this area's condition from it or from its spell (`held`): an effect in force, and the
 * condition on it still. `waiting`: the rows of this area that wait for the DM, which hold nothing yet. `stale`: rows
 * of an area whose condition the creature has got rid of since (stood up from prone, unticked by the DM).
 */
export async function conditionHeld(db: Prisma.TransactionClient, campaignId: string, area: MapArea, row: ConditionTarget, token: Token, name: string): Promise<{ held: boolean; waiting: string[]; stale: string[] }> {
  const spell = (await areaSpellName(db, area))?.trim().toLowerCase();
  const rows = await db.activeEffect.findMany({ where: { campaignId, ...onTarget(row) }, select: { id: true, pending: true, effect: true } });
  const has = await hasCondition(db, campaignId, row, token, area.condition!);
  const waiting: string[] = [];
  const stale: string[] = [];
  let held = false;
  for (const r of rows) {
    const effect = readEffects([r.effect])?.[0];
    if (!effect) continue;
    if (effect.source.kind === 'spell') {
      if (!r.pending && has && !!spell && [effect.name, effect.source.name].some((n) => n.trim().toLowerCase() === spell)) held = true;
      continue;
    }
    const from = effect.source.kind === 'area' ? readConditionSource(effect.source.id) : null;
    if (!from || (from.areaId !== area.id && effect.name !== name)) continue;
    // A trap may give two (conditionAlways): the other one's row is not this one's.
    if (!effect.modifiers.some((m) => m.kind === 'condition' && m.condition === area.condition)) continue;
    if (r.pending) waiting.push(r.id);
    else if (has) held = true;
    else stale.push(r.id);
  }
  return { held, waiting, stale };
}

/** Whether a trap's check to get free is for this condition of it. */
export const trapEscape = (area: Pick<MapArea, 'escapeAbility' | 'escapeDc' | 'conditionAlways'>, condition: string): boolean =>
  !!area.escapeAbility && area.escapeDc !== null && (area.conditionAlways ?? condition) === condition;

/**
 * Put the area's condition on the creature: in force, or `pending` for the DM to accept. Nothing where it holds one
 * already (conditionHeld), nor a second proposal beside one that waits; one in force takes a waiting one's place. `dc`: the area's, of the save that ends it and of a spell's check to get free; the caster's spell save DC where null. Answers whether a row
 * was made. Under the map's lock, so two moves at once make one.
 */
export async function giveAreaCondition(
  io: Server, campaignId: string, area: MapArea, row: ConditionTarget, token: Token, name: string, dc: number | null, bond: ConditionBond, pending: boolean,
): Promise<boolean> {
  const condition = area.condition as EffectCondition;
  const gm = await prisma.campaignMembership.findFirst({ where: { campaignId, role: 'GM' }, select: { userId: true } });
  const spell = spellAreaCondition(await areaSpellName(prisma, area));
  const spellEscape = spell?.escape;
  // A trap's own check frees from the condition no save prevents, else from the save's: the effect carries it (`escape`), and its DC goes to
  // who controls the creature it holds (services/effects.ts projectEffects). A spell's is against the area's DC, a save DC (`ofSave`).
  const escape = trapEscape(area, condition) ? `${ABILITY_LABELS[area.escapeAbility as AbilityKey]} check to get free`
    : spellEscape && `${spellEscape} against the spell save DC. On a success you are free`;
  const rounds = area.conditionLasts === 'rounds' || area.conditionLasts === 'save' ? area.conditionRounds : null;
  const hooks: TurnHook[] = [
    ...(escape ? [{ at: 'turnStart' as const, of: 'target' as const, action: { prompt: `${name}: you may use your action for a ${escape}` } }] : []),
    ...(area.conditionSave ? [{ at: 'turnEnd' as const, of: 'target' as const, action: { save: { ability: area.conditionSave as AbilityKey, dc: dc ?? ('sourceSpellDC' as const) }, onSuccess: 'end' as const } }] : []),
  ];
  const free: Effect['escape'] = trapEscape(area, condition) ? { dc: area.escapeDc!, ability: area.escapeAbility as AbilityKey }
    : spellEscape && spell.condition === condition && dc !== null ? { dc, ...(spell.escapeAbility && { ability: spell.escapeAbility }), ofSave: true }
      : undefined;
  const effect: Effect = {
    name, source: { kind: 'area', name, id: conditionSourceId(bond, area.id) }, modifiers: [{ kind: 'condition', condition }], tone: 'harmful',
    ...(rounds && { duration: { rounds } }),
    ...(hooks.length > 0 && { hooks }),
    ...(free && { escape: free }),
  };
  const id = randomUUID();
  const made = await withMapsLocked([area.mapId], async (tx) => {
    // The creature as it is now: what the same hit gave a moment ago is on it. A token deleted meanwhile takes nothing.
    const map = await tx.map.findUnique({ where: { id: area.mapId }, select: { tokens: true } });
    const live = readTokens(map?.tokens).find((t) => t.id === token.id);
    if (!live) return false;
    const { held, waiting, stale } = await conditionHeld(tx, campaignId, area, row, live, name);
    if (held || (pending && waiting.length > 0)) return false;
    const replaced = [...stale, ...waiting];
    if (replaced.length) await tx.activeEffect.deleteMany({ where: { id: { in: replaced } } });
    // A trap hidden when it went off keeps its dice and save the DMs' (areaTriggers.ts rowOf). What it does to the creature is told once the players are shown the trap.
    const hidden = row.hidden && !(area.kind === 'trigger' && (await tx.mapArea.count({ where: { id: area.id, hiddenFromPlayers: false, audience: 'ALL' } })) > 0);
    await tx.activeEffect.create({
      data: {
        id, campaignId, ...onTarget(row), sourceTokenId: area.followTokenId, appliedById: (pending ? gm?.userId : area.authorId) ?? null,
        hidden, pending, remainingRounds: rounds, clockTokenId: rounds ? token.id : null,
        effect: effect as unknown as Prisma.InputJsonValue,
      },
    });
    return true;
  });
  if (!made) return false;
  await resendEffects(campaignId, io);
  if (!pending) await setEffectConditions(io, campaignId, [id]);
  return true;
}
