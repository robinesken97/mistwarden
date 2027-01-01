// Added for Mistwarden on 2026-12-25.
/**
 * Acid, alchemist's fire, holy water and oil thrown (SRD 5.1, Adventuring Gear), as part of an attack's combat event
 * (services/combatEvents.ts).
 *
 * - `throwOf`: an attack of a character's sheet whose weapon is named as a flask it carries throws that flask
 *   (rules/effects/attacks.ts carriedFlask), whatever numbers the request holds: the flask's dice, nonmagical, at range. A stored
 *   attack row of the name is the table's own and no flask. In a form (Wild Shape) nothing carried is thrown.
 * - It takes the whole action, or the bonus action of who may use an object with it (combatCosts.ts objectSlot; `bonus` 'feature'), and one piece, on a hit or a miss (services/itemUse.ts takeThrown, by
 *   `automation.ammoCharges`); a throw that could not be rolled gives both back.
 * - `spared`: holy water hurts a fiend or an undead alone. Any other creature, and one whose type nobody wrote down, takes
 *   nothing of its radiant damage, as an immune one does; the follow-up says to the DMs why.
 * - `flaskPlans`: what a hit leaves, run with the other follow-ups (hitFollowUps.ts): the burning, the oil.
 * - `withOil`: the first fire a creature covered in oil takes from a combat event is 5 more, and the oil is gone once that is
 *   dealt. Fire from anywhere else is the DM's to add: the effect says so.
 *
 * With `automation.effects` manual none of the last three acts: the DMs are told.
 * shortcut: holy water's radiant damage is told by its type, so radiant damage a feature adds to the same throw is spared too.
 */

import { prisma } from '../config/database';
import { readEffects } from '../utils/rules/effects/model';
import type { Prisma } from '@prisma/client';
import type { CombatAttackRequest, CombatEvent, CombatTarget } from '../utils/rules/effects/combatEvent';
import type { HitPart, PartDefense } from '../utils/rules/effects/res';
import { carriedFlask } from '../utils/rules/effects/attacks';
import { GEAR_VIALS, type ThrownFlask } from '../utils/rules/gearRules';
import { BURNING_EFFECT, OILED_EFFECT } from '../utils/rules/itemUse';
import type { PlannedFollowUp } from '../utils/hitFollowUps';
import { tokenDistanceFt, type ContextMap } from '../utils/rules/targetContext';
import type { TurnFields } from '../validators/combatEvent';
import type { Token } from '../websocket/shared';
import { creatureTypeOf } from './areaTriggers';
import { inForce, type Seen } from './effects';
import { formOf } from './transform';

const NAMES: Record<ThrownFlask, string> = { acid: 'Acid', alchemistsFire: "Alchemist's Fire", holyWater: 'Holy Water', oil: 'Oil' };

/** An attack that throws a flask: the request with the flask's own numbers, and what the DM is told where a player is refused. */
export interface Throw { flask: ThrownFlask; name: string; request: CombatAttackRequest & TurnFields; warning?: string }

/** The throw this attack is, null where it is none, or why it may not be made. `seen`: what the asking player is sent; null for the DM. */
export function throwOf(request: CombatAttackRequest & TurnFields, sheet: unknown, { actor, target, map, seen }: { actor: Token; target: Token; map: ContextMap; seen: Pick<Seen, 'tokenIds'> | null }): Throw | null | string {
  const name = request.weapon?.name;
  const carried = name && !request.spell && !formOf(sheet) ? carriedFlask(sheet, name) : null;
  if (!carried) return null;
  if (request.reaction || (request.bonus && request.bonus !== 'feature') || request.haste) return `Throwing ${name} takes an action`;
  const { flask } = carried;
  const { throwFt } = GEAR_VIALS[flask];
  // Measured on what the player is sent: of a creature sent obscured, not how high it is.
  const away = tokenDistanceFt(actor, !seen || seen.tokenIds.has(target.id) ? target : { ...target, elevation: actor.elevation }, map);
  const far = away > throwFt ? `That is ${away} ft away, and it is thrown up to ${throwFt} ft` : null;
  if (far && seen) return far;
  const { damage: _damage, traits: _traits, knockOut: _knockOut, stopAfterHit, ...rest } = request;
  const own = flask === 'acid' || flask === 'holyWater' ? GEAR_VIALS[flask].damage : null;
  return {
    flask, name: name!, ...(far && { warning: far }),
    request: {
      ...rest, weaponAttack: { range: throwFt, properties: ['improvised'], ability: 'dex' },
      ...(own && { damage: { expression: own.dice, parts: [{ expression: own.dice, type: own.type }] }, ...(stopAfterHit && { stopAfterHit }) }),
    },
  };
}

/** What a hit with the event's flask leaves on the creature, or says to the DMs. */
export function flaskPlans(event: Pick<CombatEvent, 'flask'>): PlannedFollowUp[] {
  const { flask } = event;
  if (!flask || flask === 'acid') return [];
  const base = { name: NAMES[flask], from: 'action' as const, clock: 'target' as const, damage: [], plain: [], notes: [] };
  if (flask === 'alchemistsFire') return [{ ...base, effect: BURNING_EFFECT, does: `1d4 fire damage at the start of each of its turns, until a DC ${GEAR_VIALS.alchemistsFire.extinguish.dc} Dexterity check as an action ends it` }];
  if (flask === 'oil') return [{ ...base, effect: OILED_EFFECT, does: `the next fire damage it takes is ${GEAR_VIALS.oil.covered.amount} more, for ${OILED_EFFECT.duration.rounds} rounds` }];
  const { damage, only } = GEAR_VIALS.holyWater;
  return [{ ...base, effect: null, only, plain: [{ expression: damage.dice, type: damage.type }], does: 'hurts only a fiend or an undead' }];
}

const isHolyWater = (event: Pick<CombatEvent, 'flask'>, type: string | null | undefined) => event.flask === 'holyWater' && type === GEAR_VIALS.holyWater.damage.type;
export const HOLY_WATER = NAMES.holyWater;

/** A target's damage after its defenses, less what the event's holy water does not do to it: read as an immunity. */
export function spared<T extends { amount: number; parts: PartDefense[] }>(event: Pick<CombatEvent, 'flask'>, token: Token, hit: T, sheet?: unknown): T {
  if (event.flask !== 'holyWater' || (GEAR_VIALS.holyWater.only as readonly string[]).includes(creatureTypeOf(token, sheet) ?? '')) return hit;
  const parts = hit.parts.map((p): PartDefense => (isHolyWater(event, p.type) ? { type: p.type, from: p.from, amount: 0, level: 'immunity', sources: [HOLY_WATER] } : p));
  return { ...hit, parts, amount: parts.reduce((sum, p) => sum + p.amount, 0) };
}
/** Whether a part of a target's damage was spared, so that whoever acts the defenses again leaves it out. */
export const wasSpared = (event: Pick<CombatEvent, 'flask'>, part: { type?: string | null; sources: string[] }): boolean => isHolyWater(event, part.type) && part.sources.includes(HOLY_WATER);

/** The effect of oil in force on a creature, by its row's id. */
async function oilOn(db: Prisma.TransactionClient | typeof prisma, campaignId: string, token: Pick<Token, 'id' | 'characterId'>): Promise<string | null> {
  const rows = await db.activeEffect.findMany({
    where: { ...inForce(campaignId), ...(token.characterId ? { targetCharacterId: token.characterId } : { targetTokenId: token.id }), effect: { path: ['name'], equals: OILED_EFFECT.name } },
    select: { id: true, effect: true }, orderBy: { createdAt: 'asc' },
  });
  return rows.find((r) => readEffects([r.effect])?.some((e) => !e.off && e.source.kind === 'item' && e.source.name === OILED_EFFECT.source.name))?.id ?? null;
}

/**
 * The parts of a hit with the oil's fire where the creature is covered in it and takes fire damage of this hit (`hit`: after its
 * defenses); written on the target (`oil`), so that it counts again where a reaction changes the damage. Null where there is none.
 */
export async function withOil(campaignId: string, target: CombatTarget, token: Token, parts: readonly HitPart[], hit: { parts: readonly PartDefense[] }): Promise<HitPart[] | null> {
  delete target.oil;
  const { amount, type } = GEAR_VIALS.oil.covered;
  if (!hit.parts.some((p) => p.type === type && p.amount > 0)) return null;
  const oil = await oilOn(prisma, campaignId, token);
  if (!oil) return null;
  target.oil = oil;
  return [...parts, { amount, type }];
}

/** Whether the oil this target's damage counts on is still there: another event may have set it alight since. */
export const oilStands = async (campaignId: string, target: Pick<CombatTarget, 'oil'>): Promise<boolean> =>
  !target.oil || (await prisma.activeEffect.count({ where: { ...inForce(campaignId), id: target.oil } })) > 0;
