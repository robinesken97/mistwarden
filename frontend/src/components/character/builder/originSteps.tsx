// Added for Mistwarden on 2026-12-06.
/**
 * The builder's first three steps: species, class, background. Each is a ruled list with a search and a row for an
 * entry of the player's own, and what is chosen beside it (a phone opens the chosen row and shows it there).
 */

import { useOriginWords } from '@/hooks/useOriginWords';
import { useState, type CSSProperties, type ReactNode } from 'react';
import { Award, BookOpen, Coins, Dices, Footprints, Minus, Plus, Ruler, ShieldCheck, Target, WandSparkles } from 'lucide-react';
import AbilityWord from '@/components/ui/AbilityWord';
import Button from '@/components/ui/Button';
import Price from '@/components/ui/Price';
import { ELEMENT_LUCIDE } from '@/components/ui/ElementIcon';
import { Select } from '@/components/ui/Input';
import { RowGroup, Row } from '@/components/ui/Row';
import { BlockRows } from '@/components/ui/Block';
import { PartsLine } from '@/components/ui/TermParts';
import { EditorField } from '@/components/campaign/EditorWindow';
import { SearchBox } from '@/components/ui/SearchBox';
import { NUMBER_BOX, SELECT_BOX } from '@/components/campaign/npcEditor/shared';
import { Fact, FactList, PART_ICON } from '@/components/character-sheets/fifth-edition/components/FactList';
import { SKILL_ICONS } from '@/components/character-sheets/fifth-edition/components/skillIcons';
import { SymbolDisc } from '@/components/campaign/TokenSymbol';
import VersionSelect, { SourceLine } from './VersionSelect';
import { sourceName } from './NewCharacterChooser';
import { StepColumns } from '@/components/character/StepFrame';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { useBookTitle } from '@/hooks/useBookTitle';
import { cn } from '@/utils/cn';
import { featureText, type Ability } from '@/utils/levelUp';
import { proficiencyBonusForLevel } from '@/utils/rules/fifthEdition';
import { xpText } from '@/utils/sheetMechanics';
import { XP_BY_LEVEL, backgroundSkillOptions, backgroundSkillPicks, speciesNumbers, type BuilderState } from '@/utils/characterBuilder';
import { MULTICLASS_PREREQUISITES } from '@/utils/rules/tableRules';
import type { BackgroundData, BackgroundRow, SpeciesNumbers, SpeciesRow } from '@/types/characterOptions';
import type { ClassDetail, ClassListRow, SubclassListRow } from '@/types/classes';
import { CHOICE_RING, originSymbol, type OriginRow } from '@/utils/optionIcons';
import { plainLine } from '@/utils/plainText';
import { ChoiceList, ChoiceRow, DetailHead, LibraryText, Marks, OwnEntry, TwoUp } from './lists';
import { choosesVersion, pickedRow, sameName, type OnePerName } from '@/utils/onePerName';
import { withoutPicksOf } from '@/utils/featureChoices';
import RuleText from '@/components/ui/RuleText';
import StateIcon from '@/components/ui/StateIcon';

export const SHORT: Record<Ability, string> = { strength: 'STR', dexterity: 'DEX', constitution: 'CON', intelligence: 'INT', wisdom: 'WIS', charisma: 'CHA' };
/** A rule text of the library with its terms' symbols, or no line at all. */
const terms = (text: string) => text ? <RuleText text={text} /> : undefined;
/** The entry a chosen row belongs to: itself, or the one it is another book's version of. */
const holds = (entry: OnePerName<{ id: string }>, id: string | undefined) => !!id && (entry.id === id || !!entry.versions?.some((v) => v.id === id));
const contains = (name: string, search: string) => name.toLowerCase().includes(search.trim().toLowerCase());
export const firstSentence = (text: string | null | undefined) => plainLine(text).match(/^.*?[.!?](\s|$)/)?.[0].trim() ?? '';
const signed = (n: number) => `${n >= 0 ? '+' : ''}${n}`;
const COUNT_WORDS = ['', 'one', 'two', 'three', 'four'];
const PROSE = 'text-sm leading-5 text-ink-secondary';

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
export const backgroundDisc = (className = 'size-10') => <SymbolDisc icon={BookOpen} ring={CHOICE_RING} className={className} />;

/** A class's main abilities: the SRD's multiclass prerequisites, else its spellcasting ability. */
function primary(row: ClassListRow): Ability[] {
  const p = MULTICLASS_PREREQUISITES[row.name.toLowerCase()];
  if (p?.any) return [...p.any];
  if (p?.all) return [...p.all];
  return row.progression.spellcastingAbility ? [row.progression.spellcastingAbility] : [];
}

export const abilityWords = (list: readonly Ability[]) => (
  <span className="flex flex-wrap items-center gap-x-4">{list.map((a) => <AbilityWord key={a} ability={a} inherit />)}</span>
);
const parts = (list: ReactNode[]) => <span className="library-row-parts">{list.filter(Boolean).map((p, i) => <span key={i}>{p}</span>)}</span>;
const abilityBonus = (a: Ability, value: number) => <><AbilityWord ability={a} inherit /> {signed(value)}</>;

export interface OriginStepProps {
  state: BuilderState;
  set: (patch: Partial<BuilderState>) => void;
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
  own: ReactNode; onOwn: (name: string, hitDie: number) => void; hitDie?: boolean; children: ReactNode;
}) {
  return (
    <>
      <SearchBox value={search} onChange={onSearch} aria-label={`Search ${plural}`} placeholder={`Search ${plural}`} />
      <RowGroup title={group} count={count} as="div">{children}</RowGroup>
      <RowGroup title="Your own" as="div">
        {own && <ChoiceList>{own}</ChoiceList>}
        <OwnEntry label={`Add your own ${noun}`} field={`Name of your own ${noun}`} placeholder={`Your own ${noun}`} hitDie={hitDie} onOwn={onOwn} />
      </RowGroup>
    </>
  );
}

/** The air under the facts' last line, which a group head after them counts as part of its own. */
export const HEAD_UNDER_FACTS = '[&>dl+.row-group>.group-head]:[--sub-air:.3rem]';

/** What is chosen, beside the list; nothing chosen says what to do. */
const Detail = ({ label, empty, children }: { label: string; empty: string; children: ReactNode }) => (
  <aside aria-label={label} className={cn('flex flex-col gap-4 [&>.row-group>.group-head]:[--sub-above:1rem]', HEAD_UNDER_FACTS)}>
    {children || <p className="text-sm text-ink-muted">{empty}</p>}
  </aside>
);

// The sketch's calm list here: no lines, a row 20 px, 4 px between rows.
export const FACTS = '[&>[data-fact]]:border-t-0 [&>[data-fact]]:py-0! [&>[data-fact]]:min-h-5 [&>[data-fact]]:items-center gap-x-6 gap-y-1';
/** Fields under each other: 24 from one to the next one's label. */
const FIELDS = 'flex flex-col gap-6';
export const factIcon = (Icon: typeof Ruler) => <Icon className="mr-1.5 inline-block size-3.5 align-[-2px]" aria-hidden="true" />;

export function SpeciesStep({ state, set, species }: OriginStepProps & { species: SpeciesRow[] }) {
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
    numbers.abilityChoices ? `+1 to ${numbers.abilityChoices} of your choice` : null,
    numbers.flexibleAbilities ? '+2 and +1, or +1 to three, of your choice' : null,
  ].filter(Boolean);
  const facts = row && (
    <FactList className={FACTS}>
      <Fact label="Size" icon={factIcon(Ruler)}>{row.data.size ?? '—'}</Fact>
      <Fact label="Speed" icon={factIcon(Footprints)}>{row.data.speed ? `${row.data.speed} ft` : '—'}</Fact>
      <Fact label="Darkvision" icon={<StateIcon name="eye" size={14} className="mr-1.5 inline-block align-[-2px]" />}>{numbers.darkvision ? `${numbers.darkvision} ft` : '—'}</Fact>
    </FactList>
  );
  const version = choosesVersion(entry) && <VersionSelect id="builder-species-version" noun={words.one} entry={entry} value={row?.id} onChange={choose} />;
  // Each subspecies names its book once another book than the species' has added some.
  const named = row?.data.subspecies.some((s) => s.from);
  const pick = row && row.data.subspecies.length > 0 && (
    <EditorField label={words.SubOne} htmlFor="builder-subspecies" hint={named ? `${words.SubMany} from all books are listed.` : undefined}>
      <Select id="builder-subspecies" value={state.species?.subspecies ?? ''} onChange={(e) => set({ choicePicks: withoutPicksOf(state.choicePicks, 'species'), species: { ...state.species!, subspecies: e.target.value || undefined }, speciesChoices: [], speciesSkills: [], speciesFeats: [] })} className={SELECT_BOX}>
        <option value="">Base</option>
        {row.data.subspecies.map((s) => {
          const source = s.from?.source ?? row.source;
          return <option key={s.name} value={s.name} data-short={named ? `${s.name} (${sourceName(source)})` : undefined}>{named ? `${s.name} (${title(source)})` : s.name}</option>;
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
    <DetailHead ring={speciesDisc(row ?? state.species, 'size-10')} title={state.species.subspecies || state.species.name} intro={row ? row.description : `Your own ${words.one}`}>{(version || pick) && <div className={FIELDS}>{version}{pick}</div>}</DetailHead>
  );

  const source = row && <SourceLine sources={[row.source, sub?.from?.source]} />;

  const opened = row && (
    <>
      {(version || pick) && <div className={FIELDS}>{version}{pick}</div>}
      {row.description && <LibraryText text={row.description} className="text-ink-secondary" />}
      {facts}
      <Marks>{marks}</Marks>
      {numbers.traits.map((t) => <p key={t} className={PROSE}><b className="font-semibold text-ink">{t}.</b> <RuleText text={traitText(t)} /></p>)}
      {languages.length > 0 && <Marks>{languages}</Marks>}
      {source}
    </>
  );

  return (
    <StepColumns aside={phone ? undefined : (
      <Detail label={`Selected ${words.one}`} empty={`Choose a ${words.one}, or add your own.`}>
        {state.species && (
          <>
            {head}
            {row && (
              <>
                {facts}
                <RowGroup title="Ability scores" as="div">{marks.length ? <Marks>{marks}</Marks> : <p className={PROSE}>None</p>}</RowGroup>
                {numbers.traits.length > 0 && (
                  <RowGroup title="Traits" count={numbers.traits.length} as="div">
                    <BlockRows>
                      {numbers.traits.map((t) => <Row key={t} lead={speciesDisc(row)} title={t} line={terms(traitText(t))} />)}
                    </BlockRows>
                  </RowGroup>
                )}
                <RowGroup title="Languages" as="div">{languages.length ? <Marks>{languages}</Marks> : <p className={PROSE}>None</p>}</RowGroup>
                {source}
              </>
            )}
          </>
        )}
      </Detail>
    )}>
      <ChooseColumn noun={words.one} plural={words.many} group={words.Many} search={search} onSearch={setSearch} count={found.length}
        onOwn={(name) => set({ choicePicks: withoutPicksOf(state.choicePicks, 'species'), species: { name }, speciesChoices: [], speciesSkills: [], speciesFeats: [] })}
        own={state.species && !row && <ChoiceRow selected title={state.species.name} line={`Your own ${words.one}`} lead={speciesDisc(state.species)} onClick={() => undefined} />}>
        <TwoUp items={found} render={(s) => (
          <ChoiceRow key={s.id} selected={s === entry} title={s.name} lead={speciesDisc(s)}
            // Opened on a phone, the body says all of it.
            line={phone && s === entry ? undefined : speciesLine(s)} onClick={() => choose(s)}
            open={phone && s === entry ? opened : undefined} />
        )} />
      </ChooseColumn>
    </StepColumns>
  );
}

export const CASTER = { full: 'Full caster', half: 'Half caster', 'half-up': 'Half caster', third: 'Third caster', pact: 'Pact caster', none: 'None' } as const;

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

export function ClassStep({ state, set, classes, subclasses, detail }: OriginStepProps & { classes: ClassListRow[]; subclasses: SubclassListRow[]; detail: ClassDetail | undefined }) {
  const title = useBookTitle();
  const [search, setSearch] = useState('');
  const phone = useMediaQuery('(max-width: 639px)');
  const row = classes.find((c) => c.id === state.cls?.id);
  const level = state.cls?.level ?? 1;
  const prog = (detail?.id === row?.id ? detail : row)?.progression;
  const texts = detail?.id === row?.id ? detail?.featureTexts : undefined;
  const ownSubclasses = subclasses.filter((s) => row && sameName(s.className, row.name));
  const picked = pickedRow(ownSubclasses, { name: state.cls?.subclass, source: state.cls?.subclassSource });
  const held = ownSubclasses.find((s) => holds(s, picked?.id));
  const choose = (c: ClassListRow) => set({ choicePicks: withoutPicksOf(state.choicePicks, 'class', 'subclass'), cls: { name: c.name, id: c.id, level, hitDie: c.progression.hitDie }, classSkills: [], equipmentChoices: [], wealth: undefined, spells: [] });
  const found = classes.filter((c) => contains(c.name, search));
  const skills = prog?.skillChoices;
  const intro = row && detail?.id === row.id ? detail.description : state.cls && !row ? 'Your own class' : null;

  const facts = state.cls && (
    <FactList className={FACTS}>
      <Fact label="Hit die" icon={factIcon(Dices)}>d{state.cls.hitDie}</Fact>
      {row && <Fact label="Primary" icon={factIcon(Target)}>{primary(row).length ? abilityWords(primary(row)) : '—'}</Fact>}
      {prog && <Fact label="Saves" icon={factIcon(ShieldCheck)}>{prog.savingThrows.length ? abilityWords(prog.savingThrows) : '—'}</Fact>}
      {prog && <Fact label="Spellcasting" icon={factIcon(WandSparkles)}>{CASTER[prog.casterKind]}</Fact>}
    </FactList>
  );
  const picks = state.cls && (
    <div className={FIELDS}>
      <LevelStepper level={level} onChange={(n) => set({ cls: { ...state.cls!, level: n } })} />
      {prog && level >= prog.subclassLevel && (
        <EditorField label="Subclass" htmlFor="builder-subclass" hint={prog.subclassTitle ? `${prog.subclassTitle}, chosen from level ${prog.subclassLevel}.` : undefined}>
          <Select id="builder-subclass" value={held?.id ?? ''} onChange={(e) => { const s = ownSubclasses.find((x) => x.id === e.target.value); set({ choicePicks: withoutPicksOf(state.choicePicks, 'subclass'), cls: { ...state.cls!, subclass: s?.name, subclassSource: s?.source } }); }} className={SELECT_BOX}>
            <option value="">Choose later</option>
            {ownSubclasses.map((s) => <option key={s.id} value={s.id}>{/* Without a campaign both editions are listed. */ownSubclasses.some((x) => x !== s && sameName(x.name, s.name)) ? `${s.name} (${title(s.source)})` : s.name}</option>)}
          </Select>
        </EditorField>
      )}
      {prog && level >= prog.subclassLevel && (
        <VersionSelect id="builder-subclass-version" noun="subclass" entry={held} value={picked?.id}
          onChange={(v) => set({ choicePicks: withoutPicksOf(state.choicePicks, 'subclass'), cls: { ...state.cls!, subclassSource: v.source } })} />
      )}
      {prog?.subclassTitle && level < prog.subclassLevel && <p className={PROSE}>{prog.subclassTitle}, chosen from level {prog.subclassLevel}.</p>}
    </div>
  );
  // The class's features by level, the chosen subclass's among them.
  const subclass = detail?.id === row?.id ? pickedRow(detail?.subclasses, { name: state.cls?.subclass, source: state.cls?.subclassSource }) : undefined;
  const features = (prog?.levels.slice(0, level) ?? []).map((l, i) => ({
    level: i + 1,
    rows: [
      ...l.features.map((name) => ({ name, text: featureText(texts, name) })),
      ...(subclass?.progression.features.filter((f) => f.level === i + 1).map((f) => ({ name: f.name, text: featureText(subclass.featureTexts, f.name) })) ?? []),
    ],
  })).filter((l) => l.rows.length > 0);
  const proficient = prog && [prog.proficiencies?.armor, prog.proficiencies?.weapons, skills ? `${skills.count} skills from ${skills.from.length || 'any'}` : ''].filter(Boolean).join(', ');

  const source = row && <SourceLine sources={[row.source, subclass?.source]} />;

  const opened = row && (
    <>
      {picks}
      {intro && <LibraryText text={intro} className="text-ink-secondary" />}
      {facts}
      {features.flatMap((l) => l.rows.map((f) => <p key={`${l.level}${f.name}`} className={PROSE}><b className="font-semibold text-ink">{f.name}.</b> <RuleText text={firstSentence(f.text)} /></p>))}
      {proficient && <p className={PROSE}><b className="font-semibold text-ink">Proficient with:</b> {proficient}</p>}
      {source}
    </>
  );

  return (
    <StepColumns aside={phone ? undefined : (
      <Detail label="Selected class" empty="Choose a class, or add your own.">
        {state.cls && (
          <>
            <DetailHead ring={<ClassRing name={state.cls.name} className="size-10" />} title={state.cls.name} intro={intro}>{picks}</DetailHead>
            {facts}
            {features.map((l) => (
              <RowGroup key={l.level} title="Features" count={`Level ${l.level}`} as="div">
                <BlockRows>
                  {l.rows.map((f) => <Row key={f.name} lead={<ClassRing name={state.cls!.name} plain />} title={f.name} line={terms(firstSentence(f.text))} />)}
                </BlockRows>
              </RowGroup>
            ))}
            {proficient && <RowGroup title="Proficient with" as="div"><p className={PROSE}>{proficient}</p></RowGroup>}
            {source}
          </>
        )}
      </Detail>
    )}>
      <ChooseColumn noun="class" plural="classes" group="Classes" search={search} onSearch={setSearch} count={found.length} hitDie
        onOwn={(name, hitDie) => set({ choicePicks: withoutPicksOf(state.choicePicks, 'class', 'subclass'), cls: { name, level, hitDie }, classSkills: [], equipmentChoices: [], wealth: undefined, spells: [] })}
        own={state.cls && !row && <ChoiceRow selected title={state.cls.name} line={phone ? undefined : `d${state.cls.hitDie}`} lead={<ClassRing name={state.cls.name} />} onClick={() => undefined} open={phone ? <>{picks}{facts}</> : undefined} />}>
        <TwoUp items={found} render={(c) => (
          <ChoiceRow key={c.id} selected={c.id === row?.id} title={c.name} lead={<ClassRing name={c.name} />}
            // Opened on a phone, the body says both.
            line={phone && c.id === row?.id ? undefined : parts([`d${c.progression.hitDie}`, ...primary(c).map((a) => <AbilityWord ability={a} inherit />)])}
            onClick={() => choose(c)} open={phone && c.id === row?.id ? opened : undefined} />
        )} />
      </ChooseColumn>
    </StepColumns>
  );
}

/** "2 skills of your choice", or nothing for a background without a choice. */
const skillChoiceText = (d: BackgroundData) => (d.skillChoices ? `${d.skillChoices.count} skill${d.skillChoices.count === 1 ? '' : 's'} of your choice` : '');

const skillWord = (name: string) => {
  const Icon = SKILL_ICONS[name];
  return <span className="whitespace-nowrap">{Icon && <Icon className={PART_ICON} aria-hidden="true" />}{name}</span>;
};

export function BackgroundStep({ state, set, backgrounds, numbers }: OriginStepProps & { backgrounds: BackgroundRow[]; numbers: SpeciesNumbers }) {
  const [search, setSearch] = useState('');
  const phone = useMediaQuery('(max-width: 639px)');
  const row = pickedRow(backgrounds, state.background?.id ? state.background : null);
  const entry = backgrounds.find((b) => holds(b, row?.id));
  const d = row?.data;
  const picks = backgroundSkillPicks(state, numbers, row);
  const found = backgrounds.filter((b) => contains(b.name, search));
  const choose = (b: BackgroundRow) => set({ background: { name: b.name, id: b.id, source: b.source }, gold: null, backgroundSkills: [] });
  const version = choosesVersion(entry) && <VersionSelect id="builder-background-version" noun="background" entry={entry} value={row?.id} onChange={choose} />;

  const facts = d && (
    <FactList className={FACTS}>
      <Fact label="Languages" icon={factIcon(ELEMENT_LUCIDE.languages)}>{d.languageChoices ? `${d.languageChoices} of your choice` : d.languages.join(', ') || '—'}</Fact>
      {d.feat && <Fact label="Feat" icon={factIcon(Award)}>{d.feat}</Fact>}
      <Fact label="Gold" icon={factIcon(Coins)}>{d.gold ? <Price costCp={d.gold * 100} exact around={24} /> : '—'}</Fact>
    </FactList>
  );
  const proficient = d && [...d.skills.map(skillWord), skillChoiceText(d) || null, d.tools.join(', ') || null].filter(Boolean);
  const selects = d?.skillChoices && Array.from({ length: d.skillChoices.count }, (_, i) => {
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

  const opened = d && (
    <>
      {version}
      {row?.description && <LibraryText text={row.description} className="text-ink-secondary" />}
      {facts}
      {proficient && proficient.length > 0 && <Marks>{proficient}</Marks>}
      {selects}
      {d.feature && <p className={PROSE}><b className="font-semibold text-ink">{d.feature}.</b> <RuleText text={featureLine} /></p>}
      {equipment && <p className={PROSE}><b className="font-semibold text-ink">Equipment:</b> {equipment}</p>}
      {source}
    </>
  );

  return (
    <StepColumns aside={phone ? undefined : (
      <Detail label="Selected background" empty="Choose a background, or add your own.">
        {state.background && (
          <>
            <DetailHead ring={row ? backgroundDisc('size-10') : <ClassRing name={state.background.name} className="size-10" />} title={state.background.name} intro={row ? row.description : 'Your own background'}>{version}</DetailHead>
            {d && (
              <>
                {facts}
                {proficient && proficient.length > 0 && (
                  <RowGroup title="Proficient with" as="div">
                    <Marks>{proficient}</Marks>
                    {selects && <div className="mt-3 flex flex-col gap-2">{selects}</div>}
                  </RowGroup>
                )}
                {d.feature && (
                  <RowGroup title="Feature" as="div">
                    <BlockRows><Row lead={backgroundDisc()} title={d.feature} line={terms(featureLine)} /></BlockRows>
                  </RowGroup>
                )}
                {equipment && <RowGroup title="Equipment" count={d.equipment.length} as="div"><p className={PROSE}>{equipment}</p></RowGroup>}
                {source}
              </>
            )}
          </>
        )}
      </Detail>
    )}>
      <ChooseColumn noun="background" plural="backgrounds" group="Backgrounds" search={search} onSearch={setSearch} count={found.length}
        onOwn={(name) => set({ background: { name }, backgroundSkills: [] })}
        own={state.background && !row && <ChoiceRow selected title={state.background.name} line="Your own background" lead={<ClassRing name={state.background.name} />} onClick={() => undefined} />}>
        <ChoiceList>
          {found.map((b) => (
            <ChoiceRow key={b.id} selected={b === entry} title={b.name} lead={backgroundDisc()}
              // Opened on a phone, the body says the skills and the feature.
              line={phone && b === entry ? undefined : parts([...b.data.skills.map(skillWord), skillChoiceText(b.data), b.data.feature])}
              onClick={() => choose(b)} open={phone && b === entry ? opened : undefined} />
          ))}
        </ChoiceList>
      </ChooseColumn>
    </StepColumns>
  );
}
