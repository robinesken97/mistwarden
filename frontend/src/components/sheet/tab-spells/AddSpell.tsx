// Added for Mistwarden on 2026-12-23.
/**
 * "Add spell" at the end of the Spells tab's list, and its window: the app's spell picker, or name and level by hand for
 * a character without a campaign. Picks are saved at Done, in one save; Cancel saves nothing. Row and window are apart,
 * so that a list changed elsewhere (which moves the row) does not close the window.
 */

import { SELECT_BOX } from '@/components/campaign/npcEditor/shared';
import { useState } from 'react';
import { Plus, Sparkles } from 'lucide-react';
import { SpellPicker } from '@/components/character-sheets/fifth-edition/components/LibraryPicker';
import { listFullMessage, listIsFull } from '@/components/character-sheets/ListLimitNote';
import type { SheetLive } from '@/components/character-sheets/fifth-edition/sheetLive';
import { Button, Field, Input, Modal, Select } from '@/components/ui';
import { Row } from '@/components/ui/Row';
import { CAP } from '@/components/ui/SettingsBlocks';
import { SHEET_LIST_MAX } from '@/constants/sheetLimits';
import type { FifthEditionCharacterData } from '@/types/game-systems';
import type { SpellSummary } from '@/types/spells';
import { cn } from '@/utils/cn';
import { levelName } from '@/utils/sheetMechanics';
import { addLibrarySpells, addTypedSpell } from '@/utils/sheetSpells';

const LEVELS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

export function AddSpellRow({ sheet, onPress }: { sheet: FifthEditionCharacterData; onPress: () => void }) {
  const full = listIsFull(sheet.spellcasting?.spells);
  return (
    <div data-row-item="">
      <Row
        className="relative"
        lead={<span aria-hidden="true" className="grid size-10 place-items-center rounded-full border-[1.5px] border-dashed border-ink/30 text-ink-secondary"><Plus className="size-5" /></span>}
        title={(
          <button type="button" disabled={full} onClick={onPress}
            className={cn(CAP, 'block min-h-0! min-w-0! text-left text-ink-secondary outline-hidden after:absolute after:inset-0 after:rounded-lg focus-visible:after:outline-2 focus-visible:after:outline-brand disabled:opacity-50')}>
            Add spell
          </button>
        )}
        line={full ? listFullMessage(SHEET_LIST_MAX) : undefined}
      />
    </div>
  );
}

export function AddSpellWindow({ sheet, campaignId, changeSpells, onClose }: {
  sheet: FifthEditionCharacterData;
  campaignId: string | null;
  changeSpells: NonNullable<SheetLive['changeSpells']>;
  onClose: () => void;
}) {
  const [picks, setPicks] = useState<SpellSummary[]>([]);
  const [name, setName] = useState('');
  const [level, setLevel] = useState('1');
  const spells = sheet.spellcasting?.spells ?? [];

  if (campaignId) {
    return (
      <SpellPicker
        campaignId={campaignId}
        onClose={onClose}
        onDone={() => {
          if (picks.length) changeSpells((stored) => addLibrarySpells(stored, picks));
          onClose();
        }}
        onPick={(spell) => {
          if ([...spells.map((s) => s.librarySpellId), ...picks.map((p) => p.id)].includes(spell.id)) return { refused: `${spell.name} is on the sheet already.` };
          if (spells.length + picks.length >= SHEET_LIST_MAX) return { refused: listFullMessage(SHEET_LIST_MAX) };
          setPicks([...picks, spell]);
          return `Added ${spell.name}.`;
        }}
      />
    );
  }

  const addByHand = () => {
    const typed = name.trim();
    if (!typed) return;
    changeSpells((stored) => addTypedSpell(stored, typed, Number(level)));
    onClose();
  };
  return (
    <Modal mid open onClose={onClose} title="Add spell" icon={Sparkles} size="sm" phoneSheet
      footer={(
        <>
          <Button variant="soft" onClick={onClose}>Cancel</Button>
          <Button variant="soft-accent" disabled={!name.trim()} onClick={addByHand}>Add</Button>
        </>
      )}>
      <form className="flex flex-col gap-6" onSubmit={(e) => { e.preventDefault(); addByHand(); }}>
        <Field label="Name">
          {(props) => <Input {...props} value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoComplete="off" data-autofocus />}
        </Field>
        <Field label="Level">
          {(props) => (
            <Select {...props} className={SELECT_BOX} value={level} onChange={(e) => setLevel(e.target.value)}>
              {LEVELS.map((l) => <option key={l} value={l}>{l ? levelName(l) : 'Cantrip'}</option>)}
            </Select>
          )}
        </Field>
      </form>
    </Modal>
  );
}
