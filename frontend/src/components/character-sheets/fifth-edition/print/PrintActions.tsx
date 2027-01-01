// Added for Mistwarden on 2026-12-26.
/** The actions in combat on the printed sheet: the shared texts (../combatActions) with their numbers set in type. */
import { createElement, type ReactNode } from 'react';
import { SKILL_ICONS } from '@/components/character-sheets/fifth-edition/components/skillIcons';
import ActionIcon from '@/components/ui/ActionIcon';
import type { FifthEditionCharacterData } from '@/types/game-systems';
import { fifthEditionSkillBonus, formatModifier } from '@/utils/rules/fifthEdition';
import { combatActions, type ActionFacts, type CombatAction } from '../combatActions';
import { MarkLegend, Mark } from './PrintFeatures';
import type { ColumnsBlock } from './PrintPages';
import { Ico, Parts } from './PrintSymbol';

export type { ActionFacts };

export function actionRows(data: FifthEditionCharacterData, facts: ActionFacts): Array<CombatAction & { field?: ReactNode }> {
  const field = ({ skill, feet }: CombatAction) => {
    if (skill) return <span className="pp-one"><Ico>{createElement(SKILL_ICONS[skill]!)}</Ico><strong>{formatModifier(fifthEditionSkillBonus(data, skill))}</strong></span>;
    const [first, ...more] = (feet ?? []).map((value) => <strong key={value + ' ft'}>{value} ft</strong>);
    return more.length ? <Parts parts={[first, ...more]} /> : first;
  };
  return combatActions(data, facts).map((row) => ({ ...row, field: field(row) }));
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
