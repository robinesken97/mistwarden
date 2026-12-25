// Added for Mistwarden on 2026-12-23.
/**
 * A form's own senses, defences and traits on the Sheet tab (bogen-zustaende, "Tiergestalt": the group "Traits"), from
 * the creature's stat block with the passive Perception as it is in the form. Its actions stand with the sheet's.
 */
import type { FC } from 'react';
import { Eye, PawPrint } from 'lucide-react';
import { DamageWords, parseSenses } from '@/components/character-sheets/fifth-edition/components/FactList';
import ElementIcon from '@/components/ui/ElementIcon';
import StateIcon from '@/components/ui/StateIcon';
import { ICON_ON_CAPS_18 } from '@/components/ui/AbilityWord';
import { symbolPart } from '@/components/ui/nameSymbol';
import { formStatBlock } from '@/components/character-sheets/fifth-edition/sheetForm';
import { RowGroup } from '@/components/ui/Row';
import RuleText from '@/components/ui/RuleText';
import SheetRow from '../SheetRow';
import { cn } from '@/utils/cn';
import type { TabProps } from '../types';

const DEFENCES = [
  ['damageVulnerabilities', 'Vulnerabilities', 'vulnerable'], ['damageResistances', 'Resistances', 'resisted'],
  ['damageImmunities', 'Immunities', 'immune'], ['conditionImmunities', 'Condition immunities', 'immune'],
] as const;

const FormTraits: FC<TabProps> = ({ core, openRow }) => {
  if (!core.formView) return null;
  const block = formStatBlock(core.formView);
  // A passive score has its skill's symbol, a sense with a range the eye.
  const senses = parseSenses(block.senses?.replace(/;/g, ',') ?? '').map(({ label, value, skill }) => {
    const words = `${label} ${value}`.trim();
    return skill ? symbolPart(skill, words, 'skill') : <><StateIcon name="eye" size={18} className={cn('mr-1 inline-block', ICON_ON_CAPS_18)} />{words}</>;
  });
  const defences = DEFENCES.filter(([key]) => block[key]);
  const traits = block.traits ?? [];
  if (!senses.length && !defences.length && !traits.length) return null;
  return (
    <RowGroup title="Traits">
      {senses.length > 0 && <SheetRow symbol={<Eye aria-hidden="true" />} title="Senses" parts={senses} />}
      {defences.map(([key, title, mark]) => <SheetRow key={key} symbol={<ElementIcon name={mark} size={20} />} title={title}
        parts={key === 'conditionImmunities' ? block[key]!.split(/,\s*/).map((name) => symbolPart(name, name)) : [<DamageWords big text={block[key]!} />]} />)}
      {traits.map(({ name, description }) => {
        const key = `trait:${name}`;
        const Symbol = /smell|sight|hearing|sense|vision/i.test(name) ? Eye : PawPrint;
        return <SheetRow key={key} symbol={<Symbol aria-hidden="true" />} title={name} details={{ text: <RuleText text={description} /> }} open={openRow.key === key} onToggle={() => openRow.toggle(key)} />;
      })}
    </RowGroup>
  );
};

export default FormTraits;
