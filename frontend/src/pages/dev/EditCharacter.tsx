// Added for Mistwarden on 2027-01-01.
// ============================================
// Mock: editing an existing character in the creator's window, from the creator's own components, for pictures and
// ui-check before it is built. A dev-only route (/dev/edit-character, App.tsx), nothing is saved; the server is played
// from memory by ./Builder, whose options these are. Names are invented.
//   ?v=1a  the window on open, "All fields" in the head      ?v=1b  "All fields" last in the rail, opened (1c: not yet)
//   ?v=1d  1a with every field open: the head button leads back
//   ?v=2a  the sheet's classes, each opens (?open=Rogue)     ?v=2b  the creator's class list and level
//   ?v=2c  the class step of "Level up"
//   ?v=3a  what a score is made of, for the player           ?v=3c  the same for the DM, who corrects a bonus
//   ?v=3b  the creator's base plus species bonus             ?v=3d  the level-up's improvement with its parts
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
import { RowGroup } from '@/components/ui/Row';
import { inkRef } from '@/components/ui/inkInset';
import { OnOff } from '@/components/ui/SettingsBlocks';
import { endOnInk } from '@/components/sheet-head/bearing';
import { SymbolDisc, SymbolGlyph } from '@/components/campaign/TokenSymbol';
import { SKILL_ICONS } from '@/components/character-sheets/fifth-edition/components/skillIcons';
import StepFrame, { StepColumns } from '@/components/character/StepFrame';
import { ChoiceList, ChoiceRow, Marks } from '@/components/character/builder/lists';
import { GrantPicker } from '@/components/character/FeatureChoice';
import type { ScorePart } from '@/components/character/ScoreParts';
import { BackgroundStep, ClassDetails, ClassStep, Detail, SpeciesStep, SubclassField } from '@/components/character/builder/originSteps';
import { AbilitiesStep } from '@/components/character/builder/abilitySkillSteps';
import FifthEditionCharacterEditor from '@/components/character-sheets/fifth-edition/FifthEditionCharacterEditor';
import LevelUpWizard from '@/components/character-sheets/fifth-edition/levelUp/LevelUpWizard';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { AuthContext } from '@/contexts/AuthContext';
import { emptyBuilderState, mergeSpecies, speciesNumbers, withClassFields, type BuilderState } from '@/utils/characterBuilder';
import { classSymbol, optionSymbol } from '@/utils/libraryRowContent';
import { CHOICE_RING, originSymbol } from '@/utils/optionIcons';
import { cn } from '@/utils/cn';
import type { Ability } from '@/utils/levelUp';
import type { ClassListRow, SubclassListRow } from '@/types/classes';
import type { Character } from '@/types';
import { sheet } from './sheet/aldric';

const q = new URLSearchParams(window.location.search);
const V = q.get('v') ?? '1a';

/** The invented character as its sheet holds it: two classes, scores with every increase in them. */
const BASE = { strength: 8, dexterity: 14, constitution: 13, intelligence: 15, wisdom: 12, charisma: 10 };
const SCORES = { ...BASE, dexterity: 16, intelligence: 18 };
const CHARACTER = {
  ...sheet('Elowen Vance', 'Wizard', 5, Object.values(SCORES), [1, 3], {
    race: 'High Elf', background: 'Harbour Clerk', alignment: 'Neutral Good', hp: { current: 19, maximum: 28, temporary: 0 },
    // As a level-up into a second class writes it.
    class: 'Wizard 4 / Rogue 1',
    classes: [{ name: 'Wizard', level: 4, subclass: 'School of Evocation' }, { name: 'Rogue', level: 1 }],
  }),
  name: 'Elowen Vance', campaignId: null,
} as Character;

/** The same wizard a level earlier, before Rogue: 3d, the level that brings the improvement. */
const WIZARD_3 = {
  ...sheet('Elowen Vance', 'Wizard', 3, Object.values({ ...SCORES, intelligence: 16 }), [1, 3], {
    race: 'High Elf', background: 'Harbour Clerk', alignment: 'Neutral Good', hp: { current: 17, maximum: 17, temporary: 0 },
    classes: [{ name: 'Wizard', level: 3, subclass: 'School of Evocation' }],
  }),
  name: 'Elowen Vance', campaignId: 'c1',
} as Character;

// Builder's classes hold what its own pictures need: the Rogue in full, and the tradition's own texts.
const TRADITION = 'You choose an arcane tradition, shaping your practice of magic through one of eight schools.';
const ROGUE_TEXTS = {
  Expertise: 'Choose two of your skill proficiencies. Your proficiency bonus is doubled for any ability check you make that uses either of them.',
  'Sneak Attack': 'Once per turn, you can deal an extra 1d6 damage to one creature you hit with an attack if you have advantage on the attack roll.',
  'Thieves’ Cant': 'A secret mix of dialect, jargon and code that hides messages in seemingly normal conversation.',
  'Cunning Action': 'You can take a bonus action on each of your turns in combat, only to Dash, Disengage or Hide.',
};
const ROGUE: Partial<ClassListRow['progression']> = {
  savingThrows: ['dexterity', 'intelligence'], subclassTitle: 'Roguish Archetype',
  proficiencies: { armor: 'Light armor', weapons: 'simple weapons, hand crossbows, longswords, rapiers, shortswords' },
  levels: Array.from({ length: 20 }, (_, i) => ({ features: i === 0 ? ['Expertise', 'Sneak Attack', 'Thieves’ Cant'] : i === 1 ? ['Cunning Action'] : [] })),
};
const { listCampaignClasses, getCampaignClass } = api;
const full = <T extends ClassListRow>(c: T): T => (c.name === 'Rogue' ? { ...c, progression: { ...c.progression, ...ROGUE } } : c);
Object.assign(api, {
  listCampaignClasses: async () => { const all = await listCampaignClasses(null); return { ...all, classes: all.classes.map(full) }; },
  getCampaignClass: async (_campaign: string | null, id: string) => {
    const c = full(await getCampaignClass(null, id));
    return c.name === 'Rogue' ? { ...c, description: 'A scoundrel who uses stealth and trickery to overcome obstacles and enemies.', featureTexts: ROGUE_TEXTS }
      : { ...c, featureTexts: { ...c.featureTexts, 'Arcane Tradition': TRADITION }, subclasses: c.subclasses.map((x) => ({ ...x, featureTexts: c.featureTexts })) };
  },
  getCampaignSources: async () => ({ edition: '2014', sources: [] }),
  getCharacter: async () => ({ character: V === '3d' ? WIZARD_3 : CHARACTER }),
});

const STORED: BuilderState = {
  ...emptyBuilderState(),
  name: 'Elowen Vance',
  species: { name: 'Elf', id: 's-elf', subspecies: 'High Elf' },
  cls: { name: 'Wizard', id: 'cl-wizard', level: 4, subclass: 'School of Evocation', hitDie: 6 },
  // 4: the background just changed, not yet saved.
  background: V.startsWith('4') ? { name: 'Acolyte', id: 'b-acolyte' } : { name: 'Harbour Clerk', id: 'b-harbour-clerk' },
  method: 'manual',
  // 3a: changed by hand, so the way back shows.
  base: V === '3a' ? { ...BASE, intelligence: 14 } : BASE,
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
/** 2b: the creator's list with the sheet's class symbols, so that only the question differs between A and B. */
const StoredRing = ({ name, className = 'size-10' }: { name: string; className?: string }) => <SymbolDisc src={classSymbol({ name }).src} ring={CHOICE_RING} className={className} />;

/** What each score has on top of its Base. 3c: the DM has changed one bonus and taken one away. */
const PARTS: Partial<Record<Ability, ScorePart[]>> = {
  dexterity: [{ id: 'elf', source: 'Elf', what: 'Ability Score Increase', amount: 2, standard: 2, symbol: <SymbolDisc src={originSymbol('species', { name: 'Elf' }).src} ring={CHOICE_RING} className="size-10" /> }],
  intelligence: [
    { id: 'high-elf', source: 'High Elf', what: 'Ability Score Increase', amount: 1, standard: 1, removed: V === '3c', symbol: <SymbolDisc src={originSymbol('species', { name: 'High Elf' }).src} ring={CHOICE_RING} className="size-10" /> },
    ...(V === '3d' ? [] : [{ id: 'wizard-4', source: 'Wizard 4', what: 'Ability Score Improvement', amount: V === '3c' ? 1 : 2, standard: 2, symbol: <StoredRing name="Wizard" /> }]),
  ],
};

/** Symbol and words centred as one by their ink: the air an arrow carries in its box would push the pair to the right. */
function SymbolButton({ icon: Icon, children }: { icon: LucideIcon; children: string }) {
  return (
    <Button type="button" variant="soft">
      <Icon ref={inkRef} className="ink-gap ml-[calc(var(--ink-lead,0)*-1rem)] size-4 shrink-0" aria-hidden="true" /><span ref={endOnInk} className={CAP}>{children}</span>
    </Button>
  );
}

/** 2a: the sheet's classes, each opens like the creator's. Inside stands what changes for that class alone; a level is gained or taken back by the level-up, never set by a stepper. */
function StoredClasses({ classes, subclasses }: { classes: ClassListRow[]; subclasses: SubclassListRow[] }) {
  const phone = useMediaQuery('(max-width: 639px)');
  const [open, setOpen] = useState<string | null>(q.get('open') ?? 'Wizard');
  const [expertise, setExpertise] = useState(['Stealth', 'Investigation']);
  const row = classes.find((c) => c.name === open);
  const detail = useQuery({ queryKey: ['class', row?.id], queryFn: () => api.getCampaignClass(null, row!.id), enabled: !!row }).data;
  const held = [{ name: 'Wizard', level: 4, hitDie: 6, subclass: 'School of Evocation' }, { name: 'Rogue', level: 1, hitDie: 8, subclass: undefined }];
  const details = (c: (typeof held)[number], inRow: boolean) => (
    <ClassDetails inRow={inRow} Ring={StoredRing} name={c.name} hitDie={c.hitDie} row={row} detail={detail && withClassFields(detail)} level={c.level} subclassName={c.subclass} intro={detail?.description}
      picks={row && (
        <>
          <SubclassField id="edit-subclass" prog={row.progression} level={c.level} options={subclasses.filter((x) => x.className === c.name)} value={c.subclass} onChange={noop} />
          {c.name === 'Rogue' && (
            <GrantPicker title="Expertise" className="[&>.group-head]:[--sub-above:1.25rem]!" onPick={setExpertise}
              offer={{ id: 'expertise', feature: 'Expertise', what: 'skill', expertise: true, count: 2, from: ['Arcana', 'History', 'Insight', 'Investigation', 'Stealth'], chosen: expertise }} />
          )}
          {/* On the opened row's lighter ground a button is ink at 10 %, as in the sheet's opened rows. */}
          <div className={cn('grid gap-2', c.name === 'Rogue' && 'grid-cols-2', inRow && '[&_button]:[--color-fill:color-mix(in_srgb,var(--color-ink)_10%,var(--color-fill-on))] [&_button]:[--color-hover:color-mix(in_srgb,var(--color-ink)_16%,var(--color-fill-on))]')}>
            <SymbolButton icon={ArrowUp}>{`Level up ${c.name}`}</SymbolButton>
            {c.name === 'Rogue' && <SymbolButton icon={RotateCcw}>Undo Rogue 1</SymbolButton>}
          </div>
        </>
      )} />
  );
  const shown = held.find((c) => c.name === open);
  return (
    <StepColumns aside={phone || !shown ? undefined : <Detail label="Opened class" empty="">{details(shown, false)}</Detail>}>
      <RowGroup title="Classes" count="Level 5">
        <ChoiceList>
          {held.map((c) => (
            <ChoiceRow key={c.name} opens selected={c.name === open} lead={<StoredRing name={c.name} />} title={`${c.name} ${c.level}`}
              // Opened in the list, its facts and its subclass field say both.
              line={phone && c.name === open ? undefined : <Marks className="text-ink-muted">{[`d${c.hitDie}`, ...(c.subclass ? [c.subclass] : [])]}</Marks>}
              onClick={() => setOpen(c.name === open ? null : c.name)} open={phone && c.name === open ? details(c, true) : undefined} lit={c.name === open} />
          ))}
        </ChoiceList>
      </RowGroup>
      <div className={cn('mt-3 grid grid-cols-2 gap-2 border-t pt-3', open === held[held.length - 1].name ? 'border-transparent' : 'border-hairline')}>
        <SymbolButton icon={ArrowUp}>Level up</SymbolButton>
        <SymbolButton icon={RotateCcw}>Undo Rogue 1</SymbolButton>
      </div>
    </StepColumns>
  );
}

/** The level-up's window, brought to the asked step with its own buttons. */
const until = async (get: () => Element | null | undefined) => {
  for (let i = 0; i < 60; i++) {
    const got = get();
    if (got) return got as HTMLElement;
    await new Promise((r) => setTimeout(r, 60));
  }
  throw new Error('The level-up never showed what the mock waits for');
};
const button = (starts: string) => Array.from(document.querySelectorAll('[role="dialog"] button:not(:disabled)')).find((b) => (b.getAttribute('aria-label') ?? b.textContent ?? '').trim().startsWith(starts));
async function driveLevelUp() {
  if (V === '2c') {
    (await until(() => button('Rogue'))).click();
    await until(() => (document.body.textContent?.includes('only to Dash') ? document.body : null));
    return;
  }
  const ways = () => document.querySelector('[aria-label="+2 to one score"]') ?? button('+2 to one score');
  for (let i = 0; i < 4 && !ways(); i++) { (await until(() => button('Next'))).click(); await new Promise((r) => setTimeout(r, 200)); }
  const way = await until(ways);
  if (way.tagName === 'BUTTON') way.click();
  (await until(() => button('Level 4: +2 to intelligence'))).click();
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
  const [parts, setParts] = useState(PARTS);
  const detail = useQuery({ queryKey: ['class', 'cl-wizard'], queryFn: () => api.getCampaignClass(null, 'cl-wizard') }).data;

  const rail = V === '1a' || V === '1d' ? STEPS : [...STEPS, ALL_FIELDS];
  const at = V === '1b' ? 'all' : V.startsWith('2') ? 'class' : V.startsWith('3') ? 'abilities' : V.startsWith('4') ? 'background' : 'species';
  const species = mergeSpecies(options?.species ?? []);
  const numbers = speciesNumbers(species.find((s) => s.id === state.species?.id), state.species?.subspecies);
  const abilities = V === '3a' || V === '3c'
    ? { state, numbers, stored: { standardBase: BASE, parts, ...(V === '3c' && { onParts: (a: Ability, next: ScorePart[]) => setParts((p) => ({ ...p, [a]: next })), onAdd: noop }) } }
    // The creator as it is: the species' bonus taken off the stored score, the rest called "Base".
    : { state: { ...state, base: { ...SCORES, dexterity: SCORES.dexterity - 2, intelligence: SCORES.intelligence - 1 } }, numbers };

  return (
    <>
      <StepFrame title="Edit character" icon={User} steps={rail} index={rail.findIndex((s) => s.id === at)} marks={[]}
        facts={['Elowen Vance', 'High Elf', 'Wizard 4', 'Rogue 1', state.background!.name]}
        onStep={noop} onNext={noop} finish="Save" finishing="Saving" onSave={noop}
        extra={V === '1a' ? { label: 'All fields', onClick: noop } : V === '1d' ? { label: 'Steps', icon: ArrowLeft, onClick: noop } : undefined} onClose={noop}>
        {options && classes && (
          <>
            {at === 'species' && V !== '1d' && <SpeciesStep state={state} set={set} species={species} />}
            {at === 'class' && (V === '2a' ? <StoredClasses {...classes} />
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

const LEVEL_UP = V === '2c' || V === '3d';
const CLIENT = new QueryClient({ defaultOptions: { queries: { retry: false } } });

export default function EditCharacterDev() {
  useEffect(() => {
    let driven = !LEVEL_UP;
    if (LEVEL_UP) void driveLevelUp().then(() => { driven = true; });
    const timer = setInterval(() => {
      if (!driven || CLIENT.isFetching() || !document.querySelector('[role="dialog"]')) return;
      document.documentElement.dataset.ready = 'true';
      clearInterval(timer);
    }, 300);
    return () => clearInterval(timer);
  }, []);
  return (
    <QueryClientProvider client={CLIENT}>
      <AuthContext.Provider value={{ user: { id: 'dev' } } as never}>
        {LEVEL_UP ? <LevelUpWizard character={V === '3d' ? WIZARD_3 : { ...CHARACTER, campaignId: 'c1' }} edition="2014" onClose={noop} onApplied={noop} Ring={StoredRing} parts={PARTS} /> : <Mock />}
      </AuthContext.Provider>
    </QueryClientProvider>
  );
}
