// Added for Mistwarden on 2026-12-25.
/**
 * Dice rolled at the table and typed in: how a typed total goes through the server's own roll, so that rights, outcome, log
 * and who reads it are those of a roll with that total. A typed total is the player's own switch and is taken in every
 * campaign, marked in the log, and so are the dice of an attack at a target (combat.request and combat.damage `typed`, by the
 * same switch); a bare die face of a check or a save only where the campaign rolls its dice at the table.
 */

import type { TypedRoll } from '../validators/typedRoll';
import { critExpression } from '../utils/rules/effects/attacks';
import type { CombatDamageThrow } from '../utils/rules/effects/combatEvent';
import { signedTerms, soundDamageParts, type DamageRollPart } from '../utils/rules/effects/damageParts';
import { campaignSettings } from './turnEconomy';

export const FACE_REFUSAL = 'This campaign rolls its dice in the app: roll it here';

/** Why a typed die face is not taken: only a campaign that rolls its dice at the table takes one (automation.dice); null where it is. */
export const typedRefusal = async (campaignId: string): Promise<string | null> =>
  ((await campaignSettings(campaignId)).automation.dice === 'table' ? null : FACE_REFUSAL);

/** What a request with `ask` is answered: what the server would roll, the least its d20 counts as, and the roll's name where the client does not know it. Nothing is rolled or spent. */
export interface Asked { expression: string; floor?: number; purpose?: string }

/** What is rolled for a typed total: no dice, so no reroll rule finds any. */
export const typedExpression = ({ total }: TypedRoll): string => String(total);

/** After a roll's purpose, for the log. */
export const typedWords = ({ natural }: TypedRoll): string => ` (typed${natural ? `, natural ${natural}` : ''})`;

/** After an attack's purpose, for the log: its d20 was typed, and whether the app rolled one the player had not thrown. */
export const typedD20Words = (faces: readonly number[], expression: string): string =>
  (faces.length < Number(/^\s*(\d+)d20/i.exec(expression)?.[1] ?? 1) ? ' (typed, the app rolled the other d20)' : ' (typed)');

/** Damage as it is rolled: its parts, the first one's die `extra` times more on a critical hit. */
interface DamageRolled { expression: string; parts?: DamageRollPart[] }

/** What the dice of each part are and can show, every die twice on a critical hit; null where the expression is no plain sum. */
export function damageThrows(damage: DamageRolled, critical: boolean, extra = 0): CombatDamageThrow[] | null {
  const parts = soundDamageParts(damage.parts, damage.expression) ?? [{ expression: damage.expression, type: null }];
  const throws: CombatDamageThrow[] = [];
  for (const [i, { expression, type }] of parts.entries()) {
    const terms = signedTerms(critical ? critExpression(expression, i === 0 ? extra : 0) : expression);
    if (!terms) return null;
    const thrown: CombatDamageThrow = { dice: '', low: 0, high: 0, flat: 0, type };
    for (const { sign, term } of terms) {
      const [, count, sides, keep, n] = /^(\d*)d(\d+)(?:(kh|kl|dl)(\d+))?$/.exec(term) ?? [];
      if (!sides) { thrown.flat += sign * Number(term); continue; }
      const all = Number(count || 1);
      const counted = !keep ? all : keep === 'dl' ? Math.max(0, all - Number(n)) : Math.min(all, Number(n));
      thrown.dice += `${sign < 0 ? '-' : thrown.dice && '+'}${term}`;
      thrown.low += sign < 0 ? -counted * Number(sides) : counted;
      thrown.high += sign < 0 ? -counted : counted * Number(sides);
    }
    throws.push(thrown);
  }
  return throws;
}

/** The damage with what its dice showed in their place, so that nothing of it is rolled, doubled or rolled again; or why a total is not taken. */
export function typedDamage(throws: readonly CombatDamageThrow[] | null, totals: readonly number[]): { expression: string; parts: DamageRollPart[]; typed: true } | string {
  if (!throws || throws.filter((t) => t.dice).length !== totals.length) return 'Type one total for each part of the damage that has dice';
  const left = [...totals];
  const parts: DamageRollPart[] = [];
  for (const { dice, low, high, flat, type } of throws) {
    const shown = dice ? left.shift()! : 0;
    if (dice && (shown < low || shown > high)) return `${dice} shows ${low} to ${high}`;
    // A sum below 0 cannot stand in an expression of parts.
    parts.push({ type, expression: !dice || shown < 0 ? String(Math.max(0, shown + flat)) : `${shown}${flat ? `${flat < 0 ? '-' : '+'}${Math.abs(flat)}` : ''}` });
  }
  return { expression: parts.map((p) => p.expression).join('+'), parts, typed: true };
}
