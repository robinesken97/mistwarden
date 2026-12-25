// Added for Mistwarden on 2026-12-23.
/** The Sheet tab's Senses group (5d S2): passive senses, darkvision, languages and what the character is trained with. */

import type { FC, ReactNode } from 'react';
import { Eye } from 'lucide-react';
import { BlockHeader } from '@/components/ui/Block';
import { RowGroup } from '@/components/ui/Row';
import ElementIcon from '@/components/ui/ElementIcon';
import ItemKindIcon from '@/components/ui/ItemKindIcon';
import { symbolPart } from '@/components/ui/nameSymbol';
import StateIcon from '@/components/ui/StateIcon';
import { ICON_ON_CAPS_18 } from '@/components/ui/AbilityWord';
import Tooltip from '@/components/ui/Tooltip';
import SheetRow from '../SheetRow';
import { cn } from '@/utils/cn';
import type { TabProps } from '../types';
import { senseView } from './rest/model';

const Senses: FC<TabProps> = ({ core, props }) => {
  const senses = senseView(core, props.rollRules);
  const passive: ReactNode[] = [
    ...senses.passive.map((sense) => {
      const words = `${sense.label} ${sense.value}`;
      return symbolPart(sense.label, sense.title ? <Tooltip content={sense.title} tap><span tabIndex={0}>{words}</span></Tooltip> : words, 'skill');
    }),
    ...(senses.darkvision > 0 ? [<><StateIcon name="eye" size={18} className={cn('mr-1 inline-block', ICON_ON_CAPS_18)} />{`Darkvision ${senses.darkvision} ft.`}</>] : []),
  ];
  const rows: Array<{ title: string; symbol: ReactNode; parts: ReactNode[] }> = [
    { title: 'Passive senses', symbol: <Eye aria-hidden="true" strokeWidth={1.6} absoluteStrokeWidth />, parts: passive },
    { title: 'Languages', symbol: <ElementIcon name="languages" size={20} />, parts: senses.languages },
    { title: 'Armor and weapons', symbol: <ItemKindIcon kind="shield" size={20} />, parts: senses.armorAndWeapons },
    { title: 'Tools', symbol: <ItemKindIcon kind="tool" size={20} />, parts: senses.tools },
  ];
  return (
    <RowGroup as="div">
      <BlockHeader tone="sub" size={16}>Senses and proficiencies</BlockHeader>
      {rows.filter((row) => row.parts.length > 0).map((row) => <SheetRow key={row.title} symbol={row.symbol} title={row.title} parts={row.parts} />)}
    </RowGroup>
  );
};

export default Senses;
