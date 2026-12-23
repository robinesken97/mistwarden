// Added for Mistwarden on 2026-12-23.
/**
 * The sheet tab's Reactions group (sketch bogen-final): the Opportunity Attack with the attacks that can make it (AttacksList's own
 * list), its button rolling the first one's to hit; in a form, the stat block's reactions. No mark at the ring under this head.
 */

import type { FC } from 'react';
import { RowGroup } from '@/components/ui/Row';
import { SymbolGlyph } from '@/components/campaign/TokenSymbol';
import { opportunityAttacks, orList } from '@/components/character-sheets/fifth-edition/components/AttacksList';
import { formStatBlock } from '@/components/character-sheets/fifth-edition/sheetForm';
import { rollTarget } from '@/components/character-sheets/useSheetRolls';
import { sheetAttackModifiers, attackRollDice } from '@/utils/sheetAttacks';
import { OFF_HAND } from '@/utils/rules/effects';
import { attackPurpose } from '@/utils/rollPurposes';
import SheetRow, { SheetRowButton } from '../SheetRow';
import type { TabProps } from '../types';
import { attackGlyph } from './fight/model';
import { useSheetAttacks } from './fight/useSheetAttacks';

const Reactions: FC<TabProps> = ({ core, props, roll, openRow }) => {
  const { list, derived, inventory } = useSheetAttacks({ core, props });
  // Own attacks out of use in a form make no Opportunity Attack.
  const names = core.onOwnPage ? [] : [...opportunityAttacks(list, inventory), ...derived.filter((d) => d.range <= 10 && d.derivedFrom.feature !== OFF_HAND).map((d) => d.name)];
  const form = core.formView ? formStatBlock(core.formView).reactions ?? [] : [];
  if (!names.length && !form.length) return null;
  const attack = [...list, ...derived].find((a) => a.name === names[0]);
  const expression = attack && `1d20${attackRollDice(attack, sheetAttackModifiers(core.data, core.mods.applied), core.data)}${attack.attackBonus >= 0 ? '+' : ''}${attack.attackBonus}`;
  const purpose = attack && attackPurpose(attack.name);
  return (
    <RowGroup title="Reactions" data-sheet-reactions="">
      {attack && (
        <SheetRow symbol={<SymbolGlyph src={attackGlyph('Longsword', undefined, [], [], [])} />} tone="plain" title="Opportunity Attack"
          parts={['A foe leaves your reach', `Use ${orList(names)}`]} dim={!!core.down}
          trailing={props.onRoll && (
            <SheetRowButton aria-label={`Opportunity Attack with ${attack.name}`} {...rollTarget(expression!, purpose!, 'FIFTH_EDITION')}
              onClick={() => void roll.rollAttack(expression!, purpose!)}>Attack</SheetRowButton>
          )} />
      )}
      {form.map((reaction) => {
        const key = `reaction:${reaction.name}`;
        return (
          <SheetRow key={key} symbol={<SymbolGlyph src={attackGlyph(reaction.name, undefined, [], [], [])} />} tone="plain" title={reaction.name}
            details={{ text: reaction.description }} open={openRow.key === key} onToggle={() => openRow.toggle(key)} />
        );
      })}
    </RowGroup>
  );
};

export default Reactions;
