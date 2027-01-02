// Added for Mistwarden on 2026-12-06.
/**
 * The builder's first three steps: species, class, background. Each is a ruled list with a search and a row for an
 * entry of the player's own, and what is chosen beside it (a phone opens the chosen row and shows it there).
 */

import { EditionContext, useOriginWords } from '@/hooks/useOriginWords';
import { useContext, useState, type CSSProperties, type ReactNode } from 'react';
import { Award, Coins, Dices, Footprints, Minus, Plus, Ruler, ShieldCheck, Target, WandSparkles } from 'lucide-react';
import AbilityWord, { VALUE_WORD } from '@/components/ui/AbilityWord';
import Button from '@/components/ui/Button';
import CasterWord from '@/components/ui/CasterWord';
import { DieWord } from '@/components/ui/DieButton';
import Price from '@/components/ui/Price';
import { ELEMENT_LUCIDE } from '@/components/ui/ElementIcon';
import { Select } from '@/components/ui/Input';
import { RowGroup, Row } from '@/components/ui/Row';
import FitText from '@/components/ui/FitText';
import { BlockRows } from '@/components/ui/Block';
import { PartsLine } from '@/components/ui/TermParts';
import { EditorField } from '@/components/campaign/EditorWindow';
import { SearchBox } from '@/components/ui/SearchBox';
import { NUMBER_BOX, SELECT_BOX } from '@/components/campaign/npcEditor/shared';
import { Fact, FactList, PART_ICON, RULED_ICON } from '@/components/character-sheets/fifth-edition/components/FactList';
import { SymbolDisc } from '@/components/campaign/TokenSymbol';
import VersionSelect, { SourceLine } from './VersionSelect';
import { sourceName } from './NewCharacterChooser';
import { StepColumns } from '@/components/character/StepFrame';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { useBookTitle } from '@/hooks/useBookTitle';
import { cn } from '@/utils/cn';
import { classIntro } from '@/utils/classIntro';
import { featureLine, shortOf, type FeatureLineOf } from '@/utils/featureLines';
import { featureText, type Ability } from '@/utils/levelUp';
import { hasSpellcastingFeature, proficiencyBonusForLevel } from '@/utils/rules/fifthEdition';
import { xpText } from '@/utils/sheetMechanics';
import { XP_BY_LEVEL, backgroundSkillOptions, backgroundSkillPicks, speciesNumbers, type BuilderState } from '@/utils/characterBuilder';
import { MULTICLASS_PREREQUISITES } from '@/utils/rules/tableRules';
import type { BackgroundData, BackgroundRow, SpeciesNumbers, SpeciesRow } from '@/types/characterOptions';
import type { ClassDetail, ClassListRow, SubclassListRow } from '@/types/classes';
import { optionSymbol } from '@/utils/libraryRowContent';
import { CHOICE_RING, originSymbol, type OriginRow } from '@/utils/optionIcons';
import { plainLine } from '@/utils/plainText';
import { AROUND_OPEN, ChoiceList, ChoiceRow, DetailHead, grantIcon, FromTheBook, LibraryText, Marks, OwnEntry, TwoUp, PROSE } from './lists';
import { choosesVersion, pickedRow, sameName, type OnePerName } from '@/utils/onePerName';
import { withoutPicksOf } from '@/utils/featureChoices';
import RuleText from '@/components/ui/RuleText';
import StateIcon from '@/components/ui/StateIcon';
import Markdown from '@/components/common/Markdown';
import { multiclassSource } from '@/utils/profGrants';
import type { MappingRow } from '@/utils/rules/effects';
import { Entry } from './libraryEntries';
import '@/styles/note-markdown.css';

export const SHORT: Record<Ability, string> = { strength: 'STR', dexterity: 'DEX', constitution: 'CON', intelligence: 'INT', wisdom: 'WIS', charisma: 'CHA' };
/** A rule text of the library with its terms' symbols, or no line at all. */
const terms = (text: string) => text ? <RuleText text={text} /> : undefined;
/** The entry a chosen row belongs to: itself, or the one it is another book's version of. */
const holds = (entry: OnePerName<{ id: string }>, id: string | undefined) => !!id && (entry.id === id || !!entry.versions?.some((v) => v.id === id));
const contains = (name: string, search: string) => name.toLowerCase().includes(search.trim().toLowerCase());
export const firstSentence = (text: string | null | undefined) => plainLine(text).match(/^.*?[.!?](\s|$)/)?.[0].trim() ?? '';
const signed = (n: number) => `${n >= 0 ? '+' : ''}${n}`;
const COUNT_WORDS = ['', 'one', 'two', 'three', 'four'];

/** The SRD classes' marks, drawn for Mistwarden: a drawing, the box round it (its larger side 20 of 24, as a line icon's, so that all read one size) and its ring's colour. */
const CLASS_MARKS: Record<string, { icon: string; view: string; ring: string }> = {
  barbarian: { icon: 'M6 21 18 9M14 3c3 0 7 4 7 7l-4 1-4-4z', view: '2.7 1.2 21.6 21.6', ring: '#e05a4f' },
  bard: { icon: 'M14 4l6 6M9 11a5 5 0 1 0 4 4l5-5-4-4z', view: '1.39 2.31 20.3 20.3', ring: '#e07ab8' },
  cleric: { icon: 'M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM12 1v3M12 20v3M1 12h3M20 12h3', view: '-1.2 -1.2 26.4 26.4', ring: '#e8c45a' },
  druid: { icon: 'M5 19c0-9 6-14 15-14 0 9-5 15-14 15M5 19l7-7', view: '3.5 3.5 18 18', ring: '#5bbf7a' },
  fighter: { icon: 'M20 3v4L9 18l-3-3L17 4zM5 16l3 3M3 21l3-3', view: '0.7 1.2 21.6 21.6', ring: '#9aa3b5' },
  monk: { icon: 'M7 11V6a2 2 0 0 1 4 0v4M11 9V5a2 2 0 0 1 4 0v5M15 10V7a2 2 0 0 1 4 0v6c0 4-3 8-7 8s-6-2-7-5l-1-3a2 2 0 0 1 3-2z', view: '0.69 1.2 21.6 21.6', ring: '#4fc0b0' },
  paladin: { icon: 'M12 2 4 5v6c0 5 3.4 9.4 8 11 4.6-1.6 8-6 8-11V5z', view: '0 0 24 24', ring: '#f0d98a' },
  ranger: { icon: 'M5 3c8 2 14 8 16 16M5 3l14 14M5 3v6M5 3h6', view: '3.4 1.4 19.2 19.2', ring: '#8fb85a' },
  rogue: { icon: 'M14 3l7 7-9 9-3-3zM9 16l-6 6', view: '0.6 1.1 22.8 22.8', ring: '#8d8b96' },
  sorcerer: { icon: 'M12 2c1 4 6 6 6 12a6 6 0 0 1-12 0c0-3 2-5 3-6 0 2 1 3 2 3 0-3-1-6 1-9z', view: '1.2 0.2 21.6 21.6', ring: '#e8774a' },
  warlock: { icon: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z', view: '0 0 24 24', ring: '#a06ee0' },
  wizard: { icon: 'M12 2 6 20h12L12 2zM9 14h6', view: '1.2 0.2 21.6 21.6', ring: '#5b9be0' },
};
const OWN_MARK = { icon: 'M12 5v14M5 12h14', view: '3.6 3.6 16.8 16.8', ring: 'rgb(var(--rgb-brand))' };

/** A class's mark, bare, in the ink of where it stands. */
export function ClassGlyph({ name, className }: { name: string; className?: string }) {
  const m = CLASS_MARKS[name.toLowerCase()] ?? OWN_MARK;
  return <svg className={cn('shrink-0', className)} viewBox={m.view} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={m.icon} vectorEffect="non-scaling-stroke" /></svg>;
}

/** A class's ring in its colour, darkened on a light theme as a disc's (index.css .symbol-disc); one of the player's own has a plus. */
export function ClassRing({ name, className = 'size-10', plain }: { name: string; className?: string; /** Its features' rows: the class's symbol, a grey ring. */ plain?: boolean }) {
  const m = CLASS_MARKS[name.toLowerCase()] ?? OWN_MARK;
  return (
    <span aria-hidden="true" className={cn('grid shrink-0 place-items-center rounded-full border-[1.5px] text-ink-secondary', plain ? 'border-ink/22' : 'symbol-disc border-(--disc-ring)', className)} style={plain ? undefined : ({ '--ring': m.ring } as CSSProperties)}>
      <ClassGlyph name={name} className="size-[calc(50%+1.5px)]" />
    </span>
  );
}

/** A species' ring: the drawing the Library's row shows. */
export const speciesDisc = (row: OriginRow, className = 'size-10') => <SymbolDisc src={originSymbol('species', row).src} ring={CHOICE_RING} className={className} />;
export const backgroundDisc = (className = 'size-10') => <SymbolDisc src={optionSymbol('background').src} ring={CHOICE_RING} className={className} />;

/** A class's main abilities: the SRD's multiclass prerequisites, else its spellcasting ability. */
export function primary(row: ClassListRow): Ability[] {
  const p = MULTICLASS_PREREQUISITES[row.name.toLowerCase()];
  if (p?.any) return [...p.any];
  if (p?.all) return [...p.all];
  return row.progression.spellcastingAbility ? [row.progression.spellcastingAbility] : [];
}

export const abilityWords = (list: readonly Ability[]) => (
  <span className="flex flex-wrap gap-x-4 gap-y-3 [&>*]:[text-box:trim-both_cap_alphabetic]">{list.map((a) => <AbilityWord key={a} ability={a} inherit />)}</span>
);
const parts = (list: ReactNode[]) => <span className="library-row-parts">{list.filter(Boolean).map((p, i) => <span key={i}>{p}</span>)}</span>;
const abilityBonus = (a: Ability, value: number) => <><AbilityWord ability={a} inherit /> {signed(value)}</>;

export interface OriginStepProps {
  state: BuilderState;
  set: (patch: Partial<BuilderState>) => void;
  /** Editing a character: what can be changed about the one it has. The list and every choice inside it stay away. */
  stored?: ReactNode;
  /** Another one for a finished character: from the library only, a name of one's own is typed on its sheet, and a class keeps its level. */
  another?: boolean;
}

/** A species row's line: bonuses (six alike folded to "+1 to all"), speed, subspecies. */
function speciesLine(s: SpeciesRow) {
  const list = s.data.abilityBonuses;
  const all = list.length === 6 && list.every((b) => b.value === list[0].value);
  return parts([
    ...(all ? [`${signed(list[0].value)} to all`] : list.map((b) => abilityBonus(b.ability, b.value))),
    s.data.abilityChoices ? `+1 to ${COUNT_WORDS[s.data.abilityChoices] ?? s.data.abilityChoices}` : null,
    s.data.flexibleAbilities ? '+2 and +1 any' : null,
    s.data.speed ? `${s.data.speed} ft` : null,
    s.data.subspecies.map((x) => x.name).join(', ') || null,
  ]);
}

/** The list's search and its group of rows, then "Your own" with the add row. */
function ChooseColumn({ noun, plural, group, search, onSearch, count, own, onOwn, hitDie, children }: {
  noun: string; plural: string; group: string; search: string; onSearch: (s: string) => void; count: number;
  own: ReactNode; /** Without it only the library's are offered. */ onOwn?: (name: string, hitDie: number) => void; hitDie?: boolean; children: ReactNode;
}) {
  return (
    <>
      <SearchBox value={search} onChange={onSearch} aria-label={`Search ${plural}`} placeholder={`Search ${plural}`} well />
      <RowGroup title={group} count={count} as="div">{children}</RowGroup>
      {onOwn && (
        <RowGroup title="Your own" as="div">
          {own && <ChoiceList>{own}</ChoiceList>}
          <OwnEntry label={`Add your own ${noun}`} field={`Name of your own ${noun}`} placeholder={`Your own ${noun}`} hitDie={hitDie} onOwn={onOwn} />
        </RowGroup>
      )}
    </>
  );
}

/** The one a stored character has, where the creator has its list. */
const StoredOne = ({ group, lead, title, line, children }: { group: string; lead: ReactNode; title: string; line: ReactNode; children: ReactNode }) => (
  <>
    <RowGroup title={group} as="div"><BlockRows><Row lead={lead} title={title} line={line} /></BlockRows></RowGroup>
    {children}
  </>
);
const NOT_LISTED = 'Not in the library';

// A head over an opened row keeps its block's width here: facts and fields stand over it, not the row's list alone.
const HEADS_IN_LINE = '[&>.row-group>.group-head]:mx-0! [&>.group-head]:mx-0!';

const DETAIL_COLUMN = cn('flex min-w-0 flex-col gap-4 [&>.row-group>.group-head]:[--sub-above:1rem]', HEADS_IN_LINE);

/** What is chosen, beside the list; nothing chosen says what to do. */
export const Detail = ({ label, empty, children }: { label: string; empty: string; children: ReactNode }) => (
  <aside aria-label={label} className={cn('@container', DETAIL_COLUMN)}>
    {children || <p className="text-sm text-ink-muted">{empty}</p>}
  </aside>
);

/** What the choice gives: its facts, then its features (`rows`), then the book's text. Where the details are wide the features stand beside the rest. */
export const DetailParts = ({ facts, rows, story }: { facts: ReactNode; rows: ReactNode; story?: ReactNode }) => (
  <div className={cn(DETAIL_COLUMN, '@min-[672px]:grid @min-[672px]:grid-cols-2 @min-[672px]:grid-rows-[auto_1fr] @min-[672px]:mt-3 @min-[672px]:items-start @min-[672px]:gap-x-12')}>
    <div className={DETAIL_COLUMN}>{facts}</div>
    {/* Its first head's line stands on the line over the facts; a hairline in the middle of the gap parts the two. */}
    {rows && <div className={cn(DETAIL_COLUMN, '@min-[672px]:relative @min-[672px]:self-stretch @min-[672px]:before:absolute @min-[672px]:before:inset-y-0 @min-[672px]:before:-left-6 @min-[672px]:before:w-px @min-[672px]:before:bg-hairline', '@min-[672px]:col-start-2 @min-[672px]:row-span-2 @min-[672px]:row-start-1 @min-[672px]:[&>.row-group:first-child>.group-head]:mt-[-.5cap]!')}>{rows}</div>}
    {story && <div className={DETAIL_COLUMN}>{story}</div>}
  </div>
);

/** Fields under each other: 24 from one to the next one's label; beside each other where the details are wide. */
const FIELDS = 'flex flex-col gap-6 @min-[672px]:grid @min-[672px]:auto-cols-fr @min-[672px]:grid-flow-col @min-[672px]:gap-x-12';
export const factIcon = (Icon: typeof Ruler) => <Icon className={RULED_ICON} aria-hidden="true" />;

export function SpeciesStep({ state, set, stored, another, species }: OriginStepProps & { species: SpeciesRow[] }) {
  const words = useOriginWords();
  const [search, setSearch] = useState('');
  const phone = useMediaQuery('(max-width: 639px)');
  const title = useBookTitle();
  const row = pickedRow(species, state.species?.id ? state.species : null);
  const entry = species.find((s) => holds(s, row?.id));
  const sub = row?.data.subspecies.find((s) => s.name === state.species?.subspecies);
  const numbers = speciesNumbers(row, state.species?.subspecies);
  const choose = (s: SpeciesRow) => set({ choicePicks: withoutPicksOf(state.choicePicks, 'species'), species: { name: s.name, id: s.id, source: s.source, subspecies: s.data.subspecies.find((x) => !x.replacesAbilityBonuses && !x.replacesTraits)?.name }, speciesChoices: [], speciesSkills: [], speciesFeats: [], customOrigin: null });
  const found = species.filter((s) => contains(s.name, search));

  const marks = [
    ...numbers.abilityBonuses.map((b) => abilityBonus(b.ability, b.value)),
    numbers.abilityChoices ? `+1 to ${COUNT_WORDS[numbers.abilityChoices] ?? numbers.abilityChoices} ${numbers.abilityChoices === 1 ? 'ability' : 'abilities'} of your choice` : null,
    numbers.flexibleAbilities ? '+2 and +1, or +1 to three abilities, of your choice' : null,
  ].filter(Boolean);
  // What the library does not say has no row.
  const facts = row && !!(row.data.size || row.data.speed || numbers.darkvision) && (
    <FactList ruled="closed">
      {row.data.size && <Fact label="Size" icon={factIcon(Ruler)}>{row.data.size}</Fact>}
      {!!row.data.speed && <Fact label="Speed" icon={factIcon(Footprints)}>{`${row.data.speed} ft`}</Fact>}
      {!!numbers.darkvision && <Fact label="Darkvision" icon={<StateIcon name="eye" size={14} className={RULED_ICON} />}>{`${numbers.darkvision} ft`}</Fact>}
    </FactList>
  );
  const version = !stored && choosesVersion(entry) && <VersionSelect id="builder-species-version" entry={entry} value={row?.id} onChange={choose} />;
  // Each subspecies names its book once another book than the species' has added some.
  const named = row?.data.subspecies.some((s) => s.from);
  const subBook = named && sub ? sub.from?.source ?? row!.source : undefined;
  const pick = !stored && row && row.data.subspecies.length > 0 && (
    <EditorField label={words.SubOne} htmlFor="builder-subspecies" hint={named ? `${words.SubMany} from all books are listed. Base means none of them.` : `Base means no ${words.SubOne.toLowerCase()}.`}>
      <Select id="builder-subspecies" value={state.species?.subspecies ?? ''} display={subBook && <FitText full={`${sub!.name} (${title(subBook)})`} short={`${sub!.name} (${sourceName(subBook)})`} />}
        onChange={(e) => set({ choicePicks: withoutPicksOf(state.choicePicks, 'species'), species: { ...state.species!, subspecies: e.target.value || undefined }, speciesChoices: [], speciesSkills: [], speciesFeats: [] })} className={SELECT_BOX}>
        <option value="">Base</option>
        {row.data.subspecies.map((s) => {
          const source = s.from?.source ?? row.source;
          return <option key={s.name} value={s.name}>{named ? `${s.name} (${title(source)})` : s.name}</option>;
        })}
      </Select>
    </EditorField>
  );
  const traitText = (t: string) => {
    const texts = (sub?.from && sub.traits.includes(t) ? sub.from : row)?.featureTexts;
    return firstSentence(featureText(texts, t)) || (texts ? '' : 'Text in the character options.');
  };
  const languages = [...numbers.languages, numbers.languageChoices ? `${numbers.languageChoices} of your choice` : ''].filter(Boolean);
  const head = state.species && (
    <DetailHead ring={speciesDisc(row ?? state.species)} title={state.species.subspecies || state.species.name} intro={row ? undefined : stored ? NOT_LISTED : `Your own ${words.one}`}>{(version || pick) && <div className={FIELDS}>{version}{pick}</div>}</DetailHead>
  );

  const source = row && <SourceLine sources={[row.source, sub?.from?.source]} />;

  const opened = row && (
    <>
      {(version || pick) && <div className={FIELDS}>{version}{pick}</div>}
      {facts}
      <Marks>{marks}</Marks>
      {numbers.traits.map((t) => <p key={t} className={PROSE}><b className="font-semibold text-ink">{t}.</b> <RuleText text={traitText(t)} /></p>)}
      {languages.length > 0 && <Marks>{languages}</Marks>}
      <FromTheBook text={row.description} className={WHOLE_ROW} />
      {source}
    </>
  );

  return (
    <StepColumns aside={phone && !stored ? undefined : (
      <Detail label={`Selected ${words.one}`} empty={`Choose a ${words.one}, or add your own.`}>
        {state.species && (
          <>
            {head}
            {row && (
              <DetailParts facts={(
                <>
                  {facts}
                  <RowGroup title="Ability Score Increase" as="div">{marks.length ? <Marks>{marks}</Marks> : <p className={PROSE}>None</p>}</RowGroup>
                  <RowGroup title="Languages" as="div">{languages.length ? <Marks>{languages}</Marks> : <p className={PROSE}>None</p>}</RowGroup>
                </>
              )}
                rows={numbers.traits.length > 0 && (
                  <RowGroup title="Traits" count={numbers.traits.length} as="div">
                    <BlockRows>
                      {numbers.traits.map((t) => <Row key={t} lead={speciesDisc(row)} title={t} line={terms(traitText(t))} />)}
                    </BlockRows>
                  </RowGroup>
                )}
                story={<><FromTheBook text={row.description} />{source}</>} />
            )}
          </>
        )}
      </Detail>
    )}>
      {stored && state.species ? (
        <StoredOne group={words.One} lead={speciesDisc(row ?? state.species)} title={state.species.subspecies || state.species.name} // With a subspecies its bonuses are not the species' alone: the details add them up.
          line={row ? (state.species.subspecies ? row.name : speciesLine(row)) : NOT_LISTED}>{stored}</StoredOne>
      ) : <ChooseColumn noun={words.one} plural={words.many} group={words.Many} search={search} onSearch={setSearch} count={found.length}
        onOwn={another ? undefined : (name) => set({ choicePicks: withoutPicksOf(state.choicePicks, 'species'), species: { name }, speciesChoices: [], speciesSkills: [], speciesFeats: [] })}
        own={state.species && !row && <ChoiceRow selected title={state.species.name} line={`Your own ${words.one}`} lead={speciesDisc(state.species)} onClick={() => undefined} />}>
        <TwoUp items={found} render={(s) => (
          <ChoiceRow key={s.id} selected={s === entry} title={s.name} lead={speciesDisc(s)}
            // Opened on a phone, the body says all of it.
            line={phone && s === entry ? undefined : speciesLine(s)} onClick={() => choose(s)}
            open={phone && s === entry ? opened : undefined} />
        )} />
      </ChooseColumn>}
    </StepColumns>
  );
}

/** The starting level: minus, the number, plus, and what the level is worth. */
function LevelStepper({ level, onChange }: { level: number; onChange: (n: number) => void }) {
  return (
    <EditorField label="Starting level" hint={<PartsLine center spoken parts={[`Proficiency +${proficiencyBonusForLevel(level)}`, `${xpText(XP_BY_LEVEL[level - 1])} XP`]} />}>
      <div className="flex items-center justify-center gap-2">
        <Button type="button" variant="soft" iconOnly aria-label="Lower starting level" disabled={level <= 1} onClick={() => onChange(level - 1)}><Minus className="size-5" aria-hidden="true" /></Button>
        <output aria-live="polite" className={cn(NUMBER_BOX, 'grid h-11 w-16 place-items-center')}>{level}</output>
        <Button type="button" variant="soft" iconOnly aria-label="Raise starting level" disabled={level >= 20} onClick={() => onChange(level + 1)}><Plus className="size-5" aria-hidden="true" /></Button>
      </div>
    </EditorField>
  );
}

/**
 * What a class says about itself: description, facts, its features up to `level`, and what is chosen for it: over
 * the text (`first`, the creator: seen without scrolling) or under the facts (`picks`, a stored class). `inRow`: inside its opened row on a phone; else beside the list, under a head of its own.
 * `second`: a class taken after the first, with the campaign's feature mappings: what multiclassing gives, no saving throws.
 * `skills`: those chosen for it; without them the choice itself is named.
 */
export function ClassDetails({ name, hitDie, row, detail, level, subclassName, subclassSource, intro, first, picks, second, skills: chosen, inRow = false, Ring = ClassRing }: {
  name: string; /** Unknown for a class typed by hand on a sheet without its pool. */ hitDie: number | undefined; /** The library's class; none for one of the player's own. */ row: ClassListRow | undefined; /** Counts once it is this row's. */ detail: ClassDetail | undefined; level: number;
  subclassName?: string; /** The book of its version (utils/onePerName.ts). */ subclassSource?: string; intro?: string | null; first?: ReactNode; picks?: ReactNode; second?: readonly MappingRow[]; skills?: readonly string[]; inRow?: boolean; Ring?: typeof ClassRing;
}) {
  const full = detail && detail.id === row?.id ? detail : undefined;
  const prog = (full ?? row)?.progression;
  const facts = (
    <FactList ruled={picks ? 'closed' : true}>
      <Fact label="Hit Die" icon={factIcon(Dices)}>{hitDie ? <DieWord die={hitDie} /> : <span data-none="">—</span>}</Fact>
      {row && <Fact label="Primary Ability" icon={factIcon(Target)}>{primary(row).length ? abilityWords(primary(row)) : <span data-none="">—</span>}</Fact>}
      {prog && <SavesFact saves={prog.savingThrows} second={!!second} />}
      {prog && <Fact label="Spellcasting" icon={factIcon(WandSparkles)}><CasterWord kind={prog.casterKind} /></Fact>}
    </FactList>
  );
  // Mistwarden's own sentence on an SRD class stands under the name, a book's text at the end.
  const about = row ? classIntro(name, intro) : intro;
  const book = row && about && about === intro?.trim() ? about : undefined;
  const lead = book ? undefined : about;
  // The class's features by level, the chosen subclass's among them.
  const subclass = pickedRow(full?.subclasses, { name: subclassName, source: subclassSource });
  const features = (prog?.levels.slice(0, level) ?? []).map((l, i) => ({
    level: i + 1,
    rows: [
      ...l.features.map((f) => ({ name: f, text: featureText(full?.featureTexts, f), line: effectLine(f, { level, origin: { kind: 'class', owner: name }, short: shortOf(full?.shorts, f), text: featureText(full?.featureTexts, f) }) })),
      ...(subclass?.progression.features.filter((f) => f.level === i + 1).map((f) => ({ name: f.name, text: featureText(subclass.featureTexts, f.name), line: effectLine(f.name, { level, origin: { kind: 'subclass', owner: subclass.name }, short: shortOf(subclass.shorts, f.name), text: featureText(subclass.featureTexts, f.name) }) })) ?? []),
    ],
  })).filter((l) => l.rows.length > 0);
  const skills = prog?.skillChoices;
  const proficient = prog && (second ? multiclassText(name, prog, second, chosen)
    : sentences([[prog.proficiencies?.armor, prog.proficiencies?.weapons, prog.proficiencies?.tools, ...(chosen ?? [])].filter(Boolean).join(', '), !chosen && skills && chooseText(skills.count, skills.from.length, 'skill')]));

  const group = inRow ? WHOLE_ROW : undefined;
  const gives = <>{facts}{picks}{proficient && <RowGroup title="Proficiencies" as="div" className={group}><p className={PROSE}>{proficient}</p></RowGroup>}</>;
  const rows = features.length > 0 && features.map((l) => (
    <RowGroup key={l.level} title="Features" count={`Level ${l.level}`} as="div" className={group}>
      <FeatureRows name={name} rows={l.rows} Ring={Ring} />
    </RowGroup>
  ));
  const story = <><FromTheBook text={book} className={group} />{row && <SourceLine sources={[row.source, subclass?.source]} />}</>;

  if (inRow) return <>{first}{row && lead && <LibraryText text={lead} className="text-ink-secondary" />}{gives}{rows}{story}</>;
  return (
    <>
      <DetailHead ring={<Ring name={name} />} title={name} intro={lead}>{first}</DetailHead>
      <DetailParts facts={gives} rows={rows} story={story} />
    </>
  );
}

/** The saving throws a class gives: none to who had another class before (SRD 5.1, Multiclassing). */
export const SavesFact = ({ saves, second }: { saves: readonly Ability[]; second: boolean }) => (
  <Fact label="Saving Throws" icon={factIcon(ShieldCheck)}>{second ? <span data-none="">None</span> : saves.length ? abilityWords([...saves]) : <span data-none="">—</span>}</Fact>
);

const sentences = (parts: ReadonlyArray<string | false | undefined>) => parts.filter(Boolean).map((t) => `${t}.`).join(' ');
/** "Choose 1 of 11 skills", never broken. */
const chooseText = (count: number, of: number, what: string) => `Choose\u00a0${count}${of ? `\u00a0of\u00a0${of}` : ''}\u00a0${what}${(of || count) === 1 ? '' : 's'}`;
/** What the class gives as a second one, from the same source as the level-up (utils/levelUp.ts): "Light armor, thieves' tools. Choose 1 of 11 skills." */
export function multiclassText(name: string, prog: ClassListRow['progression'], mappings: readonly MappingRow[], skills?: readonly string[]) {
  const source = multiclassSource(name, mappings, prog.skillChoices?.from, prog.multiclass?.proficiencies);
  const given = (source?.grants.flatMap((g) => g.give ?? []) ?? []).join(', ').toLowerCase();
  return sentences([[given.charAt(0).toUpperCase() + given.slice(1), ...(skills ?? [])].filter(Boolean).join(', '),
    ...(source?.grants ?? []).map(({ what, pick }) => pick && !(skills && what === 'skill') && chooseText(pick.count, (pick.fromClassList ? source!.classList : pick.from)?.length ?? 0, what))]) || 'None';
}

/** A group inside an opened row: as wide as the row, so its rings stand under the row's own; 28 px of ink over its head. A row opened in it stands out from that lighter ground (ink at 7 %, its muted text one step brighter to keep its contrast) and stays 4 px inside its edge. */
export const WHOLE_ROW = '-ml-13 [&>.group-head]:mx-0! [&>.group-head]:[--sub-above:1rem] [&_[data-open]]:-mx-1! [&_[data-open]]:px-1! [&_[data-open]_.prose-notes]:pr-1 [&_[data-open]]:rounded-lg! [&_[data-open]]:[--rgb-ink-muted:var(--rgb-ink-secondary)] [&_[data-open]]:bg-[color-mix(in_srgb,var(--color-ink)_7%,var(--color-fill-on))]!';

/** A closed feature's line: what it does (utils/featureLines.ts), else its text's first sentence. */
export const effectLine = (name: string, of: FeatureLineOf) => featureLine(name, of) ?? firstSentence(of.text);

/** Features as rows: the class's symbol, the name, `line`; a longer text opens in full, as on the level-up's Features step. */
export const FeatureRows = ({ name, rows, Ring = ClassRing }: { name: string; rows: ReadonlyArray<{ name: string; text?: string | null; line: string }>; Ring?: typeof ClassRing }) => (
  <BlockRows className={AROUND_OPEN}>
    {rows.map((f) => {
      const text = plainLine(f.text);
      return (
        <Entry key={f.name} peek lead={<Ring name={name} plain />} title={f.name} line={terms(f.line)}>
          {text && text !== f.line && <div className="prose-notes" style={{ color: 'rgb(var(--rgb-ink-muted))' }}><Markdown terms>{f.text!.trim()}</Markdown></div>}
        </Entry>
      );
    })}
  </BlockRows>
);

/** The subclass of a class: a select and when it is chosen, and its version where an administrator leaves that to the players; before that level only the line. `source`: the book of the version held. */
export function SubclassField({ id, prog, level, options, value, source, onChange }: { id: string; prog: ClassListRow['progression']; level: number; options: SubclassListRow[]; value: string | undefined; source?: string; onChange: (name: string | undefined, source: string | undefined) => void }) {
  const title = useBookTitle();
  const picked = pickedRow(options, { name: value, source });
  const held = options.find((s) => holds(s, picked?.id));
  if (level < prog.subclassLevel) return prog.subclassTitle ? <p className={PROSE}>{prog.subclassTitle}, chosen from level {prog.subclassLevel}.</p> : null;
  return (
    <>
      <EditorField label="Subclass" htmlFor={id} hint={prog.subclassTitle ? `${prog.subclassTitle}, chosen from level ${prog.subclassLevel}.` : undefined}>
        <Select id={id} value={held?.id ?? ''} onChange={(e) => { const s = options.find((x) => x.id === e.target.value); onChange(s?.name, s?.source); }} className={SELECT_BOX}>
          <option value="">{(!held && value) || 'Choose later'}</option>
          {options.map((s) => <option key={s.id} value={s.id}>{/* Without a campaign both editions are listed. */options.some((x) => x !== s && sameName(x.name, s.name)) ? `${s.name} (${title(s.source)})` : s.name}</option>)}
        </Select>
      </EditorField>
      <VersionSelect id={`${id}-version`} entry={held} value={picked?.id} onChange={(v) => onChange(value, v.source)} />
    </>
  );
}

export function ClassStep({ state, set, another, classes, subclasses, detail, Ring = ClassRing }: OriginStepProps & { classes: ClassListRow[]; subclasses: SubclassListRow[]; detail: ClassDetail | undefined; /** Draws a class's ring in place of the builder's own marks. */ Ring?: typeof ClassRing }) {
  const [search, setSearch] = useState('');
  const phone = useMediaQuery('(max-width: 639px)');
  const row = classes.find((c) => c.id === state.cls?.id);
  const level = state.cls?.level ?? 1;
  const prog = (detail?.id === row?.id ? detail : row)?.progression;
  const edition = useContext(EditionContext) === '2024' ? '2024' : '2014';
  /** The level at which a class that casts later has its first slots; 0 for the others. */
  const firstSpells = prog && ['full', 'half', 'half-up', 'third'].includes(prog.casterKind) ? Array.from({ length: 20 }, (_, i) => i + 1).find((l) => hasSpellcastingFeature({ kind: prog.casterKind, level: l }, edition)) ?? 0 : 0;
  const choose = (c: ClassListRow) => set({ choicePicks: withoutPicksOf(state.choicePicks, 'class', 'subclass'), cls: { name: c.name, id: c.id, source: c.source, level, hitDie: c.progression.hitDie }, classSkills: [], equipmentChoices: [], wealth: undefined, spells: [] });
  const found = classes.filter((c) => contains(c.name, search));
  const details = (inRow: boolean) => state.cls && (
    <ClassDetails inRow={inRow} name={state.cls.name} hitDie={state.cls.hitDie} row={row} detail={detail} level={level} subclassName={state.cls.subclass} subclassSource={state.cls.subclassSource} Ring={Ring}
      intro={row ? (detail?.id === row.id ? detail.description : null) : 'Your own class'}
      first={(
        <div className={FIELDS}>
          {!another && <LevelStepper level={level} onChange={(n) => set({ cls: { ...state.cls!, level: n } })} />}
          {prog && (
            <SubclassField id="builder-subclass" prog={prog} level={level} options={subclasses.filter((s) => row && sameName(s.className, row.name))} value={state.cls.subclass} source={state.cls.subclassSource}
              onChange={(subclass, subclassSource) => set({ choicePicks: withoutPicksOf(state.choicePicks, 'subclass'), cls: { ...state.cls!, subclass, subclassSource } })} />
          )}
          {firstSpells > level && <p className={PROSE}>Your first spells come at level {firstSpells}.</p>}
        </div>
      )} />
  );

  return (
    <StepColumns aside={phone ? undefined : <Detail label="Selected class" empty="Choose a class, or add your own.">{details(false)}</Detail>}>
      <ChooseColumn noun="class" plural="classes" group="Classes" search={search} onSearch={setSearch} count={found.length} hitDie
        onOwn={another ? undefined : (name, hitDie) => set({ choicePicks: withoutPicksOf(state.choicePicks, 'class', 'subclass'), cls: { name, level, hitDie }, classSkills: [], equipmentChoices: [], wealth: undefined, spells: [] })}
        own={state.cls && !row && <ChoiceRow selected title={state.cls.name} line={parts([<DieWord die={state.cls.hitDie} />])} lead={<Ring name={state.cls.name} />} onClick={() => undefined} open={phone ? details(true) : undefined} />}>
        <TwoUp items={found} render={(c) => (
          <ChoiceRow key={c.id} selected={c.id === row?.id} title={c.name} lead={<Ring name={c.name} />}
            line={parts([<DieWord die={c.progression.hitDie} />, ...primary(c).map((a) => <AbilityWord ability={a} inherit />)])}
            onClick={() => choose(c)} open={phone && c.id === row?.id ? details(true) : undefined} />
        )} />
      </ChooseColumn>
    </StepColumns>
  );
}

/** "2 skills of your choice", or nothing for a background without a choice. */
const skillChoiceText = (d: BackgroundData) => (d.skillChoices ? `${d.skillChoices.count} skill${d.skillChoices.count === 1 ? '' : 's'} of your choice` : '');

const skillWord = (name: string) => {
  const Icon = grantIcon('skill', name);
  return <span className={cn('whitespace-nowrap', VALUE_WORD)}><Icon className={PART_ICON} aria-hidden="true" />{name}</span>;
};

export function BackgroundStep({ state, set, stored, another, backgrounds, numbers }: OriginStepProps & { backgrounds: BackgroundRow[]; numbers: SpeciesNumbers }) {
  const [search, setSearch] = useState('');
  const phone = useMediaQuery('(max-width: 639px)');
  const row = pickedRow(backgrounds, state.background?.id ? state.background : null);
  const entry = backgrounds.find((b) => holds(b, row?.id));
  const d = row?.data;
  const picks = backgroundSkillPicks(state, numbers, row);
  const found = backgrounds.filter((b) => contains(b.name, search));
  const choose = (b: BackgroundRow) => set({ background: { name: b.name, id: b.id, source: b.source }, gold: null, backgroundSkills: [] });
  const version = !stored && choosesVersion(entry) && <VersionSelect id="builder-background-version" entry={entry} value={row?.id} onChange={choose} />;

  const languages = d && (d.languageChoices ? `${d.languageChoices} of your choice` : d.languages.join(', '));
  const facts = d && !!(languages || d.feat || d.gold) && (
    <FactList ruled="closed">
      {languages && <Fact label="Languages" icon={factIcon(ELEMENT_LUCIDE.languages)}>{languages}</Fact>}
      {d.feat && <Fact label="Feat" icon={factIcon(Award)}>{d.feat}</Fact>}
      {!!d.gold && <Fact label="Gold" icon={factIcon(Coins)}><Price costCp={d.gold * 100} exact around={24} /></Fact>}
    </FactList>
  );
  const proficient = d && [...d.skills.map(skillWord), skillChoiceText(d) || null, d.tools.join(', ') || null].filter(Boolean);
  const selects = !stored && d?.skillChoices && Array.from({ length: d.skillChoices.count }, (_, i) => {
    const value = picks.includes(state.backgroundSkills[i] ?? '') ? state.backgroundSkills[i] : '';
    return (
      <Select key={i} aria-label={`Background skill ${i + 1} of ${d.skillChoices!.count}`} value={value}
        onChange={(e) => { const next = [...state.backgroundSkills]; next[i] = e.target.value; set({ backgroundSkills: next }); }}
        className={SELECT_BOX}>
        <option value="">Choose a skill</option>
        {backgroundSkillOptions(state, numbers, row, i).map((s) => <option key={s} value={s}>{s}</option>)}
      </Select>
    );
  });
  const featureLine = d?.feature ? firstSentence(featureText(row?.featureTexts, d.feature)) : '';
  const equipment = d?.equipment.length ? `${d.equipment.join(', ')}.` : '';

  const source = row && <SourceLine sources={[row.source]} />;
  const lineOf = (b: BackgroundRow) => parts([...b.data.skills.map(skillWord), skillChoiceText(b.data), b.data.feature]);

  const opened = d && (
    <>
      {version}
      {facts}
      {proficient && proficient.length > 0 && <Marks>{proficient}</Marks>}
      {selects}
      {d.feature && <p className={PROSE}><b className="font-semibold text-ink">{d.feature}.</b> <RuleText text={featureLine} /></p>}
      {equipment && <p className={PROSE}><b className="font-semibold text-ink">Equipment:</b> {equipment}</p>}
      <FromTheBook text={row?.description} className={WHOLE_ROW} />
      {source}
    </>
  );

  return (
    <StepColumns aside={phone && !stored ? undefined : (
      <Detail label="Selected background" empty="Choose a background, or add your own.">
        {state.background && (
          <>
            <DetailHead ring={row || stored ? backgroundDisc() : <ClassRing name={state.background.name} />} title={state.background.name} intro={row ? undefined : stored ? NOT_LISTED : 'Your own background'}>{version}</DetailHead>
            {d && (
              <DetailParts facts={(
                <>
                  {facts}
                  {proficient && proficient.length > 0 && (
                    <RowGroup title="Proficiencies" as="div">
                      <Marks>{proficient}</Marks>
                      {selects && <div className="mt-3 flex flex-col gap-2">{selects}</div>}
                    </RowGroup>
                  )}
                  {equipment && <RowGroup title="Equipment" count={d.equipment.length} as="div"><p className={PROSE}>{equipment}</p></RowGroup>}
                </>
              )}
                rows={(
                  <>
                    {d.feature && (
                      <RowGroup title="Feature" as="div">
                        <BlockRows><Row lead={backgroundDisc()} title={d.feature} line={terms(featureLine)} /></BlockRows>
                      </RowGroup>
                    )}
                    <FromTheBook text={row?.description} />
                    {source}
                  </>
                )} />
            )}
          </>
        )}
      </Detail>
    )}>
      {stored && state.background ? (
        <StoredOne group="Background" lead={backgroundDisc()} title={state.background.name} line={row ? lineOf(row) : NOT_LISTED}>{stored}</StoredOne>
      ) : <ChooseColumn noun="background" plural="backgrounds" group="Backgrounds" search={search} onSearch={setSearch} count={found.length}
        onOwn={another ? undefined : (name) => set({ background: { name }, backgroundSkills: [] })}
        own={state.background && !row && <ChoiceRow selected title={state.background.name} line="Your own background" lead={<ClassRing name={state.background.name} />} onClick={() => undefined} />}>
        <ChoiceList>
          {found.map((b) => (
            <ChoiceRow key={b.id} selected={b === entry} title={b.name} lead={backgroundDisc()}
              // Opened on a phone, the body says the skills and the feature.
              line={phone && b === entry ? undefined : lineOf(b)}
              onClick={() => choose(b)} open={phone && b === entry ? opened : undefined} />
          ))}
        </ChoiceList>
      </ChooseColumn>}
    </StepColumns>
  );
}
