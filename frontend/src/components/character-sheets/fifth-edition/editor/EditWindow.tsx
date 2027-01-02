// Added for Mistwarden on 2027-01-01.
/**
 * "Edit character" as the creator's window: what the sheet was made of in the creator's own steps, and every field of the sheet
 * under "All fields". The form and its save are the editor's (FifthEditionCharacterEditor.tsx); this only shows them. A level is
 * gained and taken back by the level-up's own windows, and another species, class or background is chosen in a window of its
 * own (character/changeOrigin), which trades what it gives.
 */

import { useContext, useId, useState, type ReactNode } from 'react';
import { QueryClientContext, useQuery } from '@tanstack/react-query';
import { PenLine, User } from 'lucide-react';
import { SymbolDisc } from '@/components/campaign/TokenSymbol';
import { ClassDetails, BackgroundStep, Detail, SpeciesStep } from '@/components/character/builder/originSteps';
import { StoredAbilities } from '@/components/character/builder/abilitySkillSteps';
import { ChoiceList, ChoiceRow, Marks, PROSE } from '@/components/character/builder/lists';
import { AbilitiesSymbol, BackgroundSymbol, ClassSymbol, SpeciesSymbol } from '@/components/character/stepSymbols';
import StepFrame, { StepColumns, type FrameStep } from '@/components/character/StepFrame';
import BackTo from '@/components/ui/BackTo';
import { Block, BlockStack } from '@/components/ui/Block';
import Button from '@/components/ui/Button';
import { DieWord } from '@/components/ui/DieButton';
import { RowGroup } from '@/components/ui/Row';
import { SHEET_SHORT_TEXT_MAX } from '@/constants/sheetLimits';
import { NO_CLIENT } from '@/hooks/useFeatureMappings';
import { useHeldEntries, withHeld, withHeldOptions } from '@/hooks/useHeldEntries';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { EditionContext } from '@/hooks/useOriginWords';
import api from '@/services/api';
import type { ClassListRow } from '@/types/classes';
import { emptyBuilderState, speciesNumbers, withClassFields, type BuilderState } from '@/utils/characterBuilder';
import { cn } from '@/utils/cn';
import { classSymbol } from '@/utils/libraryRowContent';
import { proposeClassSplit, type Ability } from '@/utils/levelUp';
import { pickedRow } from '@/utils/onePerName';
import { CHOICE_RING } from '@/utils/optionIcons';
import type { OriginChange } from '@/utils/originChange';
import { originWords } from '@/utils/originWords';
import { hitDieOf, storedBackground, storedSpecies } from '@/utils/sheetDefaults';
import EditedScore from './EditedScore';
import { storedScores } from './storedScores';
import { TextEntry, type EditorForm } from './shared';

/** What the window's host gives beside the editor's own props. Without `onLevelUp` the class step says where levels are gained. */
export interface EditHost {
  /** The step the window opens on, for an opener that is about one (a class: 'class'); else the first. */
  step?: string;
  /** Opens the level-up, for this class where one is named. */
  onLevelUp?: (className?: string) => void;
  /** Why no level can be gained with the sheet as it stands in the form, which is saved first; undefined where one can. */
  levelUpOff?: (sheet: EditorForm['data']) => string | undefined;
  /** Opens the question that takes the last level back. */
  onUndoLevelUp?: () => void;
  /** Opens the window that trades the species, the background or this class for another one. */
  onChange?: (what: OriginChange['what'], of?: string) => void;
  /** Above every step: the session has ended. */
  notice?: ReactNode;
  /** Something changed here is not saved yet. */
  unsaved?: boolean;
  /** The viewer stands in for the character's player: class and level are not theirs to change. */
  standsIn?: boolean;
}

const PERSON = <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4 4-6 8-6s8 2 8 6" /></svg>;
const StoredRing = ({ name, className = 'size-10' }: { name: string; className?: string }) => <SymbolDisc src={classSymbol({ name }).src} ring={CHOICE_RING} className={className} />;
const ABILITIES: readonly Ability[] = ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'];

/** What a build step shows about the sheet comes from the library: read as the creator reads it, with what the sheet has of DM only entries. */
function useLibraryRows(campaignId: string | null, what: 'options' | 'classes') {
  const client = useContext(QueryClientContext);
  const key = campaignId ?? 'instance';
  const held = useHeldEntries();
  const options = useQuery({ queryKey: ['character-options', key], queryFn: () => api.listCampaignCharacterOptions(campaignId), enabled: !!client && what === 'options' }, client ?? NO_CLIENT);
  const classes = useQuery({ queryKey: ['campaign-classes', key], queryFn: () => api.listCampaignClasses(campaignId), enabled: !!client && what === 'classes' }, client ?? NO_CLIENT);
  const read = what === 'options' ? options : classes;
  const lists = classes.data && { ...classes.data, classes: withHeld(classes.data.classes, held?.classes), subclasses: withHeld(classes.data.subclasses, held?.subclasses) };
  return { options: withHeldOptions(options.data, held), classes: lists, waiting: read.isLoading, failed: read.isError };
}

const Waiting = () => <StepColumns><p className={PROSE}>Loading the library.</p></StepColumns>;
const UNREAD = 'The library could not be read, so only the sheet itself is shown.';

/** "All fields" in a note leads there. */
export const AllFieldsLink = ({ onClick }: { onClick: () => void }) => (
  <button type="button" onClick={onClick} className="touch-hit font-semibold whitespace-nowrap text-accent-ink hover:underline focus-visible:outline-2 focus-visible:outline-brand">All fields</button>
);

/** A note under buttons: its lines are of even length, so no word stands alone on the last. */
const NOTE = cn(PROSE, 'mt-3 text-balance');

/** Opens the window that trades it. For a stand-in it is off and says whose it is: the server refuses the change from them. */
function ChangeButton({ word, subclass, of, onPress }: { word: string; /** The class has one at this level, which is picked there too. */ subclass?: boolean; of?: string; onPress?: () => void }) {
  const why = useId();
  const label = `Change ${word}${subclass ? ' or subclass' : ''}`;
  return (
    <div>
      <Button type="button" variant="soft" className="w-full" aria-label={of && `${label} ${of}`} disabled={!onPress} aria-describedby={onPress ? undefined : why} onClick={onPress}>{label}</Button>
      {!onPress && <p id={why} className={NOTE}>Only the character&apos;s own player or the DM can change the {word}{word === 'class' && ' and the level'}.</p>}
    </div>
  );
}

/** Species and background: what the library says about the one the sheet has, and its name on the sheet. */
function OriginStep({ form, host, kind, onChange, onByHand }: { form: EditorForm; host: EditHost; kind: 'race' | 'background'; onChange?: () => void; onByHand: () => void }) {
  const words = originWords(form.library.edition);
  const { options, waiting, failed } = useLibraryRows(form.campaignId, 'options');
  const was = form.opened[kind] ?? '';
  const now = form.data[kind] ?? '';
  const label = kind === 'race' ? words.One : 'Background';
  const word = kind === 'race' ? words.one : 'background';
  const field = (
    <Block className="not-first:mt-3 max-sm:mb-2">
      {(onChange || host.standsIn) && <ChangeButton word={word} onPress={onChange} />}
      {onChange && host.unsaved && <p className={NOTE}>This saves your changes first.</p>}
      <div className={cn((onChange || host.standsIn) && 'mt-3')}>
      <TextEntry label={`Name of the ${word}`} id={`edit-${kind}`} maxLength={SHEET_SHORT_TEXT_MAX} value={now} error={form.errors[kind]} onChange={(value) => form.update(kind, value)}
        hint={<>The name alone changes here. What it gives is changed {onChange && 'with the button above, or by hand '}in <AllFieldsLink onClick={onByHand} />.</>} />
      </div>
      {!!was && now !== was && <BackTo to={was} label={label} onClick={() => form.update(kind, was)} />}
    </Block>
  );
  if (waiting) return <Waiting />;
  // The one the sheet was opened with: a name typed over gives nothing, so it describes nothing.
  const species = kind === 'race' ? storedSpecies(form.opened, options?.species ?? []) : null;
  const background = kind === 'background' ? storedBackground(form.opened, options?.backgrounds ?? []) : null;
  if (!options || !(species ?? background)) return <StepColumns>{failed && <p className={PROSE}>{UNREAD}</p>}{field}</StepColumns>;
  const state: BuilderState = { ...emptyBuilderState(), species, background };
  const numbers = speciesNumbers(undefined, undefined);
  return species ? <SpeciesStep state={state} set={() => {}} stored={field} species={options.species} /> : <BackgroundStep state={state} set={() => {}} stored={field} backgrounds={options.backgrounds} numbers={numbers} />;
}

/** The sheet's classes, each opens like the creator's. */
function ClassesStep({ form, host, onLevelUp, onChange, onUndo, onByHand }: { form: EditorForm; host: EditHost; onLevelUp?: (className?: string) => void; onChange?: (className: string) => void; onUndo?: () => void; onByHand: () => void }) {
  const phone = useMediaQuery('(max-width: 639px)');
  const client = useContext(QueryClientContext);
  const { classes: library, waiting } = useLibraryRows(form.campaignId, 'classes');
  const split = proposeClassSplit(form.data, library?.classes ?? []);
  const classes = split.complete ? split.classes : form.data.class?.trim() ? [{ name: form.data.class.trim(), level: form.data.level, subclass: undefined }] : [];
  const [picked, setPicked] = useState<string | null>();
  // Beside the list the first one is open; on a phone the list comes first.
  const open = picked === undefined ? (phone ? null : classes[0]?.name) : picked;
  const shown = classes.find((c) => c.name === open);
  const changes = !!onChange || host.standsIn;
  // On a phone an only class is changed right under its row, so it need not be opened first.
  const changeUnder = phone && classes.length === 1 && changes;
  const levelsEach = !!onLevelUp && split.complete && classes.length > 1;
  const rowOf = (name: string): ClassListRow | undefined => pickedRow(library?.classes, { name });
  const change = (c: typeof classes[number]) => <ChangeButton word="class" subclass={!!c.subclass || (rowOf(c.name)?.progression?.subclassLevel ?? 21) <= c.level} of={classes.length > 1 ? c.name : undefined} onPress={onChange && (() => onChange(c.name))} />;
  const row = shown && rowOf(shown.name);
  const detail = useQuery({ queryKey: ['campaign-class', form.campaignId ?? 'instance', row?.id], queryFn: () => api.getCampaignClass(form.campaignId, row!.id), enabled: !!client && !!row }, client ?? NO_CLIENT).data;
  if (waiting) return <Waiting />;

  const why = host.levelUpOff?.(form.data);
  const off = !!why;
  const last = form.data.levelUps?.slice(-1)[0];
  const details = (c: (typeof classes)[number], inRow: boolean) => {
    const held = rowOf(c.name);
    const prog = held?.progression;
    return (
      <ClassDetails inRow={inRow} Ring={StoredRing} name={c.name} hitDie={hitDieOf(form.data, c.name, { classes: library?.classes })} row={held} detail={detail && withClassFields(detail)} level={c.level}
        subclassName={c.subclass} intro={held ? detail?.description : 'Not in the library'} second={c === classes[0] ? undefined : []} skills={[]}
        picks={(
          <>
            {prog?.subclassTitle && !c.subclass && <p className={PROSE}>{prog.subclassTitle}, chosen from level {prog.subclassLevel}.</p>}
            {(levelsEach || (changes && !changeUnder)) && (
              // On the opened row's lighter ground a button is ink at 10 %, as in the sheet's opened rows.
              <div className={cn('grid gap-2', inRow && '[&_button]:[--color-fill:color-mix(in_srgb,var(--color-ink)_10%,var(--color-fill-on))] [&_button]:[--color-hover:color-mix(in_srgb,var(--color-ink)_16%,var(--color-fill-on))]')}>
                {levelsEach && <Button type="button" variant="soft" disabled={off} aria-describedby={off ? 'edit-levels' : undefined} onClick={() => onLevelUp?.(c.name)}>{`Level up ${c.name}`}</Button>}
                {changes && !changeUnder && change(c)}
              </div>
            )}
          </>
        )} />
    );
  };
  const underList = cn('mt-3 border-t pt-3', classes.length > 0 && open === classes[classes.length - 1].name ? 'border-transparent' : 'border-hairline');
  return (
    <StepColumns aside={phone || !shown ? undefined : <Detail label="Opened class" empty="">{details(shown, false)}</Detail>}>
      {/* A phone's rows are closed at first, with their buttons inside. */}
      <RowGroup title="Classes" count={`Level ${form.data.level}`} note={onChange && classes.length > 0 && !shown && !changeUnder ? `Open a class to change it${levelsEach ? ' or level it up' : ''}.` : undefined}>
        {classes.length === 0 ? <p className={PROSE}>This sheet names no class yet.</p> : (
          <ChoiceList>
            {classes.map((c) => {
              const die = hitDieOf(form.data, c.name, { classes: library?.classes });
              const openHere = phone && c.name === open;
              return (
                <ChoiceRow key={c.name} opens selected={c.name === open} lead={<StoredRing name={c.name} />} title={split.complete ? `${c.name} ${c.level}` : c.name}
                  // Opened in the list, its details say the die.
                  line={openHere && !c.subclass ? undefined : <Marks className="text-ink-muted">{[!openHere && die && <DieWord key="die" die={die} />, c.subclass]}</Marks>}
                  onClick={() => setPicked(c.name === open ? null : c.name)} open={openHere ? details(c, true) : undefined} lit={c.name === open} />
              );
            })}
          </ChoiceList>
        )}
      </RowGroup>
      {changeUnder && <div className={underList}>{change(classes[0])}</div>}
      {onLevelUp ? (
        <>
          <div className={cn('grid grid-cols-2 gap-2', changeUnder ? 'mt-2' : underList)}>
            <Button type="button" variant="soft" disabled={off} aria-describedby="edit-levels" onClick={() => onLevelUp()}>Level up</Button>
            <Button type="button" variant="soft" disabled={!onUndo || !last} aria-describedby="edit-levels" onClick={onUndo}>Remove level</Button>
          </div>
          <p id="edit-levels" className={NOTE}>
            {off && `Level up is off: ${why}. `}
            {last ? `Remove level takes back ${last.className} ${last.classLevel}, the last level gained.` : 'There is no level-up on record to take back.'}
          </p>
        </>
      ) : !host.standsIn && <p className={cn(NOTE, 'mt-6')}>To gain a level or take one back, open the sheet and choose Level up in its menu.</p>}
      {!host.standsIn && (
        <p className={NOTE}>
          Class and level can be written by hand in <AllFieldsLink onClick={onByHand} />.
        </p>
      )}
      {(onLevelUp || onChange) && host.unsaved && <p className={NOTE}>These buttons save your changes first.</p>}
    </StepColumns>
  );
}

function AbilitiesStep({ form, bonusesToo }: { form: EditorForm; bonusesToo: boolean }) {
  const { totalOf } = storedScores(form);
  const note = !form.campaignId ? 'You can change Base and every bonus.' : bonusesToo ? 'As the DM you can correct the bonuses too.' : 'You can change Base. Only your DM corrects a bonus.';
  return (
    <StoredAbilities totals={Object.fromEntries(ABILITIES.map((a) => [a, totalOf(a)])) as Record<Ability, number>}
      details={(ability) => <EditedScore key={ability} form={form} ability={ability} bonusesToo={bonusesToo} note={note} />} />
  );
}

interface Props {
  form: EditorForm;
  host: EditHost;
  bonusesToo: boolean;
  step: string;
  onStep: (step: string) => void;
  /** The pictures, the name and what else is no step of its own. */
  details: ReactNode;
  /** The editor's sections, scrolling on their own. */
  allFields: ReactNode;
  /** The sheet's own colour, for the parts that are the sheet's. */
  accent: React.CSSProperties;
  saving: boolean;
  problem?: ReactNode;
  note?: ReactNode;
  onSave: () => void;
  onClose: () => void;
  /** Both save first where something changed. */
  onLevelUp?: (className?: string) => void;
  onUndoLevelUp?: () => void;
  onChange?: EditHost['onChange'];
  /** To where class and level are written by hand. */
  onByHand: () => void;
}

export default function EditWindow({ form, host, bonusesToo, step, onStep, details, allFields, accent, saving, problem, note, onSave, onClose, onLevelUp, onUndoLevelUp, onChange, onByHand }: Props) {
  const { data, library } = form;
  const words = originWords(library.edition);
  const steps: FrameStep[] = [
    { id: 'details', label: 'Name', title: 'Name and looks', icon: PERSON },
    { id: 'species', label: words.One, icon: <SpeciesSymbol name={data.race} /> },
    { id: 'class', label: 'Class', icon: <ClassSymbol className="size-[1.0625rem]" /> },
    { id: 'background', label: 'Background', icon: <BackgroundSymbol /> },
    { id: 'abilities', label: 'Abilities', icon: <AbilitiesSymbol /> },
  ].map((s) => ({ title: s.label, ...s }));
  steps.push({ id: 'all', label: 'All fields', title: 'All fields', icon: <PenLine />, apart: true });
  const index = Math.max(0, steps.findIndex((s) => s.id === step));
  const at = steps[index].id;
  const { classes, complete } = proposeClassSplit(data, [...(library.classes ?? [])]);
  return (
    <EditionContext.Provider value={library.edition}>
      <StepFrame title="Edit character" icon={User} steps={steps} index={index} marks={[]}
        facts={[data.characterName, data.race, ...(complete ? classes.map((c) => `${c.name} ${c.level}`) : [data.class]), data.background].filter((f): f is string => !!f?.trim())}
        onStep={(i) => onStep(steps[i].id)} onNext={() => onStep(steps[index + 1].id)} finish="Save" finishing="Saving" busy={saving} problem={problem} note={note} onSave={onSave} onClose={onClose}>
        {host.notice}
        {at === 'species' && <OriginStep key="race" form={form} host={host} kind="race" onChange={onChange && (() => onChange('species'))} onByHand={onByHand} />}
        {at === 'class' && <ClassesStep form={form} host={host} onLevelUp={onLevelUp} onChange={onChange && ((name) => onChange('class', name))} onUndo={onUndoLevelUp} onByHand={onByHand} />}
        {at === 'background' && <OriginStep key="background" form={form} host={host} kind="background" onChange={onChange && (() => onChange('background'))} onByHand={onByHand} />}
        {at === 'abilities' && <AbilitiesStep form={form} bonusesToo={bonusesToo} />}
        {at === 'details' && (
          <StepColumns><div className="mx-auto w-full sm:max-w-[22rem]" style={accent}><BlockStack>{details}</BlockStack></div></StepColumns>
        )}
        {at === 'all' && (
          // The sections bring their own 16 px at the sides: on a phone they take the window's whole width.
          <div style={accent} className="fields-mid mx-auto flex min-h-0 w-full max-w-[24rem] flex-1 flex-col max-sm:-mx-4 max-sm:w-auto max-sm:max-w-none">{allFields}</div>
        )}
      </StepFrame>
    </EditionContext.Provider>
  );
}
