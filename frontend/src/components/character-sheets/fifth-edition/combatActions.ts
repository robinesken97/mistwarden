// Added for Mistwarden on 2027-01-01.
/**
 * What everyone can do in a fight (SRD 5.1 Actions in Combat, in our own words): the actions, then the marked bonus action
 * and reactions, then movement. The Sheet tab and the printed sheet read the same rows.
 */
import { ArrowUpFromLine, Sword, Swords, WandSparkles, type LucideIcon } from 'lucide-react';
import type { ActionIconName } from '@/components/campaign/map/actionIconData';
import type { FifthEditionCharacterData } from '@/types/game-systems';
import { collectSheetFeatures } from '@/utils/featureEntries';
import { sheetAbilityModifier, sheetAbilityScore, sheetProficiencyBonus } from '@/utils/rules/fifthEdition';
import { highJump, longJump } from '@/utils/rules/worldRules';

export interface CombatAction {
  name: string;
  symbol: ActionIconName | LucideIcon;
  line: string;
  mark?: 'bonus' | 'reaction';
  /** The skill whose number the row rolls. */
  skill?: 'stealth' | 'perception' | 'athletics';
  /** The feet it is about: Dash's extra, what standing up costs, the long and the high jump. */
  feet?: Array<number | string>;
}

export interface ActionFacts {
  /** More than one attack with the Attack action. */
  extraAttack: boolean;
  casts: boolean;
  speed: number | undefined;
  /** The Two-Weapon Fighting style: the second attack's damage keeps the modifier. */
  twoWeapon: boolean;
  /** The campaign grapples with a saving throw (rules.grapple, 2024). */
  grappleSave: boolean;
  /** The sheet to fill in by hand: no character's figure, in a row or in a line. */
  blank?: boolean;
}

/** Feet a feature adds to a running jump: Remarkable Athlete (Champion) to the long one, Second-Story Work (Thief) to both. */
function jumpFeet(data: FifthEditionCharacterData) {
  const has = (name: string) => collectSheetFeatures(data).some((f) => f.name.trim().toLowerCase() === name);
  const athlete = has('remarkable athlete') ? Math.max(0, sheetAbilityModifier(data, 'strength')) : 0;
  const thief = has('second-story work') ? Math.max(0, sheetAbilityModifier(data, 'dexterity')) : 0;
  return { long: athlete + thief, high: thief };
}

export function combatActions(data: FifthEditionCharacterData, { extraAttack, casts, speed, twoWeapon, grappleSave, blank }: ActionFacts): CombatAction[] {
  const strength = data.stats?.strength ? sheetAbilityScore(data, 'strength', data.stats.strength.score) : undefined;
  const jumper = strength === undefined ? undefined : { strengthScore: strength, runUpFt: 10, movementLeftFt: Infinity };
  const added = jumpFeet(data);
  const contest = 'Replaces one attack. Roll Athletics against its Athletics or Acrobatics.';
  const save = `Replaces one attack. It makes a STR or DEX save (DC ${blank ? '8 + Proficiency + STR' : 8 + sheetProficiencyBonus(data) + sheetAbilityModifier(data, 'strength')}).`;
  const size = 'It works on creatures up to one size larger than you.';
  const versus = grappleSave ? { line: save, skill: undefined, won: 'On a failure' } : { line: contest, skill: 'athletics' as const, won: 'If you win' };
  const rows = [
    { name: 'Attack', symbol: Sword, line: extraAttack ? 'Make a melee or ranged attack, and those your features add.' : 'Make one melee or ranged attack.' },
    ...(casts ? [{ name: 'Cast a Spell', symbol: WandSparkles, line: 'Cast a spell with a casting time of 1 action.' }] : []),
    { name: 'Dash', symbol: 'dash', line: 'Move up to your speed once more this turn.', feet: speed ? [`+${speed}`] : undefined },
    { name: 'Disengage', symbol: 'disengage', line: 'Your movement provokes no opportunity attacks this turn.' },
    { name: 'Dodge', symbol: 'dodge', line: 'Until your next turn, foes you see attack you with disadvantage, and you have advantage on DEX saves. This ends if you are Incapacitated or your speed drops to 0.' },
    { name: 'Help', symbol: 'help', line: 'Give an ally advantage on a check, or on an attack against a foe within 5 ft of you.' },
    { name: 'Hide', symbol: 'hide', line: 'Roll Stealth where no foe sees you clearly.', skill: 'stealth' },
    { name: 'Ready', symbol: 'ready', line: 'Name a trigger and an action or a move. When it happens, do it with your reaction. A readied spell uses its slot and needs concentration.' },
    { name: 'Search', symbol: 'search', line: 'Roll Perception or Investigation to find something.', skill: 'perception' },
    { name: 'Use an Object', symbol: 'useObject', line: 'Use a second object this turn, or one that takes an action.' },
    { name: 'Grapple', symbol: 'grapple', line: `${versus.line} ${versus.won}, its speed is 0. ${size} You need a free hand.`, skill: versus.skill },
    { name: 'Shove', symbol: 'shove', line: `${versus.line} ${versus.won}, it falls Prone or moves 5 ft away. ${size}`, skill: versus.skill },
    { name: 'Two-Weapon Fighting', symbol: Swords, mark: 'bonus', line: `When you take the Attack action with a light melee weapon, attack with another in your other hand, ${twoWeapon ? 'with your modifier to the damage.' : 'without a positive modifier to the damage.'}` },
    { name: 'Opportunity Attack', symbol: Sword, mark: 'reaction', line: 'Make one melee attack when a foe you see leaves your reach.' },
    { name: 'Stand Up', symbol: 'standUp', line: 'Costs half your speed. Dropping prone is free.', feet: speed ? [Math.floor(speed / 2)] : undefined },
    { name: 'Climb, Swim or Crawl', symbol: 'climb', line: 'Each foot costs 1 extra foot, unless you have a speed for it.' },
    ...(blank ? [{ name: 'Jump', symbol: ArrowUpFromLine, line: 'Long: as many feet as your STR score. High: 3 feet plus your STR modifier. Both after a 10 ft run.' }] : jumper ? [{ name: 'Jump', symbol: ArrowUpFromLine, line: `Long or high, after a 10 ft run. Without it ${longJump({ ...jumper, runUpFt: 0 }).maxFt} ft and ${highJump({ ...jumper, runUpFt: 0 }).maxFt} ft.`, feet: [longJump(jumper).maxFt + added.long, highJump(jumper).maxFt + added.high] }] : []),
  ] as CombatAction[];
  return blank ? rows.map(({ skill: _skill, feet: _feet, ...row }) => row) : rows;
}

