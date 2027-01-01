// Added for Mistwarden on 2027-01-01.
// ============================================
// Mock: editing an existing character in the creator's window, from the creator's own components, for pictures and
// ui-check before it is built. A dev-only route (/dev/edit-character, App.tsx), nothing is saved; the server is played
// from memory by ./Builder, whose options these are. Names are invented.
//   ?v=1a  the window on open, "All fields" in the head      ?v=1b  "All fields" last in the rail, opened (1c: not yet)
//   ?v=1d  1a with every field open: the head button leads back
//   ?v=2a  the class step lists the sheet's classes          ?v=2b  the creator's class list and level
//   ?v=3a  the scores as stored                              ?v=3b  the creator's base plus species bonus
//   ?v=4a  what a changed background adds and removes        ?v=4b  only adds, removes nothing
// The page marks <html data-ready> once nothing loads any more.
// ============================================

import { useEffect, useState } from 'react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, ArrowUp, Backpack, Languages, PenLine, RotateCcw, Sparkles, User, type LucideIcon } from 'lucide-react';
import './Builder';
import api from '@/services/api';
import Button from '@/components/ui/Button';
import { ListGroup, type ListRow } from '@/components/common/ChangeList';
import Modal from '@/components/ui/Modal';
import { Select } from '@/components/ui/Input';
import { RowGroup } from '@/components/ui/Row';
import { inkRef } from '@/components/ui/inkInset';
import { OnOff } from '@/components/ui/SettingsBlocks';
import { endOnInk } from '@/components/sheet-head/bearing';
import SheetRow from '@/components/sheet/SheetRow';
import { SymbolDisc, SymbolGlyph } from '@/components/campaign/TokenSymbol';
import { SKILL_ICONS } from '@/components/character-sheets/fifth-edition/components/skillIcons';
import { EditorField } from '@/components/campaign/EditorWindow';
import { SELECT_BOX } from '@/components/campaign/npcEditor/shared';
import StepFrame, { StepColumns } from '@/components/character/StepFrame';
import { BackgroundStep, ClassStep, SpeciesStep } from '@/components/character/builder/originSteps';
import { AbilitiesStep } from '@/components/character/builder/abilitySkillSteps';
import FifthEditionCharacterEditor from '@/components/character-sheets/fifth-edition/FifthEditionCharacterEditor';
import { AuthContext } from '@/contexts/AuthContext';
import { emptyBuilderState, mergeSpecies, speciesNumbers, withClassFields, type BuilderState } from '@/utils/characterBuilder';
import { classSymbol, optionSymbol } from '@/utils/libraryRowContent';
import { CHOICE_RING, originSymbol } from '@/utils/optionIcons';
import type { Character } from '@/types';
import { sheet } from './sheet/aldric';

const V = new URLSearchParams(window.location.search).get('v') ?? '1a';

/** The invented character as its sheet holds it: two classes, scores with every increase in them. */
const SCORES = { strength: 8, dexterity: 16, constitution: 13, intelligence: 18, wisdom: 12, charisma: 10 };
const CHARACTER = {
  ...sheet('Elowen Vance', 'Wizard', 5, Object.values(SCORES), [1, 3], {
    race: 'High Elf', background: 'Harbour Clerk', alignment: 'Neutral Good', hp: { current: 19, maximum: 31, temporary: 0 },
    // As a level-up into a second class writes it.
    class: 'Wizard 4 / Rogue 1',
    classes: [{ name: 'Wizard', level: 4, subclass: 'School of Evocation' }, { name: 'Rogue', level: 1 }],
  }),
  name: 'Elowen Vance', campaignId: null,
} as Character;

const STORED: BuilderState = {
  ...emptyBuilderState(),
  name: 'Elowen Vance',
  species: { name: 'Elf', id: 's-elf', subspecies: 'High Elf' },
  cls: { name: 'Wizard', id: 'cl-wizard', level: 4, subclass: 'School of Evocation', hitDie: 6 },
  // 4: the background just changed, not yet saved.
  background: V.startsWith('4') ? { name: 'Acolyte', id: 'b-acolyte' } : { name: 'Harbour Clerk', id: 'b-harbour-clerk' },
  method: 'manual',
};

const railGlyph = (src: string) => <SymbolGlyph src={src} className="size-[1.0625rem]" />;
// The origin's steps carry the symbols the sheet, its editor and the Library show; the creator's rail has drawings of its own.
const ORIGIN_STEPS = [
  ['species', 'Species', originSymbol('species', { name: 'High Elf' }).src],
  ['class', 'Class', classSymbol({ name: 'Wizard' }).src],
  ['background', 'Background', optionSymbol('background').src],
].map(([id, label, src]) => ({ id, label, title: label, icon: railGlyph(src) }));
const STEPS = [...ORIGIN_STEPS, ...[
  ['abilities', 'Abilities', 'M4 20V10M10 20V4M16 20v-7M22 20H2'],
  ['skills', 'Skills', 'M12 2l2.5 6.5L21 9l-5 4.5L17.5 21 12 17l-5.5 4L8 13.5 3 9l6.5-.5z'],
  ['spells', 'Spells', 'M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6'],
  ['details', 'Details', 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4 4-6 8-6s8 2 8 6'],
].map(([id, label, d]) => ({
  id, label, title: label,
  icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>,
}))];
const ALL_FIELDS = { id: 'all', label: 'All fields', title: 'All fields', icon: <PenLine />, apart: true };

const noop = () => {};
const CAP = '[text-box:trim-both_cap_alphabetic]';
const classMark = (name: string) => <SymbolGlyph src={classSymbol({ name }).src} />;
/** 2b: the creator's list with the sheet's class symbols, so that only the question differs between A and B. */
const StoredRing = ({ name, className = 'size-10' }: { name: string; className?: string }) => <SymbolDisc src={classSymbol({ name }).src} ring={CHOICE_RING} className={className} />;
/** A feature's rows show their class's symbol, as the sheet's do. */
const features = (cls: string, names: string[]) => names.map((name) => <SheetRow key={name} symbol={classMark(cls)} title={name} />);

/** Symbol and words centred as one by their ink: the air an arrow carries in its box would push the pair to the right. */
function SymbolButton({ icon: Icon, children }: { icon: LucideIcon; children: string }) {
  return (
    <Button type="button" variant="soft">
      <Icon ref={inkRef} className="ink-gap ml-[calc(var(--ink-lead,0)*-1rem)] size-4 shrink-0" aria-hidden="true" /><span ref={endOnInk} className={CAP}>{children}</span>
    </Button>
  );
}

/** 2a: the sheet's classes; a level is gained or taken back by the level-up, never set by a stepper. */
function StoredClasses() {
  return (
    <StepColumns aside={(
      <>
        <RowGroup title="Wizard" count="Level 4">
          <EditorField label="Arcane Tradition">
            <Select aria-label="Arcane Tradition" value="School of Evocation" onChange={noop} className={SELECT_BOX}>
              <option>School of Evocation</option>
            </Select>
          </EditorField>
        </RowGroup>
        <RowGroup title="Wizard features">{features('Wizard', ['Spellcasting', 'Arcane Recovery', 'Evocation Savant', 'Sculpt Spells', 'Ability Score Improvement'])}</RowGroup>
        <RowGroup title="Rogue features">{features('Rogue', ['Expertise', 'Sneak Attack', 'Thieves’ Cant'])}</RowGroup>
      </>
    )}>
      <RowGroup title="Classes" count="Level 5">
        <SheetRow symbol={classMark('Wizard')} title="Wizard 4" parts={['d6', 'School of Evocation']} />
        <SheetRow symbol={classMark('Rogue')} title="Rogue 1" parts={['d8']} />
      </RowGroup>
      <div className="grid grid-cols-2 gap-2 border-t border-hairline pt-3">
        <SymbolButton icon={ArrowUp}>Level up</SymbolButton>
        <SymbolButton icon={RotateCcw}>Undo Rogue 1</SymbolButton>
      </div>
    </StepColumns>
  );
}

/** 4: before saving a changed choice, what comes and what goes; a row of what goes can be kept. */
function Changes({ removes }: { removes: boolean }) {
  const [kept, setKept] = useState<readonly string[]>([]);
  const old = [
    { id: 'ledger', symbol: <Sparkles />, title: 'Ledger Access', parts: ['Feature'] },
    { id: 'history', symbol: <SKILL_ICONS.history />, title: 'History', parts: ['Skill proficiency'] },
  ];
  const keep = (row: ListRow): ListRow => ({
    ...row,
    trailing: (
      <span className="flex items-center gap-2 text-sm text-ink-muted">
        <span aria-hidden="true" className={CAP}>Keep</span>
        <OnOff hit44 label={`Keep ${row.title}`} checked={kept.includes(row.id)} onChange={(on) => setKept(on ? [...kept, row.id] : kept.filter((id) => id !== row.id))} />
      </span>
    ),
  });
  return (
    <Modal open onClose={noop} title="New background" icon={<SymbolGlyph src={optionSymbol('background').src} />} size="sm" layer="overlay" phoneSheet
      subtitle={[<span key="change" className="inline-flex items-center gap-1.5">Harbour Clerk<ArrowRight className="size-3.5" aria-label="to" />Acolyte</span>]}
      footer={(
        <>
          <Button type="button" variant="soft">Cancel</Button>
          <Button type="button" variant="primary">Save changes</Button>
        </>
      )}>
      {/* The last row brings no air of its own: the footer brings the 16. */}
      <div className="[&>:last-child_li:last-child_.row]:pb-0!">
        <ListGroup name="Added" rows={[
          { id: 'shelter', symbol: <Sparkles />, title: 'Shelter of the Faithful', parts: ['Feature'] },
          { id: 'religion', symbol: <SKILL_ICONS.religion />, title: 'Religion', parts: ['Skill proficiency'] },
          { id: 'languages', symbol: <Languages />, title: 'Two languages', parts: ['Chosen on the Skills step'] },
        ]} />
        {removes && <ListGroup name="Removed" rows={old.map(keep)} />}
        <ListGroup name="Stays" rows={[
          ...(removes ? [] : old.map((row) => ({ ...row, parts: [...row.parts, 'Remove it on the sheet'] }))),
          { id: 'insight', symbol: <SKILL_ICONS.insight />, title: 'Insight', parts: ['Both backgrounds give it'] },
          // The builder gives a background's equipment and gold once (characterBuilder.ts build); a changed background name moves neither.
          { id: 'gear', symbol: <Backpack />, title: 'Equipment and gold', parts: ['Given only at creation'] },
          { id: 'hand', symbol: <PenLine />, title: 'Added by hand or at the table', parts: ['Notes, features'] },
        ]} />
      </div>
    </Modal>
  );
}

function Mock() {
  const [state, setState] = useState(STORED);
  const set = (patch: Partial<BuilderState>) => setState((s) => ({ ...s, ...patch }));
  const options = useQuery({ queryKey: ['options'], queryFn: () => api.listCampaignCharacterOptions(null) }).data;
  const classes = useQuery({ queryKey: ['classes'], queryFn: () => api.listCampaignClasses(null) }).data;
  const detail = useQuery({ queryKey: ['class'], queryFn: () => api.getCampaignClass(null, 'cl-wizard') }).data;

  const rail = V === '1a' || V === '1d' ? STEPS : [...STEPS, ALL_FIELDS];
  const at = V === '1b' ? 'all' : V.startsWith('2') ? 'class' : V.startsWith('3') ? 'abilities' : V.startsWith('4') ? 'background' : 'species';
  const species = mergeSpecies(options?.species ?? []);
  const numbers = speciesNumbers(species.find((s) => s.id === state.species?.id), state.species?.subspecies);
  const abilities = V === '3a'
    ? { state: { ...state, base: SCORES }, numbers: { ...numbers, abilityBonuses: [] }, stored: true }
    // The creator as it is: the species' bonus taken off the stored score, the rest called "Base".
    : { state: { ...state, base: { ...SCORES, dexterity: SCORES.dexterity - 2, intelligence: SCORES.intelligence - 1 } }, numbers, stored: false };

  return (
    <>
      <StepFrame title="Edit character" icon={User} steps={rail} index={rail.findIndex((s) => s.id === at)} marks={[]}
        facts={['Elowen Vance', 'High Elf', 'Wizard 4', 'Rogue 1', state.background!.name]}
        onStep={noop} onNext={noop} finish="Save" finishing="Saving" onSave={noop}
        extra={V === '1a' ? { label: 'All fields', onClick: noop } : V === '1d' ? { label: 'Steps', icon: ArrowLeft, onClick: noop } : undefined} onClose={noop}>
        {options && classes && (
          <>
            {at === 'species' && V !== '1d' && <SpeciesStep state={state} set={set} species={species} />}
            {at === 'class' && (V === '2a' ? <StoredClasses />
              : <ClassStep state={state} set={set} classes={classes.classes} subclasses={classes.subclasses} Ring={StoredRing} detail={detail && withClassFields(detail)} />)}
            {at === 'background' && <BackgroundStep state={state} set={set} backgrounds={options.backgrounds} numbers={numbers} />}
            {at === 'abilities' && (
              <AbilitiesStep {...abilities} set={set} speciesName="High Elf" speciesBase={1} subspecies="High Elf" className="" prog={detail?.progression} feats={[]} rolls={[]} onRoll={noop} />
            )}
            {(at === 'all' || V === '1d') && (
              // The editor brings its own 16 px at the sides: on a phone it takes the window's whole width.
              <div className="mx-auto flex min-h-0 w-full max-w-[24rem] flex-1 max-sm:-mx-4 max-sm:w-auto max-sm:max-w-none flex-col [&_.sticky.bottom-0]:hidden">
                <FifthEditionCharacterEditor character={CHARACTER} onSave={async () => {}} onCancel={noop} />
              </div>
            )}
          </>
        )}
      </StepFrame>
      {V.startsWith('4') && <Changes removes={V === '4a'} />}
    </>
  );
}

const CLIENT = new QueryClient({ defaultOptions: { queries: { retry: false } } });

export default function EditCharacterDev() {
  useEffect(() => {
    const timer = setInterval(() => {
      if (CLIENT.isFetching() || !document.querySelector('[role="dialog"]')) return;
      document.documentElement.dataset.ready = 'true';
      clearInterval(timer);
    }, 300);
    return () => clearInterval(timer);
  }, []);
  return (
    <QueryClientProvider client={CLIENT}>
      <AuthContext.Provider value={{ user: { id: 'dev' } } as never}>
        <Mock />
      </AuthContext.Provider>
    </QueryClientProvider>
  );
}
