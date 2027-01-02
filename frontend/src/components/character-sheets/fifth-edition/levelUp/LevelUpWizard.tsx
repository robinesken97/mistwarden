// Added for Mistwarden on 2026-12-06.
/**
 * The level-up assistant: a 5E character one level up, step by step, on the
 * engine in utils/levelUp.ts, which alone holds the rules. Each step shows
 * what the engine works out from the choices so far; "Advance" prepares the
 * level-up again from the character as stored now and saves it with the
 * version it was read at, so a change made meanwhile is never overwritten.
 *
 * Steps: the class split (only for a sheet that records none; never
 * guessed, the player confirms it), class, hit points, new features, ability
 * improvement or feat (at those levels), spells (slots and new spells, for a
 * caster), summary. Optional steps can be skipped. The window is the character
 * builder's step frame.
 */

import { forwardRef, Fragment, useMemo, useState, type ComponentProps, type ComponentType, type ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeftRight, Award, BookOpen, Check, ChevronsUp, CircleCheckBig, ClipboardList, Dices, Gem, Heart,
  Minus, Plus, ShieldCheck, Sparkles, Star, Target, Users, WandSparkles, X,
} from 'lucide-react';
import AbilityIcon from '@/components/ui/AbilityIcon';
import AbilityWord from '@/components/ui/AbilityWord';
import Modal from '@/components/ui/Modal';
import ClassSpellList from '@/components/character/ClassSpellList';
import StepFrame, { StepColumns } from '@/components/character/StepFrame';
import { Task, TaskCount } from '@/components/character/StepTask';
import { AbilitiesSymbol, ClassSymbol, SpellsSymbol } from '@/components/character/stepSymbols';
import { AddRow, ChoiceRow, DetailHead, FromTheBook, grantIcon, LibraryText, Marks, OwnEntry, PROSE, Ruled, TwoUp, ChoiceList } from '@/components/character/builder/lists';
import { Entry, SpellEntry } from '@/components/character/builder/libraryEntries';
import { abilityWords, ClassGlyph, ClassRing, effectLine, factIcon, Detail, DetailParts, FeatureRows, firstSentence, multiclassText, primary, SavesFact, WHOLE_ROW } from '@/components/character/builder/originSteps';
import { EditorField } from '@/components/campaign/EditorWindow';
import { NUMBER_BOX, SELECT_BOX } from '@/components/campaign/npcEditor/shared';
import { Fact, FactList } from '../components/FactList';
import { Row, RowGroup } from '@/components/ui/Row';
import { BlockRows } from '@/components/ui/Block';
import { SymbolDisc, SymbolGlyph } from '@/components/campaign/TokenSymbol';
import CasterWord from '@/components/ui/CasterWord';
import { DieIcon, DieWord } from '@/components/ui/DieButton';
import type { DieFace } from '@/utils/rollFormula';
import RolledDie from '@/components/ui/RolledDie';
import Button from '@/components/ui/Button';
import { SEGMENT_OFF, SEGMENT_ON, SEGMENT_TRACK } from '@/components/ui/ChoiceSegments';
import { CHOICE_RING } from '@/utils/optionIcons';
import RaiseTiles from '@/components/character/RaiseTiles';
import { partRows } from '@/components/character/scorePartRows';
import ScoreParts, { partsSum, type ScorePart } from '@/components/character/ScoreParts';
import { Select } from '@/components/ui/Input';
import api from '@/services/api';
import { BooksOf } from '@/hooks/useBookTitle';
import { useFeatureMappingsQuery } from '@/hooks/useFeatureMappings';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { useCampaignSpellsQuery } from '@/hooks/queries';
import { useOptionalCampaign } from '@/contexts/CampaignContext';
import { optionalRulesOf } from '@/utils/rules/optionalRules';
import { MULTICLASS_MINIMUM, MULTICLASS_PREREQUISITES, classMinimums, levelUpHpDie, levelUpHpWays, meetsMinimum, minimumOf, tableRulesOf, type ClassMinimums, type LevelUpHp, type MulticlassMinimum } from '@/utils/rules/tableRules';
import { apiErrorMessage, apiErrorStatus } from '@/utils/errors';
import { cn } from '@/utils/cn';
import { classPickerIds, levelInWords } from '@/utils/spells';
import CheckChip from '@/components/ui/CheckChip';
import { spellSymbol } from '@/utils/libraryRowContent';
import { ORDINAL } from '@/utils/featureUses';
import { classIntro } from '@/utils/classIntro';
import { shortOf } from '@/utils/featureLines';
import { rowKey } from '@/utils/rules/sheetChanges';
import { fifthEditionSpellSaveDC, highestSpellLevelFor, slotChips, slotEditionOf } from '@/utils/rules/fifthEdition';
import { castingClasses, isSpellOfClass, withSpellAbility } from '@/utils/rules/spellAbility';
import { openSpells, spellGain, type OpenClassSpells, type OpenSpell, type SpellGain } from '@/utils/rules/classSpells';
import { ON_SHEET, keptSpells, levelTask, spellKey } from '@/utils/spellTask';
import { hitDiceMaximum, hitDicePoolName, hitDieSize } from '@/utils/hitDice';
import { type GrantOffer, type GrantPicks } from '@/utils/profGrants';
import { levelUpChoices, sheetChoices, type ChoiceStep, type ChoiceView, type GrantWhat, type MappingRow } from '@/utils/rules/effects';
import { baseFeatureName } from '@/utils/rules/effects/srdFeatures';
import { addPicks, leftOutNote, withPicks, withoutPicksOf, type FeaturePicks } from '@/utils/featureChoices';
import type { ChoiceChange } from '@/services/api';
import { ChoicePart, GrantPicker, HEAD_UNDER_LIST, HEAD_UNDER_ROW } from '@/components/character/FeatureChoice';
import { readProficiencyGroups } from '@/utils/proficiencies';
import { settleDerivedStats } from '@/utils/sheetMechanics';
import {
  ASI_FEATURE,
  MAX_LEVEL,
  applyLevelUp,
  averageHitDie,
  featureDescription,
  learnOffers,
  offerFromList,
  offerLine,
  fromLesson,
  outsideSchools,
  schoolRefusal,
  heldSubclassRow,
  levelPreview, subclassFeaturesGained, type HpPart,
  pickedLesson, picksOnTop,
  mayTakeClass,
  prepareLevelUp,
  prepareLevelUpWithOffers,
  withSubclassCasting,
  proposeClassSplit,
  replaceableSpells,
  type Ability,
  type LevelUpChoices,
  type LibraryClass,
} from '@/utils/levelUp';
import type { Character } from '@/types';
import type { FifthEditionCharacterData, FifthEditionClassLevel, FifthEditionSpell } from '@/types/game-systems/fifthEdition';
import type { ClassDetail, ClassListRow, SubclassListRow } from '@/types/classes';
import type { SpellSummary } from '@/types/spells';
import { EXPERTISE_ICON, PROFICIENCY_ICON } from '../components/skillIcons';
import { SheetCharacterContext, useHeldEntries, withHeld } from '@/hooks/useHeldEntries';
import { pickerSubtitle, SpellPicker } from '../components/LibraryPicker';
import ListChoice from '../components/ListChoice';
import { FeatDetails, FeatSelect, type FeatFacts } from '@/components/character/builder/improvements';
import { feat as featEntry, featBonus, type BuilderFeat } from '@/utils/characterBuilder';
import VersionSelect from '@/components/character/builder/VersionSelect';
import { pickedRow, rowVersions, sameName, type OnePerName } from '@/utils/onePerName';
import { speciesNamesOf } from '@/utils/featPrerequisite';
import type { FeatRow } from '@/types/characterOptions';
import Markdown from '@/components/common/Markdown';
import '@/styles/note-markdown.css';
import RuleText from '@/components/ui/RuleText';

const ABILITIES: Ability[] = ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'];
const SHORT: Record<Ability, string> = { strength: 'STR', dexterity: 'DEX', constitution: 'CON', intelligence: 'INT', wisdom: 'WIS', charisma: 'CHA' };
/** Text boxed on its capitals, so it centres on them. */
const TRIM = '[text-box:trim-both_cap_alphabetic]';
/** A label's symbol: a line icon, or an ability's own. */
/** `size`: for a glyph whose own size beats a size class. */
type LabelIcon = ComponentType<{ className?: string; size?: number; 'aria-hidden'?: 'true' }>;
const abilityIcon = (ability: Ability): LabelIcon => function Icon({ className, size }) { return <AbilityIcon ability={ability} size={size} className={className} />; };
/** One symbol per ability, shared with the character builder. */
export const ABILITY_ICONS: Record<Ability, LabelIcon> = {
  strength: abilityIcon('strength'), dexterity: abilityIcon('dexterity'), constitution: abilityIcon('constitution'),
  intelligence: abilityIcon('intelligence'), wisdom: abilityIcon('wisdom'), charisma: abilityIcon('charisma'),
};
const signed = (n: number) => (n >= 0 ? `+${n}` : `−${-n}`);

/** SRD 5.1 "Multiclassing", Prerequisites (utils/rules/tableRules.ts): every ability listed, 13 or higher; Fighter either. The campaign's table rule decides whether they bind. */
export const PREREQUISITES: Readonly<Record<string, { all?: readonly Ability[]; any?: readonly Ability[] }>> = MULTICLASS_PREREQUISITES;

type StepId = 'split' | 'class' | 'hp' | 'features' | 'asi' | 'spells' | 'summary';
/** The short word of a step (rail, track, footer) and its symbol; STEP_TITLES says what it is about. */
const STEP_LABELS: Record<StepId, string> = { split: 'Classes', class: 'Class', hp: 'Hit points', features: 'Features', asi: 'Abilities', spells: 'Spells', summary: 'Summary' };
const STEP_ICONS: Record<StepId, ComponentType<{ className?: string }>> = { split: Users, class: ClassSymbol, hp: Heart, features: Star, asi: AbilitiesSymbol, spells: SpellsSymbol, summary: ClipboardList };
function StepIcon({ of }: { of: StepId }) {
  const Icon = STEP_ICONS[of];
  return <Icon className="size-[1.0625rem]" />;
}

const STEP_TITLES: Record<StepId, string> = {
  split: 'Confirm the classes', class: 'Class', hp: 'Hit points', features: 'New features', asi: 'Ability scores or feat',
  spells: 'Spells', summary: 'Summary',
};
const SKIPPABLE: ReadonlySet<StepId> = new Set(['features', 'asi', 'spells']);

/**
 * − number +, its label above; no number yet: a dash that the first press replaces with the lowest.
 * With `start` the number can be typed, and both buttons count from `start`, shown muted until then.
 */
function Stepper({ label, heading = label, value, start, min, max, onChange }: {
  label: string; heading?: string; value: number | undefined; start?: number; min: number; max: number; onChange: (n: number) => void;
}) {
  // What is being typed, shown while the field has the focus: it may be empty on the way to another number.
  const [draft, setDraft] = useState<string | null>(null);
  const from = value ?? start;
  const step = (by: number) => { setDraft(null); onChange(from === undefined ? min : Math.min(max, Math.max(min, from + by))); };
  return (
    <div className="flex flex-col items-center gap-3">
      <div className={cn(TRIM, 'text-sm font-semibold text-ink')}>{heading}</div>
      <div className="flex items-center gap-2">
        <Button type="button" variant="soft" iconOnly aria-label={`Lower ${label.toLowerCase()}`} disabled={from === undefined || from <= min} onClick={() => step(-1)}>
          <Minus className="size-5" aria-hidden="true" />
        </Button>
        {start === undefined ? <output aria-live="polite" className={cn(NUMBER_BOX, 'grid h-11 w-16 place-items-center')}><span className={TRIM}>{value ?? '–'}</span></output> : (
          <input type="text" inputMode="numeric" aria-label={label} className={cn(NUMBER_BOX, 'h-11 w-16 text-center placeholder:text-ink-muted')} placeholder={String(start)} value={draft ?? value ?? ''}
            onFocus={(e) => e.target.select()} onBlur={() => setDraft(null)}
            onChange={(e) => {
              const typed = e.target.value.replace(/\D/g, '');
              if (Number(typed) > max) return;
              setDraft(typed);
              if (Number(typed) >= min) onChange(Number(typed));
            }} />
        )}
        <Button type="button" variant="soft" iconOnly aria-label={`Raise ${label.toLowerCase()}`} disabled={from !== undefined && from >= max} onClick={() => step(1)}>
          <Plus className="size-5" aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}

interface Gain { key: string; icon: LabelIcon; label: ReactNode; was?: ReactNode; now: ReactNode; /** The figure that matters most. */ lilac?: boolean }

/** What the level gives, a row each: symbol, name, the new figure in one column and the old one before it where it changes. */
function Gains({ rows }: { rows: Gain[] }) {
  return (
    <div data-row-air="" className="flex flex-col divide-y divide-hairline [.group-head+&]:-mt-3 [.group-note+&]:-mt-3">
      {rows.map(({ key, icon: Icon, label, was, now, lilac }) => (
        <div key={key} className="flex items-center gap-3 py-3">
          {/* A slot 18 px tall, about a symbol's ink, so every row has 12 px above and below what one sees. A die takes its size as `size`. */}
          <span className="flex h-[1.125rem] w-5 shrink-0 items-center justify-center"><Icon size={18} className="size-5 shrink-0 text-ink-secondary" aria-hidden="true" /></span>
          <div className={cn(TRIM, 'min-w-0 flex-1 text-base leading-6 text-ink')}>{label}</div>
          <div className="flex shrink-0 items-baseline gap-1.5 whitespace-nowrap text-base lining-nums">
            {was !== undefined && was !== now && <span className={cn(TRIM, 'text-ink-muted')}>{was} →</span>}
            <span className={cn(TRIM, 'min-w-10 text-center font-bold', lilac ? 'text-brand-ink' : 'text-ink')}>{now}</span>
          </div>
        </div>
      ))}
    </div>
  );
}

const CAP = '[text-box:trim-both_cap_alphabetic]';
const dieIcon = (faces: number): LabelIcon => function Icon({ className, size = 20 }) { return <DieIcon face={faces as DieFace} size={size} className={className} />; };
const ring = (icon: typeof Star) => <SymbolDisc icon={icon} ring={CHOICE_RING} className="size-10" />;
/** A head symbol with its view box cut, so it is as large to the eye as the others; `stroke` keeps its line at 1.5 px. */
const cut = (Icon: LucideIcon, viewBox: string, stroke: number) => forwardRef<SVGSVGElement, { className?: string }>(function Cut({ className }, ref) {
  return <Icon ref={ref} viewBox={viewBox} strokeWidth={stroke} className={className} aria-hidden="true" />;
}) as unknown as LucideIcon;
const LevelIcon = cut(ChevronsUp, '4.9 4.9 14.2 14.2', 1.2);
const PlusIcon = cut(Plus, '3.6 3.6 16.8 16.8', 1.4);
const SwapIcon = cut(ArrowLeftRight, '1.2 1.2 21.6 21.6', 1.8);
/** "1st level slots", the ordinals in one slot, as wide as the widest, so the words stand under each other. */
const slotsLabel = (level: number) => `${ORDINAL[level - 1]} level slots`;

export interface LevelUpWizardProps {
  character: Character;
  onClose: () => void;
  /** The character as saved with the new level. `bonusesKept`: the abilities whose increase the server did not take. */
  onApplied: (character: Character, bonusesKept?: string[]) => void;
  /** The campaign's edition, for the slot rules; 2014 where absent. */
  edition?: string;
  /** What each score is made of (ScoreParts): the improvement then shows it before and after. The sheet's own where left out. */
  parts?: ScorePartsOf;
  /** Draws a class's ring on the class step in place of the builder's own marks. */
  Ring?: typeof ClassRing;
  /** The class chosen as it opens; the player may still take another. */
  className?: string;
}

type ScorePartsOf = Partial<Record<Ability, ScorePart[]>>;

export default function LevelUpWizard(props: LevelUpWizardProps) {
  return <SheetCharacterContext.Provider value={props.character.id}><Wizard {...props} /></SheetCharacterContext.Provider>;
}

function Wizard({ character, onClose, onApplied, edition, parts: given, Ring, className }: LevelUpWizardProps) {
  const sheet = character.data as FifthEditionCharacterData;
  const parts: ScorePartsOf | undefined = given ?? (sheet.scoreParts && Object.fromEntries(Object.entries(sheet.scoreParts).map(([a, { bonuses }]) => [a, partRows(bonuses)])));
  const campaignId = character.campaignId;
  const listQuery = useQuery({
    queryKey: ['campaign-classes', campaignId],
    queryFn: () => api.listCampaignClasses(campaignId!),
    enabled: !!campaignId,
  });
  // A class the sheet has stays its own to level in, also where the lists leave it out as DM only.
  const dmOnly = useHeldEntries();
  const library: ClassListRow[] = useMemo(() => withHeld(listQuery.data?.classes ?? [], dmOnly?.classes), [listQuery.data, dmOnly]);
  // The campaign's optional rules (Campaign.optionalRules): without Feats no feat in place of the improvement, without Multiclassing no new class.
  // shortcut: kept by the wizard and the builder only; the server saves a sheet with a feat or a second class all the same. Refuse it there if a player edits round it.
  const shownCampaign = useOptionalCampaign()?.campaign;
  const optional = optionalRulesOf(shownCampaign?.id === campaignId ? shownCampaign?.optionalRules : character.campaign?.optionalRules);
  // The table rules (Campaign.rules, utils/rules/tableRules.ts): how a level's hit points are taken, and whether a new class asks for its ability scores. The server judges the saved level-up by them too.
  const table = tableRulesOf(shownCampaign?.id === campaignId ? shownCampaign?.rules : character.campaign?.rules);
  // The DM can always level up (the server lets the DM through): the table's hit point and class rules bind the players.
  const isGm = useOptionalCampaign()?.userRole === 'GM';
  const hpWays = levelUpHpWays(isGm ? 'choose' : table.levelUpHp);
  const subclassRows: SubclassListRow[] = useMemo(() => withHeld(listQuery.data?.subclasses ?? [], dmOnly?.subclasses), [listQuery.data, dmOnly]);

  const needsSplit = !sheet.classes?.length;
  const [split, setSplit] = useState<FifthEditionClassLevel[] | null>(null);
  const proposed = useMemo(() => (library.length ? proposeClassSplit(sheet, library) : null), [sheet, library]);
  const classes: FifthEditionClassLevel[] = useMemo(() => (needsSplit ? split ?? proposed?.classes ?? [] : sheet.classes!), [needsSplit, split, proposed, sheet.classes]);
  // Without Multiclassing a character with a class levels in its own classes only.
  const offered = useMemo(() => (optional.multiclassing || classes.length === 0 ? library : library.filter((c) => classes.some((x) => sameName(x.name, c.name)))), [optional.multiclassing, library, classes]);

  const [classId, setClassId] = useState<string | null>(null);
  const [subclassName, setSubclassName] = useState('');
  const [subclassSource, setSubclassSource] = useState<string>();
  const [pickedHpMode, setHpMode] = useState<'average' | 'roll'>('average');
  // A rule that allows one way only sets it, whatever was picked.
  const hpMode: 'average' | 'roll' = !hpWays.average ? 'roll' : !hpWays.roll ? 'average' : pickedHpMode;
  const [roll, setRoll] = useState(1);
  // A roll counts once it is made, here or at the table: a rule that leaves only the roll starts without one.
  const [rolled, setRolled] = useState(false);
  const [chosenImprovement, setImprovement] = useState<ImprovementMode>('two');
  const improvement: ImprovementMode = chosenImprovement === 'feat' && !optional.feats ? 'two' : chosenImprovement;
  const [points, setPoints] = useState<Partial<Record<Ability, number>>>({});
  const [feat, setFeat] = useState<BuilderFeat | null>(null);
  // `lesson`: the feature whose lesson a spell was picked for; it goes with that feature.
  const [spells, setSpells] = useState<LevelPick[]>([]);
  // The class list chosen for a lesson that offers several, by the feature's name.
  const [listOf, setListOf] = useState<Record<string, string>>({});
  const [grantPicks, setGrantPicks] = useState<GrantPicks>({});
  // Earlier subclass features offered with this level that the player unticked.
  const [declined, setDeclined] = useState<string[]>([]);
  // Picks of the features this level brings, saved with it (utils/featureChoices).
  const [featurePicks, setFeaturePicks] = useState<FeaturePicks>({});
  const [skipped, setSkipped] = useState<ReadonlySet<StepId>>(new Set());
  const [stepIndex, setStepIndex] = useState(0);
  /** The spells as the library picker opened over them, which its Cancel gives back; null while it is closed. */
  const [spellsBefore, setSpellsBefore] = useState<typeof spells | null>(null);
  /** The picker shows every spell, not what the class and its lessons offer: the class's own stand in the step's list then. */
  const [anySpell, setAnySpell] = useState(false);
  // The known spell given up and its successor; `replacing` is the row the picker is open for.
  const [replaced, setReplaced] = useState<LevelUpChoices['replaceSpell']>();
  const [replacing, setReplacing] = useState<{ index: number; name: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  // The class levelled: the one chosen, else the character's own when it has one.
  const ownRow = classes.length === 1 ? library.find((c) => sameName(c.name, classes[0].name)) : undefined;
  const classRow = offered.find((c) => c.id === classId) ?? (className ? offered.find((c) => sameName(c.name, className)) : undefined) ?? ownRow;
  const detailQuery = useQuery({
    queryKey: ['campaign-class', campaignId, classRow?.id],
    queryFn: () => api.getCampaignClass(campaignId!, classRow!.id),
    enabled: !!campaignId && !!classRow,
  });
  const cls: LibraryClass | undefined = detailQuery.data ?? classRow;
  const current = classRow ? classes.find((c) => sameName(c.name, classRow.name)) : undefined;
  const subclassOptions = classRow ? subclassRows.filter((s) => sameName(s.className, classRow.name)) : [];
  // Of a subclass several books tell differently, the one the character was built with (never silently another), or the one chosen now.
  const ofSheet = <T extends SubclassListRow>(list: ReadonlyArray<OnePerName<T>> | undefined, sameNamed: readonly T[] = []): T[] => (list ?? []).map((s) => {
    const held = classes.find((c) => sameName(c.name, s.className) && !!c.subclass && sameName(c.subclass, s.name));
    return held
      ? heldSubclassRow([...rowVersions<T>(s), ...sameNamed.filter((r) => sameName(r.name, s.name))], sheet, s.name, held.level)!
      : pickedRow<T>([s], { name: s.name, source: sameName(s.name, subclassName) ? subclassSource : undefined })!;
  });
  const detailSubclasses = ofSheet(detailQuery.data?.subclasses, detailQuery.data?.sameNamed);
  const subclass = detailSubclasses.find((s) => sameName(s.name, subclassName));
  const heldSubclass = detailSubclasses.find((s) => !!current?.subclass && sameName(s.name, current.subclass));
  // A subclass that casts where its class does not (a third caster): the one the sheet has, else the one chosen now.
  const castingSubclass = heldSubclass ?? ofSheet(subclassOptions).find((s) => current?.subclass && sameName(s.name, current.subclass)) ?? (!current?.subclass ? subclass : undefined);
  const castCls = cls && withSubclassCasting(cls, castingSubclass);
  const preview = useMemo(() => {
    if (!castCls) return null;
    try { return levelPreview(sheet, castCls, needsSplit ? classes : undefined); } catch { return null; }
  }, [sheet, castCls, classes, needsSplit]);

  // +1 to two scores or +2 to one: whole only once both points are placed.
  const placed = Object.entries(points).filter(([, n]) => n) as Array<[Ability, number]>;
  const pointsPlaced = placed.reduce((sum, [, n]) => sum + n, 0);
  const asi: LevelUpChoices['asi'] = preview?.asi && improvement !== 'feat' && !skipped.has('asi') && pointsPlaced === 2
    ? Object.fromEntries(placed) : undefined;
  // The library's feats and species (the builder's query); without them a feat of one's own is still possible.
  const options = useQuery({ queryKey: ['character-options', campaignId ?? 'instance'], queryFn: () => api.listCampaignCharacterOptions(campaignId ?? null), enabled: !!preview?.asi && optional.feats }).data;
  const feats = options?.feats ?? [];
  // A library feat that raises one of several abilities is not chosen until the ability is.
  const abilityOpen = !!feat && (pickedRow(feats, feat.id ? feat : null)?.data.abilityBonus?.from.length ?? 0) > 1 && !featBonus(feat, feats);
  // The instance's mappings, read before the SRD table; the SRD table alone while they load or if the read fails.
  const mappings = useFeatureMappingsQuery().data;
  const rows = mappings ?? [];
  // The campaign's spells, for the always-prepared spells a feature gives (Domain Spells): their level, ritual and concentration. The level-up works without them.
  const spellLibrary = useCampaignSpellsQuery(campaignId ?? null, !!campaignId).data;
  const base: LevelUpChoices | null = cls ? {
    cls,
    ...(subclass && preview?.subclassDue ? { subclass } : {}),
    hp: hpMode === 'average' ? 'average' : { roll },
    ...(asi ? { asi } : {}),
    ...(preview?.asi && improvement === 'feat' && feat?.name.trim() && !skipped.has('asi') ? { feat: { ...featEntry(feat, feats), asi: featBonus(feat, feats) } } : {}),
    lists: listOf,
    ...(needsSplit ? { classes } : {}),
    library,
    // The class's subclasses read whole stand first: the list's rows have no texts, and a later level writes the features' texts from these.
    subclasses: [...detailSubclasses, ...ofSheet(subclassRows)],
    ...(edition ? { edition } : {}),
    ...(mappings ? { mappings } : {}),
    ...(spellLibrary?.length ? { spellLibrary } : {}),
    ...(declined.length ? { declined } : {}),
    ...(Object.keys(grantPicks).length ? { grantPicks } : {}),
  } : null;

  // Spells a new feature lets the character pick (Bonus Cantrip), offered in the spell step; the cantrips it gives outright the level-up adds itself.
  const lessons = (() => {
    if (!base) return [];
    try { return learnOffers(sheet, base).filter((o) => o.pick); } catch { return []; }
  })();
  // A lesson's spells count only while its feature is gained (not after another feat, the points instead, or Skip).
  const picked = spells.filter((s) => !s.lesson || lessons.some((o) => o.feature === s.lesson));
  const isPicked = (spell: string) => picked.some((x) => sameName(x.name, spell));
  // New spells are the levelled class's: up to its own table's highest level, slots above that being for upcasting only; a class that casts nothing goes by the sheet's.
  const ownSpellLevel = castCls && preview ? highestSpellLevelFor({ kind: castCls.progression.casterKind, level: preview.classLevel }, slotEditionOf(edition)) : 0;
  // A replacement chosen for another class, or of a level this class has no slot for, is not the new choice's.
  const replaceable = castCls ? replaceableSpells(sheet, castCls.name, needsSplit ? classes : undefined) : [];
  const swap = replaced && replaced.spell.level <= ownSpellLevel && replaceable.some((r) => r.index === replaced.index && r.spell.name === replaced.name) ? replaced : undefined;
  // The sheet's spells for this class (one held through another class or a feat may be learned for it): not offered or written in again.
  const held = (sheet.spellcasting?.spells ?? []).filter((x) => !castCls || isSpellOfClass(needsSplit ? { ...sheet, classes } : sheet, x, castCls.name));
  const onSheet = (spell: string) => [...held.map((x) => x.name), ...(sheet.spellcasting?.cantrips ?? [])].some((x) => sameName(x, spell));
  // A class of some schools only (`spellSchools`): how many spells of another school this level still lets it learn.
  const schools = castCls?.progression.spellSchools;
  const schoolOf = (spell: string) => spellLibrary?.find((x) => sameName(x.name, spell))?.school;
  const freeSchool = preview && schools?.freeAt?.includes(preview.classLevel) ? 1 : 0;
  const outside = (list: Array<{ name: string; level: number; lesson?: string }>) => list.filter((s) => !s.lesson && outsideSchools(schools, { level: s.level, school: schoolOf(s.name) })).length;
  const freeLeft = freeSchool - outside([...picked, ...(swap && !outsideSchools(schools, { level: swap.spell.level, school: schoolOf(swap.name) }) ? [swap.spell] : [])]);
  const choices: LevelUpChoices | null = base && { ...base, ...(picked.length && !skipped.has('spells') ? { spells: picked } : {}), ...(swap && !skipped.has('spells') ? { replaceSpell: swap } : {}) };

  // What the engine makes of the choices so far, for every step and the summary; cheap, so worked out each render.
  const prepared = (() => {
    if (!choices) return null;
    try {
      const { entry, offers, hpParts } = prepareLevelUpWithOffers(sheet, choices);
      const levelled = applyLevelUp(sheet, entry);
      const { sheet: after, changes, kept, leftOut } = withPicks(levelled, rows, featurePicks);
      // What the level opens is read without the picks; how it stands, with them.
      const views = sheetChoices(after, rows);
      const opened = levelUpChoices(sheet, levelled, rows).flatMap((o) => views.filter((v) => v.feature === o.feature).map((v) => ({ ...v, swapOffered: o.swapOffered })));
      return { entry, offers, hpParts, after, choiceChanges: changes, picks: kept, leftOut, opened, error: null };
    } catch (err) {
      return { entry: null, offers: [] as GrantOffer[], hpParts: [] as HpPart[], after: null, choiceChanges: [] as ChoiceChange[], picks: featurePicks, leftOut: [] as string[], opened: [] as OpenedChoice[], error: err instanceof Error ? err.message : 'This level-up cannot be worked out.' };
    }
  })();

  // A feat's own choices (skills, a tool) are asked for where the feat is taken, not in the features step before it.
  const featOffer = (o: { feature: string }) => !!choices?.feat && sameName(o.feature, choices.feat.name);

  const picks = lessons.map((o) => offerFromList(o, listOf[o.feature], featOffer(o)));
  // A pick from a class's list (Bonus Cantrip: druid) narrows the picker to that list, with the levelled class's own beside it for the spells the class itself learns.
  const pickLists = [...new Set(picks.flatMap((o) => (o.pick?.list ? [o.pick.list.trim().toLowerCase()] : [])))];
  const spellLists = pickLists.length && castCls ? [...new Set([...pickLists, ...(castCls.progression.casterKind !== 'none' ? [castCls.name.trim().toLowerCase()] : [])])] : undefined;
  const caster = !!castCls && (castCls.progression.casterKind !== 'none' || slotChips(sheet).length > 0 || picks.length > 0);
  const ownIds = spellLibrary && castCls && castCls.progression.casterKind !== 'none' ? classPickerIds(spellLibrary, castCls.name, prepared?.after ?? sheet) : undefined;
  const anyList = picks.some((o) => !o.pick!.list);
  const spellLevelLimit = castCls?.progression.casterKind === 'none' ? highestSlot(prepared?.after ?? sheet) : ownSpellLevel;
  // A lesson's spell may be of a higher level than the class learns (a feat's 1st-level spell for a Fighter).
  const pickerLevel = Math.max(spellLevelLimit, ...picks.map((o) => o.pick!.level));
  // The class's whole list as the sheet stands after the level, where the library names one: the step chooses from it (ClassSpellList).
  const spellList = (() => {
    const after = prepared?.after;
    if (stepIndex !== (needsSplit ? 5 : 4) || !cls || !after || !spellLibrary) return null;
    const rules = { classes: [cls, ...library], subclasses: base?.subclasses, mappings: rows, edition };
    const { classes: lists, others } = openSpells(after, spellLibrary, rules);
    const mine = lists.find((c) => c.listed && sameName(c.name, cls.name));
    const gain = mine && spellGain(needsSplit ? { ...sheet, classes } : sheet, after, mine.name, rules);
    return gain ? { cls: mine, others, gain, sheet: after } : null;
  })();
  /** A class that prepares from its list has a spell ready that it takes here. */
  const readied = (level: number, forLesson = false) => (spellList?.cls.way === 'list' && level > 0 && !forLesson ? { prepared: true } : {});
  const steps: StepId[] = [
    ...(needsSplit ? ['split' as const] : []),
    // Always the same steps, so "Step N of M" never changes; a step the class does not need says so.
    'class', 'hp', 'features', 'asi', 'spells', 'summary',
  ];
  const step = steps[Math.min(stepIndex, steps.length - 1)];
  const notNeeded = step === 'asi' && !preview?.asi ? 'No ability improvement or feat at this level.'
    : step === 'spells' && !caster ? `Not needed: ${classRow?.name ?? 'this class'} casts no spells at this level.`
      : null;
  const splitTotal = classes.reduce((sum, c) => sum + c.level, 0);
  const splitReady = classes.length > 0 && splitTotal === sheet.level && classes.every((c) => c.level > 0 && c.name.trim());
  // A new class asks for its ability scores and those of the classes held, where the campaign enforces them (SRD 5.1, Multiclassing).
  const minimumsUnmet = !isGm && !!classRow && !mayTakeClass(sheet, classRow.name, table, library, classes);
  const subclassMissing = !!preview?.subclassDue && subclassOptions.length > 0 && !subclassName;
  const canNext = step === 'split' ? splitReady
    : step === 'class' ? !!classRow && !!preview && !subclassMissing && !minimumsUnmet
      : step === 'hp' ? hpMode === 'average' || rolled
      : notNeeded ? true
      : step === 'asi' ? improvement === 'feat' ? !!feat?.name.trim() && !abilityOpen : !!asi
        : true;
  // What holds Next, said over the footer; while the class still loads nothing is missing.
  const missing = canNext ? undefined
    : step === 'class' ? !classRow ? 'Choose a class first.'
      : minimumsUnmet ? `${classRow.name} needs higher ability scores in this campaign.`
        : subclassMissing ? `Choose the ${classRow.progression.subclassTitle ?? 'subclass'} first.` : undefined
      : step === 'hp' ? `Roll the hit die${hpWays.average ? ', enter a roll, or take the average' : ' or enter a roll'} first.`
        : step === 'asi' ? improvement === 'feat' ? 'Choose a feat and its ability first, or skip this step.' : 'Choose the scores to raise first, or skip this step.'
          : undefined;

  const go = (delta: number) => { setProblem(null); setStepIndex((i) => Math.max(0, Math.min(steps.length - 1, i + delta))); };
  const skip = () => { setSkipped((s) => new Set(s).add(step)); go(1); };
  const next = () => { setSkipped((s) => { const n = new Set(s); n.delete(step); return n; }); go(1); };

  const apply = async () => {
    if (!choices) return;
    setSaving(true);
    setProblem(null);
    try {
      // Prepared again from the character as stored now, and saved with the version it was read at.
      const { character: fresh } = await api.getCharacter(character.id);
      const freshSheet = fresh.data as FifthEditionCharacterData;
      let data: FifthEditionCharacterData;
      try {
        const entry = prepareLevelUp(freshSheet, needsSplit && freshSheet.classes?.length ? { ...choices, classes: undefined } : choices);
        data = settleDerivedStats(applyLevelUp(freshSheet, entry));
      } catch (err) {
        // The engine's own reason: the sheet changed under the choices ("Hex cannot be replaced at this level.").
        setProblem(err instanceof Error ? err.message : 'This level-up cannot be worked out.');
        return;
      }
      const picks = prepared?.choiceChanges ?? [];
      const { character: saved, scoreBonusesKept } = await api.updateCharacter(character.id, { data, ...(picks.length && { choiceChanges: picks }), updatedAt: fresh.updatedAt });
      onApplied(saved, scoreBonusesKept);
    } catch (err) {
      setProblem(
        apiErrorStatus(err) === 409 ? 'The character was changed while you applied. Your choices are kept: apply again.'
          : apiErrorMessage(err) ?? 'The level-up could not be saved. Try again.',
      );
    } finally {
      setSaving(false);
    }
  };

  // The class table's counts before this level (none before a new class's first), to say what the level adds.
  const earlier = preview ? castCls?.progression.levels[preview.classLevel - 2] : undefined;
  const known = { cantrips: earlier?.cantripsKnown ?? 0, spells: earlier?.spellsKnown ?? 0 };
  const name = sheet.characterName || character.name;
  const nextLevel = sheet.level + 1;
  const classLevel = (current?.level ?? 0) + 1;
  const blocked = !campaignId ? 'This character is in no campaign, and the class library is a campaign\'s. Add the character to a campaign to level up here, or change the sheet by hand.'
    : sheet.level >= MAX_LEVEL ? `${name} is at level ${MAX_LEVEL}, the highest.`
      : listQuery.isError ? apiErrorMessage(listQuery.error) ?? 'The class library could not be loaded.'
        : !listQuery.isLoading && library.length === 0 ? 'The campaign\'s class library is empty. An administrator can import the SRD classes from the Spell Library\'s import menu.'
          : null;

  if (blocked || listQuery.isLoading) {
    return (
      <Modal
        icon={LevelIcon}
        open
        onClose={onClose}
        title="Level up"
        fitContent
        phoneSheet
        panelClassName="max-w-[58.75rem] border-float-edge bg-surface px-u16 pb-u16 pt-u8 sm:pt-u16 sm:rounded-2xl"
      >
        <p className="text-sm text-ink-muted [text-box:trim-start_cap_alphabetic] not-supports-[text-box:trim-start_cap_alphabetic]:-mt-[.3125rem]">{blocked ?? 'Loading the class library.'}</p>
      </Modal>
    );
  }

  const current1 = Math.min(stepIndex, steps.length - 1);
  return (
    <BooksOf.Provider value={campaignId ?? null}>
      <StepFrame
        title="Level up"
        icon={LevelIcon}
        steps={steps.map((id) => ({ id, label: STEP_LABELS[id], title: STEP_TITLES[id], icon: <StepIcon of={id} /> }))}
        index={current1}
        marks={steps.map((id, i) => (i >= current1 ? undefined : skipped.has(id) ? 'skipped' as const : 'done' as const))}
        facts={[name, `Level ${sheet.level} → ${nextLevel}`, classRow ? `${classRow.name} ${classLevel}` : 'Class']}
        // Back only: a step ahead is reached through Next, which holds what a step requires.
        onStep={(i) => { if (i < current1) go(i - current1); }}
        backOnly
        onNext={step === 'summary' ? () => void apply() : next}
        onSkip={SKIPPABLE.has(step) ? skip : undefined}
        nextDisabled={step === 'summary' ? !prepared?.entry : !canNext}
        finish={`Advance to level ${nextLevel}`}
        finishing="Saving"
        problem={problem ?? (step !== 'split' ? prepared?.error ?? undefined : undefined)}
        note={missing ?? (step !== 'split' && prepared ? leftOutNote(prepared.leftOut) : undefined)}
        busy={saving}
        unsaved={!!split || !!classId || !!subclassName || rolled || !!feat || spells.length > 0 || !!replaced || declined.length > 0 || [points, grantPicks, featurePicks].some((p) => Object.keys(p).length > 0)}
        onClose={() => { if (!saving) onClose(); }}
      >
        {step === 'split' && (
          <SplitStep
            sheet={sheet}
            library={library}
            subclasses={subclassRows}
            classes={classes}
            unmatched={proposed?.unmatched ?? []}
            total={splitTotal}
            onChange={setSplit}
          />
        )}
        {step === 'class' && (
          <ClassStep
            Ring={Ring}
            enforced={table.multiclassMinimums}
            own={classMinimums(library)}
            bound={table.multiclassMinimums && !isGm}
            mappings={rows}
            sheet={sheet}
            library={offered}
            classes={classes}
            selected={classRow}
            detail={detailQuery.data}
            preview={preview}
            subclassOptions={subclassOptions}
            subclassName={subclassName}
            subclassId={subclass?.id}
            onSubclass={(n, source) => { setSubclassName(n); setSubclassSource(source); setReplaced(undefined); setFeaturePicks((p) => withoutPicksOf(p, 'subclass')); }}
            // An exchange or a pick made for the class before is none of the new one's.
            onSelect={(id) => { setClassId(id); setDeclined([]); setSubclassName(''); setRoll(1); setRolled(false); setFeaturePicks({}); }}
          />
        )}
        {step === 'hp' && cls && (
          <HpStep sheet={sheet} cls={cls} mode={hpMode} roll={roll} onMode={setHpMode} onRoll={(n) => { setRoll(n); setRolled(true); }} rolled={rolled} rule={isGm ? 'choose' : table.levelUpHp} gain={prepared?.entry?.hpGain} parts={prepared?.hpParts ?? []} after={prepared?.after?.hp?.maximum} />
        )}
        {step === 'features' && cls && preview && (
          <FeaturesStep cls={detailQuery.data ?? cls} name={classRow?.name ?? ''} subclass={heldSubclass ?? subclass} preview={preview} existingSubclass={current?.subclass} feat={choices?.feat} loading={detailQuery.isLoading}
            fromSubclass={heldSubclass ?? subclass ? subclassFeaturesGained(sheet, (heldSubclass ?? subclass)!, preview.classLevel, !!current?.subclass, rows) : []}
            declined={declined} onDecline={(feature, out) => setDeclined((all) => (out ? [...all, feature] : all.filter((n) => n !== feature)))}
            offers={(prepared?.offers ?? []).filter((o) => !featOffer(o))} onPick={(id, names) => setGrantPicks((p) => ({ ...p, [id]: names }))}
            choices={prepared?.opened ?? []} sheet={prepared?.after} rows={rows} campaignId={campaignId ?? null} onSteps={(feature, steps) => setFeaturePicks((p) => addPicks(prepared?.picks ?? p, feature, steps))} />
        )}
        {notNeeded && <StepColumns><p className={PROSE}>{notNeeded}</p></StepColumns>}
        {step === 'asi' && !notNeeded && (
          <AsiStep
            parts={parts}
            gained={classRow && { source: `${classRow.name} ${classLevel}`, symbol: Ring ? <Ring name={classRow.name} /> : <ClassRing name={classRow.name} /> }}
            sheet={sheet}
            after={prepared?.after ?? null}
            mode={improvement}
            onMode={(m) => { setImprovement(m); setPoints({}); }}
            points={points}
            onPoints={setPoints}
            placed={pointsPlaced}
            feat={feat}
            onFeat={setFeat}
            feats={feats}
            facts={{ sheet, species: speciesNamesOf(options?.species ?? []) }}
            offers={(prepared?.offers ?? []).filter(featOffer)}
            onPick={(id, names) => setGrantPicks((p) => ({ ...p, [id]: names }))}
            featsAllowed={optional.feats}
          />
        )}
        {step === 'spells' && !notNeeded && (
          <SpellsStep
            campaignId={campaignId}
            before={sheet}
            after={prepared?.after ?? null}
            className={prepared?.entry?.className}
            preview={preview}
            onSheet={onSheet}
            known={known}
            spells={picked}
            onChange={setSpells}
            list={spellList}
            onTop={picksOnTop(picks, picked, (s) => spellLibrary?.find((x) => x.id === s.librarySpellId)?.classes)}
            add={(s) => setSpells([...picked, { ...s, ...readied(s.level) }])}
            onPick={(any) => { setSpellsBefore(spells); setAnySpell(!!any); }}
            maxLevel={pickerLevel}
            offers={picks.map((o) => `${offerLine(o.feature, o.pick!)}.`)}
            counted={picks.every((o) => o.pick!.withinKnown)}
            lists={picks.flatMap((o) => (o.pick!.lists ? [{ feature: o.feature, value: o.pick!.list!, options: o.pick!.lists }] : []))}
            // The spells picked from the old list go with it, and no other lesson's.
            onList={(feature, list) => { setListOf((l) => ({ ...l, [feature]: list })); setSpells((all) => all.filter((s) => s.lesson !== feature)); }}
            replaceable={replaceable.map((r) => r.spell)}
            swap={swap}
            onReplace={(at) => setReplacing({ index: replaceable[at].index, name: replaceable[at].spell.name })}
            onKeep={() => setReplaced(undefined)}
          />
        )}
        {step === 'summary' && <SummaryStep className={classRow?.name ?? ''} die={classRow?.progression.hitDie ?? 8} sheet={sheet} prepared={prepared} skipped={skipped} spellsKnown={preview?.spellsKnown === undefined ? undefined : { was: known.spells, now: preview.spellsKnown }} />}
      </StepFrame>

      {replacing && campaignId && castCls && (
        <SpellPicker
          campaignId={campaignId}
          title={`Replace ${replacing.name}`}
          subtitle={pickerSubtitle(name, sheet)}
          phoneSheetHandle={false}
          minLevel={1}
          maxLevel={ownSpellLevel}
          // The add picker's list: the class's, what a feature adds and the spells on no list, or everything where no spell names the class.
          // The one given up may be of any school, and then so may what takes its place.
          only={spellLibrary && new Set(spellLibrary.filter((x) => !onSheet(x.name) && (!ownIds || ownIds.has(x.id))
            && (outsideSchools(schools, { level: 1, school: schoolOf(replacing.name) }) || freeSchool > outside(picked) || !outsideSchools(schools, x))).map((x) => x.id))}
          onClose={() => setReplacing(null)}
          onPick={(s) => {
            if (picked.some((x) => sameName(x.name, s.name))) return { refused: `${s.name} is chosen already.` };
            setReplaced({ ...replacing, spell: { name: s.name, level: s.level, ritual: s.ritual, concentration: s.concentration, librarySpellId: s.id } });
            setReplacing(null);
            return `${s.name} replaces ${replacing.name}.`;
          }}
        />
      )}

      {spellsBefore && campaignId && (
        <SpellPicker
          campaignId={campaignId}
          subtitle={pickerSubtitle(name, sheet)}
          phoneSheetHandle={false}
          maxLevel={anySpell ? 9 : pickerLevel}
          // One level to pick from opens at it; "up to" a higher one (Magical Secrets) opens at all of them.
          initialLevel={!anySpell && picks.length === 1 && picks[0].pick!.level <= 1 ? picks[0].pick!.level : undefined}
          classLists={anySpell ? undefined : spellLists}
          rowState={(s) => (isPicked(s.name) ? { chosen: true } : onSheet(s.name) || (swap && sameName(swap.spell.name, s.name)) ? { disabled: true, action: onSheet(s.name) ? 'On sheet' : 'Chosen' } : {})}
          toggles={{ onUnpick: (s) => setSpells(picked.filter((x) => !sameName(x.name, s.name))) }}
          // The class's list, what a feature adds and the spells on no list; a lesson from any list (Magical Secrets) opens them all.
          only={anySpell ? undefined : spellLibrary && new Set(spellLibrary.filter((x) => !onSheet(x.name) && (!ownIds || anyList || ownIds.has(x.id) || !!x.classes?.some((c) => spellLists?.includes(c.trim().toLowerCase())))).map((x) => x.id))}
          onClose={() => { setSpells(spellsBefore); setSpellsBefore(null); }}
          onDone={() => setSpellsBefore(null)}
          onPick={(s) => {
            const lesson = pickedLesson(picks, s, castCls?.name, picked);
            // From every spell nothing is refused: the step says what goes past the rules.
            if (!anySpell && s.level > spellLevelLimit && !lesson?.room) return { refused: `${s.name} is above the level the class learns.` };
            if (!anySpell && ownIds && !ownIds.has(s.id) && !lesson?.room) return { refused: `${s.name} is not on the ${castCls!.name} list.` };
            if (!anySpell && !lesson?.room && freeLeft <= 0 && outsideSchools(schools, s)) return { refused: schoolRefusal(schools!, s) };
            setSpells([...picked, { name: s.name, level: s.level, ritual: s.ritual, concentration: s.concentration, librarySpellId: s.id, ...readied(s.level, !!lesson?.room), ...fromLesson(lesson) }]);
            return `Added ${s.name}.`;
          }}
        />
      )}
    </BooksOf.Provider>
  );
}

/** The highest spell level the sheet has slots of, pact slots among them; 0 for cantrips only. */
function highestSlot(data: FifthEditionCharacterData): number {
  return slotChips(data).reduce((top, chip) => Math.max(top, chip.level), 0);
}

function slotTotal(data: FifthEditionCharacterData | null, level: number): number {
  return data?.spellcasting?.slots?.[String(level) as '1']?.total ?? 0;
}

/** The pact slots' tile, where either sheet keeps them apart: "Pact level 3". */
function pactTile(before: FifthEditionCharacterData | null, after: FifthEditionCharacterData | null) {
  const was = before?.spellcasting?.pactSlots;
  const now = after?.spellcasting?.pactSlots;
  if (!was && !now) return [];
  const level = now?.level ?? was!.level;
  return [{ key: 'slot-pact', label: `Pact level ${level}`, icon: Sparkles, was: was?.total ?? 0, now: now?.total ?? 0 }];
}

/** The save DC of the levelled class's spells: the sheet's, but a second casting class's own ability gives its own (SRD 5.1, Multiclassing), with none before the class's first level. */
function dcTile(before: FifthEditionCharacterData, after: FifthEditionCharacterData | null, className: string | undefined) {
  const was = before.spellcasting?.spellSaveDC;
  if (typeof was !== 'number') return [];
  const tile = { key: 'dc', label: 'Spell save DC', icon: ShieldCheck };
  const cast = after && withSpellAbility(after, { class: className });
  if (!cast || cast === after) return [{ ...tile, was, now: after?.spellcasting?.spellSaveDC ?? '–' }];
  const held = castingClasses(before).some((c) => sameName(c.name, className ?? ''));
  return [{ ...tile, was: held ? fifthEditionSpellSaveDC(withSpellAbility(before, { class: className })) : undefined, now: fifthEditionSpellSaveDC(cast) }];
}

function SplitStep({ sheet, library, subclasses, classes, unmatched, total, onChange }: {
  sheet: FifthEditionCharacterData;
  library: ClassListRow[];
  subclasses: SubclassListRow[];
  classes: FifthEditionClassLevel[];
  unmatched: string[];
  total: number;
  onChange: (classes: FifthEditionClassLevel[]) => void;
}) {
  const set = (i: number, patch: Partial<FifthEditionClassLevel>) => onChange(classes.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  const free = [...new Set([...unmatched, ...classes.map((c) => c.name)].filter((n) => !library.some((l) => sameName(l.name, n))))];
  return (
    <StepColumns>
      <p className={PROSE}>
        This sheet names its class as <strong className="text-ink">{sheet.class?.trim() || 'nothing yet'}</strong> but records no levels per class.
        Confirm how its {sheet.level} {sheet.level === 1 ? 'level is' : 'levels are'} split, once.
        A name the library does not know stays an entry of your own.
      </p>
      <RowGroup title="Classes" icon={<ClassSymbol />}>
        <div className="flex flex-col divide-y divide-hairline">
          {classes.map((c, i) => {
            const match = library.find((l) => sameName(l.name, c.name));
            const own = subclasses.filter((s) => match && sameName(s.className, match.name));
            return (
              <div key={i} className="grid grid-cols-1 items-end gap-3 py-3 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_2.75rem]">
                {/* A phone: the X beside the class select; wider, `contents` puts it in the row's last column. */}
                <div className="flex items-end gap-2 sm:contents">
                  <label className="flex min-w-0 flex-1 flex-col gap-3 text-sm font-semibold text-ink"><span className={TRIM}>Class</span>
                    <Select value={c.name} onChange={(e) => set(i, { name: e.target.value, subclass: undefined })} className={SELECT_BOX}>
                      {library.map((l) => <option key={l.id} value={l.name}>{l.name}</option>)}
                      {free.map((n) => <option key={`free-${n}`} value={n}>{n} (own entry)</option>)}
                    </Select>
                  </label>
                  <Button type="button" variant="soft-ghost" iconOnly className="sm:order-last" aria-label={`Remove ${c.name}`} disabled={classes.length === 1} onClick={() => onChange(classes.filter((_, j) => j !== i))}>
                    <X className="size-5" aria-hidden="true" />
                  </Button>
                </div>
                <Stepper label="Level" value={c.level} min={0} max={MAX_LEVEL} onChange={(level) => set(i, { level })} />
                <label className="flex flex-col gap-3 text-sm font-semibold text-ink"><span className={TRIM}>Subclass</span>
                  <Select value={own.find((s) => sameName(s.name, c.subclass))?.name ?? c.subclass ?? ''} onChange={(e) => set(i, { subclass: e.target.value || undefined })} className={SELECT_BOX}>
                    <option value="">None yet</option>
                    {own.map((s) => <option key={s.id} value={s.name}>{s.name}</option>)}
                    {c.subclass && !own.some((s) => sameName(s.name, c.subclass)) && <option value={c.subclass}>{c.subclass} (own entry)</option>}
                  </Select>
                </label>
              </div>
            );
          })}
        </div>
        <AddRow label="Add a class" onClick={() => onChange([...classes, { name: library[0]?.name ?? 'Class', level: 0 }])} />
      </RowGroup>
      <p role="status" className={cn('text-sm', total === sheet.level ? 'text-success-ink' : 'text-danger-ink')}>
        Levels: {total} of {sheet.level}
      </p>
    </StepColumns>
  );
}

function ClassStep({ sheet, library, classes, selected, detail, preview, subclassOptions, subclassName, subclassId, onSubclass, onSelect, enforced, own, bound, mappings, Ring = ClassRing }: {
  Ring?: typeof ClassRing;
  /** The campaign asks for the ability minimums of a new class. */
  enforced: boolean;
  /** What the library's classes ask for themselves; the server judges the save by the same rows. */
  own: ClassMinimums;
  /** And they bind this viewer: a class they rule out cannot be chosen. */
  bound: boolean;
  mappings: readonly MappingRow[];
  sheet: FifthEditionCharacterData;
  library: ClassListRow[];
  classes: FifthEditionClassLevel[];
  selected: ClassListRow | undefined;
  detail: ClassDetail | undefined;
  preview: ReturnType<typeof levelPreview> | null;
  subclassOptions: SubclassListRow[];
  subclassName: string;
  /** The row of it whose version counts. */
  subclassId?: string;
  onSubclass: (name: string, source?: string) => void;
  onSelect: (id: string) => void;
}) {
  const score = (a: Ability) => sheet.stats?.[a]?.score ?? 10;
  const has = (c: ClassListRow) => classes.find((x) => sameName(x.name, c.name));
  const multiclass = !!selected && !has(selected);
  const prereqText = ({ all = [], any = [], score: least = MULTICLASS_MINIMUM }: MulticlassMinimum) =>
    [all, any].map((of, i) => of.map((a) => `${SHORT[a]} ${least} (${score(a)})`).join(i ? ' or ' : ' and ')).filter(Boolean).join(' and ');
  /** Why a new class cannot be chosen, in one line: its own minimums first, else those of a class held, which SRD 5.1 asks for too. */
  const lacks = (c: ClassListRow) => {
    const name = bound && classes.length > 0 && [c.name, ...classes.map((x) => x.name)].find((n) => !meetsMinimum(n, score, own));
    if (!name) return undefined;
    const { any = [], all = [], score: least = MULTICLASS_MINIMUM } = minimumOf(name, own)!;
    const missing = all.filter((a) => score(a) < least);
    const short = missing.length > 0 ? missing : any;
    return `Needs ${short.map((a) => `${SHORT[a]}\u00a0${least}`).join(missing.length > 0 ? ' and ' : ' or ')}${name === c.name ? '' : ` for ${name}`}, you have ${short.map(score).join('\u00a0and\u00a0')}.`;
  };
  const needs = selected && multiclass && minimumOf(selected.name, own)
    ? [selected, ...classes].flatMap(({ name }) => { const need = minimumOf(name, own); return need ? [{ name, need }] : []; })
    : [];
  // In the sheet's order, the first class first.
  const held = classes.flatMap((x) => library.filter((c) => sameName(x.name, c.name)));
  const others = library.filter((c) => !has(c));
  const phone = useMediaQuery('(max-width: 639px)');
  const intro = selected && classIntro(selected.name, detail?.description);
  const book = intro && intro === detail?.description?.trim() ? intro : undefined;
  const gains = preview ? [...preview.features, ...(preview.asi ? [`${ASI_FEATURE} or a feat`] : [])].map((name) => {
    const text = detail && featureDescription(detail, name);
    return { name, text, line: effectLine(name, { level: preview.classLevel, origin: { kind: 'class', owner: selected!.name }, short: shortOf(detail?.shorts, name), text }) };
  }) : [];
  const nothing = <p className={PROSE}>No new class features. The subclass may add some.</p>;
  const loading = !detail && <p className={PROSE}>Loading the class.</p>;
  const subclassPick = selected && preview?.subclassDue && (
    subclassOptions.length > 0 ? (
      <>
        <EditorField label={selected.progression.subclassTitle ?? 'Subclass'} htmlFor="level-up-subclass">
          <Select id="level-up-subclass" value={subclassName} onChange={(e) => onSubclass(e.target.value)} className={SELECT_BOX}>
            <option value="">Choose</option>
            {subclassOptions.map((s) => <option key={s.id} value={s.name}>{s.name}</option>)}
          </Select>
        </EditorField>
        <VersionSelect id="level-up-subclass-version" entry={subclassOptions.find((s) => sameName(s.name, subclassName))} value={subclassId} onChange={(v) => onSubclass(subclassName, v.source)} />
      </>
    ) : <p className={PROSE}>The library has no subclass for this class. Write it on the sheet afterwards.</p>
  );
  const facts = selected && (
    <FactList ruled={subclassPick && !phone ? 'closed' : true}>
      <Fact label="Hit Die" icon={factIcon(Dices)}><DieWord die={selected.progression.hitDie} /></Fact>
      <Fact label="Primary Ability" icon={factIcon(Target)}>{primary(selected).length ? abilityWords(primary(selected)) : '—'}</Fact>
      <SavesFact saves={selected.progression.savingThrows} second={classes.length > 0 && !sameName(classes[0].name, selected.name)} />
      <Fact label="Spellcasting" icon={factIcon(WandSparkles)}><CasterWord kind={selected.progression.casterKind} /></Fact>
    </FactList>
  );
  const prerequisites = needs.length > 0 && (
    <RowGroup title="Multiclass prerequisites" icon={ShieldCheck} className={phone ? WHOLE_ROW : undefined}
      note={enforced ? 'This campaign asks for these.' : 'SRD 5.1 asks for these. This campaign ignores them.'}>
      <BlockRows>
        {needs.map(({ name, need }) => (
          <Row key={name} title={name} line={prereqText(need)}
            lead={ring(meetsMinimum(name, score, own) ? Check : X)} />
        ))}
      </BlockRows>
    </RowGroup>
  );
  // The level stands in the class's row and is said once.
  const newFeatures = (
    <RowGroup title="New features" icon={Star} className={phone ? WHOLE_ROW : undefined}>
      {gains.length === 0 ? nothing : <FeatureRows name={selected!.name} rows={gains} Ring={Ring} />}
    </RowGroup>
  );
  const proficiencies = selected && multiclass && classes.length > 0 && (
    <RowGroup title="Proficiencies" className={phone ? WHOLE_ROW : undefined}><p className={PROSE}>{multiclassText(selected.name, selected.progression, mappings)}</p></RowGroup>
  );
  // A phone shows what the level brings inside the chosen row, as the builder does, with what there is to choose first: under the list nobody would find it.
  const opened = selected && preview && (
    <>
      {subclassPick}
      {intro && !book && <LibraryText text={intro} className="text-ink-secondary" />}
      {facts}
      {newFeatures}
      {proficiencies}
      {prerequisites}
      <FromTheBook text={book} className={WHOLE_ROW} />
      {loading}
    </>
  );
  const choice = (c: ClassListRow) => {
    const at = has(c)?.level;
    const chosen = selected?.id === c.id;
    const inRow = phone && chosen && !!opened;
    const gain = at !== undefined && `Level ${at} → ${at + 1}`;
    const lack = at === undefined ? lacks(c) : undefined;
    // Opened, the facts below say the rest.
    const line = lack ? [lack] : inRow ? [gain] : [<DieWord key="die" die={c.progression.hitDie} />, ...(gain ? [gain] : [...primary(c).map((a) => <AbilityWord key={a} ability={a} inherit />)])];
    return <ChoiceRow
      key={c.id}
      lead={<Ring name={c.name} />}
      title={c.name}
      line={line.some(Boolean) ? <Marks className="text-ink-muted">{line}</Marks> : undefined}
      selected={chosen}
      disabled={!!lack}
      onClick={() => onSelect(c.id)}
      open={inRow ? opened : undefined}
      lit={chosen}
    />;
  };
  return (
    <StepColumns aside={selected && preview && !phone ? (
      <Detail label="Selected class" empty="">
        <DetailHead ring={<Ring name={selected.name} />} title={selected.name} intro={book ? undefined : intro} />
        <DetailParts facts={<>{facts}{subclassPick}{proficiencies}</>} rows={<>{newFeatures}{prerequisites}</>} story={<><FromTheBook text={book} />{loading}</>} />
      </Detail>
    ) : undefined}>
      {held.length > 0 && <RowGroup title={held.length > 1 ? 'Your classes' : 'Your class'}><ChoiceList>{held.map(choice)}</ChoiceList></RowGroup>}
      {others.length > 0 && (
        <RowGroup title={held.length ? 'Another class' : 'Classes'} count={others.length}>
          <TwoUp items={others} render={choice} />
        </RowGroup>
      )}
    </StepColumns>
  );
}

/** How the hit points of a class's levels are taken: its dice rolled here, or their average. */
export function HitDieTiles({ die, rule, mode, title, rolled, average, onRoll, onAverage }: {
  die: number; /** The campaign's hit points on level-up rule: which ways are open. */ rule: LevelUpHp; mode: 'average' | 'roll'; title: string;
  /** What came up, once it is rolled. */
  rolled?: ReactNode;
  average: number; onRoll: () => void; onAverage: () => void;
}) {
  const ways = levelUpHpWays(rule);
  const tile = (on: boolean) => cn('relative flex flex-col items-center gap-4 rounded-xl bg-fill p-4 text-base font-bold text-ink focus-visible:outline-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:text-ink-muted',
    on ? 'shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--color-brand)_50%,transparent)]' : 'enabled:hover:bg-fill-on');
  const mark = <Check className="absolute top-3 right-3 size-5 text-brand-ink max-sm:top-auto max-sm:bottom-5" aria-hidden="true" />;
  const face = (on: boolean) => cn('mt-auto flex h-[1.875rem] items-center gap-1.5', on ? '[&>*]:!text-brand-ink' : '[&>*]:!text-ink'); // mt-auto: the two dice share a line when one title wraps.
  const closed = <span className={cn(PROSE, 'font-normal')}>Not open in this campaign.</span>;
  return (
    <div className="grid grid-cols-2 gap-3">
      {/* A rule that leaves only the roll takes the first one; a click after it is no second try. */}
      <button type="button" aria-pressed={mode === 'roll'} disabled={!ways.roll} className={tile(mode === 'roll')} onClick={rolled && !ways.average ? undefined : onRoll}>
        <span className={TRIM}>{title}</span>
        {!ways.roll ? closed : <span className={face(mode === 'roll')}>{rolled ?? <DieIcon face={die as DieFace} size={30} />}</span>}
        {mode === 'roll' && mark}
      </button>
      <button type="button" aria-pressed={mode === 'average'} disabled={!ways.average} className={tile(mode === 'average')} onClick={onAverage}>
        <span className={TRIM}>Take the average</span>
        {!ways.average ? closed : <span className={face(mode === 'average')}><DieIcon face={die as DieFace} size={30} />{average}</span>}
        {mode === 'average' && mark}
      </button>
    </div>
  );
}

function HpStep({ sheet, cls, mode, roll, rolled, onMode, onRoll, gain, parts, after, rule }: {
  /** The die has been rolled (or entered): until then a rolled choice shows no number and no gain. */
  rolled: boolean;
  sheet: FifthEditionCharacterData; cls: LibraryClass; mode: 'average' | 'roll'; roll: number;
  /** The campaign's hit points on level-up rule: which ways are open, and whether a rolled 1 is rolled again. */
  rule: LevelUpHp;
  onMode: (m: 'average' | 'roll') => void; onRoll: (n: number) => void; gain?: number; /** What the gain is made of. */ parts: HpPart[]; after?: number;
}) {
  const die = cls.progression.hitDie;
  const con = sheet.stats?.constitution?.modifier ?? 0;
  const ways = levelUpHpWays(rule);
  const rollDie = () => { onRoll(levelUpHpDie(rule, die, (sides) => 1 + Math.floor(Math.random() * sides))); onMode('roll'); };
  const shown = mode === 'roll' && rolled;
  const gained = mode === 'average' || rolled ? gain : undefined;
  return (
    <StepColumns halves aside={(
      <RowGroup title="What you gain" icon={Heart} note={gained !== undefined ? <RuleText text={`Current hit points rise by ${gained} too.`} /> : undefined}>
        <Gains rows={[
          // The die's value, then everything added to it: the lines add up to what is gained.
          { key: 'die', icon: dieIcon(die), label: mode === 'average' ? `Hit die d${die}, average` : `Hit die d${die}, rolled`, now: mode === 'average' ? averageHitDie(die) : rolled ? roll : '–' },
          { key: 'con', icon: ABILITY_ICONS.constitution, label: 'CON modifier', now: signed(con) },
          ...parts.filter((p) => p.kind === 'conRaised' || p.kind === 'feature').map((p) => ({ key: `hp-${p.name}`, icon: p.kind === 'feature' ? Star : ABILITY_ICONS.constitution, label: p.name, now: signed(p.amount) })),
          { key: 'gain', icon: Heart, label: 'Gained', now: gained === undefined ? '–' : signed(gained) },
          { key: 'max', icon: Heart, label: 'New maximum', was: sheet.hp?.maximum, now: gained === undefined ? '–' : after ?? '–', lilac: true },
        ]} />
      </RowGroup>
    )}>
      <RowGroup title="Your hit die" icon={Dices} note={rule === 'rerollOnes' && ways.roll ? 'Constitution is added either way. Roll at the table or here. A 1 is rolled once more.' : 'Constitution is added either way.'}>
        <HitDieTiles die={die} rule={rule} mode={mode} title={`Roll d${die}`} rolled={shown ? <><RolledDie faces={die} value={roll} size={30} trim="y" />{roll}</> : undefined} average={averageHitDie(die)}
          onRoll={rollDie} onAverage={() => onMode('average')} />
        {ways.roll && (
          <div className="pt-6">
            <Stepper label={`d${die} rolled at the table`} heading="Rolled a real die? Enter it." value={rolled ? roll : undefined} start={averageHitDie(die)} min={1} max={die} onChange={(n) => { onRoll(n); onMode('roll'); }} />
          </div>
        )}
      </RowGroup>
    </StepColumns>
  );
}

type OpenedChoice = ChoiceView & { swapOffered: boolean };

interface FeatureCard { key: string; name: string; text?: string | null; /** What it does, on the closed row. */ line?: string; /** Its choice is the next step's. */ next?: boolean; /** An earlier level's, offered now, with a tick. */ late?: boolean }

function FeaturesStep({ cls, name, subclass, fromSubclass, declined, onDecline, preview, existingSubclass, feat, loading, offers, onPick, choices, sheet, rows, campaignId, onSteps }: {
  cls: LibraryClass;
  name: string;
  subclass: (LibraryClass & { name: string }) | undefined | { name: string; source: string; progression: { features: Array<{ level: number; name: string }> }; featureTexts?: Record<string, string> | null };
  preview: ReturnType<typeof levelPreview>;
  existingSubclass?: string;
  /** The subclass's features this level brings (utils/levelUp.ts subclassFeaturesGained). */
  fromSubclass: Array<{ level: number; name: string }>;
  /** Of those, the earlier ones the player leaves out. */
  declined: readonly string[];
  onDecline: (feature: string, out: boolean) => void;
  feat?: { name: string; description?: string };
  loading: boolean;
  /** Proficiencies and expertise the new features let the player choose. */
  offers: GrantOffer[];
  onPick: (id: string, names: string[]) => void;
  /** The sheet's choices this level opens, on the sheet with the picks so far. */
  choices: Array<ChoiceView & { swapOffered?: boolean }>;
  sheet: unknown;
  rows: readonly MappingRow[];
  campaignId: string | null;
  onSteps: (feature: string, steps: ChoiceStep[]) => void;
}) {
  const sub = subclass && 'features' in subclass.progression ? subclass as { name: string; source: string; progression: { features: Array<{ level: number; name: string }> }; featureTexts?: Record<string, string> | null } : undefined;
  const lineOf = (kind: 'class' | 'subclass', owner: string, row: Parameters<typeof featureDescription>[0], feature: string) => effectLine(feature, { level: preview.classLevel, origin: { kind, owner }, short: shortOf(row.shorts, feature), text: featureDescription(row, feature) });
  const own: FeatureCard[] = [
    ...preview.features.map((f) => ({ key: `c-${f}`, name: f, text: featureDescription(cls, f), line: lineOf('class', name, cls, f) })),
    ...(preview.asi && !feat ? [{ key: 'asi', name: ASI_FEATURE, text: 'Increase one ability score by 2, or two ability scores by 1 each. You can\'t increase an ability score above 20 this way. Your DM may allow a feat instead.', next: true }] : []),
  ];
  const fromSub: FeatureCard[] = fromSubclass.map((f) => ({ key: `s-${f.name}`, name: f.name, text: featureDescription(sub!, f.name), line: lineOf('subclass', sub!.name, sub!, f.name), late: !!existingSubclass && f.level < preview.classLevel }));
  const fromFeat: FeatureCard[] = feat ? [{ key: 'feat', name: feat.name, text: feat.description }] : [];
  // An offer sits under the feature that gives it (the first of that name not served yet); one with no feature (a class's multiclass proficiencies) gets a row of its own.
  // A library may write the name with a curly apostrophe, the choice with a straight one.
  const lowered = baseFeatureName;
  const served = new Set<string>();
  const offersOf = new Map([...own, ...fromSub, ...fromFeat].map((c) => [c.key, offers.filter((o) => !served.has(o.id) && lowered(o.feature) === lowered(c.name) && (served.add(o.id), true))]));
  const loose = offers.filter((o) => !served.has(o.id));
  const choicesOf = new Map([...own, ...fromSub, ...fromFeat].map((c) => [c.key, choices.filter((v) => !served.has(v.feature) && lowered(v.name) === lowered(c.name) && (served.add(v.feature), true))]));
  const looseChoices = choices.filter((v) => !served.has(v.feature));
  if (loading) return <StepColumns><p className={PROSE}>Loading the feature texts.</p></StepColumns>;
  if (own.length + fromSub.length + fromFeat.length === 0 && offers.length === 0 && choices.length === 0) {
    return <StepColumns><p className={PROSE}>No new features at this level{existingSubclass ? '' : ' from the class'}. Your subclass may add some. The sheet keeps what you write.</p></StepColumns>;
  }
  // Under a feature's row the row's own air is part of the 28 above the head, under an earlier pick's list nothing is.
  const under = (i: number) => (i ? HEAD_UNDER_LIST : HEAD_UNDER_ROW);
  const picker = (o: GrantOffer, i: number) => <GrantPicker key={o.id} offer={o} onPick={(names) => onPick(o.id, names)} className={under(i)} />;
  const part = (v: (typeof choices)[number], i: number, frame?: ComponentProps<typeof ChoicePart>['frame']) => <ChoicePart key={v.feature} choice={v} swapOffered={v.swapOffered} sheet={sheet} rows={rows} campaignId={campaignId} onSteps={onSteps} className={under(i)} frame={frame} />;
  const belowOf = (c: FeatureCard) => {
    const grants = offersOf.get(c.key)!;
    const all = [...grants.map(picker), ...choicesOf.get(c.key)!.map((v, i) => part(v, grants.length + i))];
    if (c.late) all.unshift(<CheckChip key="add" checked={!declined.includes(c.name)} onChange={(e) => onDecline(c.name, !e.target.checked)} aria-label={`Add ${c.name} to the sheet`}>Add to the sheet</CheckChip>);
    return all.length ? all : undefined;
  };
  const card = (c: FeatureCard, line: string | undefined, control?: ReactNode, below?: ReactNode, peek?: boolean) => (
    // Open5e texts are Markdown (bold, tables), shown as the notes show it.
    <Entry key={c.key} peek={peek} title={c.name} lead={<ClassRing name={name} plain />} line={line} control={control}
      below={below}>
      <div className="prose-notes" style={{ color: 'rgb(var(--rgb-ink-muted))' }}><Markdown terms>{c.text?.trim() || 'No text in the library. The sheet gets the name.'}</Markdown></div>
      {c.next && <span className="text-brand-ink">Chosen in the next step.</span>}
    </Entry>
  );
  const row = (c: FeatureCard) => {
    // A feature that is one choice and nothing else is that choice's row.
    const only = choicesOf.get(c.key)!;
    if (only.length === 1 && !offersOf.get(c.key)!.length) return <Fragment key={c.key}>{part(only[0], 0, (line, control, below) => card(c, line, control, below))}</Fragment>;
    return card(c, c.line || firstSentence(c.text) || undefined, undefined, belowOf(c), true);
  };
  const right = fromSub.length + fromFeat.length === 0 ? undefined : (
    <>
      {fromSub.length > 0 && <RowGroup title="From the subclass" icon={Star}><BlockRows>{fromSub.map(row)}</BlockRows></RowGroup>}
      {fromFeat.length > 0 && <RowGroup title="From your feat" icon={Award}><BlockRows>{fromFeat.map(row)}</BlockRows></RowGroup>}
    </>
  );
  return (
    <StepColumns halves aside={right}>
      <RowGroup title="From the class" icon={<ClassSymbol />}>
        <BlockRows>
          {own.map(row)}
          {loose.map((o) => <Entry key={o.id} title={o.feature} lead={<ClassRing name={name} plain />} below={picker(o, 0)} />)}
          {looseChoices.map((v) => <Fragment key={v.feature}>{part(v, 0, (line, control, below) => <Entry title={v.name} lead={<ClassRing name={name} plain />} line={line} control={control} below={below} />)}</Fragment>)}
        </BlockRows>
      </RowGroup>
    </StepColumns>
  );
}

const HEAD_IN_GAP = '[&>.group-head]:[--sub-above:1rem]! [&>.group-head]:[--sub-air:0rem]!';

type ImprovementMode = 'two' | 'one' | 'feat';

function AsiStep({ sheet, after, mode, onMode, points, onPoints, placed, feat, onFeat, feats, facts, offers, onPick, featsAllowed = true, parts, gained }: {
  parts?: ScorePartsOf;
  /** The class and level the improvement comes with. */
  gained?: Pick<ScorePart, 'source' | 'symbol'>;
  sheet: FifthEditionCharacterData;
  after: FifthEditionCharacterData | null;
  mode: ImprovementMode; onMode: (m: ImprovementMode) => void;
  points: Partial<Record<Ability, number>>; onPoints: (p: Partial<Record<Ability, number>>) => void; placed: number;
  feat: BuilderFeat | null; onFeat: (f: BuilderFeat | null) => void; feats: FeatRow[]; facts: FeatFacts;
  /** What the chosen feat lets the player pick. */
  offers: GrantOffer[]; onPick: (id: string, names: string[]) => void;
  /** The campaign's Feats rule: off, no feat segment. */
  featsAllowed?: boolean;
}) {
  const score = (a: Ability) => sheet.stats?.[a]?.score ?? 10;
  const segments: Array<[ImprovementMode, string, string]> = [['one', '+2 to one score', '+2 to one'], ['two', '+1 to two scores', '+1 to two'], ...(featsAllowed ? [['feat', 'A feat instead', 'A feat'] as [ImprovementMode, string, string]] : [])];
  // In the order pressed, so a new pick takes the older one's place.
  const picked = (Object.keys(points) as Ability[]).filter((a) => points[a]);
  const changes: Gain[] = mode === 'feat' || !after ? [] : picked.flatMap((a) => {
    const was = sheet.stats[a].modifier;
    const now = after.stats[a].modifier;
    const rows: Gain[] = parts ? [] : [{ key: a, icon: ABILITY_ICONS[a], label: `${SHORT[a]} modifier`, was: signed(was), now: signed(now) }];
    // Constitution raises the hit points of every level held, this one included (the engine's own sum).
    if (a === 'constitution' && now !== was && after.hp) rows.push({ key: 'hp', icon: Heart, label: 'Hit points', now: signed((now - was) * after.level), lilac: true });
    return rows;
  });
  const madeOf = (a: Ability) => {
    const held = parts?.[a] ?? [];
    return (
      <ScoreParts key={a} ability={a} base={score(a) - partsSum(0, held)}
        parts={[...held, { id: 'gained', source: gained?.source ?? '', symbol: gained?.symbol, what: ASI_FEATURE, amount: after!.stats[a].score - score(a), added: true }]} />
    );
  };
  return (
    <StepColumns halves aside={mode === 'feat' ? undefined : (
      <>
        {parts && after && picked.map(madeOf)}
        {(!parts || !picked.length || changes.length > 0) && (
          <RowGroup title="What changes" icon={LevelIcon}>
            {changes.length ? <Gains rows={changes} /> : <p className={PROSE}>Pick a score to see what it changes.</p>}
          </RowGroup>
        )}
      </>
    )}>
      <RowGroup title={ASI_FEATURE} icon={<AbilitiesSymbol />}>
        <div className="flex flex-col gap-4">
          <div role="radiogroup" aria-label="Improvement" className={cn('grid', SEGMENT_TRACK, featsAllowed ? 'grid-cols-3' : 'grid-cols-2')}>
            {segments.map(([value, label, short]) => (
              <button key={value} type="button" role="radio" aria-label={label} aria-checked={mode === value} onClick={() => onMode(value)}
                className={cn('h-10 truncate rounded-lg px-1 text-sm', mode === value ? SEGMENT_ON : SEGMENT_OFF)}>
                <span className="max-lg:hidden">{label}</span><span className="lg:hidden">{short}</span>
              </button>
            ))}
          </div>
          {mode === 'feat' ? (
            <>
              <FeatSelect feat={feat} feats={feats} onChange={onFeat} facts={facts} />
              <FeatDetails feat={feat} feats={feats} onChange={onFeat} />
              {offers.map((o) => <GrantPicker key={o.id} offer={o} onPick={(names) => onPick(o.id, names)} className={HEAD_IN_GAP} />)}
            </>
          ) : (
            <>
              <RaiseTiles
                scores={Object.fromEntries(ABILITIES.map((a) => [a, score(a)])) as Record<Ability, number>}
                picked={picked}
                places={mode === 'one' ? 1 : 2}
                label={`Level ${sheet.level + 1}`}
                whole
                onPick={(next) => onPoints(Object.fromEntries(next.map((a) => [a, mode === 'one' ? 2 : 1])))}
              />
              <p role="status" className={PROSE}>{placed} of 2 points placed. No score goes above 20.</p>
            </>
          )}
        </div>
      </RowGroup>
    </StepColumns>
  );
}

type LevelPick = NonNullable<LevelUpChoices['spells']>[number] & { lesson?: string };
interface LevelList { cls: OpenClassSpells<SpellSummary>; others: OpenSpell<SpellSummary>[]; gain: SpellGain; sheet: FifthEditionCharacterData }

function SpellsStep({ campaignId, before, after, className, preview, known, onSheet, spells, onChange, onPick, maxLevel, offers, counted, lists, onList, list, onTop, add: addPick, replaceable, swap, onReplace, onKeep }: {
  campaignId: string | null;
  before: FifthEditionCharacterData;
  after: FifthEditionCharacterData | null;
  className: string | undefined;
  preview: ReturnType<typeof levelPreview> | null;
  /** The class table's counts one level before. */
  known: { cantrips: number; spells: number };
  onSheet: (name: string) => boolean;
  spells: LevelPick[];
  onChange: (s: LevelPick[]) => void;
  /** Opens the library: on every spell (`any`), or on what the class and its lessons offer. */
  onPick: (any?: boolean) => void;
  maxLevel: number;
  /** What the new features let the character pick, one line each. */
  offers: string[];
  /** Every one of them within the class table's own count. */
  counted: boolean;
  /** The lessons that ask for a class list first. */
  lists: Array<{ feature: string; value: string; options: string[] }>;
  onList: (feature: string, list: string) => void;
  /** The class's whole list after the level, null where the library names none. */
  list: LevelList | null;
  /** The picks a feature gives beside the class's own number. */
  onTop: ReadonlySet<LevelPick>;
  add: (spell: LevelPick) => void;
  /** The known spells one of which may be given up, none where the class has no such rule. */
  replaceable: FifthEditionSpell[];
  swap: LevelUpChoices['replaceSpell'];
  /** The place in `replaceable` of the spell to give up. */
  onReplace: (at: number) => void;
  onKeep: () => void;
}) {
  const [level, setLevel] = useState(0);
  const [giving, setGiving] = useState(false);
  const [refused, setRefused] = useState('');
  const add = (name: string) => {
    const chosen = spells.some((s) => sameName(s.name, name)) || (swap && sameName(swap.spell.name, name));
    const why = onSheet(name) ? 'Already on the sheet.' : chosen ? `${name} is chosen already.` : '';
    setRefused(why);
    if (why) return false;
    addPick({ name, level });
    return true;
  };
  const slotLevels = Array.from({ length: 9 }, (_, i) => i + 1).filter((l) => slotTotal(before, l) > 0 || slotTotal(after, l) > 0);
  const rows: Gain[] = [
    ...slotLevels.map((l) => ({ key: `slot-${l}`, label: slotsLabel(l), icon: Gem, was: slotTotal(before, l), now: slotTotal(after, l) })),
    ...pactTile(before, after),
    ...dcTile(before, after, className),
    ...(preview?.cantripsKnown !== undefined ? [{ key: 'cantrips', label: 'Cantrips known', icon: Sparkles, was: known.cantrips, now: preview.cantripsKnown }] : []),
    ...(preview?.spellsKnown !== undefined ? [{ key: 'known', label: 'Spells known', icon: BookOpen, was: known.spells, now: preview.spellsKnown }] : []),
    { key: 'max', label: 'New spells up to', icon: Gem, now: maxLevel ? ORDINAL[maxLevel - 1] : 'Cantrips' },
  ];
  // The class's own count of new ones; a feature's lesson on top of it has its own line, so none is named then.
  const expected = !counted ? 0 : Math.max(0, (preview?.spellsKnown ?? 0) - known.spells) + Math.max(0, (preview?.cantripsKnown ?? 0) - known.cantrips);
  const gains = <RowGroup title={preview ? `At level ${preview.level}` : 'At this level'} icon={LevelIcon}><Gains rows={rows} /></RowGroup>;
  const chosen = (picks: LevelPick[]) => picks.length > 0 && (
    <BlockRows>
      {picks.map((s) => <SpellEntry key={s.name} campaignId={campaignId} spell={s} withLevel removeLabel={`${s.name}, chosen, remove`} onRemove={() => onChange(spells.filter((x) => x !== s))} />)}
    </BlockRows>
  );
  const asked = <>
    {offers.map((line) => <p key={line} className={cn(PROSE, 'mb-3')}>{line}</p>)}
    {lists.map((l) => <ListChoice key={l.feature} label={`${l.feature}: spell list`} value={l.value} options={l.options} onChange={(v) => onList(l.feature, v)} />)}
  </>;
  const adding = (
    <BlockRows>
      <Ruled><AddRow label="From the Spell Library" onClick={() => onPick(!!list)} /></Ruled>
      <Ruled>
        <OwnEntry label="Write one in" field="A spell of your own" placeholder="Spell name" submit="Add" keepOpen onOwn={add}>
          <Select aria-label="Level" value={level} onChange={(e) => setLevel(Number(e.target.value))} className={SELECT_BOX}>
            {Array.from({ length: maxLevel + 1 }, (_, l) => <option key={l} value={l}>{levelInWords(l)}</option>)}
          </Select>
          {refused && <p role="alert" className={cn(PROSE, 'text-danger-ink')}>{refused}</p>}
        </OwnEntry>
      </Ruled>
    </BlockRows>
  );
  const replace = replaceable.length > 0 && (
    <RowGroup title="Replace a spell" icon={SwapIcon}>
      {swap ? (
        <Entry title={<>{swap.name} <span className="inline-block">→ {swap.spell.name}</span></>} lead={<SymbolDisc {...spellSymbol({ name: swap.spell.name })} className="size-10" />} line="Optional"
          control={(
            <button type="button" onClick={() => { onKeep(); setGiving(false); }} aria-label={`Keep ${swap.name}`}
              className="-mr-3 grid size-11 shrink-0 place-items-center rounded-full text-ink-secondary hover:bg-fill focus-visible:outline-2 focus-visible:outline-brand">
              <X className="size-5" aria-hidden="true" />
            </button>
          )} />
      ) : (
        <>
          <AddRow label="Choose the spell to give up" expanded={giving} onClick={() => setGiving(!giving)} />
          {giving && (
            <div role="group" aria-label="The spell to give up">
              <BlockRows ruleFirst>
                {replaceable.map((s, i) => <ChoiceRow key={`${s.name}-${i}`} lead={<SymbolDisc {...spellSymbol(s)} className="size-10" />} title={s.name} line={levelInWords(s.level)} selected={false} onClick={() => onReplace(i)} />)}
              </BlockRows>
            </div>
          )}
        </>
      )}
    </RowGroup>
  );
  if (list) {
    const { cls, others, gain, sheet } = list;
    const task = levelTask(cls, gain, spells.map((s) => ({ ...s, onTop: onTop.has(s) })));
    const is = (name: string) => (s: LevelPick) => spellKey(s.name) === spellKey(name);
    const taught = spells.filter((s) => s.lesson || onTop.has(s));
    return (
      <ClassSpellList cls={cls} others={others} campaignId={campaignId} sheet={sheet} chosen={task.cantrips} beside={gains}
        taught={new Map(keptSpells(cls, new Set(spells.map((s) => spellKey(s.name)))).map((key) => [key, ON_SHEET]))}
        onToggle={(s) => {
          if (spells.some(is(s.name))) onChange(spells.filter((x) => !is(s.name)(x)));
          else if (s.spell) addPick({ name: s.spell.name, level: s.spell.level, ritual: s.spell.ritual, concentration: s.spell.concentration, librarySpellId: s.spell.id });
        }}
        task={(
          <Task title={task.title} warnings={task.notes.map((n) => `${n.text} ${n.advice}`)} end={task.counters.length > 0 && task.counters.map((c) => <TaskCount key={c.word} {...c} />)}>{task.text}</Task>
        )}
        first={(offers.length > 0 || replaceable.length > 0) && <>
          {offers.length > 0 && (
            <RowGroup title="From your features" icon={Star} count={taught.length ? `${taught.length} chosen` : undefined}>
              {asked}
              {chosen(taught)}
              <AddRow label="Choose for your features" onClick={() => onPick()} />
            </RowGroup>
          )}
          {replace}
        </>}>
        <RowGroup title="Something else" as="div">{adding}</RowGroup>
      </ClassSpellList>
    );
  }
  return (
    <StepColumns halves aside={gains}>
      <RowGroup title="New spells" icon={Sparkles} count={expected ? `${spells.length} of ${expected}` : `${spells.length} chosen`}>
        {asked}
        {chosen(spells)}
      </RowGroup>
      <RowGroup title="Add spells" icon={PlusIcon}>{adding}</RowGroup>
      {replace}
    </StepColumns>
  );
}

/** A name with its 18 px symbol, as one part of a row's 14 px second line. As tall as the word's capitals, the symbol
 * hanging over it on both sides, so the air round a list is measured from the letters. */
const named = (symbol: ReactNode, name: string) => <span key={name} className="inline-flex h-[1cap] items-center gap-1.5">{symbol}<span className={CAP}>{name}</span></span>;
const lineSymbol = (Icon: LabelIcon) => <Icon size={18} className="size-[1.125rem] shrink-0" aria-hidden="true" />;
/** A spell's own symbol, bare. */
const spellName = (name: string) => {
  const { src, icon: Icon } = spellSymbol({ name });
  return named(Icon ? <Icon className="size-[1.125rem] shrink-0" aria-hidden="true" /> : src ? <SymbolGlyph src={src} className="size-[1.125rem]" /> : null, name);
};
const parts = (items: ReactNode[]) => <span className="flex flex-wrap items-center gap-x-3 gap-y-4">{items}</span>;
/** Entries under one another, in two columns where the width allows, so that their symbols stand on one x. */
const list = (items: ReactNode[]) => (
  <span className="grid grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))] justify-items-start gap-x-3 gap-y-4 text-ink-secondary">
    {items}
  </span>
);
/** The spell given up and, under it, the one that takes its place, the arrow in its own slot so both symbols stand on one x. */
const replaced = (from: string, to: string) => (
  <span className="grid grid-cols-[1.25rem_1fr] justify-items-start gap-x-1 gap-y-4">
    <span className="col-start-2 flex">{spellName(from)}</span>
    <span aria-label="becomes" className={cn(CAP, 'self-center')}>→</span>{spellName(to)}
  </span>
);
const BOX_KIND: Record<'armor' | 'weapons' | 'tools' | 'languages', GrantWhat> = { armor: 'armor', weapons: 'weapon', tools: 'tool', languages: 'language' };

/** What the level adds to the proficiencies: the skills and expertise picked, and the entries new in the four boxes. */
function proficiencyLines(before: FifthEditionCharacterData, after: FifthEditionCharacterData, offers: GrantOffer[]) {
  const was = readProficiencyGroups(before);
  const now = readProficiencyGroups(after);
  const kind = (title: string, what: GrantWhat, names: string[], icon = grantIcon(what, names[0] ?? '')) =>
    (names.length ? [{ title, line: list(names.map((name) => named(lineSymbol(grantIcon(what, name)), name))), icon }] : []);
  const skills = (expertise: boolean) => offers.filter((o) => o.what === 'skill' && o.expertise === expertise).flatMap((o) => o.chosen);
  return [
    ...kind('Expertise', 'skill', skills(true), EXPERTISE_ICON),
    ...kind('Skills', 'skill', skills(false), PROFICIENCY_ICON),
    ...(Object.keys(BOX_KIND) as Array<keyof typeof BOX_KIND>).filter((k) => now[k] !== was[k])
      .flatMap((k) => kind(k[0]!.toUpperCase() + k.slice(1), BOX_KIND[k], now[k].slice(was[k].length).replace(/^,\s*/, '').split(/,\s*/))),
  ];
}

function SummaryStep({ sheet, className, die, prepared, skipped, spellsKnown }: {
  sheet: FifthEditionCharacterData;
  /** The class taken: its mark and its hit die. */
  className: string;
  die: number;
  prepared: { entry: ReturnType<typeof prepareLevelUp> | null; offers: GrantOffer[]; after: FifthEditionCharacterData | null; opened: OpenedChoice[]; error: string | null } | null;
  skipped: ReadonlySet<StepId>;
  spellsKnown?: { was: number; now: number };
}) {
  if (!prepared?.entry || !prepared.after) return <StepColumns><p className={PROSE}>{prepared?.error ?? 'Choose a class first.'}</p></StepColumns>;
  const { entry, after } = prepared;
  const chosen = (entry.choices ?? {}) as { hp?: string; subclass?: string; asi?: Record<string, number>; feat?: string; spells?: string[]; replacedSpell?: { from: string; to: string } };
  // By what the sheet had, not by the list's length: an exchange takes one out and brings one.
  const had = (sheet.featuresAndTraits ?? []).map(rowKey);
  const added = (after.featuresAndTraits ?? []).filter((f) => { const at = had.indexOf(rowKey(f)); if (at >= 0) had.splice(at, 1); return at < 0; }).map((f) => (typeof f === 'string' ? f : f.name));
  // A pool each, never a sum: a new class's first die stands beside the others, not on top of them.
  const pools = after.hitDice ?? [];
  const hitDice = pools.map((pool, i) => {
    const was = sheet.hitDice?.find((p) => p.class === pool.class);
    return { key: `hd-${i}`, label: hitDicePoolName(pools, i), icon: dieIcon(hitDieSize(pool.die ?? pool.total ?? '') ?? die), was: (was && hitDiceMaximum(was)) ?? 0, now: hitDiceMaximum(pool) ?? 0 };
  });
  const rows: Gain[] = [
    { key: 'level', label: 'Level', icon: LevelIcon, was: sheet.level, now: after.level },
    ...(sheet.hp && after.hp ? [{ key: 'hp', label: 'Hit points', icon: Heart, was: sheet.hp.maximum, now: after.hp.maximum }] : []),
    ...hitDice,
    // Every raised score, a half feat's included (entry.choices.asi holds only the improvement's).
    ...(Object.keys(SHORT) as Ability[]).filter((a) => sheet.stats?.[a]?.score !== after.stats?.[a]?.score)
      .map((a) => ({ key: a, label: SHORT[a], icon: ABILITY_ICONS[a], was: sheet.stats[a].score, now: after.stats[a].score })),
    ...Array.from({ length: 9 }, (_, i) => i + 1)
      .filter((l) => slotTotal(sheet, l) !== slotTotal(after, l))
      .map((l) => ({ key: `slot-${l}`, label: slotsLabel(l), icon: Gem, was: slotTotal(sheet, l), now: slotTotal(after, l) })),
    ...pactTile(sheet, after).filter((t) => t.was !== t.now || sheet.spellcasting?.pactSlots?.level !== after.spellcasting?.pactSlots?.level),
    ...(spellsKnown ? [{ key: 'known', label: 'Spells known', icon: BookOpen, ...spellsKnown }] : []),
    ...dcTile(sheet, after, entry.className),
    { key: 'pb', label: 'Proficiency', icon: CircleCheckBig, was: signed(sheet.proficiencyBonus), now: signed(after.proficiencyBonus) },
  ];
  const proficiencies = proficiencyLines(sheet, after, prepared.offers);
  const open = prepared.opened.filter((v) => v.open > 0).map((v) => v.name);
  /** No symbol: the class's mark. */
  const lines: Array<{ title: string; line: ReactNode; icon?: LabelIcon }> = [
    ...(chosen.subclass ? [{ title: 'Subclass', line: chosen.subclass }] : []),
    ...(added.length ? [{ title: 'Features', line: list(added.map((name) => named(<ClassGlyph name={className} className="size-[1.125rem]" />, name))) }] : []),
    ...(chosen.asi ? [{ title: ASI_FEATURE, line: parts(Object.entries(chosen.asi).map(([a, n]) => named(lineSymbol(ABILITY_ICONS[a as Ability]), `${SHORT[a as Ability]} +${n}`))), icon: AbilitiesSymbol }] : []),
    ...(chosen.feat ? [{ title: 'Feat', line: chosen.feat, icon: Award }] : []),
    ...proficiencies,
    ...(chosen.spells?.length ? [{ title: 'Spells', line: list(chosen.spells.map(spellName)), icon: Sparkles }] : []),
    ...(chosen.replacedSpell ? [{ title: 'Replaced spell', line: replaced(chosen.replacedSpell.from, chosen.replacedSpell.to), icon: ArrowLeftRight }] : []),
    ...(open.length ? [{ title: 'Still open', line: `${open.join(', ')}. Choose it on the sheet.`, icon: ClipboardList }] : []),
    { title: 'Hit points', line: `${chosen.hp === 'average' ? 'Average' : `Rolled ${entry.hpRoll}`}, ${signed(entry.hpGain)}.`, icon: Heart },
    ...(skipped.size ? [{ title: 'Skipped', line: `${[...skipped].map((s) => STEP_TITLES[s].toLowerCase()).join(', ')}.`, icon: ClipboardList }] : []),
  ];
  return (
    <StepColumns halves aside={(
      <RowGroup title="New on the sheet" icon={ClipboardList} note="Everything stays editable on the sheet. Undo level-up takes it back while the fields are as it wrote them.">
        <BlockRows>{lines.map((l) => <Row key={l.title} lead={l.icon ? <SymbolDisc icon={l.icon} ring={CHOICE_RING} className="size-10" /> : <ClassRing name={className} plain />} title={l.title} line={l.line}
          // A line that ends in entries: their symbols hang 4 px under the last capitals, so the 12 px to the hairline count from there.
          className={typeof l.line === 'string' ? undefined : 'pb-4!'} />)}</BlockRows>
      </RowGroup>
    )}>
      <RowGroup title="What changes" icon={LevelIcon}><Gains rows={rows} /></RowGroup>
    </StepColumns>
  );
}
