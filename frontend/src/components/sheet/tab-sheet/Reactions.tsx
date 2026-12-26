// Added for Mistwarden on 2026-12-23.
/**
 * The sheet tab's Reactions group (sketch bogen-final): the Opportunity Attack with the attacks that can make it (AttacksList's own
 * list) in the opened row, its button rolling the first one's to hit; in a form, the stat block's reactions.
 */

import type { FC } from 'react';
import { RowGroup } from '@/components/ui/Row';
import RuleText from '@/components/ui/RuleText';
import { SymbolGlyph } from '@/components/campaign/TokenSymbol';
import { opportunityAttacks, orList } from '@/components/character-sheets/fifth-edition/components/AttacksList';
import { formStatBlock } from '@/components/character-sheets/fifth-edition/sheetForm';
import { rollTarget } from '@/components/character-sheets/useSheetRolls';
import { sheetAttackModifiers, attackRollDice } from '@/utils/sheetAttacks';
import { OFF_HAND } from '@/utils/rules/effects';
import { attackPurpose } from '@/utils/rollPurposes';
import SheetRow, { SheetRowButton } from '../SheetRow';
import type { TabProps } from '../types';
import { attackGlyph, attackOrder, weaponRoll } from './fight/model';
import { useSheetAttacks } from './fight/useSheetAttacks';

const Reactions: FC<TabProps> = ({ core, props, roll, openRow }) => {
  const { list, derived, inventory, linked } = useSheetAttacks({ core, props });
  // Own attacks out of use in a form make no Opportunity Attack.
  const names = core.onOwnPage ? [] : attackOrder([...opportunityAttacks(list, inventory), ...derived.filter((d) => d.range <= 10 && !d.spellAttack && d.derivedFrom.feature !== OFF_HAND).map((d) => d.name)], (name) => name, list);
  const form = core.formView ? formStatBlock(core.formView).reactions ?? [] : [];
  if (!names.length && !form.length) return null;
  // The first name's roll, built as its own row builds it.
  const worked = list.some((a) => a.name === names[0]) ? undefined : derived.find((d) => d.name === names[0]);
  const attack = list.find((a) => a.name === names[0]) ?? worked;
  const mods = sheetAttackModifiers(core.data, core.mods.applied);
  const weapon = attack && weaponRoll(attack, worked, mods);
  const expression = attack && `1d20${attackRollDice(weapon!.asOption, mods, core.data)}${attack.attackBonus >= 0 ? '+' : ''}${attack.attackBonus}`;
  const purpose = attack && attackPurpose(attack.name);
  const hints = core.mods.leftOut({ kind: 'attack' });
  return (
    <RowGroup title="Reactions" data-sheet-reactions="">
      {attack && (
        <SheetRow symbol={<SymbolGlyph src={attackGlyph(attack.name, worked?.derivedFrom.inventoryIndex, inventory, linked, attack.properties)} />} mark="reaction" title="Opportunity Attack"
          parts={['A foe leaves your reach']} details={{ text: `Use ${orList(names)}.` }} open={openRow.key === 'reaction:opportunity'} onToggle={() => openRow.toggle('reaction:opportunity')} dim={!!core.down}
          trailing={props.onRoll && !props.realDice && (
            <SheetRowButton aria-label={`Opportunity Attack with ${attack.name}`} className="select-none [-webkit-touch-callout:none]" {...rollTarget(expression!, purpose!, 'FIFTH_EDITION', undefined, weapon!.attrs, hints.length ? { terms: [], notes: [], hints } : undefined)}
              onClick={() => void roll.rollAttack(expression!, purpose!)}>Attack</SheetRowButton>
          )} />
      )}
      {form.map((reaction) => {
        const key = `reaction:${reaction.name}`;
        return (
          <SheetRow key={key} symbol={<SymbolGlyph src={attackGlyph(reaction.name, undefined, [], [], [])} />} title={reaction.name}
            details={{ text: <RuleText text={reaction.description} /> }} open={openRow.key === key} onToggle={() => openRow.toggle(key)} />
        );
      })}
    </RowGroup>
  );
};

export default Reactions;
