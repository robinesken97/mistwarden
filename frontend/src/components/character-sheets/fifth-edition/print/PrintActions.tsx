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
import { fifthEditionSkillBonus, formatModifier, sheetAbilityScore } from '@/utils/rules/fifthEdition';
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

export function actionRows(data: FifthEditionCharacterData, { attacks, casts, speed }: { attacks: number; casts: boolean; speed: number | undefined }): ActionRow[] {
  const skill = (key: string) => <span className="pp-one"><Ico>{createElement(SKILL_ICONS[key]!)}</Ico><strong>{formatModifier(fifthEditionSkillBonus(data, key))}</strong></span>;
  const feet = (value: number) => <strong>{value} ft</strong>;
  const strength = data.stats?.strength ? sheetAbilityScore(data, 'strength', data.stats.strength.score) : undefined;
  const jumper = strength === undefined ? undefined : { strengthScore: strength, runUpFt: 10, movementLeftFt: Infinity };
  return [
    { name: 'Attack', symbol: Sword, line: attacks > 1 ? `Make ${attacks} melee or ranged attacks.` : 'Make one melee or ranged attack.' },
    ...(casts ? [{ name: 'Cast a Spell', symbol: WandSparkles, line: 'Cast a spell with a casting time of 1 action.' }] : []),
    { name: 'Dash', symbol: 'dash', line: 'Move up to your speed once more this turn.', field: speed ? <strong>+{speed} ft</strong> : undefined },
    { name: 'Disengage', symbol: 'disengage', line: 'Your movement provokes no opportunity attacks this turn.' },
    { name: 'Dodge', symbol: 'dodge', line: 'Until your next turn, attacks by foes you see have disadvantage, and you have advantage on DEX saves.' },
    { name: 'Help', symbol: 'help', line: 'Give an ally advantage on a check, or on an attack against a foe within 5 ft of you.' },
    { name: 'Hide', symbol: 'hide', line: 'Roll Stealth where no foe sees you clearly.', field: skill('stealth') },
    { name: 'Ready', symbol: 'ready', line: 'Name a trigger and an action. When it happens, act with your reaction.' },
    { name: 'Search', symbol: 'search', line: 'Look for something with Perception or Investigation.', field: skill('perception') },
    { name: 'Use an Object', symbol: 'useObject', line: 'Use a second object this turn, or one that takes an action.' },
    { name: 'Grapple', symbol: 'grapple', line: 'In place of one attack: Athletics against Athletics or Acrobatics, and the target\'s speed is 0.', field: skill('athletics') },
    { name: 'Shove', symbol: 'shove', line: 'In place of one attack: the same contest, and the target falls prone or moves 5 ft away.', field: skill('athletics') },
    { name: 'Two-Weapon Fighting', symbol: Swords, mark: 'bonus', line: 'After an attack with a light melee weapon, attack with another in your other hand, without your modifier to the damage.' },
    { name: 'Opportunity Attack', symbol: Sword, mark: 'reaction', line: 'Make one melee attack when a foe you see leaves your reach.' },
    { name: 'Stand Up', symbol: 'standUp', line: 'Costs half your speed. Dropping prone is free.', field: speed ? feet(Math.floor(speed / 2)) : undefined },
    { name: 'Climb, Swim or Crawl', symbol: 'climb', line: 'Each foot costs 1 extra foot, as in difficult terrain.' },
    ...(jumper ? [{ name: 'Jump', symbol: ArrowUpFromLine, line: 'Long or high, after a 10 ft run. Half as far without it.', field: <Parts parts={[feet(longJump(jumper).maxFt), feet(highJump(jumper).maxFt)]} /> }] : []),
  ] as ActionRow[];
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
