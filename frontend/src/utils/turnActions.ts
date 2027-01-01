// Added for Mistwarden on 2026-12-14 (p07 act).
/**
 * What the turn card and the contest card work out without React: the ten
 * standard actions as rows (name, the one-line gist, SRD 5.1 Actions in
 * Combat in our own words), whether one is in force now, and a Grapple or
 * Shove check's dice for `contest.roll`.
 */

import type { NpcStatBlock } from '@/types';
import type { ContestKind, ContestSkill, StandardAction, TurnEconomy } from '@/types/economy';
import type { TableRules } from '@/utils/rules/tableRules';
import { abilityModifier, fifthEditionSkillBonus, formatModifier } from '@/utils/rules/fifthEdition';

export type TurnRowKey = StandardAction | 'grapple' | 'shove' | 'disarm' | 'overrun' | 'climb' | 'mark';

/** The rows in the mock's order. `meta` is line 2 while the action is not in force. */
export const TURN_ROWS: ReadonlyArray<{ key: TurnRowKey; name: string; meta: string }> = [
  { key: 'dash', name: 'Dash', meta: 'Extra move' },
  { key: 'disengage', name: 'Disengage', meta: 'No opportunity attacks' },
  { key: 'dodge', name: 'Dodge', meta: 'Attacks on you at disadvantage' },
  { key: 'help', name: 'Help', meta: 'Ally gets advantage' },
  { key: 'hide', name: 'Hide', meta: 'Stealth check' },
  { key: 'ready', name: 'Ready', meta: 'Trigger and reaction' },
  { key: 'search', name: 'Search', meta: 'Perception check' },
  { key: 'useObject', name: 'Use an Object', meta: 'Second object or item' },
  { key: 'grapple', name: 'Grapple', meta: 'Speed 0' },
  { key: 'shove', name: 'Shove', meta: 'Push or prone' },
];

/** The optional actions a campaign may switch on, each with its table rule (utils/rules/tableRules.ts). */
export const OPTIONAL_ROWS: ReadonlyArray<{ key: TurnRowKey; name: string; meta: string; rule: keyof TableRules }> = [
  { key: 'disarm', name: 'Disarm', meta: 'Knock an item loose', rule: 'disarm' },
  { key: 'overrun', name: 'Overrun', meta: 'Through a foe\'s space', rule: 'overrun' },
  { key: 'climb', name: 'Climb onto', meta: 'A bigger creature', rule: 'climbOnto' },
  { key: 'mark', name: 'Mark', meta: 'A foe you attacked', rule: 'markFoe' },
];

export const CONTEST_NAMES: Readonly<Record<ContestKind, string>> = { grapple: 'Grapple', shove: 'Shove', disarm: 'Disarm', overrun: 'Overrun', climb: 'Climb onto' };

/** The skills a side may roll (backend services/turnEconomy.ts contestSkills). */
export function contestSkills(kind: ContestKind, side: 'attacker' | 'target'): readonly ContestSkill[] {
  if (side === 'attacker') return kind === 'disarm' ? ['attack'] : kind === 'climb' ? ['athletics', 'acrobatics'] : ['athletics'];
  return kind === 'climb' ? ['acrobatics'] : kind === 'overrun' ? ['athletics'] : ['athletics', 'acrobatics'];
}

/** An action in force this turn, and until when (line 2 in the accent), or null. Dodge is the table's "Dodging" effect, the rest the economy. */
export function activeUntil(key: TurnRowKey, economy: TurnEconomy | undefined, dodging: boolean): string | null {
  if (key === 'dodge') return dodging ? 'Until your next turn' : null;
  if (!economy) return null;
  if (key === 'dash' && economy.dashed) return 'Until your turn ends';
  if (key === 'disengage' && economy.disengaged) return 'This turn';
  if (key === 'ready' && economy.readied) {
    const { trigger, spell, released } = economy.readied;
    return !spell ? trigger : released ? `Cast ${spell.name} now` : `${spell.name}: ${trigger}`;
  }
  return null;
}

/** A check's dice for `contest.roll`: one d20 and the modifier, which the server takes up to 99 either way. */
export function checkExpression(bonus: number): string {
  return `1d20${formatModifier(Math.max(-99, Math.min(99, Math.trunc(bonus))))}`;
}

const SKILL_ABILITY: Record<Exclude<ContestSkill, 'attack'>, 'str' | 'dex'> = { athletics: 'str', acrobatics: 'dex' };

/** A side's Athletics or Acrobatics: the sheet's total for a character, else the stat block's skill or its ability modifier; null with neither. */
export function contestBonus(skill: Exclude<ContestSkill, 'attack'>, sheet: unknown, statBlock: NpcStatBlock | null | undefined): number | null {
  if (sheet) return fifthEditionSkillBonus(sheet, skill);
  if (!statBlock) return null;
  const listed = statBlock.skills?.[skill];
  if (typeof listed === 'number') return listed;
  return abilityModifier(statBlock.abilities?.[SKILL_ABILITY[skill]] ?? 10);
}
