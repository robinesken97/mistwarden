// Added for Mistwarden on 2026-12-06.
/**
 * The level-up assistant: a 5E character one level up, step by step, on the
 * engine in utils/levelUp.ts, which alone holds the rules. Each step shows
 * what the engine works out from the choices so far; Apply prepares the
 * level-up again from the character as stored now and saves it with the
 * version it was read at, so a change made meanwhile is never overwritten.
 *
 * Steps: the class split (only for a sheet that records none; never
 * guessed, the player confirms it), class, hit points, new features, ability
 * improvement or feat (at those levels), spell slots, new spells (for a
 * caster), proficiency bonus, summary. Optional steps can be skipped.
 */

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, Check, Library, Minus, Plus, X } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import { Input, Select, Textarea } from '@/components/ui/Input';
import api from '@/services/api';
import { apiErrorMessage, apiErrorStatus } from '@/utils/errors';
import { cn } from '@/utils/cn';
import { levelInWords } from '@/utils/spells';
import { abilityModifier } from '@/utils/rules/fifthEdition';
import {
  ASI_FEATURE,
  ClassSplitError,
  MAX_LEVEL,
  StaleLevelUpError,
  applyLevelUp,
  averageHitDie,
  featureDescription,
  levelPreview,
  prepareLevelUp,
  proposeClassSplit,
  type Ability,
  type LevelUpChoices,
  type LibraryClass,
} from '@/utils/levelUp';
import type { Character } from '@/types';
import type { FifthEditionCharacterData, FifthEditionClassLevel } from '@/types/game-systems/fifthEdition';
import type { ClassListRow, SubclassListRow } from '@/types/classes';
import { SpellPicker } from '../components/LibraryPicker';
import Markdown from '@/components/common/Markdown';
import '@/styles/note-markdown.css';

const ABILITIES: Ability[] = ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'];
const SHORT: Record<Ability, string> = { strength: 'STR', dexterity: 'DEX', constitution: 'CON', intelligence: 'INT', wisdom: 'WIS', charisma: 'CHA' };
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const signed = (n: number) => (n >= 0 ? `+${n}` : `${n}`);
const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** SRD 5.1 "Multiclassing", Prerequisites: every ability listed, 13 or higher; Fighter either. Shown, not enforced. */
export const PREREQUISITES: Record<string, { all?: Ability[]; any?: Ability[] }> = {
  barbarian: { all: ['strength'] }, bard: { all: ['charisma'] }, cleric: { all: ['wisdom'] }, druid: { all: ['wisdom'] },
  fighter: { any: ['strength', 'dexterity'] }, monk: { all: ['dexterity', 'wisdom'] }, paladin: { all: ['strength', 'charisma'] },
  ranger: { all: ['dexterity', 'wisdom'] }, rogue: { all: ['dexterity'] }, sorcerer: { all: ['charisma'] },
  warlock: { all: ['charisma'] }, wizard: { all: ['intelligence'] },
};

const CASTER_WORDS: Record<string, string> = { full: 'Full', half: 'Half', third: 'Third', pact: 'Pact', none: 'None' };

// Origin by colour, never a source pill: a class's (and subclass's) features blue, the player's own (feat) amber.
const ORIGIN_DOT = { class: 'bg-info', extra: 'bg-warning' } as const;

const CARD = 'rounded-ui-lg border border-ink/15 bg-surface';
const TILE = 'rounded-ui bg-ink/5 px-u8 py-u8 text-center';
const TILE_LABEL = 'text-[11px] leading-4 text-ink-muted';
const TILE_VALUE = 'mt-0.5 text-sm font-bold text-ink';
const SECTION = 'border-t-2 border-brand/50 pt-u8';
const SECTION_LABEL = 'text-xs font-bold tracking-wide text-brand-ink uppercase';
const PILL = 'inline-flex h-[26px] shrink-0 items-center rounded-full border px-[11px] text-[13px]';

type StepId = 'split' | 'class' | 'hp' | 'features' | 'asi' | 'slots' | 'spells' | 'proficiency' | 'summary';
const STEP_TITLES: Record<StepId, string> = {
  split: 'Confirm the classes', class: 'Class', hp: 'Hit points', features: 'New features', asi: 'Ability scores or feat',
  slots: 'Spell slots', spells: 'New spells', proficiency: 'Proficiency bonus', summary: 'Summary',
};
const SKIPPABLE: ReadonlySet<StepId> = new Set(['features', 'asi', 'slots', 'spells', 'proficiency']);

/** − big number +, its label centred above. */
export function Stepper({ label, value, min, max, onChange, note }: {
  label: string; value: number; min: number; max: number; onChange: (n: number) => void; note?: string;
}) {
  const button = 'grid size-11 shrink-0 place-items-center rounded-full border border-ink/20 bg-ink/5 text-xl text-ink hover:bg-ink/10 disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-brand';
  return (
    <div className="flex flex-col items-center gap-u8">
      <div className={SECTION_LABEL}>{label}</div>
      <div className="grid grid-cols-[2.75rem_minmax(4rem,auto)_2.75rem] items-center gap-u8">
        <button type="button" className={button} aria-label={`Lower ${label.toLowerCase()}`} disabled={value <= min} onClick={() => onChange(Math.max(min, value - 1))}>
          <Minus className="size-5" aria-hidden="true" />
        </button>
        <div className="text-center">
          <div className="font-heading text-4xl font-bold leading-none text-ink" aria-live="polite">{value}</div>
          {note && <div className="mt-0.5 whitespace-nowrap text-xs text-ink-muted">{note}</div>}
        </div>
        <button type="button" className={button} aria-label={`Raise ${label.toLowerCase()}`} disabled={value >= max} onClick={() => onChange(Math.min(max, value + 1))}>
          <Plus className="size-5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

/** A dot list: the dot in its own column, wrapped text never under it. */
function DotList({ items }: { items: Array<{ key: string; dot?: string; children: React.ReactNode }> }) {
  return (
    <ul className="flex flex-col gap-1.5">
      {items.map((item) => (
        <li key={item.key} className="grid grid-cols-[0.75rem_minmax(0,1fr)] items-start gap-1.5 text-sm leading-5">
          <span className={cn('mt-1.5 size-2 rounded-full', item.dot ?? 'bg-brand')} aria-hidden="true" />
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
}

export default function LevelUpWizard({ character, onClose, onApplied }: LevelUpWizardProps) {
  const sheet = character.data as FifthEditionCharacterData;
  const campaignId = character.campaignId;
  const listQuery = useQuery({
    queryKey: ['campaign-classes', campaignId],
    queryFn: () => api.listCampaignClasses(campaignId!),
    enabled: !!campaignId,
  });
  const library: ClassListRow[] = useMemo(() => listQuery.data?.classes ?? [], [listQuery.data]);
  const subclassRows: SubclassListRow[] = useMemo(() => listQuery.data?.subclasses ?? [], [listQuery.data]);

  const needsSplit = !sheet.classes?.length;
  const [split, setSplit] = useState<FifthEditionClassLevel[] | null>(null);
  const proposed = useMemo(() => (library.length ? proposeClassSplit(sheet, library) : null), [sheet, library]);
  const classes: FifthEditionClassLevel[] = useMemo(() => (needsSplit ? split ?? proposed?.classes ?? [] : sheet.classes!), [needsSplit, split, proposed, sheet.classes]);

  const [classId, setClassId] = useState<string | null>(null);
  const [subclassName, setSubclassName] = useState('');
  const [hpMode, setHpMode] = useState<'average' | 'roll'>('average');
  const [roll, setRoll] = useState(1);
  const [improvement, setImprovement] = useState<'asi' | 'feat'>('asi');
  const [asiMode, setAsiMode] = useState<'two' | 'one'>('two');
  const [asiFirst, setAsiFirst] = useState<Ability>('strength');
  const [asiSecond, setAsiSecond] = useState<Ability>('dexterity');
  const [feat, setFeat] = useState({ name: '', description: '' });
  const [spells, setSpells] = useState<NonNullable<LevelUpChoices['spells']>>([]);
  const [skipped, setSkipped] = useState<ReadonlySet<StepId>>(new Set());
  const [stepIndex, setStepIndex] = useState(0);
  const [picking, setPicking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  // The class levelled: the one chosen, else the character's own when it has one.
  const ownRow = classes.length === 1 ? library.find((c) => sameName(c.name, classes[0].name)) : undefined;
  const classRow = library.find((c) => c.id === classId) ?? ownRow;
  const detailQuery = useQuery({
    queryKey: ['campaign-class', campaignId, classRow?.id],
    queryFn: () => api.getCampaignClass(campaignId!, classRow!.id),
    enabled: !!campaignId && !!classRow,
  });
  const cls: LibraryClass | undefined = detailQuery.data ?? classRow;
  const current = classRow ? classes.find((c) => sameName(c.name, classRow.name)) : undefined;
  const preview = useMemo(() => {
    if (!cls) return null;
    try { return levelPreview(sheet, cls, needsSplit ? classes : undefined); } catch { return null; }
  }, [sheet, cls, classes, needsSplit]);
  const subclassOptions = classRow ? subclassRows.filter((s) => sameName(s.className, classRow.name)) : [];
  const subclass = detailQuery.data?.subclasses.find((s) => s.name === subclassName);

  const asi: LevelUpChoices['asi'] = preview?.asi && improvement === 'asi' && !skipped.has('asi')
    ? (asiMode === 'one' ? { [asiFirst]: 2 } : asiFirst === asiSecond ? undefined : { [asiFirst]: 1, [asiSecond]: 1 })
    : undefined;
  const choices: LevelUpChoices | null = cls ? {
    cls,
    ...(subclass && preview?.subclassDue ? { subclass } : {}),
    hp: hpMode === 'average' ? 'average' : { roll },
    ...(asi ? { asi } : {}),
    ...(preview?.asi && improvement === 'feat' && feat.name.trim() && !skipped.has('asi') ? { feat: { name: feat.name.trim(), description: feat.description } } : {}),
    ...(spells.length && !skipped.has('spells') ? { spells } : {}),
    ...(needsSplit ? { classes } : {}),
    library,
  } : null;

  // What the engine makes of the choices so far, for every step and the summary; cheap, so worked out each render.
  const prepared = (() => {
    if (!choices) return null;
    try {
      const entry = prepareLevelUp(sheet, choices);
      return { entry, after: applyLevelUp(sheet, entry), error: null };
    } catch (err) {
      return { entry: null, after: null, error: err instanceof Error ? err.message : 'This level-up cannot be worked out.' };
    }
  })();

  const caster = !!cls && (cls.progression.casterKind !== 'none' || Object.values(sheet.spellcasting?.slots ?? {}).some((s) => s.total > 0));
  const steps: StepId[] = [
    ...(needsSplit ? ['split' as const] : []),
    // Always the same steps, so "Step N of M" never changes; a step the class does not need says so.
    'class', 'hp', 'features', 'asi', 'slots', 'spells', 'proficiency', 'summary',
  ];
  const step = steps[Math.min(stepIndex, steps.length - 1)];
  const notNeeded = step === 'asi' && !preview?.asi ? 'No ability improvement or feat at this level.'
    : (step === 'slots' || step === 'spells') && !caster ? `Not needed: ${classRow?.name ?? 'this class'} casts no spells at this level.`
      : null;
  const splitTotal = classes.reduce((sum, c) => sum + c.level, 0);
  const splitReady = classes.length > 0 && splitTotal === sheet.level && classes.every((c) => c.level > 0 && c.name.trim());
  const subclassMissing = !!preview?.subclassDue && subclassOptions.length > 0 && !subclassName;
  const canNext = step === 'split' ? splitReady
    : step === 'class' ? !!classRow && !!preview && !subclassMissing
      : notNeeded ? true
      : step === 'asi' ? improvement === 'feat' ? !!feat.name.trim() : !!asi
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
      const data = applyLevelUp(freshSheet, entry);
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

  const nextLevel = sheet.level + 1;
  const pills = (
    <>
      {/* A phone has room for two pills beside the title; the sheet behind names the character. */}
      <span className={cn(PILL, 'border-ink/20 text-ink max-sm:hidden')}>{sheet.characterName || character.name}</span>
      <span className={cn(PILL, 'border-ink/20 text-ink')}>Level {sheet.level} → {nextLevel}</span>
      {classRow
        ? <span className={cn(PILL, 'border-info-ink/50 text-info-ink')}>{classRow.name} {(current?.level ?? 0) + 1}</span>
        : <span className={cn(PILL, 'border-dashed border-ink/30 text-ink-muted')}>Class</span>}
    </>
  );

  const blocked = !campaignId ? 'This character is in no campaign, and the class library is a campaign\'s. Add the character to a campaign to level up here, or change the sheet by hand.'
    : sheet.level >= MAX_LEVEL ? `${sheet.characterName || character.name} is at level ${MAX_LEVEL}, the highest.`
      : listQuery.isError ? apiErrorMessage(listQuery.error) ?? 'The class library could not be loaded.'
        : !listQuery.isLoading && library.length === 0 ? 'The campaign\'s class library is empty. An administrator can import the SRD classes from the Spell Library\'s import menu.'
          : null;

  return (
    <Modal open onClose={onClose} title="Level up" titleAside={pills} size="xl" fitViewport phoneSheet closeDisabled={saving}>
      {blocked ? (
        <p className="text-sm text-ink-muted">{blocked}</p>
      ) : listQuery.isLoading ? (
        <p className="text-sm text-ink-muted">Loading the class library...</p>
      ) : (
        <>
          <h3 className="shrink-0 pb-u12 font-heading text-lg font-semibold text-ink">{STEP_TITLES[step]}</h3>
          <div className="flex-1 min-h-0 overflow-y-auto pr-u4">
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
                sheet={sheet}
                library={library}
                classes={classes}
                selected={classRow}
                detailTexts={detailQuery.data}
                preview={preview}
                subclassOptions={subclassOptions}
                subclassName={subclassName}
                onSubclass={setSubclassName}
                onSelect={(id) => { setClassId(id); setSubclassName(''); setRoll(1); }}
              />
            )}
            {step === 'hp' && cls && (
              <HpStep sheet={sheet} cls={cls} mode={hpMode} roll={roll} onMode={setHpMode} onRoll={setRoll} gain={prepared?.entry?.hpGain} after={prepared?.after?.hp?.maximum} />
            )}
            {step === 'features' && cls && preview && (
              <FeaturesStep cls={detailQuery.data ?? cls} subclass={subclass} preview={preview} existingSubclass={current?.subclass} feat={choices?.feat} loading={detailQuery.isLoading} />
            )}
            {notNeeded && <p className="text-sm text-ink-secondary">{notNeeded}</p>}
            {step === 'asi' && !notNeeded && (
              <AsiStep
                sheet={sheet}
                improvement={improvement}
                onImprovement={setImprovement}
                mode={asiMode}
                onMode={setAsiMode}
                first={asiFirst}
                second={asiSecond}
                onFirst={setAsiFirst}
                onSecond={setAsiSecond}
                feat={feat}
                onFeat={setFeat}
              />
            )}
            {step === 'slots' && !notNeeded && <SlotsStep before={sheet} after={prepared?.after ?? null} preview={preview} />}
            {step === 'spells' && !notNeeded && (
              <SpellsStep spells={spells} onChange={setSpells} onPick={() => setPicking(true)} maxLevel={highestSlot(prepared?.after ?? sheet)} />
            )}
            {step === 'proficiency' && <ProficiencyStep before={sheet} after={prepared?.after ?? null} />}
            {step === 'summary' && <SummaryStep sheet={sheet} prepared={prepared} classRow={classRow} skipped={skipped} />}
          </div>

          {(problem || (prepared?.error && step !== 'split')) && (
            <p role="alert" className="shrink-0 pt-u8 text-sm text-danger-ink">{problem ?? prepared?.error}</p>
          )}

          <footer className="shrink-0 mt-u12 border-t border-ink/10 pt-u12">
            {/* A phone: the step above, three equal buttons. Wider: Back | Step N of M, centred | Skip, Next. */}
            <div className="grid grid-cols-3 gap-u8 sm:grid-cols-[1fr_auto_1fr] sm:items-center sm:gap-u12">
              <div className="col-span-3 text-center text-sm text-ink-muted sm:col-span-1 sm:col-start-2 sm:row-start-1">
                Step {Math.min(stepIndex, steps.length - 1) + 1} of {steps.length}
              </div>
              <Button type="button" variant="secondary" icon={ArrowLeft} onClick={() => go(-1)} disabled={stepIndex === 0 || saving} className="min-h-11 justify-center whitespace-nowrap sm:col-start-1 sm:row-start-1 sm:justify-self-start">
                Back
              </Button>
              <div className="contents sm:col-start-3 sm:row-start-1 sm:flex sm:justify-self-end sm:gap-u12">
                <Button type="button" variant="secondary" onClick={skip} disabled={!SKIPPABLE.has(step) || saving} className="min-h-11 justify-center whitespace-nowrap">
                  Skip
                </Button>
                {step === 'summary' ? (
                  <Button type="button" icon={Check} onClick={() => void apply()} loading={saving} disabled={!prepared?.entry} className="min-h-11 justify-center whitespace-nowrap">
                    Apply
                  </Button>
                ) : (
                  <Button type="button" onClick={next} disabled={!canNext} className="min-h-11 inline-flex items-center justify-center gap-2 whitespace-nowrap">
                    Next <ArrowRight className="size-4" aria-hidden="true" />
                  </Button>
                )}
              </div>
            </div>
          </footer>

          {picking && campaignId && (
            <SpellPicker
              campaignId={campaignId}
              maxLevel={highestSlot(prepared?.after ?? sheet)}
              onClose={() => setPicking(false)}
              onPick={(s) => {
                if (spells.some((x) => sameName(x.name, s.name))) return `${s.name} is chosen already`;
                setSpells((list) => [...list, { name: s.name, level: s.level, ritual: s.ritual, concentration: s.concentration, librarySpellId: s.id }]);
                return `Added ${s.name}`;
              }}
            />
          )}
        </>
      )}
    </Modal>
  );
}

/** The highest spell level the sheet has slots of; 0 for cantrips only. */
function highestSlot(data: FifthEditionCharacterData): number {
  const slots = data.spellcasting?.slots ?? {};
  return (Object.entries(slots) as Array<[string, { total: number }]>).reduce((top, [level, s]) => (s.total > 0 ? Math.max(top, Number(level)) : top), 0);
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
    <div className="flex flex-col gap-u12">
      <p className="text-sm text-ink-secondary">
        This sheet names its class as <strong className="text-ink">{sheet.class?.trim() || 'nothing yet'}</strong> but records no levels per class.
        Confirm how its {sheet.level} {sheet.level === 1 ? 'level is' : 'levels are'} split, once; the level-up builds on it.
        A name the library does not know stays an entry of your own.
      </p>
      <div className={cn(CARD, 'divide-y divide-ink/10')}>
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
                className="grid size-11 shrink-0 place-items-center rounded-ui sm:order-last border border-ink/15 text-ink-muted hover:bg-ink/5 disabled:opacity-40"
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
        <Button type="button" variant="secondary" icon={Plus} className="min-h-11" onClick={() => onChange([...classes, { name: library[0]?.name ?? 'Class', level: 0 }])}>
          Add a class
        </Button>
        <p role="status" className={cn('text-sm', total === sheet.level ? 'text-success-ink' : 'text-danger-ink')}>
          Levels: {total} of {sheet.level}
        </p>
      </div>
    </div>
  );
}

function ClassStep({ sheet, library, classes, selected, detailTexts, preview, subclassOptions, subclassName, onSubclass, onSelect }: {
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
      <div className="grid flex-1 min-w-0 grid-cols-1 content-start gap-u8 sm:grid-cols-2 xl:grid-cols-3">
        {library.map((c) => {
          const has = classes.find((x) => sameName(x.name, c.name));
          const on = selected?.id === c.id;
          return (
            <button
              key={c.id}
              type="button"
              aria-pressed={on}
              onClick={() => onSelect(c.id)}
              className={cn(
                'flex h-16 items-center gap-u12 rounded-ui-lg px-u12 text-left focus-visible:outline-2 focus-visible:outline-brand',
                on ? 'border-2 border-brand bg-brand/10' : 'border-2 border-ink/10 bg-surface hover:border-ink/25',
              )}
            >
              <span className="size-2.5 shrink-0 rounded-full bg-info" aria-hidden="true" />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-sm font-semibold leading-5 text-ink">{c.name}</span>
                <span className="mt-[6px] truncate text-xs text-ink-muted">
                  d{c.progression.hitDie} · {has ? `level ${has.level + 1}` : 'new class'}
                </span>
              </span>
            </button>
          );
        })}
      </div>

      {selected && preview && (
        <aside aria-label="Selected class" className={cn(CARD, 'flex w-full shrink-0 flex-col gap-u12 p-u16 lg:w-80')}>
          <div>
            <div className="font-heading text-xl font-bold leading-tight text-ink">{selected.name} {preview.classLevel}</div>
            <div className="mt-[6px] text-sm text-ink-muted">{multiclass ? 'A new class: multiclassing' : `Level ${preview.classLevel} of your ${selected.name.toLowerCase()}`}</div>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            <div className={TILE}><div className={TILE_LABEL}>Hit die</div><div className={TILE_VALUE}>d{selected.progression.hitDie}</div></div>
            <div className={TILE}><div className={TILE_LABEL}>Saves</div><div className={TILE_VALUE}>{selected.progression.savingThrows.map((a) => SHORT[a]).join(' · ') || '–'}</div></div>
            <div className={TILE}><div className={TILE_LABEL}>Spellcasting</div><div className={TILE_VALUE}>{CASTER_WORDS[selected.progression.casterKind]}</div></div>
          </div>
          <div className={SECTION}>
            <div className={SECTION_LABEL}>Level {preview.classLevel}</div>
            <div className="mt-1.5">
              <DotList items={[
                ...preview.features.map((f) => ({ key: f, dot: ORIGIN_DOT.class, children: <span className="text-ink">{f}</span> })),
                ...(preview.asi ? [{ key: 'asi', dot: ORIGIN_DOT.extra, children: <span className="text-ink">{ASI_FEATURE} or a feat</span> }] : []),
                ...(preview.features.length === 0 && !preview.asi ? [{ key: 'none', children: <span className="text-ink-muted">No new class features; the subclass may add some.</span> }] : []),
              ]} />
            </div>
          </div>
          {multiclass && prereq && (
            <div className={SECTION}>
              <div className={SECTION_LABEL}>Multiclass prerequisites</div>
              <div className="mt-1.5">
                <DotList items={[
                  { key: 'new', dot: prereqMet(prereq) ? 'bg-success' : 'bg-danger', children: <>{selected.name}: {prereqText(prereq)}</> },
                  ...ownPrereqs.map((p, i) => ({ key: `own-${i}`, dot: prereqMet(p) ? 'bg-success' : 'bg-danger', children: <>{classes[i]?.name}: {prereqText(p)}</> })),
                ]} />
              </div>
              <p className="mt-1.5 text-xs text-ink-muted">SRD 5.1 asks for these; the GM decides.</p>
            </div>
          )}
          {preview.subclassDue && (
            <div className={SECTION}>
              <label className="flex flex-col gap-1.5">
                <span className={SECTION_LABEL}>{selected.progression.subclassTitle ?? 'Subclass'}</span>
                {subclassOptions.length > 0 ? (
                  <Select value={subclassName} onChange={(e) => onSubclass(e.target.value)} className="min-h-11">
                    <option value="">Choose...</option>
                    {subclassOptions.map((s) => <option key={s.id} value={s.name}>{s.name}</option>)}
                  </Select>
                ) : (
                  <span className="text-sm text-ink-muted">The library has none for this class; write it on the sheet afterwards.</span>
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

function HpStep({ sheet, cls, mode, roll, onMode, onRoll, gain, after }: {
  sheet: FifthEditionCharacterData; cls: LibraryClass; mode: 'average' | 'roll'; roll: number;
  onMode: (m: 'average' | 'roll') => void; onRoll: (n: number) => void; gain?: number; after?: number;
}) {
  const die = cls.progression.hitDie;
  const con = sheet.stats?.constitution?.modifier ?? 0;
  return (
    <div className="flex flex-col gap-u16">
      <label className="flex flex-col gap-1.5 text-sm text-ink-muted">Hit points for this level
        <Select value={mode} onChange={(e) => onMode(e.target.value as 'average' | 'roll')} className="min-h-11">
          <option value="average">Fixed value: {averageHitDie(die)} (d{die} average) {signed(con)} Constitution</option>
          <option value="roll">Rolled d{die} {signed(con)} Constitution</option>
        </Select>
      </label>
      {mode === 'roll' && <Stepper label={`d${die} rolled`} value={roll} min={1} max={die} onChange={onRoll} />}
      <div className="grid grid-cols-3 gap-1.5">
        <div className={TILE}><div className={TILE_LABEL}>Hit die</div><div className={TILE_VALUE}>d{die}</div></div>
        <div className={TILE}><div className={TILE_LABEL}>Gained</div><div className={TILE_VALUE}>{gain === undefined ? '–' : signed(gain)}</div></div>
        <div className={TILE}><div className={TILE_LABEL}>New maximum</div><div className={TILE_VALUE}>{after ?? '–'}</div></div>
      </div>
    </div>
  );
}

function FeaturesStep({ cls, subclass, preview, existingSubclass, feat, loading }: {
  cls: LibraryClass;
  subclass: (LibraryClass & { name: string }) | undefined | { name: string; source: string; progression: { features: Array<{ level: number; name: string }> }; featureTexts?: Record<string, string> | null };
  preview: ReturnType<typeof levelPreview>;
  existingSubclass?: string;
  feat?: { name: string; description?: string };
  loading: boolean;
}) {
  const sub = subclass && 'features' in subclass.progression ? subclass as { name: string; source: string; progression: { features: Array<{ level: number; name: string }> }; featureTexts?: Record<string, string> | null } : undefined;
  const subFeatures = sub ? sub.progression.features.filter((f) => (existingSubclass ? f.level === preview.classLevel : f.level <= preview.classLevel)) : [];
  const cards = [
    ...preview.features.map((name) => ({ key: `c-${name}`, name, origin: cls.name, dot: ORIGIN_DOT.class, text: featureDescription(cls, name) })),
    ...subFeatures.map((f) => ({ key: `s-${f.name}`, name: f.name, origin: sub!.name, dot: ORIGIN_DOT.class, text: featureDescription(sub!, f.name) })),
    ...(feat ? [{ key: 'feat', name: feat.name, origin: 'Feat', dot: ORIGIN_DOT.extra, text: feat.description }] : []),
  ];
  if (loading) return <p className="text-sm text-ink-muted">Loading the feature texts...</p>;
  if (cards.length === 0) return <p className="text-sm text-ink-muted">No new features at this level{existingSubclass ? '' : ' from the class'}. Your subclass may add some; the sheet keeps what you write.</p>;
  return (
    <div className="grid grid-cols-1 gap-u8 md:grid-cols-2">
      {cards.map((c) => (
        <article key={c.key} className={cn(CARD, 'flex flex-col p-u12')}>
          <div className="grid grid-cols-[0.75rem_minmax(0,1fr)] items-center gap-1.5">
            <span className={cn('size-2 rounded-full', c.dot)} aria-hidden="true" />
            <h4 className="truncate text-sm font-semibold leading-5 text-ink">{c.name} <span className="font-normal text-ink-muted">· {c.origin}</span></h4>
          </div>
          {/* Open5e texts are Markdown (bold, tables), shown as the notes show it. */}
          <div className="prose-notes mt-[6px] pl-[1.125rem] text-sm leading-5 text-ink-secondary">
            <Markdown>{c.text?.trim() || 'No text in the library; the sheet gets the name.'}</Markdown>
          </div>
        </article>
      ))}
    </div>
  );
}

function AsiStep({ sheet, improvement, onImprovement, mode, onMode, first, second, onFirst, onSecond, feat, onFeat }: {
  sheet: FifthEditionCharacterData;
  improvement: 'asi' | 'feat'; onImprovement: (v: 'asi' | 'feat') => void;
  mode: 'two' | 'one'; onMode: (v: 'two' | 'one') => void;
  first: Ability; second: Ability; onFirst: (a: Ability) => void; onSecond: (a: Ability) => void;
  feat: { name: string; description: string }; onFeat: (f: { name: string; description: string }) => void;
}) {
  const score = (a: Ability) => sheet.stats?.[a]?.score ?? 10;
  const option = (a: Ability, plus: number) => {
    const to = Math.max(score(a), Math.min(20, score(a) + plus));
    return <option key={a} value={a}>{capital(a)} {score(a)} → {to} ({signed(abilityModifier(to))})</option>;
  };
  return (
    <div className="flex flex-col gap-u16">
      <label className="flex flex-col gap-1.5 text-sm text-ink-muted">At this level
        <Select value={improvement} onChange={(e) => onImprovement(e.target.value as 'asi' | 'feat')} className="min-h-11">
          <option value="asi">{ASI_FEATURE}</option>
          <option value="feat">A feat instead</option>
        </Select>
      </label>
      {improvement === 'asi' ? (
        <>
          <label className="flex flex-col gap-1.5 text-sm text-ink-muted">Improvement
            <Select value={mode} onChange={(e) => onMode(e.target.value as 'two' | 'one')} className="min-h-11">
              <option value="two">+1 to two scores</option>
              <option value="one">+2 to one score</option>
            </Select>
          </label>
          <div className={cn('grid gap-u12', mode === 'two' && 'sm:grid-cols-2')}>
            <label className="flex flex-col gap-1.5 text-sm text-ink-muted">{mode === 'two' ? 'First score' : 'Score'}
              <Select value={first} onChange={(e) => onFirst(e.target.value as Ability)} className="min-h-11">{ABILITIES.map((a) => option(a, mode === 'one' ? 2 : 1))}</Select>
            </label>
            {mode === 'two' && (
              <label className="flex flex-col gap-1.5 text-sm text-ink-muted">Second score
                <Select value={second} onChange={(e) => onSecond(e.target.value as Ability)} className="min-h-11">{ABILITIES.map((a) => option(a, 1))}</Select>
              </label>
            )}
          </div>
          {mode === 'two' && first === second && <p className="text-sm text-danger-ink">Choose two different scores, or +2 to one.</p>}
        </>
      ) : (
        <>
          <label className="flex flex-col gap-1.5 text-sm text-ink-muted">Feat
            <Input value={feat.name} onChange={(e) => onFeat({ ...feat, name: e.target.value })} placeholder="The feat's name" className="min-h-11" />
          </label>
          <label className="flex flex-col gap-1.5 text-sm text-ink-muted">What it does (optional)
            <Textarea value={feat.description} onChange={(e) => onFeat({ ...feat, description: e.target.value })} rows={4} />
          </label>
        </>
      )}
    </div>
  );
}

function SlotsStep({ before, after, preview }: { before: FifthEditionCharacterData; after: FifthEditionCharacterData | null; preview: ReturnType<typeof levelPreview> | null }) {
  const levels = Array.from({ length: 9 }, (_, i) => String(i + 1) as '1');
  const rows = levels
    .map((l) => ({ level: Number(l), was: before.spellcasting?.slots?.[l]?.total ?? 0, now: after?.spellcasting?.slots?.[l]?.total ?? 0 }))
    .filter((r) => r.was > 0 || r.now > 0);
  return (
    <div className="flex flex-col gap-u16">
      <div className="grid grid-cols-2 gap-1.5">
        <div className={TILE}><div className={TILE_LABEL}>Cantrips known</div><div className={TILE_VALUE}>{preview?.cantripsKnown ?? '–'}</div></div>
        <div className={TILE}><div className={TILE_LABEL}>Spells known</div><div className={TILE_VALUE}>{preview?.spellsKnown ?? 'Prepared from the list'}</div></div>
      </div>
      {rows.length === 0 ? (
        <p className="text-sm text-ink-muted">No spell slots at this level.</p>
      ) : (
        <div className={cn(CARD, 'divide-y divide-ink/10')}>
          {rows.map((r) => (
            <div key={r.level} className="grid h-11 grid-cols-[minmax(0,1fr)_auto] items-center px-u12 text-sm">
              <span className="text-ink">{levelInWords(r.level)} slots</span>
              <span className={cn('font-semibold tabular-nums', r.now !== r.was ? 'text-brand-ink' : 'text-ink-muted')}>{r.was} → {r.now}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function SpellsStep({ spells, onChange, onPick, maxLevel }: {
  spells: NonNullable<LevelUpChoices['spells']>;
  onChange: (s: NonNullable<LevelUpChoices['spells']>) => void;
  onPick: () => void;
  maxLevel: number;
}) {
  const [name, setName] = useState('');
  const [level, setLevel] = useState(0);
  const add = () => {
    const trimmed = name.trim();
    if (!trimmed || spells.some((s) => sameName(s.name, trimmed))) return;
    onChange([...spells, { name: trimmed, level }]);
    setName('');
  };
  return (
    <div className="flex flex-col gap-u16">
      <Button type="button" variant="secondary" icon={Library} onClick={onPick} className="min-h-11 self-start">
        Add from the Spell Library (up to {levelInWords(maxLevel).toLowerCase()})
      </Button>
      <div className="grid grid-cols-1 items-end gap-u8 sm:grid-cols-[minmax(0,1fr)_12rem_auto]">
        <label className="flex flex-col gap-1.5 text-sm text-ink-muted">Or a spell of your own
          <Input value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} placeholder="Spell name" className="min-h-11" />
        </label>
        <label className="flex flex-col gap-1.5 text-sm text-ink-muted">Level
          <Select value={level} onChange={(e) => setLevel(Number(e.target.value))} className="min-h-11">
            {Array.from({ length: maxLevel + 1 }, (_, l) => <option key={l} value={l}>{levelInWords(l)}</option>)}
          </Select>
        </label>
        <Button type="button" icon={Plus} onClick={add} disabled={!name.trim()} className="min-h-11">Add</Button>
      </div>
      {spells.length === 0 ? (
        <p className="text-sm text-ink-muted">No new spells chosen.</p>
      ) : (
        <ul className={cn(CARD, 'divide-y divide-ink/10')}>
          {spells.map((s) => (
            <li key={s.name} className="grid h-11 grid-cols-[minmax(0,1fr)_auto_2.75rem] items-center gap-u8 pl-u12 text-sm">
              <span className="truncate text-ink">{s.name}</span>
              <span className="text-ink-muted">{levelInWords(s.level)}</span>
              <button type="button" aria-label={`Remove ${s.name}`} onClick={() => onChange(spells.filter((x) => x !== s))} className="grid size-11 place-items-center text-ink-muted hover:text-ink">
                <X className="size-4" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ProficiencyStep({ before, after }: { before: FifthEditionCharacterData; after: FifthEditionCharacterData | null }) {
  const tiles = [
    { label: 'Proficiency bonus', was: signed(before.proficiencyBonus), now: after ? signed(after.proficiencyBonus) : '–' },
    ...(typeof before.spellcasting?.spellSaveDC === 'number' ? [{ label: 'Spell save DC', was: String(before.spellcasting.spellSaveDC), now: String(after?.spellcasting?.spellSaveDC ?? '–') }] : []),
    ...(typeof before.spellcasting?.spellAttackBonus === 'number' ? [{ label: 'Spell attack', was: signed(before.spellcasting.spellAttackBonus), now: after?.spellcasting?.spellAttackBonus !== undefined ? signed(after.spellcasting.spellAttackBonus) : '–' }] : []),
  ];
  return (
    <div className="flex flex-col gap-u12">
      <div className={cn('grid gap-1.5', tiles.length === 1 ? 'grid-cols-1' : tiles.length === 2 ? 'grid-cols-2' : 'grid-cols-3')}>
        {tiles.map((t) => (
          <div key={t.label} className={TILE}><div className={TILE_LABEL}>{t.label}</div><div className={TILE_VALUE}>{t.was} → {t.now}</div></div>
        ))}
      </div>
      <p className="text-sm text-ink-muted">Saving throws, skills and passive Perception the sheet stores move with it.</p>
    </div>
  );
}

function SummaryStep({ sheet, prepared, classRow, skipped }: {
  sheet: FifthEditionCharacterData;
  prepared: { entry: ReturnType<typeof prepareLevelUp> | null; after: FifthEditionCharacterData | null; error: string | null } | null;
  classRow: ClassListRow | undefined;
  skipped: ReadonlySet<StepId>;
}) {
  if (!prepared?.entry || !prepared.after) return <p className="text-sm text-ink-muted">{prepared?.error ?? 'Choose a class first.'}</p>;
  const { entry, after } = prepared;
  const chosen = (entry.choices ?? {}) as { hp?: string; subclass?: string; asi?: Record<string, number>; feat?: string; spells?: string[] };
  const added = (after.featuresAndTraits ?? []).slice((sheet.featuresAndTraits ?? []).length).map((f) => (typeof f === 'string' ? f : f.name));
  const lines = [
    { key: 'level', children: <>Level <strong>{sheet.level} → {after.level}</strong>, {classRow?.name ?? entry.className} {entry.classLevel}{chosen.subclass ? `, ${chosen.subclass}` : ''}</> },
    { key: 'hp', children: <>Hit points <strong>{signed(entry.hpGain)}</strong> ({chosen.hp === 'average' ? 'fixed value' : `rolled ${entry.hpRoll}`}), maximum {sheet.hp?.maximum ?? '–'} → {after.hp?.maximum ?? '–'}</> },
    { key: 'pb', children: <>Proficiency bonus {signed(sheet.proficiencyBonus)} → {signed(after.proficiencyBonus)}</> },
    ...(added.length ? [{ key: 'features', dot: ORIGIN_DOT.class, children: <>Features: {added.join(', ')}</> }] : []),
    ...(chosen.asi ? [{ key: 'asi', dot: ORIGIN_DOT.extra, children: <>{Object.entries(chosen.asi).map(([a, n]) => `${capital(a)} +${n}`).join(', ')}</> }] : []),
    ...(chosen.feat ? [{ key: 'feat', dot: ORIGIN_DOT.extra, children: <>Feat: {chosen.feat}</> }] : []),
    ...(chosen.spells?.length ? [{ key: 'spells', children: <>Spells: {chosen.spells.join(', ')}</> }] : []),
    ...(skipped.size ? [{ key: 'skipped', dot: 'bg-ink-muted', children: <span className="text-ink-muted">Skipped: {[...skipped].map((s) => STEP_TITLES[s].toLowerCase()).join(', ')}</span> }] : []),
  ];
  return (
    <div className="flex flex-col gap-u12">
      <DotList items={lines} />
      <p className="text-sm text-ink-muted">Everything stays editable on the sheet, and the level-up can be undone there while its fields are as it wrote them.</p>
    </div>
  );
}
