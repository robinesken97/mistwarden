// Added for Mistwarden on 2026-12-26.
/**
 * What everyone can do in a fight (SRD 5.1 Actions in Combat, in our own words), as rows like the class features: the
 * actions, then the marked bonus action and reactions, then movement. A row carries the sheet's own number where it rolls one.
 */
import { createElement, type ReactNode } from 'react';
import { ArrowUpFromLine, Sword, Swords, WandSparkles, type LucideIcon } from 'lucide-react';
import { SKILL_ICONS } from '@/components/character-sheets/fifth-edition/components/skillIcons';
import ActionIcon from '@/components/ui/ActionIcon';
import type { ActionIconName } from '@/components/campaign/map/actionIconData';
import type { FifthEditionCharacterData } from '@/types/game-systems';
import { collectSheetFeatures } from '@/utils/featureEntries';
import { fifthEditionSkillBonus, formatModifier, sheetAbilityModifier, sheetAbilityScore, sheetProficiencyBonus } from '@/utils/rules/fifthEdition';
import { highJump, longJump } from '@/utils/rules/worldRules';
import { MarkLegend, Mark } from './PrintFeatures';
import type { ColumnsBlock } from './PrintPages';
import { Ico, Parts } from './PrintSymbol';

interface ActionRow {
  name: string;
  symbol: ActionIconName | LucideIcon;
  line: string;
  mark?: 'bonus' | 'reaction';
  field?: ReactNode;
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

export function actionRows(data: FifthEditionCharacterData, { extraAttack, casts, speed, twoWeapon, grappleSave, blank }: ActionFacts): ActionRow[] {
  const skill = (key: string) => <span className="pp-one"><Ico>{createElement(SKILL_ICONS[key]!)}</Ico><strong>{formatModifier(fifthEditionSkillBonus(data, key))}</strong></span>;
  const feet = (value: number) => <strong>{value} ft</strong>;
  const strength = data.stats?.strength ? sheetAbilityScore(data, 'strength', data.stats.strength.score) : undefined;
  const jumper = strength === undefined ? undefined : { strengthScore: strength, runUpFt: 10, movementLeftFt: Infinity };
  const added = jumpFeet(data);
  const contest = 'In place of one attack, Athletics against its Athletics or Acrobatics, at most one size larger than you.';
  const save = `In place of one attack, it makes a STR or DEX save (DC ${blank ? '8 + Proficiency + STR' : 8 + sheetProficiencyBonus(data) + sheetAbilityModifier(data, 'strength')}), at most one size larger than you.`;
  const versus = grappleSave ? { line: save, field: undefined, won: 'On a failure' } : { line: contest, field: skill('athletics'), won: 'If you win' };
  const rows = [
    { name: 'Attack', symbol: Sword, line: extraAttack ? 'Make a melee or ranged attack, and those your features add.' : 'Make one melee or ranged attack.' },
    ...(casts ? [{ name: 'Cast a Spell', symbol: WandSparkles, line: 'Cast a spell with a casting time of 1 action.' }] : []),
    { name: 'Dash', symbol: 'dash', line: 'Move up to your speed once more this turn.', field: speed ? <strong>+{speed} ft</strong> : undefined },
    { name: 'Disengage', symbol: 'disengage', line: 'Your movement provokes no opportunity attacks this turn.' },
    { name: 'Dodge', symbol: 'dodge', line: 'Until your next turn, attacks by foes you see have disadvantage, and you have advantage on DEX saves. Not while your speed is 0.' },
    { name: 'Help', symbol: 'help', line: 'Give an ally advantage on a check, or on an attack against a foe within 5 ft of you.' },
    { name: 'Hide', symbol: 'hide', line: 'Roll Stealth where no foe sees you clearly.', field: skill('stealth') },
    { name: 'Ready', symbol: 'ready', line: 'Name a trigger and an action or a move. When it happens, do it with your reaction. A readied spell uses its slot and needs concentration.' },
    { name: 'Search', symbol: 'search', line: 'Look for something with Perception or Investigation.', field: skill('perception') },
    { name: 'Use an Object', symbol: 'useObject', line: 'Use a second object this turn, or one that takes an action.' },
    { name: 'Grapple', symbol: 'grapple', line: `${versus.line} ${versus.won}, its speed is 0. Needs a free hand.`, field: versus.field },
    { name: 'Shove', symbol: 'shove', line: `${versus.line} ${versus.won}, it falls prone or moves 5 ft away.`, field: versus.field },
    { name: 'Two-Weapon Fighting', symbol: Swords, mark: 'bonus', line: `When you take the Attack action with a light melee weapon, attack with another in your other hand, ${twoWeapon ? 'with your modifier to the damage.' : 'without a positive modifier to the damage.'}` },
    { name: 'Opportunity Attack', symbol: Sword, mark: 'reaction', line: 'Make one melee attack when a foe you see leaves your reach.' },
    { name: 'Stand Up', symbol: 'standUp', line: 'Costs half your speed. Dropping prone is free.', field: speed ? feet(Math.floor(speed / 2)) : undefined },
    { name: 'Climb, Swim or Crawl', symbol: 'climb', line: 'Each foot costs 1 extra foot, unless you have a speed for it.' },
    ...(blank ? [{ name: 'Jump', symbol: ArrowUpFromLine, line: 'Long: as many feet as your STR score. High: 3 feet plus your STR modifier. Both after a 10 ft run.' }] : jumper ? [{ name: 'Jump', symbol: ArrowUpFromLine, line: `Long or high, after a 10 ft run. Without it ${longJump({ ...jumper, runUpFt: 0 }).maxFt} ft and ${highJump({ ...jumper, runUpFt: 0 }).maxFt} ft.`, field: <Parts parts={[feet(longJump(jumper).maxFt + added.long), feet(highJump(jumper).maxFt + added.high)]} /> }] : []),
  ] as ActionRow[];
  return blank ? rows.map((row) => ({ ...row, field: undefined })) : rows;
}

export function actionLists(...of: Parameters<typeof actionRows>): ColumnsBlock {
  const title = 'Actions in combat';
  return {
    lists: [{
      head: <h2 className="pp-h print-heading">{title}</h2>,
      again: <h2 className="pp-h print-heading"><span>{title} <span className="pp-muted pp-small">continued</span></span></h2>,
      items: actionRows(...of).map(({ name, symbol, line, mark, field }) => (
        <li key={name}>
          <span className="pp-feat-name"><Ico>{typeof symbol === 'string' ? <ActionIcon name={symbol} size={16} /> : createElement(symbol)}</Ico><span>{name}{mark && <Mark slot={mark} />}</span></span>
          <span className="pp-field">{field}</span>
          <span className="pp-feat-line">{line}</span>
        </li>
      )),
    }],
    tail: <MarkLegend marks={['bonus', 'reaction']} />,
  };
}
