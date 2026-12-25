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
 * caster), summary. Optional steps can be skipped. The look follows the
 * "Level up" boards of the design canvas (Round 2, 2026-12-06): big choice
 * cards, 110-px stat cards, 2-px borders whatever the state, rem sizes so the
 * root font's growth from 2200 px scales them.
 */

import { useMemo, useState, type ComponentType } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft, ArrowRight, Award, BookOpen, Box, Check, ChevronsUp, Dices, Heart, HeartPlus, Library, Loader2,
  Minus, PenLine, Plus, ShieldCheck, Sparkles, WandSparkles, X,
} from 'lucide-react';
import AbilityIcon from '@/components/ui/AbilityIcon';
import Modal from '@/components/ui/Modal';
import { Input, Select } from '@/components/ui/Input';
import api from '@/services/api';
import { useFeatureMappingsQuery } from '@/hooks/useFeatureMappings';
import { useCampaignSpellsQuery } from '@/hooks/queries';
import { useOptionalCampaign } from '@/contexts/CampaignContext';
import { optionalRulesOf } from '@/utils/rules/optionalRules';
import { MULTICLASS_PREREQUISITES, levelUpHpDie, levelUpHpWays, mayMulticlassInto, tableRulesOf, type LevelUpHp } from '@/utils/rules/tableRules';
import { apiErrorMessage, apiErrorStatus } from '@/utils/errors';
import { cn } from '@/utils/cn';
import { levelInWords } from '@/utils/spells';
import { abilityModifier, fifthEditionSpellSaveDC, highestSpellLevelFor, slotChips, slotEditionOf } from '@/utils/rules/fifthEdition';
import { castingClasses, withSpellAbility } from '@/utils/rules/spellAbility';
import { hitDiceMaximum } from '@/utils/hitDice';
import { offerLabel, type GrantOffer, type GrantPicks } from '@/utils/profGrants';
import { readProficiencyGroups } from '@/utils/proficiencies';
import { settleDerivedStats } from '@/utils/sheetMechanics';
import {
  ASI_FEATURE,
  ClassSplitError,
  MAX_LEVEL,
  StaleLevelUpError,
  applyLevelUp,
  averageHitDie,
  featureDescription,
  learnOffers,
  offerFromList,
  offerLine,
  levelPreview,
  pickedLesson,
  prepareLevelUp,
  prepareLevelUpWithOffers,
  withSubclassCasting,
  proposeClassSplit,
  type Ability,
  type LevelUpChoices,
  type LibraryClass,
} from '@/utils/levelUp';
import type { Character } from '@/types';
import type { FifthEditionCharacterData, FifthEditionClassLevel } from '@/types/game-systems/fifthEdition';
import type { ClassListRow, SubclassListRow } from '@/types/classes';
import { pickerSubtitle, SpellPicker } from '../components/LibraryPicker';
import ListChoice from '../components/ListChoice';
import { FeatDetails, FeatSelect, type FeatFacts } from '@/components/character/builder/improvements';
import { feat as featEntry, featBonus, type BuilderFeat } from '@/utils/characterBuilder';
import { speciesNamesOf } from '@/utils/featPrerequisite';
import type { FeatRow } from '@/types/characterOptions';
import Markdown from '@/components/common/Markdown';
import '@/styles/note-markdown.css';
import { CARD_TITLE_CLASS } from '@/components/ui/PanelHeader';

const ABILITIES: Ability[] = ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'];
const SHORT: Record<Ability, string> = { strength: 'STR', dexterity: 'DEX', constitution: 'CON', intelligence: 'INT', wisdom: 'WIS', charisma: 'CHA' };
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** A label's symbol: a line icon, or an ability's own. */
type LabelIcon = ComponentType<{ className?: string; 'aria-hidden'?: 'true' }>;
const abilityIcon = (ability: Ability): LabelIcon => function Icon({ className }) { return <AbilityIcon ability={ability} className={className} />; };
/** One symbol per ability, shared with the character builder. */
export const ABILITY_ICONS: Record<Ability, LabelIcon> = {
  strength: abilityIcon('strength'), dexterity: abilityIcon('dexterity'), constitution: abilityIcon('constitution'),
  intelligence: abilityIcon('intelligence'), wisdom: abilityIcon('wisdom'), charisma: abilityIcon('charisma'),
};
/** A label's decorative symbol: 14 px, muted. */
const LABEL_ICON = 'size-3.5 shrink-0 text-ink-muted';
const signed = (n: number) => (n >= 0 ? `+${n}` : `−${-n}`);
const plusMinus = (n: number) => (n >= 0 ? `+ ${n}` : `− ${-n}`);
const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** SRD 5.1 "Multiclassing", Prerequisites (utils/rules/tableRules.ts): every ability listed, 13 or higher; Fighter either. The campaign's table rule decides whether they bind. */
export const PREREQUISITES: Readonly<Record<string, { all?: readonly Ability[]; any?: readonly Ability[] }>> = MULTICLASS_PREREQUISITES;

const CASTER_WORDS: Record<string, string> = { full: 'Full', half: 'Half', third: 'Third', pact: 'Pact', none: 'None' };

/** The SRD classes' marks, as the character creator draws them: an icon in a ring of the class's colour. A class of the library's own gets a plain ring. */
const CLASS_MARKS: Record<string, { path: string; ring: string }> = {
  barbarian: { path: 'M6 21 18 9M14 3c3 0 7 4 7 7l-4 1-4-4z', ring: '#e05a4f' },
  bard: { path: 'M14 4l6 6M9 11a5 5 0 1 0 4 4l5-5-4-4z', ring: '#e07ab8' },
  cleric: { path: 'M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM12 1v3M12 20v3M1 12h3M20 12h3', ring: '#e8c45a' },
  druid: { path: 'M5 19c0-9 6-14 15-14 0 9-5 15-14 15M5 19l7-7', ring: '#5bbf7a' },
  fighter: { path: 'M20 3v4L9 18l-3-3L17 4zM5 16l3 3M3 21l3-3', ring: '#9aa3b5' },
  monk: { path: 'M7 11V6a2 2 0 0 1 4 0v4M11 9V5a2 2 0 0 1 4 0v5M15 10V7a2 2 0 0 1 4 0v6c0 4-3 8-7 8s-6-2-7-5l-1-3a2 2 0 0 1 3-2z', ring: '#4fc0b0' },
  paladin: { path: 'M12 2 4 5v6c0 5 3.4 9.4 8 11 4.6-1.6 8-6 8-11V5z', ring: '#f0d98a' },
  ranger: { path: 'M5 3c8 2 14 8 16 16M5 3l14 14M5 3v6M5 3h6', ring: '#8fb85a' },
  rogue: { path: 'M14 3l7 7-9 9-3-3zM9 16l-6 6', ring: '#8d8b96' },
  sorcerer: { path: 'M12 2c1 4 6 6 6 12a6 6 0 0 1-12 0c0-3 2-5 3-6 0 2 1 3 2 3 0-3-1-6 1-9z', ring: '#e8774a' },
  warlock: { path: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z', ring: '#a06ee0' },
  wizard: { path: 'M12 2 6 20h12L12 2zM9 14h6', ring: '#5b9be0' },
};
const PLAIN_MARK = { path: 'M12 4v16M4 12h16', ring: 'rgb(var(--rgb-ink-muted))' };

function ClassMark({ name, large = false }: { name: string; large?: boolean }) {
  const mark = CLASS_MARKS[name.trim().toLowerCase()] ?? PLAIN_MARK;
  return (
    <span
      className={cn('grid shrink-0 place-items-center rounded-full bg-[radial-gradient(circle_at_50%_40%,var(--color-disc-centre),var(--color-disc-edge))]', large ? 'size-[3.25rem]' : 'size-10')}
      style={{ boxShadow: `inset 0 0 0 ${large ? 3 : 2}px ${mark.ring}` }}
      aria-hidden="true"
    >
      <svg className={large ? 'size-[1.625rem]' : 'size-5'} viewBox="0 0 24 24" fill="none" stroke="var(--color-disc-glyph)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={mark.path} /></svg>
    </span>
  );
}

// The boards' measures, in rem: controls 10 px round, cards 14, the dialog 16.
const CAP = 'text-xs leading-4 font-bold tracking-[0.04em] uppercase text-brand-ink';
const CARD = 'rounded-[0.875rem] border border-hairline bg-canvas';
const PANEL = 'rounded-[0.875rem] border border-hairline bg-surface';
/** A choice among siblings: 2 px whether chosen or not, so nothing moves; chosen by colour. */
const OPTION = 'rounded-[0.875rem] border-2 text-left text-ink focus-visible:outline-2 focus-visible:outline-brand';
const OPTION_ON = 'border-brand bg-brand/12';
const OPTION_OFF = 'border-ink/12 bg-surface hover:border-ink/25';
const TILE = 'rounded-[0.625rem] bg-surface-light p-u8 text-center';
const TILE_LABEL = 'flex items-center justify-center gap-1 whitespace-nowrap text-[0.6875rem] leading-[0.875rem] text-ink-muted';
const TILE_VALUE = 'mt-0.5 whitespace-nowrap text-sm leading-5 font-bold text-ink';
const SECTION = 'border-t-2 border-brand/50 pt-u8';
const PILL = 'inline-flex h-[1.625rem] shrink-0 items-center whitespace-nowrap rounded-full border px-3 text-[0.8125rem]';
const CLASS_PILL = 'border-info-ink/60 bg-info-ink/15 text-info-ink';
const BUTTON = 'inline-flex h-11 shrink-0 items-center justify-center gap-u8 whitespace-nowrap rounded-[0.625rem] border border-ink/12 px-u16 text-sm text-ink hover:bg-ink/5 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-brand';
const ACCENT_BUTTON = 'inline-flex h-11 shrink-0 items-center justify-center gap-u8 whitespace-nowrap rounded-[0.625rem] border border-brand px-u16 text-sm text-brand-ink';
const PRIMARY = 'inline-flex h-11 shrink-0 items-center justify-center gap-u8 whitespace-nowrap rounded-[0.625rem] bg-brand px-u16 text-sm sm:px-5 font-bold text-brand-text hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand';
const STEP_BUTTON = 'grid size-11 shrink-0 place-items-center rounded-[0.625rem] border border-ink/12 bg-surface-light text-ink hover:bg-ink/10 disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-brand';

type StepId = 'split' | 'class' | 'hp' | 'features' | 'asi' | 'spells' | 'summary';
const STEP_TITLES: Record<StepId, string> = {
  split: 'Confirm the classes', class: 'Class', hp: 'Hit points', features: 'New features', asi: 'Ability scores or feat',
  spells: 'Spells', summary: 'Summary',
};
const SKIPPABLE: ReadonlySet<StepId> = new Set(['features', 'asi', 'spells']);

/** − big number +, its label centred above. */
export function Stepper({ label, value, min, max, onChange, note }: {
  label: string; value: number; min: number; max: number; onChange: (n: number) => void; note?: string;
}) {
  return (
    <div className="flex flex-col items-center gap-u8">
      <div className={CAP}>{label}</div>
      <div className="grid grid-cols-[2.75rem_minmax(4rem,auto)_2.75rem] items-center gap-u8">
        <button type="button" className={STEP_BUTTON} aria-label={`Lower ${label.toLowerCase()}`} disabled={value <= min} onClick={() => onChange(Math.max(min, value - 1))}>
          <Minus className="size-[1.125rem]" aria-hidden="true" />
        </button>
        <div className="text-center">
          <div className="font-heading text-[2.5rem] font-bold leading-[2.75rem] text-ink" aria-live="polite">{value}</div>
          {note && <div className="mt-0.5 whitespace-nowrap text-xs text-ink-muted">{note}</div>}
        </div>
        <button type="button" className={STEP_BUTTON} aria-label={`Raise ${label.toLowerCase()}`} disabled={value >= max} onClick={() => onChange(Math.min(max, value + 1))}>
          <Plus className="size-[1.125rem]" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

/** A 110-px stat card: its label, a big serif value (before → after when given), a note. */
function Stat({ label, icon: Icon, before, value, note, dim = false, className }: {
  label: string; icon?: LabelIcon; before?: React.ReactNode; value: React.ReactNode; note?: React.ReactNode; dim?: boolean; className?: string;
}) {
  // Three-digit pairs ("100 → 112") would overflow a phone tile at full size.
  const long = `${typeof before === 'object' ? '' : before ?? ''}${typeof value === 'object' ? '' : value}`.length > 5;
  return (
    <div className={cn(CARD, 'flex h-[6.875rem] min-w-0 flex-col items-center justify-between px-u8 py-3 text-center sm:px-u16', dim && 'opacity-55', className)}>
      <div className={cn(CAP, 'flex min-w-0 max-w-full items-center justify-center gap-1')}>{Icon && <Icon className={LABEL_ICON} aria-hidden="true" />}<span className="truncate text-[0.6875rem] sm:text-xs max-sm:tracking-normal">{label}</span></div>
      <div className={cn('whitespace-nowrap font-heading font-bold leading-none text-ink', long ? 'text-[1.625rem]' : 'text-[2.0625rem]')}>
        {before !== undefined && <>{before}<span className="mx-[0.375rem] font-normal text-ink-muted">→</span></>}{value}
      </div>
      {note && <div className="max-w-full truncate text-[0.8125rem] leading-[1.125rem] text-ink-muted">{note}</div>}
    </div>
  );
}

/** A dot list: the dot in its own column, wrapped text never under it. Class blue unless told. */
function DotList({ items }: { items: Array<{ key: string; dot?: string; children: React.ReactNode }> }) {
  return (
    <ul className="mt-[0.375rem] flex flex-col gap-[0.375rem]">
      {items.map((item) => (
        <li key={item.key} className="grid grid-cols-[0.875rem_minmax(0,1fr)] gap-[0.375rem] text-[0.875rem] leading-[1.1875rem] text-ink">
          <span className={cn('mt-[0.34375rem] size-2 rounded-full', item.dot ?? 'bg-info-ink')} aria-hidden="true" />
          <span className="min-w-0">{item.children}</span>
        </li>
      ))}
    </ul>
  );
}

export interface LevelUpWizardProps {
  character: Character;
  onClose: () => void;
  /** The character as saved with the new level. */
  onApplied: (character: Character) => void;
  /** The campaign's edition, for the slot rules; 2014 where absent. */
  edition?: string;
}

export default function LevelUpWizard({ character, onClose, onApplied, edition }: LevelUpWizardProps) {
  const sheet = character.data as FifthEditionCharacterData;
  const campaignId = character.campaignId;
  const listQuery = useQuery({
    queryKey: ['campaign-classes', campaignId],
    queryFn: () => api.listCampaignClasses(campaignId!),
    enabled: !!campaignId,
  });
  const library: ClassListRow[] = useMemo(() => listQuery.data?.classes ?? [], [listQuery.data]);
  // The campaign's optional rules (Campaign.optionalRules): without Feats no feat in place of the improvement, without Multiclassing no new class.
  // shortcut: kept by the wizard and the builder only; the server saves a sheet with a feat or a second class all the same. Refuse it there if a player edits round it.
  const shownCampaign = useOptionalCampaign()?.campaign;
  const optional = optionalRulesOf(shownCampaign?.id === campaignId ? shownCampaign?.optionalRules : character.campaign?.optionalRules);
  // The table rules (Campaign.rules, utils/rules/tableRules.ts): how a level's hit points are taken, and whether a new class asks for its ability scores. The server judges the saved level-up by them too.
  const table = tableRulesOf(shownCampaign?.id === campaignId ? shownCampaign?.rules : character.campaign?.rules);
  // The DM can always level up (the server lets the DM through): the table's hit point and class rules bind the players.
  const isGm = useOptionalCampaign()?.userRole === 'GM';
  const hpWays = levelUpHpWays(isGm ? 'choose' : table.levelUpHp);
  const subclassRows: SubclassListRow[] = useMemo(() => listQuery.data?.subclasses ?? [], [listQuery.data]);

  const needsSplit = !sheet.classes?.length;
  const [split, setSplit] = useState<FifthEditionClassLevel[] | null>(null);
  const proposed = useMemo(() => (library.length ? proposeClassSplit(sheet, library) : null), [sheet, library]);
  const classes: FifthEditionClassLevel[] = useMemo(() => (needsSplit ? split ?? proposed?.classes ?? [] : sheet.classes!), [needsSplit, split, proposed, sheet.classes]);
  // Without Multiclassing a character with a class levels in its own classes only.
  const offered = useMemo(() => (optional.multiclassing || classes.length === 0 ? library : library.filter((c) => classes.some((x) => sameName(x.name, c.name)))), [optional.multiclassing, library, classes]);

  const [classId, setClassId] = useState<string | null>(null);
  const [subclassName, setSubclassName] = useState('');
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
  const [spells, setSpells] = useState<Array<NonNullable<LevelUpChoices['spells']>[number] & { lesson?: string }>>([]);
  // The class list chosen for a lesson that offers several, by the feature's name.
  const [listOf, setListOf] = useState<Record<string, string>>({});
  const [grantPicks, setGrantPicks] = useState<GrantPicks>({});
  const [skipped, setSkipped] = useState<ReadonlySet<StepId>>(new Set());
  const [stepIndex, setStepIndex] = useState(0);
  /** The spells as the library picker opened over them, which its Cancel gives back; null while it is closed. */
  const [spellsBefore, setSpellsBefore] = useState<typeof spells | null>(null);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  // The class levelled: the one chosen, else the character's own when it has one.
  const ownRow = classes.length === 1 ? library.find((c) => sameName(c.name, classes[0].name)) : undefined;
  const classRow = offered.find((c) => c.id === classId) ?? ownRow;
  const detailQuery = useQuery({
    queryKey: ['campaign-class', campaignId, classRow?.id],
    queryFn: () => api.getCampaignClass(campaignId!, classRow!.id),
    enabled: !!campaignId && !!classRow,
  });
  const cls: LibraryClass | undefined = detailQuery.data ?? classRow;
  const current = classRow ? classes.find((c) => sameName(c.name, classRow.name)) : undefined;
  const subclassOptions = classRow ? subclassRows.filter((s) => sameName(s.className, classRow.name)) : [];
  const subclass = detailQuery.data?.subclasses.find((s) => s.name === subclassName);
  // A subclass that casts where its class does not (a third caster): the one the sheet has, else the one chosen now.
  const castingSubclass = subclassOptions.find((s) => current?.subclass && sameName(s.name, current.subclass)) ?? (!current?.subclass ? subclass : undefined);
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
  const abilityOpen = !!feat && (feats.find((f) => f.id === feat.id)?.data.abilityBonus?.from.length ?? 0) > 1 && !featBonus(feat, feats);
  // The instance's mappings, read before the SRD table; the SRD table alone while they load or if the read fails.
  const mappings = useFeatureMappingsQuery().data;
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
    subclasses: subclassRows,
    ...(edition ? { edition } : {}),
    ...(mappings ? { mappings } : {}),
    ...(spellLibrary?.length ? { spellLibrary } : {}),
    ...(Object.keys(grantPicks).length ? { grantPicks } : {}),
  } : null;

  // Spells a new feature lets the character pick (Bonus Cantrip), offered in the spell step; the cantrips it gives outright the level-up adds itself.
  const lessons = (() => {
    if (!base) return [];
    try { return learnOffers(sheet, base).filter((o) => o.pick); } catch { return []; }
  })();
  // A lesson's spells count only while its feature is gained (not after another feat, the points instead, or Skip).
  const picked = spells.filter((s) => !s.lesson || lessons.some((o) => o.feature === s.lesson));
  const choices: LevelUpChoices | null = base && { ...base, ...(picked.length && !skipped.has('spells') ? { spells: picked } : {}) };

  // What the engine makes of the choices so far, for every step and the summary; cheap, so worked out each render.
  const prepared = (() => {
    if (!choices) return null;
    try {
      const { entry, offers } = prepareLevelUpWithOffers(sheet, choices);
      return { entry, offers, after: applyLevelUp(sheet, entry), error: null };
    } catch (err) {
      return { entry: null, offers: [] as GrantOffer[], after: null, error: err instanceof Error ? err.message : 'This level-up cannot be worked out.' };
    }
  })();

  // A feat's own choices (skills, a tool) are asked for where the feat is taken, not in the features step before it.
  const featOffer = (o: { feature: string }) => !!choices?.feat && sameName(o.feature, choices.feat.name);

  const picks = lessons.map((o) => offerFromList(o, listOf[o.feature], featOffer(o)));
  // A pick from a class's list (Bonus Cantrip: druid) narrows the picker to that list, with the levelled class's own beside it for the spells the class itself learns.
  const pickLists = [...new Set(picks.flatMap((o) => (o.pick?.list ? [o.pick.list.trim().toLowerCase()] : [])))];
  const spellLists = pickLists.length && castCls ? [...new Set([...pickLists, ...(castCls.progression.casterKind !== 'none' ? [castCls.name.trim().toLowerCase()] : [])])] : undefined;
  const caster = !!castCls && (castCls.progression.casterKind !== 'none' || slotChips(sheet).length > 0 || picks.length > 0);
  // New spells are the levelled class's: up to its own table's highest level, slots above that being for upcasting only; a class that casts nothing goes by the sheet's.
  const ownSpellLevel = castCls && preview ? highestSpellLevelFor({ kind: castCls.progression.casterKind, level: preview.classLevel }, slotEditionOf(edition)) : 0;
  const spellLevelLimit = castCls?.progression.casterKind === 'none' ? highestSlot(prepared?.after ?? sheet) : ownSpellLevel;
  // A lesson's spell may be of a higher level than the class learns (a feat's 1st-level spell for a Fighter).
  const pickerLevel = Math.max(spellLevelLimit, ...picks.map((o) => o.pick!.level));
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
  const abilityScore = (a: Ability) => sheet.stats?.[a]?.score ?? 10;
  const minimumsUnmet = !isGm && !!classRow && classes.length > 0 && !classes.some((c) => sameName(c.name, classRow.name)) && !mayMulticlassInto(table, classRow.name, classes.map((c) => c.name), abilityScore);
  const subclassMissing = !!preview?.subclassDue && subclassOptions.length > 0 && !subclassName;
  const canNext = step === 'split' ? splitReady
    : step === 'class' ? !!classRow && !!preview && !subclassMissing && !minimumsUnmet
      : step === 'hp' ? hpMode === 'average' || rolled
      : notNeeded ? true
      : step === 'asi' ? improvement === 'feat' ? !!feat?.name.trim() && !abilityOpen : !!asi
        : true;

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
      const entry = prepareLevelUp(freshSheet, needsSplit && freshSheet.classes?.length ? { ...choices, classes: undefined } : choices);
      const data = settleDerivedStats(applyLevelUp(freshSheet, entry));
      const { character: saved } = await api.updateCharacter(character.id, { data, updatedAt: fresh.updatedAt });
      onApplied(saved);
    } catch (err) {
      setProblem(
        apiErrorStatus(err) === 409 ? 'The character was changed while you applied. Your choices are kept: apply again.'
          : err instanceof ClassSplitError || err instanceof StaleLevelUpError ? err.message
            : apiErrorMessage(err) ?? 'The level-up could not be saved. Try again.',
      );
    } finally {
      setSaving(false);
    }
  };

  const name = sheet.characterName || character.name;
  const nextLevel = sheet.level + 1;
  const classLevel = (current?.level ?? 0) + 1;
  const pills = (
    <>
      {/* A phone has room for one pill beside the title: the class, from its level to the next. */}
      <span className={cn(PILL, 'border-ink/20 text-ink max-sm:hidden')}>{name}</span>
      <span className={cn(PILL, 'border-ink/20 text-ink max-sm:hidden')}>Level {sheet.level} → {nextLevel}</span>
      {classRow ? (
        <span className={cn(PILL, CLASS_PILL)}>
          <span className="max-sm:hidden">{classRow.name} {classLevel}</span>
          <span className="sm:hidden">{classRow.name} {classLevel > 1 ? `${classLevel - 1} → ${classLevel}` : classLevel}</span>
        </span>
      ) : <span className={cn(PILL, 'border-dashed border-ink/30 text-ink-muted')}>Class</span>}
    </>
  );

  const subtitle: Record<StepId, React.ReactNode> = {
    split: null,
    class: ownRow
      ? <><span className="max-sm:hidden">Keep going as a {ownRow.name}, or take a first level in another class.</span><span className="sm:hidden">Keep going as a {ownRow.name}, or start another class.</span></>
      : 'Choose the class that gains the level.',
    hp: <><span className="max-sm:hidden">Roll your hit die or take the average; Constitution is added either way.</span><span className="sm:hidden">Roll or take the average; Constitution is added.</span></>,
    features: `What level ${classLevel} brings. The texts go onto the sheet as shown here.`,
    asi: optional.feats
      ? <><span className="max-sm:hidden">{ASI_FEATURE}: place two points, or take a feat your DM allows.</span><span className="sm:hidden">Place two points, or take a feat.</span></>
      : <><span className="max-sm:hidden">{ASI_FEATURE}: place two points. This campaign plays without feats.</span><span className="sm:hidden">Place two points.</span></>,
    spells: 'Spell slots at the new level, and the spells you add.',
    summary: classRow && classes.length === 1 && current
      ? `${name} becomes a level ${nextLevel} ${classRow.name}.`
      : `${name} becomes level ${nextLevel}${classRow ? `, ${classRow.name} ${classLevel}` : ''}.`,
  };

  const blocked = !campaignId ? 'This character is in no campaign, and the class library is a campaign\'s. Add the character to a campaign to level up here, or change the sheet by hand.'
    : sheet.level >= MAX_LEVEL ? `${name} is at level ${MAX_LEVEL}, the highest.`
      : listQuery.isError ? apiErrorMessage(listQuery.error) ?? 'The class library could not be loaded.'
        : !listQuery.isLoading && library.length === 0 ? 'The campaign\'s class library is empty. An administrator can import the SRD classes from the Spell Library\'s import menu.'
          : null;

  return (
    <Modal
      icon={ChevronsUp}
      open
      onClose={onClose}
      title="Level up"
      titleAside={pills}
      fitContent
      phoneSheet
      closeDisabled={saving}
      panelClassName="max-w-[58.75rem] border-float-edge bg-surface px-u16 pb-u16 pt-u8 sm:pt-u16 sm:rounded-2xl"
    >
      {blocked ? (
        <p className="text-sm text-ink-muted [text-box:trim-start_cap_alphabetic] not-supports-[text-box:trim-start_cap_alphabetic]:-mt-[.3125rem]">{blocked}</p>
      ) : listQuery.isLoading ? (
        <p className="text-sm text-ink-muted [text-box:trim-start_cap_alphabetic] not-supports-[text-box:trim-start_cap_alphabetic]:-mt-[.3125rem]">Loading the class library...</p>
      ) : (
        <>
          <div className="shrink-0 pb-u16">
            <h3 className={cn('leading-6', CARD_TITLE_CLASS)}>{STEP_TITLES[step]}</h3>
            {subtitle[step] && <p className="mt-[0.375rem] text-sm leading-5 text-ink-muted">{subtitle[step]}</p>}
          </div>
          <div className="flex min-h-0 flex-1 flex-col gap-u16 overflow-y-auto">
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
                enforced={table.multiclassMinimums}
                sheet={sheet}
                library={offered}
                classes={classes}
                selected={classRow}
                detailTexts={detailQuery.data}
                preview={preview}
                subclassOptions={subclassOptions}
                subclassName={subclassName}
                onSubclass={setSubclassName}
                onSelect={(id) => { setClassId(id); setSubclassName(''); setRoll(1); setRolled(false); }}
              />
            )}
            {step === 'hp' && cls && (
              <HpStep sheet={sheet} cls={cls} mode={hpMode} roll={roll} onMode={setHpMode} onRoll={(n) => { setRoll(n); setRolled(true); }} rolled={rolled} rule={isGm ? 'choose' : table.levelUpHp} gain={prepared?.entry?.hpGain} after={prepared?.after?.hp?.maximum} />
            )}
            {step === 'features' && cls && preview && (
              <FeaturesStep cls={detailQuery.data ?? cls} subclass={subclass} preview={preview} existingSubclass={current?.subclass} feat={choices?.feat} loading={detailQuery.isLoading}
                offers={(prepared?.offers ?? []).filter((o) => !featOffer(o))} onPick={(id, names) => setGrantPicks((p) => ({ ...p, [id]: names }))} />
            )}
            {notNeeded && <p className="text-sm text-ink-muted">{notNeeded}</p>}
            {step === 'asi' && !notNeeded && (
              <AsiStep
                sheet={sheet}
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
                before={sheet}
                after={prepared?.after ?? null}
                className={prepared?.entry?.className}
                preview={preview}
                spells={picked}
                onChange={setSpells}
                onPick={() => setSpellsBefore(spells)}
                maxLevel={pickerLevel}
                offers={picks.map((o) => offerLine(o.feature, o.pick!))}
                lists={picks.flatMap((o) => (o.pick!.lists ? [{ feature: o.feature, value: o.pick!.list!, options: o.pick!.lists }] : []))}
                // The spells picked from the old list go with it, and no other lesson's.
                onList={(feature, list) => { setListOf((l) => ({ ...l, [feature]: list })); setSpells((all) => all.filter((s) => s.lesson !== feature)); }}
              />
            )}
            {step === 'summary' && <SummaryStep sheet={sheet} prepared={prepared} skipped={skipped} />}
          </div>

          {(problem || (prepared?.error && step !== 'split')) && (
            <p role="alert" className="shrink-0 pt-u8 text-sm text-danger-ink">{problem ?? prepared?.error}</p>
          )}

          {/* Back | Step N of M | Skip, Next. A phone: the step on its own line above, the buttons sharing the row. */}
          <footer className="mt-u16 flex shrink-0 flex-wrap items-center gap-[0.625rem] border-t border-hairline pt-u16">
            <div className="flex-1 text-center text-[0.8125rem] text-ink-muted max-sm:order-first max-sm:basis-full">
              Step {Math.min(stepIndex, steps.length - 1) + 1} of {steps.length}
            </div>
            <button type="button" className={cn(BUTTON, 'max-sm:flex-1 sm:order-first')} onClick={() => go(-1)} disabled={stepIndex === 0 || saving}>
              <ArrowLeft className="size-4" aria-hidden="true" /> Back
            </button>
            {SKIPPABLE.has(step) && (
              <button type="button" className={cn(BUTTON, 'max-sm:flex-1')} onClick={skip} disabled={saving}>Skip</button>
            )}
            {step === 'summary' ? (
              <button type="button" className={cn(PRIMARY, 'max-sm:flex-1')} onClick={() => void apply()} disabled={!prepared?.entry || saving} aria-busy={saving || undefined}>
                {saving ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Check className="size-4" aria-hidden="true" />}
                Advance to level {nextLevel}
              </button>
            ) : (
              <button type="button" className={cn(PRIMARY, 'max-sm:flex-1')} onClick={next} disabled={!canNext}>
                Next <ArrowRight className="size-4" aria-hidden="true" />
              </button>
            )}
          </footer>

          {spellsBefore && campaignId && (
            <SpellPicker
              campaignId={campaignId}
              subtitle={pickerSubtitle(name, sheet)}
              phoneSheetHandle={false}
              maxLevel={pickerLevel}
              initialLevel={picks.length === 1 ? picks[0].pick!.level : undefined}
              classLists={spellLists}
              onClose={() => { setSpells(spellsBefore); setSpellsBefore(null); }}
              onDone={() => setSpellsBefore(null)}
              onPick={(s) => {
                if (picked.some((x) => sameName(x.name, s.name))) return { refused: `${s.name} is chosen already.` };
                const lesson = pickedLesson(picks, s, castCls?.name, picked);
                if (s.level > spellLevelLimit && !lesson?.room) return { refused: `${s.name} is above the level the class learns.` };
                setSpells([...picked, { name: s.name, level: s.level, ritual: s.ritual, concentration: s.concentration, librarySpellId: s.id, ability: lesson?.ability, lesson: lesson?.feature }]);
                return `Added ${s.name}.`;
              }}
            />
          )}
        </>
      )}
    </Modal>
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
    <>
      <p className="text-sm leading-5 text-ink-muted">
        This sheet names its class as <strong className="text-ink">{sheet.class?.trim() || 'nothing yet'}</strong> but records no levels per class.
        Confirm how its {sheet.level} {sheet.level === 1 ? 'level is' : 'levels are'} split, once; the level-up builds on it.
        A name the library does not know stays an entry of your own.
      </p>
      <div className={cn(PANEL, 'divide-y divide-hairline')}>
        {classes.map((c, i) => {
          const known = library.find((l) => sameName(l.name, c.name));
          const own = subclasses.filter((s) => known && sameName(s.className, known.name));
          return (
            <div key={i} className="grid grid-cols-1 items-center gap-u12 p-u12 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_2.75rem]">
              {/* A phone: the X beside the class select; wider, `contents` puts it in the row's last column. */}
              <div className="flex items-end gap-u8 sm:contents">
              <label className="flex min-w-0 flex-1 flex-col gap-1.5 text-xs text-ink-muted">Class
                <Select value={c.name} onChange={(e) => set(i, { name: e.target.value, subclass: undefined })} className="min-h-11">
                  {library.map((l) => <option key={l.id} value={l.name}>{l.name}</option>)}
                  {free.map((n) => <option key={`free-${n}`} value={n}>{n} (own entry)</option>)}
                </Select>
              </label>
              <button
                type="button"
                aria-label={`Remove ${c.name}`}
                disabled={classes.length === 1}
                onClick={() => onChange(classes.filter((_, j) => j !== i))}
                className="grid size-11 shrink-0 place-items-center rounded-[0.625rem] border border-ink/12 text-ink-muted hover:bg-ink/5 disabled:opacity-40 sm:order-last"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
              </div>
              <Stepper label="Level" value={c.level} min={0} max={MAX_LEVEL} onChange={(level) => set(i, { level })} />
              <label className="flex flex-col gap-1.5 text-xs text-ink-muted">Subclass
                <Select value={c.subclass ?? ''} onChange={(e) => set(i, { subclass: e.target.value || undefined })} className="min-h-11">
                  <option value="">None yet</option>
                  {own.map((s) => <option key={s.id} value={s.name}>{s.name}</option>)}
                  {c.subclass && !own.some((s) => s.name === c.subclass) && <option value={c.subclass}>{c.subclass} (own entry)</option>}
                </Select>
              </label>
            </div>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-u12">
        <button type="button" className={BUTTON} onClick={() => onChange([...classes, { name: library[0]?.name ?? 'Class', level: 0 }])}>
          <Plus className="size-4" aria-hidden="true" /> Add a class
        </button>
        <p role="status" className={cn('text-sm', total === sheet.level ? 'text-success-ink' : 'text-danger-ink')}>
          Levels: {total} of {sheet.level}
        </p>
      </div>
    </>
  );
}

function ClassStep({ sheet, library, classes, selected, detailTexts, preview, subclassOptions, subclassName, onSubclass, onSelect, enforced }: {
  /** The campaign asks for the ability minimums of a new class. */
  enforced: boolean;
  sheet: FifthEditionCharacterData;
  library: ClassListRow[];
  classes: FifthEditionClassLevel[];
  selected: ClassListRow | undefined;
  detailTexts: LibraryClass | undefined;
  preview: ReturnType<typeof levelPreview> | null;
  subclassOptions: SubclassListRow[];
  subclassName: string;
  onSubclass: (name: string) => void;
  onSelect: (id: string) => void;
}) {
  const score = (a: Ability) => sheet.stats?.[a]?.score ?? 10;
  const multiclass = !!selected && !classes.some((c) => sameName(c.name, selected.name));
  const prereq = selected ? PREREQUISITES[selected.name.toLowerCase()] : undefined;
  const prereqText = (p: NonNullable<typeof prereq>) => (p.all ?? p.any ?? []).map((a) => `${capital(a)} 13 (${score(a)})`).join(p.any ? ' or ' : ' and ');
  const prereqMet = (p: NonNullable<typeof prereq>) => (p.any ? p.any.some((a) => score(a) >= 13) : (p.all ?? []).every((a) => score(a) >= 13));
  const ownPrereqs = classes.map((c) => PREREQUISITES[c.name.toLowerCase()]).filter((p): p is NonNullable<typeof prereq> => !!p);
  return (
    <div className="flex flex-col gap-u16 lg:flex-row">
      <div className="grid min-w-0 flex-1 grid-cols-2 content-start gap-u8 sm:grid-cols-3">
        {library.map((c) => {
          const has = classes.find((x) => sameName(x.name, c.name));
          const on = selected?.id === c.id;
          return (
            <button
              key={c.id}
              type="button"
              aria-pressed={on}
              onClick={() => onSelect(c.id)}
              className={cn(OPTION, on ? OPTION_ON : OPTION_OFF, 'flex h-16 items-center gap-[0.625rem] px-[0.625rem]')}
            >
              <ClassMark name={c.name} />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-sm font-semibold leading-5">{c.name}</span>
                <span className="mt-[0.375rem] truncate text-[0.8125rem] leading-[1.125rem] text-ink-muted">
                  d{c.progression.hitDie} · {has ? `level ${has.level + 1}` : 'new class'}
                </span>
              </span>
            </button>
          );
        })}
      </div>

      {selected && preview && (
        <aside aria-label="Selected class" className={cn(PANEL, 'flex w-full shrink-0 flex-col gap-u12 self-start p-u16 lg:w-[21.25rem]')}>
          <div className="flex items-center gap-u12">
            <ClassMark name={selected.name} large />
            <div className="min-w-0">
              <div className={cn('leading-tight', CARD_TITLE_CLASS)}>{selected.name} {preview.classLevel}</div>
              <div className="mt-[0.375rem] text-[0.8125rem] text-ink-muted">{multiclass ? 'A new class: multiclassing' : 'Your class, one level on'}</div>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-[0.375rem]">
            <div className={TILE}><div className={TILE_LABEL}><Dices className={LABEL_ICON} aria-hidden="true" />Hit die</div><div className={TILE_VALUE}>d{selected.progression.hitDie}</div></div>
            <div className={TILE}><div className={TILE_LABEL}><ShieldCheck className={LABEL_ICON} aria-hidden="true" />Saves</div><div className={TILE_VALUE}>{selected.progression.savingThrows.map((a) => SHORT[a]).join(' · ') || '–'}</div></div>
            <div className={TILE}><div className={TILE_LABEL}><Sparkles className={LABEL_ICON} aria-hidden="true" />Spellcasting</div><div className={TILE_VALUE}>{CASTER_WORDS[selected.progression.casterKind]}</div></div>
          </div>
          <div className={SECTION}>
            <div className={CAP}>Level {preview.classLevel}</div>
            <DotList items={[
              ...preview.features.map((f) => ({ key: f, children: f })),
              ...(preview.asi ? [{ key: 'asi', children: `${ASI_FEATURE} or a feat` }] : []),
              ...(preview.features.length === 0 && !preview.asi ? [{ key: 'none', dot: 'bg-ink-muted', children: <span className="text-ink-muted">No new class features; the subclass may add some.</span> }] : []),
            ]} />
          </div>
          {multiclass && prereq && (
            <div className={SECTION}>
              <div className={CAP}>Multiclass prerequisites</div>
              <DotList items={[
                { key: 'new', dot: prereqMet(prereq) ? 'bg-success' : 'bg-danger', children: <>{selected.name}: {prereqText(prereq)}</> },
                ...ownPrereqs.map((p, i) => ({ key: `own-${i}`, dot: prereqMet(p) ? 'bg-success' : 'bg-danger', children: <>{classes[i]?.name}: {prereqText(p)}</> })),
              ]} />
              <p className="mt-[0.375rem] text-[0.8125rem] leading-[1.45] text-ink-muted">{enforced ? 'This campaign asks for these.' : 'SRD 5.1 asks for these; this campaign ignores them.'}</p>
            </div>
          )}
          {preview.subclassDue && (
            <div className={SECTION}>
              <label className="flex flex-col gap-[0.375rem]">
                <span className={CAP}>{selected.progression.subclassTitle ?? 'Subclass'}</span>
                {subclassOptions.length > 0 ? (
                  <Select value={subclassName} onChange={(e) => onSubclass(e.target.value)} className="min-h-11">
                    <option value="">Choose...</option>
                    {subclassOptions.map((s) => <option key={s.id} value={s.name}>{s.name}</option>)}
                  </Select>
                ) : (
                  <span className="text-[0.8125rem] text-ink-muted">The library has none for this class; write it on the sheet afterwards.</span>
                )}
              </label>
            </div>
          )}
          {!detailTexts && <p className="text-xs text-ink-muted">Loading the class...</p>}
        </aside>
      )}
    </div>
  );
}

/** One of the two hit-point choices: name, description and a 44-px control row beside a big value; a phone stacks name, value, control. */
function HpChoice({ on, name, description, value, control, onClick, disabled }: {
  on: boolean; name: string; description: string; value: React.ReactNode; control: React.ReactNode; onClick: () => void;
  /** The campaign's rule leaves this way out. */
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={disabled}
      onClick={onClick}
      className={cn(OPTION, on ? OPTION_ON : OPTION_OFF, 'flex flex-col items-center gap-u8 px-u12 py-3 text-center sm:p-u16')}
    >
      <span className="font-heading text-base font-bold leading-6 sm:text-[1.1875rem]">{name}</span>
      <span className={cn('-mt-u8 text-[0.875rem] leading-[1.125rem] text-ink-muted', !disabled && 'max-sm:hidden')}>{description}</span>
      <span className={cn('font-heading text-[2.75rem] font-bold leading-[2.75rem] sm:text-[3.5rem] sm:leading-none', !on && 'text-ink-muted')}>{value}</span>
      {!disabled && <span className="flex">{control}</span>}
    </button>
  );
}

function HpStep({ sheet, cls, mode, roll, rolled, onMode, onRoll, gain, after, rule }: {
  /** The die has been rolled (or entered): until then a rolled choice shows no number and no gain. */
  rolled: boolean;
  sheet: FifthEditionCharacterData; cls: LibraryClass; mode: 'average' | 'roll'; roll: number;
  /** The campaign's hit points on level-up rule: which ways are open, and whether a rolled 1 is rolled again. */
  rule: LevelUpHp;
  onMode: (m: 'average' | 'roll') => void; onRoll: (n: number) => void; gain?: number; after?: number;
}) {
  const die = cls.progression.hitDie;
  const con = sheet.stats?.constitution?.modifier ?? 0;
  const average = averageHitDie(die);
  const before = sheet.hp?.maximum;
  const chosen = <span className="inline-flex h-11 items-center gap-u8 whitespace-nowrap rounded-full border border-brand/60 bg-brand/14 px-u16 text-sm font-semibold text-brand-ink"><Check className="size-4" aria-hidden="true" /> Chosen</span>;
  const ways = levelUpHpWays(rule);
  const rollDie = () => { onRoll(levelUpHpDie(rule, die, (sides) => 1 + Math.floor(Math.random() * sides))); onMode('roll'); };
  return (
    <>
      <div className="grid grid-cols-2 gap-[0.625rem] sm:gap-u12">
        <HpChoice
          on={mode === 'roll'}
          name={`Roll d${die}`}
          description={!ways.roll ? 'Not open in this campaign.' : rule === 'rerollOnes' ? 'Roll at the table or here. A 1 is rolled once more.' : 'Roll at the table or here.'}
          value={mode === 'roll' && rolled ? roll : '–'}
          disabled={!ways.roll}
          // A rule that leaves only the roll takes the first one; a click after it is no second try.
          onClick={mode === 'roll' && rolled && !ways.average ? () => undefined : rollDie}
          control={mode === 'roll' && rolled ? chosen : <span className={ACCENT_BUTTON}><Box className="size-[1.125rem]" aria-hidden="true" /> Roll</span>}
        />
        <HpChoice
          on={mode === 'average'}
          name="Take the average"
          description={!ways.average ? 'Not open in this campaign.' : `The fixed value for a d${die}.`}
          value={average}
          disabled={!ways.average}
          onClick={() => onMode('average')}
          control={mode === 'average' ? chosen : <span className={BUTTON}>Choose</span>}
        />
      </div>
      {mode === 'roll' && rolled && <Stepper label={`d${die} rolled at the table`} value={roll} min={1} max={die} onChange={onRoll} />}
      <div className="grid grid-cols-2 gap-[0.625rem] sm:grid-cols-3 sm:gap-u12">
        <Stat className="max-sm:hidden" label="Hit die" icon={Dices} value={`d${die}`} note={cls.name} />
        <Stat label="Gained" icon={HeartPlus} value={gain === undefined || (mode === 'roll' && !rolled) ? '–' : signed(gain)} note={`${mode === 'average' ? average : roll} ${plusMinus(con)} Constitution`} />
        <Stat
          label="New maximum"
          icon={Heart}
          before={before}
          value={mode === 'roll' && !rolled ? '–' : after ?? '–'}
          note={gain === undefined || (mode === 'roll' && !rolled) ? undefined : <><span className="max-sm:hidden">Current hit points rise by {gain} too</span><span className="sm:hidden">Current HP too</span></>}
        />
      </div>
    </>
  );
}

function FeaturesStep({ cls, subclass, preview, existingSubclass, feat, loading, offers, onPick }: {
  cls: LibraryClass;
  subclass: (LibraryClass & { name: string }) | undefined | { name: string; source: string; progression: { features: Array<{ level: number; name: string }> }; featureTexts?: Record<string, string> | null };
  preview: ReturnType<typeof levelPreview>;
  existingSubclass?: string;
  feat?: { name: string; description?: string };
  loading: boolean;
  /** Proficiencies and expertise the new features let the player choose. */
  offers: GrantOffer[];
  onPick: (id: string, names: string[]) => void;
}) {
  const sub = subclass && 'features' in subclass.progression ? subclass as { name: string; source: string; progression: { features: Array<{ level: number; name: string }> }; featureTexts?: Record<string, string> | null } : undefined;
  const subFeatures = sub ? sub.progression.features.filter((f) => (existingSubclass ? f.level === preview.classLevel : f.level <= preview.classLevel)) : [];
  // Origin by colour, never a source pill: the class's and subclass's features blue, a feat (the player's own) amber.
  const cards = [
    ...preview.features.map((name) => ({ key: `c-${name}`, name, border: 'border-info-ink/60', text: featureDescription(cls, name) })),
    ...(preview.asi && !feat ? [{ key: 'asi', name: ASI_FEATURE, border: 'border-info-ink/60', text: 'Increase one ability score by 2, or two ability scores by 1 each. You can\'t increase an ability score above 20 this way. Your DM may allow a feat instead.', next: true }] : []),
    ...subFeatures.map((f) => ({ key: `s-${f.name}`, name: f.name, border: 'border-info-ink/60', text: featureDescription(sub!, f.name) })),
    ...(feat ? [{ key: 'feat', name: feat.name, border: 'border-warning-ink/60', text: feat.description }] : []),
  ];
  // An offer sits in the card of the feature that gives it (the first card of that name not served yet); one with no card (a class's multiclass proficiencies) gets a card of its own.
  const lowered = (n: string) => n.trim().toLowerCase();
  const served = new Set<string>();
  const withOffers = cards.map((c) => ({ ...c, offers: offers.filter((o) => !served.has(o.id) && lowered(o.feature) === lowered(c.name) && (served.add(o.id), true)) }));
  const loose = offers.filter((o) => !served.has(o.id));
  if (loading) return <p className="text-sm text-ink-muted">Loading the feature texts...</p>;
  if (cards.length === 0 && offers.length === 0) return <p className="text-sm leading-5 text-ink-muted">No new features at this level{existingSubclass ? '' : ' from the class'}. Your subclass may add some; the sheet keeps what you write.</p>;
  return (
    <div className="flex flex-col gap-[0.625rem]">
      {withOffers.map((c) => (
        <article key={c.key} className={cn('rounded-[0.875rem] border-2 bg-canvas p-u16', c.border)}>
          <h4 className={cn('leading-6', CARD_TITLE_CLASS)}>{c.name}</h4>
          {/* Open5e texts are Markdown (bold, tables), shown as the notes show it. */}
          <div className="prose-notes mt-[0.375rem] text-sm leading-[1.3125rem]" style={{ color: 'rgb(var(--rgb-ink-muted))' }}>
            <Markdown terms>{c.text?.trim() || 'No text in the library; the sheet gets the name.'}</Markdown>
          </div>
          {'next' in c && <div className="mt-[0.375rem] text-[0.8125rem] leading-[1.125rem] text-brand-ink">Chosen in the next step.</div>}
          {c.offers.map((o) => <GrantPicker key={o.id} offer={o} onPick={(names) => onPick(o.id, names)} />)}
        </article>
      ))}
      {loose.map((o) => (
        <article key={o.id} className="rounded-[0.875rem] border-2 border-info-ink/60 bg-canvas p-u16">
          <h4 className={cn('leading-6', CARD_TITLE_CLASS)}>{o.feature}</h4>
          <GrantPicker offer={o} onPick={(names) => onPick(o.id, names)} />
        </article>
      ))}
    </div>
  );
}

/** A choice of proficiencies a feature gives, inside the feature's own card: a hint line, then the options as pills (a free line where the feature names none), as many as it allows. Leaving it empty grants nothing; the sheet can be edited by hand. */
function GrantPicker({ offer, onPick }: { offer: GrantOffer; onPick: (names: string[]) => void }) {
  const full = offer.chosen.length >= offer.count;
  const toggle = (name: string) => onPick(offer.chosen.includes(name) ? offer.chosen.filter((n) => n !== name) : full ? [...offer.chosen.slice(1), name] : [...offer.chosen, name]);
  return (
    <div className="mt-u12">
      <div className="text-[0.8125rem] leading-[1.125rem] text-brand-ink">Choose {offerLabel(offer)} ({offer.chosen.length} of {offer.count}). Optional, you can also enter it on the sheet.</div>
      {offer.from ? (
        <div role="group" aria-label={`${offer.feature}: choose ${offerLabel(offer)}`} className="mt-u8 flex flex-wrap gap-u8">
          {offer.from.map((name) => {
            const on = offer.chosen.includes(name);
            return (
              <button key={name} type="button" aria-pressed={on} onClick={() => toggle(name)}
                className={cn('inline-flex h-11 items-center rounded-full border-2 px-u16 text-base focus-visible:outline-2 focus-visible:outline-brand', on ? 'border-brand bg-brand/12 text-ink' : 'border-ink/12 text-ink-muted hover:border-ink/25')}>
                {name}
              </button>
            );
          })}
        </div>
      ) : (
        <Input aria-label={`${offer.feature}: choose ${offerLabel(offer)}`} className="mt-u8 h-11" maxLength={100} placeholder={offer.count > 1 ? 'Names, separated by commas' : 'Name'}
          defaultValue={offer.chosen.join(', ')} onChange={(e) => onPick(e.target.value.split(',').map((n) => n.trim()).filter(Boolean))} />
      )}
    </div>
  );
}

type ImprovementMode = 'two' | 'one' | 'feat';

function AsiStep({ sheet, mode, onMode, points, onPoints, placed, feat, onFeat, feats, facts, offers, onPick, featsAllowed = true }: {
  sheet: FifthEditionCharacterData;
  mode: ImprovementMode; onMode: (m: ImprovementMode) => void;
  points: Partial<Record<Ability, number>>; onPoints: (p: Partial<Record<Ability, number>>) => void; placed: number;
  feat: BuilderFeat | null; onFeat: (f: BuilderFeat | null) => void; feats: FeatRow[]; facts: FeatFacts;
  /** What the chosen feat lets the player pick. */
  offers: GrantOffer[]; onPick: (id: string, names: string[]) => void;
  /** The campaign's Feats rule: off, no feat segment. */
  featsAllowed?: boolean;
}) {
  const score = (a: Ability) => sheet.stats?.[a]?.score ?? 10;
  const perScore = mode === 'one' ? 2 : 1;
  const segments: Array<[ImprovementMode, string, string]> = [['two', '+1 to two scores', '+1 to two'], ['one', '+2 to one score', '+2 to one'], ...(featsAllowed ? [['feat', 'A feat instead', 'A feat'] as [ImprovementMode, string, string]] : [])];
  return (
    <>
      <div role="radiogroup" aria-label="Improvement" className={cn('grid gap-u4 rounded-xl border border-ink/12 bg-canvas p-u4', featsAllowed ? 'grid-cols-3' : 'grid-cols-2')}>
        {segments.map(([value, label, short]) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-label={label}
            aria-checked={mode === value}
            onClick={() => onMode(value)}
            className={cn('h-10 truncate rounded-[10px] px-u4 text-sm', mode === value ? 'bg-brand font-bold text-brand-text' : 'text-ink-muted hover:text-ink')}
          >
            <span className="max-sm:hidden">{label}</span><span className="sm:hidden">{short}</span>
          </button>
        ))}
      </div>
      {mode === 'feat' ? (
        <>
          <FeatSelect feat={feat} feats={feats} onChange={onFeat} facts={facts} />
          <FeatDetails feat={feat} feats={feats} onChange={onFeat} />
          {offers.map((o) => <GrantPicker key={o.id} offer={o} onPick={(names) => onPick(o.id, names)} />)}
        </>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-[0.625rem] sm:grid-cols-3">
            {ABILITIES.map((a) => {
              const add = points[a] ?? 0;
              const was = score(a);
              const total = Math.min(20, was + add);
              // +2 to one score: once a score has a point, the others take none.
              const canRaise = add < perScore && placed < 2 && was + add < 20 && (mode === 'two' || add > 0 || placed === 0);
              const set = (n: number) => onPoints({ ...points, [a]: n });
              const Icon = ABILITY_ICONS[a];
              return (
                <div key={a} className={cn(OPTION, add ? OPTION_ON : OPTION_OFF, 'flex flex-col gap-u8 p-u8 sm:p-u12')}>
                  <div className={cn(CAP, 'flex min-w-0 items-center justify-center gap-1')}>{/* No room beside "Constitution · CON" on a phone. */}<Icon className={cn(LABEL_ICON, 'max-sm:hidden')} aria-hidden="true" /><span className="truncate">{capital(a)} · {SHORT[a]}</span></div>
                  <div className="grid grid-cols-[2.75rem_minmax(0,1fr)_2.75rem] items-center gap-u4 sm:gap-u8">
                    <button type="button" className={STEP_BUTTON} aria-label={`Lower ${a}`} disabled={add === 0} onClick={() => set(add - 1)}>
                      <Minus className="size-[1.125rem]" aria-hidden="true" />
                    </button>
                    <span className="text-center font-heading text-[2.125rem] font-bold leading-[2.75rem] sm:text-[2.5rem]" aria-live="polite">{total}</span>
                    <button type="button" className={STEP_BUTTON} aria-label={`Raise ${a}`} disabled={!canRaise} onClick={() => set(add + 1)}>
                      <Plus className="size-[1.125rem]" aria-hidden="true" />
                    </button>
                  </div>
                  <div className="truncate text-center text-[0.8125rem] leading-[1.125rem] text-ink-muted">
                    modifier <b className="text-brand-ink">{signed(abilityModifier(total))}</b> · was {was}{add ? <> · <b className="text-brand-ink">+{add}</b></> : null}
                  </div>
                </div>
              );
            })}
          </div>
          <p role="status" className="text-[0.8125rem] leading-[1.125rem] text-ink-muted">{placed} of 2 points placed. No score goes above 20.</p>
        </>
      )}
    </>
  );
}

function SpellsStep({ before, after, className, preview, spells, onChange, onPick, maxLevel, offers, lists, onList }: {
  before: FifthEditionCharacterData;
  after: FifthEditionCharacterData | null;
  className: string | undefined;
  preview: ReturnType<typeof levelPreview> | null;
  spells: NonNullable<LevelUpChoices['spells']>;
  onChange: (s: NonNullable<LevelUpChoices['spells']>) => void;
  onPick: () => void;
  maxLevel: number;
  /** What the new features let the character pick, one line each. */
  offers: string[];
  /** The lessons that ask for a class list first. */
  lists: Array<{ feature: string; value: string; options: string[] }>;
  onList: (feature: string, list: string) => void;
}) {
  const [writing, setWriting] = useState(false);
  const [name, setName] = useState('');
  const [level, setLevel] = useState(0);
  const add = () => {
    const trimmed = name.trim();
    if (!trimmed || spells.some((s) => sameName(s.name, trimmed))) return;
    onChange([...spells, { name: trimmed, level }]);
    setName('');
  };
  const slotLevels = Array.from({ length: 9 }, (_, i) => i + 1).filter((l) => slotTotal(before, l) > 0 || slotTotal(after, l) > 0);
  const tiles = [
    ...slotLevels.map((l) => ({ key: `slot-${l}`, label: `${levelInWords(l)} slots`, icon: Sparkles, was: slotTotal(before, l), now: slotTotal(after, l) })),
    ...pactTile(before, after),
    ...dcTile(before, after, className),
    // Known counts are sibling tiles in the same grid as the slots (board: Prepared as a tile).
    ...(preview?.cantripsKnown !== undefined ? [{ key: 'cantrips', label: 'Cantrips known', icon: WandSparkles, was: undefined, now: preview.cantripsKnown }] : []),
    ...(preview?.spellsKnown !== undefined ? [{ key: 'known', label: 'Spells known', icon: BookOpen, was: undefined, now: preview.spellsKnown }] : []),
  ];
  return (
    <>
      {tiles.length === 0 ? (
        <p className="text-sm text-ink-muted">No spell slots at this level.</p>
      ) : (
        // As many equal columns as tiles, so no row ends in an empty gap; a phone two a row.
        <div className="grid grid-cols-2 gap-[0.625rem] sm:flex sm:flex-wrap sm:gap-u12 [&>:last-child:nth-child(odd)]:max-sm:col-span-2">
          {tiles.map((t) => <Stat key={t.key} className="sm:min-w-[calc(25%-0.75rem)] sm:flex-1" label={t.label} icon={t.icon} before={t.was} value={t.now} dim={t.was !== undefined && t.was === t.now} />)}
        </div>
      )}
      {offers.map((line) => <p key={line} className="text-sm text-ink-muted">{line}</p>)}
      {lists.map((l) => <ListChoice key={l.feature} label={`${l.feature}: spell list`} value={l.value} options={l.options} onChange={(v) => onList(l.feature, v)} />)}
      <div className="flex flex-wrap items-center justify-between gap-u12">
        <div className={CAP}>New spells up to {levelInWords(maxLevel).toLowerCase()} · {spells.length} chosen</div>
        <div className="flex gap-u8">
          <button type="button" className={BUTTON} onClick={onPick}><Library className="size-4" aria-hidden="true" /> Spell Library</button>
          <button type="button" className={BUTTON} aria-expanded={writing} onClick={() => setWriting((w) => !w)}><PenLine className="size-4" aria-hidden="true" /> Write one in</button>
        </div>
      </div>
      {writing && (
        <div className="grid grid-cols-1 items-end gap-u8 sm:grid-cols-[minmax(0,1fr)_12rem_auto]">
          <label className="flex flex-col gap-[0.375rem] text-sm text-ink-muted">A spell of your own
            <Input value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} placeholder="Spell name" className="min-h-11" />
          </label>
          <label className="flex flex-col gap-[0.375rem] text-sm text-ink-muted">Level
            <Select value={level} onChange={(e) => setLevel(Number(e.target.value))} className="min-h-11">
              {Array.from({ length: maxLevel + 1 }, (_, l) => <option key={l} value={l}>{levelInWords(l)}</option>)}
            </Select>
          </label>
          <button type="button" className={PRIMARY} onClick={add} disabled={!name.trim()}><Plus className="size-4" aria-hidden="true" /> Add</button>
        </div>
      )}
      {spells.length === 0 ? (
        <p className="text-sm text-ink-muted">No new spells chosen.</p>
      ) : (
        // A chosen spell is a toggle pill, on; turning it off takes it out again.
        <div className="grid grid-cols-1 gap-u8 sm:grid-cols-2">
          {spells.map((s) => (
            <button
              key={s.name}
              type="button"
              aria-pressed="true"
              aria-label={`${s.name}, chosen; remove`}
              onClick={() => onChange(spells.filter((x) => x !== s))}
              className="flex h-11 items-center justify-between gap-[0.625rem] rounded-full border-2 border-brand/60 bg-brand/14 px-u16 text-left font-semibold text-brand-ink focus-visible:outline-2 focus-visible:outline-brand"
            >
              <span className="truncate text-sm">{s.name}</span>
              <span className="shrink-0 text-xs font-normal">{s.level === 0 ? 'Cantrip' : levelInWords(s.level)}</span>
            </button>
          ))}
        </div>
      )}
    </>
  );
}

/** What the level adds to the proficiencies: the skills and expertise picked, and the entries new in the four boxes. */
function proficiencyLines(before: FifthEditionCharacterData, after: FifthEditionCharacterData, offers: GrantOffer[]) {
  const was = readProficiencyGroups(before);
  const now = readProficiencyGroups(after);
  const skills = offers.filter((o) => o.what === 'skill' && o.chosen.length);
  const boxes = (Object.keys(now) as Array<keyof typeof now>).filter((k) => now[k] !== was[k]).map((k) => now[k].slice(was[k].length).replace(/^,\s*/, ''));
  return [
    ...skills.map((o) => ({ key: `prof-${o.id}`, children: <>{o.expertise ? 'Expertise' : 'Proficiency'}: {o.chosen.join(', ')}</> })),
    ...(boxes.length ? [{ key: 'prof-boxes', children: <>Proficiencies: {boxes.join(', ')}</> }] : []),
  ];
}

function SummaryStep({ sheet, prepared, skipped }: {
  sheet: FifthEditionCharacterData;
  prepared: { entry: ReturnType<typeof prepareLevelUp> | null; offers: GrantOffer[]; after: FifthEditionCharacterData | null; error: string | null } | null;
  skipped: ReadonlySet<StepId>;
}) {
  if (!prepared?.entry || !prepared.after) return <p className="text-sm text-ink-muted">{prepared?.error ?? 'Choose a class first.'}</p>;
  const { entry, after } = prepared;
  const chosen = (entry.choices ?? {}) as { hp?: string; subclass?: string; asi?: Record<string, number>; feat?: string; spells?: string[] };
  const added = (after.featuresAndTraits ?? []).slice((sheet.featuresAndTraits ?? []).length).map((f) => (typeof f === 'string' ? f : f.name));
  // Every pool together, so a new class's first die counts on top of the others.
  const hitDice = (d: FifthEditionCharacterData) => (d.hitDice ?? []).reduce((sum, h) => sum + (hitDiceMaximum(h) ?? 0), 0);
  const hdBefore = hitDice(sheet);
  const hdAfter = after.hitDice?.length ? hitDice(after) : undefined;
  const tiles: Array<{ key: string; label: string; icon: LabelIcon; was: React.ReactNode; now: React.ReactNode }> = [
    { key: 'level', label: 'Level', icon: ChevronsUp, was: sheet.level, now: after.level },
    ...(sheet.hp && after.hp ? [{ key: 'hp', label: 'Hit points', icon: Heart, was: sheet.hp.maximum, now: after.hp.maximum }] : []),
    ...(hdAfter !== undefined ? [{ key: 'hd', label: 'Hit dice', icon: Dices, was: hdBefore, now: hdAfter }] : []),
    ...Object.keys(chosen.asi ?? {}).map((a) => ({ key: a, label: capital(a), icon: ABILITY_ICONS[a as Ability], was: sheet.stats[a as Ability].score, now: after.stats[a as Ability].score })),
    ...dcTile(sheet, after, entry.className),
    { key: 'pb', label: 'Proficiency', icon: Award, was: signed(sheet.proficiencyBonus), now: signed(after.proficiencyBonus) },
    ...Array.from({ length: 9 }, (_, i) => i + 1)
      .filter((l) => slotTotal(sheet, l) !== slotTotal(after, l))
      .map((l) => ({ key: `slot-${l}`, label: `${levelInWords(l)} slots`, icon: Sparkles, was: slotTotal(sheet, l), now: slotTotal(after, l) })),
    ...pactTile(sheet, after).filter((t) => t.was !== t.now || sheet.spellcasting?.pactSlots?.level !== after.spellcasting?.pactSlots?.level),
  ];
  const lines = [
    ...(chosen.subclass ? [{ key: 'subclass', children: <>Subclass: {chosen.subclass}</> }] : []),
    ...(added.length ? [{ key: 'features', children: <>{added.join(', ')}</> }] : []),
    ...(chosen.asi ? [{ key: 'asi', children: <>{ASI_FEATURE}: {Object.entries(chosen.asi).map(([a, n]) => `${capital(a)} +${n}`).join(', ')}</> }] : []),
    ...(chosen.feat ? [{ key: 'feat', dot: 'bg-warning-ink', children: <>Feat: {chosen.feat}</> }] : []),
    ...(chosen.spells?.length ? [{ key: 'spells', children: <>Spells: {chosen.spells.join(', ')}</> }] : []),
    ...proficiencyLines(sheet, after, prepared.offers),
    { key: 'hp', children: <>Hit points {chosen.hp === 'average' ? 'by average' : `rolled (${entry.hpRoll})`}, {signed(entry.hpGain)}</> },
    ...(skipped.size ? [{ key: 'skipped', dot: 'bg-ink-muted', children: <span className="text-ink-muted">Skipped: {[...skipped].map((s) => STEP_TITLES[s].toLowerCase()).join(', ')}</span> }] : []),
  ];
  return (
    <>
      <div className="grid grid-cols-2 gap-[0.625rem] sm:grid-cols-4 sm:gap-u12">
        {tiles.map((t) => <Stat key={t.key} label={t.label} icon={t.icon} before={t.was} value={t.now} dim={t.was === t.now} />)}
      </div>
      <div className={cn(PANEL, 'grid grid-cols-1 gap-u16 p-u16 sm:grid-cols-2')}>
        <div>
          <div className={CAP}>New on the sheet</div>
          <DotList items={lines} />
        </div>
        <p className="text-[0.875rem] leading-[1.45] text-ink-muted sm:border-l sm:border-hairline sm:pl-u16">
          Everything stays editable on the sheet. Undo last level-up takes it back while the fields are as it wrote them.
        </p>
      </div>
    </>
  );
}
