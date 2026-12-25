// Added for Mistwarden on 2026-12-23.
/**
 * A form's own senses, defences and traits on the Sheet tab (bogen-zustaende, "Tiergestalt": the group "Traits"), from
 * the creature's stat block with the passive Perception as it is in the form. Its actions stand with the sheet's.
 */
import type { FC } from 'react';
import { Eye, PawPrint, Shield } from 'lucide-react';
import { formStatBlock } from '@/components/character-sheets/fifth-edition/sheetForm';
import { RowGroup } from '@/components/ui/Row';
import RuleText from '@/components/ui/RuleText';
import SheetRow from '../SheetRow';
import type { TabProps } from '../types';

const DEFENCES = [
  ['damageVulnerabilities', 'Vulnerabilities'], ['damageResistances', 'Resistances'],
  ['damageImmunities', 'Immunities'], ['conditionImmunities', 'Condition immunities'],
] as const;

const FormTraits: FC<TabProps> = ({ core, openRow }) => {
  if (!core.formView) return null;
  const block = formStatBlock(core.formView);
  const senses = block.senses?.split(/[,;]\s*/).filter(Boolean).map((sense) => sense.charAt(0).toUpperCase() + sense.slice(1)) ?? [];
  const defences = DEFENCES.filter(([key]) => block[key]);
  const traits = block.traits ?? [];
  if (!senses.length && !defences.length && !traits.length) return null;
  return (
    <RowGroup title="Traits">
      {senses.length > 0 && <SheetRow symbol={<Eye aria-hidden="true" />} title="Senses" parts={senses} />}
      {defences.map(([key, title]) => <SheetRow key={key} symbol={<Shield aria-hidden="true" />} title={title} parts={[block[key]]} />)}
      {traits.map(({ name, description }) => {
        const key = `trait:${name}`;
        const Symbol = /smell|sight|hearing|sense|vision/i.test(name) ? Eye : PawPrint;
        return <SheetRow key={key} symbol={<Symbol aria-hidden="true" />} title={name} details={{ text: <RuleText text={description} /> }} open={openRow.key === key} onToggle={() => openRow.toggle(key)} />;
      })}
    </RowGroup>
  );
};

export default FormTraits;
