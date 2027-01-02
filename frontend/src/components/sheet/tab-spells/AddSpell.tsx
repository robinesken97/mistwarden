// Added for Mistwarden on 2026-12-23.
/**
 * "Add spell" at the end of the Spells tab's list, and its window: the app's spell picker, or name and level by hand for
 * a character without a campaign. Picks are saved at Done, in one save; Cancel saves nothing. Row and window are apart,
 * so that a list changed elsewhere (which moves the row) does not close the window.
 * With two or more casting classes the picker lists by class (the group a spell is added from is its class), and by
 * hand the class is asked for.
 */

import { SELECT_BOX } from '@/components/campaign/npcEditor/shared';
import { useState } from 'react';
import { BookOpenCheck, Plus, Sparkles, type LucideIcon } from 'lucide-react';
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
import { sheetClassLevels } from '@/utils/rules/fifthEdition';
import { castingClasses, spellLists } from '@/utils/rules/spellAbility';
import { levelName } from '@/utils/sheetMechanics';
import { setInnatePick } from '@/utils/innateSpells';
import { innateSpells, type InnateSpell } from '@/utils/rules/effects';
import { addLibrarySpells, addTypedSpell } from '@/utils/sheetSpells';
import { useUnsaved } from '@/components/common/useUnsaved';

const LEVELS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

/** A row that adds something to the list: a dashed ring with a plus, pressed as a whole. */
function PlusRow({ title, line, icon: Icon = Plus, disabled, onPress }: { title: string; line?: string; icon?: LucideIcon; disabled?: boolean; onPress: () => void }) {
  return (
    <div data-row-item="">
      <Row
        className="relative"
        lead={<span aria-hidden="true" className="grid size-10 place-items-center rounded-full border-[1.5px] border-dashed border-ink/30 text-ink-secondary"><Icon className="size-5" /></span>}
        title={(
          <button type="button" disabled={disabled} onClick={onPress}
            className={cn(CAP, 'block min-h-0! min-w-0! text-left text-ink-secondary outline-hidden after:absolute after:inset-0 after:rounded-lg focus-visible:after:outline-2 focus-visible:after:outline-brand disabled:opacity-50')}>
            {title}
          </button>
        )}
        line={line}
      />
    </div>
  );
}

export function AddSpellRow({ sheet, onPress }: { sheet: FifthEditionCharacterData; onPress: () => void }) {
  const full = listIsFull(sheet.spellcasting?.spells);
  return <PlusRow title="Add spell" disabled={full} line={full ? listFullMessage(SHEET_LIST_MAX) : undefined} onPress={onPress} />;
}

/** Opens the whole list of a class that prepares from it. */
export const WholeListRow = ({ title, onPress }: { title: string; onPress: () => void }) => <PlusRow icon={BookOpenCheck} title={title} line="Choose what you prepare." onPress={onPress} />;

/** A spell a feature gives without a slot and lets the player pick (rules/effects/innate.ts `pick`). */
type SpellPick = InnateSpell & { pick: NonNullable<InnateSpell['pick']> };
const isPick = (s: InnateSpell): s is SpellPick => !!s.pick;
/** The picks still to make. */
export const openPicks = (sheet: FifthEditionCharacterData): SpellPick[] => innateSpells(sheet).filter(isPick).filter((s) => !s.spell);
const pickName = ({ level }: SpellPick['pick']) => (level ? `${levelName(level).replace(' ', '-')} spell` : 'cantrip');

export function SpellPickRow({ of, onPress }: { of: SpellPick; onPress: () => void }) {
  return <PlusRow title={`Choose a ${pickName(of.pick)}`} line={of.source} onPress={onPress} />;
}

/** The window of such a pick, the first one or another in its place: the spells of its level, on its list and of its schools; by name for a character without a campaign. */
export function SpellPickWindow({ sheet, pickKey, campaignId, changeSpells, onClose }: {
  sheet: FifthEditionCharacterData;
  pickKey: string;
  campaignId: string | null;
  changeSpells: NonNullable<SheetLive['changeSpells']>;
  onClose: () => void;
}) {
  const [name, setName] = useState('');
  const unsaved = useUnsaved(!campaignId && name !== '', onClose);
  const found = innateSpells(sheet).filter(isPick);
  const of = found.find((s) => s.key === pickKey);
  if (!of) return null;
  const { level, list, lists = list ? [list] : undefined, schools, names } = of.pick;
  const typed = name.trim() && (!names || names.some((n) => n.toLowerCase() === name.trim().toLowerCase()));
  const title = `Choose a ${pickName(of.pick)}`;
  const take = (spell: string) => {
    changeSpells((stored) => setInnatePick(stored, pickKey, spell));
    onClose();
  };
  if (campaignId) {
    return (
      <SpellPicker
        campaignId={campaignId} title={title} subtitle={of.source} action="Choose" onClose={onClose}
        minLevel={level} maxLevel={level} classLists={lists} schools={schools} names={names}
        onPick={(spell) => {
          if (found.some((s) => s.source === of.source && s.spell?.toLowerCase() === spell.name.toLowerCase())) return { refused: `${spell.name} is chosen already.` };
          take(spell.name);
          return `Chose ${spell.name}.`;
        }}
      />
    );
  }
  return (
    <Modal mid open onClose={unsaved.close} title={title} icon={Sparkles} size="sm" phoneSheet
      footer={(
        <>
          <Button variant="soft" onClick={unsaved.close}>Cancel</Button>
          <Button variant="soft-accent" disabled={!typed} onClick={() => take(name)}>Choose</Button>
        </>
      )}>
      {unsaved.dialog}
      <form onSubmit={(e) => { e.preventDefault(); if (typed) take(name); }}>
        <Field label="Name" hint={names && `One of ${names.join(', ')}.`}>
          {(props) => <Input {...props} value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoComplete="off" data-autofocus />}
        </Field>
      </form>
    </Modal>
  );
}

export function AddSpellWindow({ sheet, campaignId, changeSpells, onClose }: {
  sheet: FifthEditionCharacterData;
  campaignId: string | null;
  changeSpells: NonNullable<SheetLive['changeSpells']>;
  onClose: () => void;
}) {
  const [picks, setPicks] = useState<(SpellSummary & { forClass?: string })[]>([]);
  const [name, setName] = useState('');
  const [level, setLevel] = useState('1');
  const spells = sheet.spellcasting?.spells ?? [];
  const casting = castingClasses(sheet).map((c) => c.name);
  // A Fighter or Rogue who casts by subclass has no list of its own: it learns from the wizard's.
  const thirds = sheetClassLevels(sheet).filter((c) => c.casting?.casterKind === 'third' && /^(fighter|rogue)$/i.test(c.name)).map((c) => c.name);
  const several = casting.length > 1;
  const [cls, setCls] = useState(casting.find((c) => c.toLowerCase() === sheet.spellcasting?.class?.trim().toLowerCase()) ?? casting[0]);

  const unsaved = useUnsaved(!campaignId && name !== '', onClose);

  if (campaignId) {
    return (
      <SpellPicker
        campaignId={campaignId}
        groupBy={several ? (spell) => {
          const on = spellLists(sheet, spell).map((l) => l.toLowerCase());
          return casting.filter((c) => on.includes(c.toLowerCase()) || (thirds.includes(c) && on.includes('wizard')));
        } : undefined}
        onClose={onClose}
        onDone={() => {
          if (picks.length) changeSpells((stored) => addLibrarySpells(stored, picks));
          onClose();
        }}
        // What the sheet has already rests: its own row takes it off.
        rowState={(spell) => (picks.some((p) => p.id === spell.id) ? { chosen: true } : spells.some((s) => s.librarySpellId === spell.id) ? { disabled: true, action: 'On sheet' } : {})}
        toggles={{ onUnpick: (spell) => setPicks(picks.filter((p) => p.id !== spell.id)) }}
        onPick={(spell, group) => {
          if (spells.length + picks.length >= SHEET_LIST_MAX) return { refused: listFullMessage(SHEET_LIST_MAX) };
          const forClass = casting.find((c) => c === group);
          setPicks([...picks, { ...spell, forClass }]);
          return `Added ${spell.name}${several && forClass ? ` for ${forClass}` : ''}.`;
        }}
      />
    );
  }

  const addByHand = () => {
    const typed = name.trim();
    if (!typed) return;
    changeSpells((stored) => addTypedSpell(stored, typed, Number(level), several ? cls : undefined));
    onClose();
  };
  return (
    <Modal mid open onClose={unsaved.close} title="Add spell" icon={Sparkles} size="sm" phoneSheet
      footer={(
        <>
          <Button variant="soft" onClick={unsaved.close}>Cancel</Button>
          <Button variant="soft-accent" disabled={!name.trim()} onClick={addByHand}>Add</Button>
        </>
      )}>
      {unsaved.dialog}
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
        {several && (
          <Field label="Class">
            {(props) => (
              <Select {...props} className={SELECT_BOX} value={cls} onChange={(e) => setCls(e.target.value)}>
                {casting.map((c) => <option key={c} value={c}>{c}</option>)}
              </Select>
            )}
          </Field>
        )}
      </form>
    </Modal>
  );
}
