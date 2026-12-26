// Added for Mistwarden on 2026-12-26.
/** Which of a feature's picked options goes into this item (imbue.ts; the server puts it in): the sheet's own picker, one pick closes it. */
import { useState } from 'react';
import { PickerDialog } from '@/components/character-sheets/fifth-edition/components/LibraryPicker';
import { ChoiceGlyph, choiceDisc } from '@/components/campaign/OptionIcon';
import type { ChoiceView } from '@/utils/rules/effects';

export default function ImbueWindow({ choices, item, onPick, onClose }: {
  /** The choices whose picks go into items, each with at least one. */
  choices: readonly ChoiceView[];
  item: string;
  onPick: (feature: string, option: string) => void;
  onClose: () => void;
}) {
  const [search, setSearch] = useState('');
  const rows = choices.flatMap((c) => c.picked.map((p) => {
    const held = c.imbue!.items.find((i) => i.option === p.option);
    return { id: `${c.feature}|${p.option}`, name: p.name, symbol: choiceDisc(c.className, c.feature, p.option), parts: held ? [`In ${held.item}.`] : [] };
  }));
  return (
    <PickerDialog title={choices[0].name} subtitle={item} icon={<ChoiceGlyph className={choices[0].className} feature={choices[0].feature} />} what="options" action="Choose"
      search={search} onSearch={setSearch} noSearch filters={null} query={{ isLoading: false, isError: false, error: null }} total={rows.length}
      rows={rows} onClose={onClose}
      onPick={(id) => {
        const at = id.lastIndexOf('|');
        onPick(id.slice(0, at), id.slice(at + 1));
        onClose();
        return '';
      }} />
  );
}
