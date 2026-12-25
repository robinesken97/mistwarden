// Added for Mistwarden on 2026-12-06.
/**
 * The guided character builder (stage 3): species → class → background →
 * ability scores → skills, tools and languages → equipment → spells → name
 * and picture, on the engine in utils/characterBuilder.ts. A full-screen
 * frame as the approved boards draw it: one centred header row with the
 * choices as pills, the eight steps (free to jump between), the step, and a
 * footer of Back | Step N of 8 | Skip, Next. Every step can be skipped and
 * takes an entry of the player's own. The options are the campaign's (its
 * class library and character options), so a player builds with that
 * campaign's sources; without a campaign the instance's library (2026-12-11).
 * "Save as draft" and the last step's "Create character"
 * both create the character from what is chosen so far.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, Check, List, X } from 'lucide-react';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import api from '@/services/api';
import { useFeatureMappingsQuery } from '@/hooks/useFeatureMappings';
import { cn } from '@/utils/cn';
import { apiErrorMessage } from '@/utils/errors';
import { uploadTokenPicture } from '@/utils/tokenPicture';
import { buildCharacter, chosenExtraFeats, chosenImprovements, chosenSpeciesFeats, emptyBuilderState, featBonus, previewBuild, mergeSpecies, rollAbility, speciesNumbers, startingItems, traitUnder, withClassFields, type BuilderFeat, type BuilderState } from '@/utils/characterBuilder';
import { GameSystem, type Campaign, type Character } from '@/types';
import { optionalRulesOf } from '@/utils/rules/optionalRules';
import { speciesNamesOf } from '@/utils/featPrerequisite';
import { tableRulesOf } from '@/utils/rules/tableRules';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { BackgroundStep, ClassStep, SpeciesStep } from './originSteps';
import { AbilitiesStep, SkillsStep, methodPatch } from './abilitySkillSteps';
import { DetailsStep, EquipmentStep, SpellsStep } from './gearSteps';
import { showsItemWeight } from '@/utils/encumbrance';
import { Pill, Sep } from './ui';
import { withSubclassCasting } from '@/utils/levelUp';
import { CARD_TITLE_CLASS } from '@/components/ui/PanelHeader';

type StepId = 'species' | 'class' | 'background' | 'abilities' | 'skills' | 'equipment' | 'spells' | 'details';
type StepState = 'done' | 'current' | 'open' | 'skipped';

/** The steps with their board icons. */
const STEPS: Array<{ id: StepId; label: string; title: string; icon: string }> = [
  { id: 'species', label: 'Species', title: 'Species', icon: 'M12 3c3 3 5 6 5 9a5 5 0 0 1-10 0c0-3 2-6 5-9z' },
  { id: 'class', label: 'Class', title: 'Class', icon: 'M14.5 4l5.5 5.5-10 10L4.5 14zM4 20l3-3' },
  { id: 'background', label: 'Background', title: 'Background', icon: 'M4 5h12a4 4 0 0 1 4 4v10H8a4 4 0 0 1-4-4z' },
  { id: 'abilities', label: 'Abilities', title: 'Ability scores', icon: 'M4 20V10M10 20V4M16 20v-7M22 20H2' },
  { id: 'skills', label: 'Skills', title: 'Skills, tools and languages', icon: 'M12 2l2.5 6.5L21 9l-5 4.5L17.5 21 12 17l-5.5 4L8 13.5 3 9l6.5-.5z' },
  { id: 'equipment', label: 'Equipment', title: 'Equipment', icon: 'M8 6a4 4 0 0 1 8 0h3l1 15H4L5 6z' },
  { id: 'spells', label: 'Spells', title: 'Spells', icon: 'M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6' },
  { id: 'details', label: 'Details', title: 'Name and picture', icon: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4 4-6 8-6s8 2 8 6' },
];

const STEP_LOOK: Record<StepState, string> = {
  done: 'border border-brand/45 bg-brand/12 text-brand-ink',
  current: 'bg-brand font-bold text-brand-text',
  open: 'border border-ink/12 text-ink-muted',
  skipped: 'border border-dashed border-ink/30 text-ink-muted',
};
const BAR_LOOK: Record<StepState, string> = {
  done: 'bg-brand/55', current: 'bg-brand', open: 'bg-surface-light', skipped: 'border border-dashed border-ink/35',
};
/** Content and bars centred at most 1360 px wide, 24 px from the edge (the Mac boards); 20 under 1280, 16 under 1024. */
const GUTTER = 'px-3 sm:px-4 lg:px-5 xl:px-[max(24px,calc((100%-1360px)/2))]';
const FRAME_BUTTON = 'inline-flex h-11 items-center justify-center gap-2 whitespace-nowrap rounded-[10px] border border-ink/12 text-ink hover:bg-ink/5 disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-brand';
const PRIMARY = 'inline-flex h-11 items-center justify-center gap-2 whitespace-nowrap rounded-[10px] bg-brand px-5 font-bold text-brand-text hover:bg-brand-hover disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand';

export interface CharacterBuilderProps {
  /** null: the instance's library, and the character stays unassigned. */
  campaign: Campaign | null;
  /** false: build with the campaign's books but leave the character unassigned. */
  join?: boolean;
  onClose: () => void;
  onCreated: (character: Character) => void;
}

export default function CharacterBuilder({ campaign, join = true, onClose, onCreated }: CharacterBuilderProps) {
  const campaignId = campaign?.id ?? null;
  const joins = join && campaignId !== null;
  const [state, setState] = useState<BuilderState>(() => {
    const start = emptyBuilderState();
    const allowed = campaign?.abilityMethods;
    // A campaign that does not allow Standard array starts on the first way it allows.
    return allowed?.length && !allowed.includes(start.method) ? { ...start, ...methodPatch(allowed[0]) } : start;
  });
  const set = (patch: Partial<BuilderState>) => setState((s) => ({ ...s, ...patch }));
  const [index, setIndex] = useState(0);
  const [skipped, setSkipped] = useState<ReadonlySet<StepId>>(new Set());
  const [visited, setVisited] = useState<ReadonlySet<StepId>>(new Set(['species']));
  const [rolls, setRolls] = useState<number[]>([]);
  const [pictureFile, setPictureFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [stepsOpen, setStepsOpen] = useState(false);

  // The instance's mappings, read before the SRD table; the SRD table alone while they load or if the read fails.
  const mappingsQuery = useFeatureMappingsQuery();
  const optionsQuery = useQuery({ queryKey: ['character-options', campaignId ?? 'instance'], queryFn: () => api.listCampaignCharacterOptions(campaignId) });
  const classesQuery = useQuery({ queryKey: ['campaign-classes', campaignId ?? 'instance'], queryFn: () => api.listCampaignClasses(campaignId) });
  const classRows = useMemo(() => classesQuery.data?.classes ?? [], [classesQuery.data]);
  const detailQuery = useQuery({
    queryKey: ['campaign-class', campaignId ?? 'instance', state.cls?.id],
    queryFn: () => api.getCampaignClass(campaignId, state.cls!.id!),
    enabled: !!state.cls?.id,
  });
  const speciesRows = useMemo(() => mergeSpecies(optionsQuery.data?.species ?? []), [optionsQuery.data]);
  const detail = useMemo(() => detailQuery.data && withClassFields(detailQuery.data), [detailQuery.data]);
  const speciesRow = speciesRows.find((s) => s.id === state.species?.id);
  const backgroundRow = optionsQuery.data?.backgrounds.find((b) => b.id === state.background?.id);
  const classRow = classRows.find((c) => c.id === state.cls?.id);
  const prog = (detail ?? classRow)?.progression;
  // A subclass that casts where its class does not (a third caster) makes the spell step a caster's.
  const spellProg = detail ? withSubclassCasting(detail, detail.subclasses.find((s) => s.name === state.cls?.subclass)).progression : prog;
  const numbers = speciesNumbers(speciesRow, state.species?.subspecies);

  // The proficiencies and expertise the chosen features offer, worked out from the sheet the choices would build.
  const preview = useMemo(() => previewBuild(state, {
    species: speciesRow, background: backgroundRow, cls: detail, subclass: detail?.subclasses.find((s) => s.name === state.cls?.subclass), library: classRows, feats: optionsQuery.data?.feats, edition: campaign?.edition, mappings: mappingsQuery.data,
  }), [state, speciesRow, backgroundRow, detail, classRows, optionsQuery.data?.feats, campaign?.edition, mappingsQuery.data]);
  const grantOffers = preview.offers;
  const featFacts = { sheet: preview.sheet, species: speciesNamesOf(optionsQuery.data?.species ?? []), holdsChoice: true };

  const picture = useMemo(() => (pictureFile ? URL.createObjectURL(pictureFile) : null), [pictureFile]);
  useEffect(() => () => { if (picture) URL.revokeObjectURL(picture); }, [picture]);

  const frameRef = useFocusTrap(true, () => { if (!saving) onClose(); });
  const mainRef = useRef<HTMLDivElement>(null);

  const step = STEPS[index];
  const go = (to: number) => {
    const next = Math.max(0, Math.min(STEPS.length - 1, to));
    setIndex(next);
    setVisited((v) => new Set(v).add(STEPS[next].id));
    setStepsOpen(false);
    setProblem(null);
    mainRef.current?.scrollTo({ top: 0 });
  };
  const skip = () => { setSkipped((s) => new Set(s).add(step.id)); if (index < STEPS.length - 1) go(index + 1); else void create(); };
  const next = () => { setSkipped((s) => { const n = new Set(s); n.delete(step.id); return n; }); if (index < STEPS.length - 1) go(index + 1); else void create(); };
  const stepState = (id: StepId, i: number): StepState => (i === index ? 'current' : skipped.has(id) ? 'skipped' : visited.has(id) && i < index ? 'done' : visited.has(id) ? 'done' : 'open');

  const roll = () => {
    const six = Array.from({ length: 6 }, () => rollAbility()).sort((a, b) => b - a);
    setRolls(six);
    set({ base: { strength: six[0], dexterity: six[1], constitution: six[2], intelligence: six[3], wisdom: six[4], charisma: six[5] } });
  };

  const create = async () => {
    setSaving(true);
    setProblem(null);
    try {
      const starter = (await api.getStarterSheet(GameSystem.FIFTH_EDITION, 'blank')).data as unknown as FifthEditionCharacterData;
      const portraitUrl = pictureFile ? await uploadTokenPicture(pictureFile, state.name || 'Character', joins ? campaignId : null) : undefined;
      const subclass = detail?.subclasses.find((s) => s.name === state.cls?.subclass);
      const data = buildCharacter(starter, { ...state, portraitUrl }, {
        species: speciesRow, background: backgroundRow, cls: detail, subclass, library: classRows, feats: optionsQuery.data?.feats, edition: campaign?.edition, mappings: mappingsQuery.data,
      });
      const { character } = await api.createCharacter({ name: data.characterName, campaignId: joins ? campaignId : undefined, gameSystem: GameSystem.FIFTH_EDITION, data: data as unknown as import('@/types').CharacterData });
      onCreated(character);
    } catch (err) {
      setProblem(apiErrorMessage(err) ?? (err instanceof Error ? err.message : 'The character could not be created. Try again.'));
    } finally {
      setSaving(false);
    }
  };

  // The header's pills: species, class and level, then the name, else the background.
  const third = state.name.trim() || state.background?.name;
  const pills = (
    <>
      {state.species ? <Pill>{state.species.subspecies || state.species.name}</Pill> : <Pill dashed>Species</Pill>}
      {state.cls ? <Pill>{state.cls.name} {state.cls.level}</Pill> : <Pill dashed>Class</Pill>}
      {third ? <Pill className="max-sm:hidden">{third}</Pill> : <Pill dashed className="max-sm:hidden">No name yet</Pill>}
    </>
  );

  const loading = optionsQuery.isLoading || classesQuery.isLoading;
  const loadProblem = optionsQuery.isError || classesQuery.isError ? apiErrorMessage(optionsQuery.error ?? classesQuery.error) ?? `The ${campaign ? 'campaign' : 'library'}'s options could not be loaded.` : null;
  const scores = (asi: ReturnType<typeof featBonus>) => Object.entries(asi ?? {}).map(([a, n]) => `+${n} ${a.charAt(0).toUpperCase()}${a.slice(1)}`);
  const featText = (f: BuilderFeat) => [f.name, ...scores(featBonus(f, optionsQuery.data?.feats))].join(', ');
  const summary = [
    ...(state.species ? [{ key: 's', origin: 'species' as const, children: <>{state.species.subspecies || state.species.name}{numbers.traits.length ? `: ${numbers.traits.map((t) => traitUnder(state.species!.subspecies || state.species!.name, t)).join(', ')}` : ''}</> }] : []),
    ...(state.cls ? [{ key: 'c', origin: 'class' as const, children: <>{state.cls.name} {state.cls.level}{state.cls.subclass ? ` (${state.cls.subclass})` : ''}, d{state.cls.hitDie}</> }] : []),
    ...chosenImprovements(state, prog).map(({ level, asi, feat }) => ({
      key: `asi${level}`, origin: 'class' as const,
      children: <>Level {level}: {feat ? featText(feat) : scores(asi).join(', ')}</>,
    })),
    ...chosenSpeciesFeats(state, numbers).map((f, i) => ({ key: `sf${i}`, origin: 'species' as const, children: <>Species feat: {featText(f)}</> })),
    ...chosenExtraFeats(state).map((f, i) => ({ key: `f${i}`, origin: 'extra' as const, children: <>Feat: {featText(f)}</> })),
    ...(state.background ? [{ key: 'b', origin: 'background' as const, children: <>{state.background.name}{backgroundRow?.data.feature ? `: ${backgroundRow.data.feature}` : ''}</> }] : []),
    ...((startingItems(state, prog ? { name: '', source: '', progression: prog } : undefined, backgroundRow).length + state.items.length) > 0
      ? [{ key: 'i', origin: 'extra' as const, children: <>{startingItems(state, prog ? { name: '', source: '', progression: prog } : undefined, backgroundRow).length + state.items.length} items</> }] : []),
    ...(state.spells.length ? [{ key: 'sp', origin: 'class' as const, children: <>{state.spells.length} spells</> }] : []),
  ];

  const prev = STEPS[index - 1];
  const nextStep = STEPS[index + 1];
  const last = index === STEPS.length - 1;

  return createPortal(
    <div className="fixed inset-0 z-50 bg-canvas text-ink">
      <div
        ref={frameRef}
        role="dialog"
        aria-modal="true"
        aria-label="New character"
        // ≥1800 px: the whole frame at 125 %, as the large-screen board asks.
        className="flex h-full w-full flex-col min-[1800px]:[zoom:1.25]"
      >
        {/* Header: a phone gets the step's title and the steps menu; wider, one centred row of title and pills. */}
        <header className={cn('shrink-0 border-b border-hairline', GUTTER)}>
          <div className="flex items-center gap-2 py-3 sm:hidden">
            <button type="button" aria-label="Close" onClick={onClose} disabled={saving} className={cn(FRAME_BUTTON, 'w-11')}><X className="size-[18px]" aria-hidden="true" /></button>
            <div className="min-w-0 flex-1">
              <div className={cn('break-words leading-6', CARD_TITLE_CLASS)}>{step.label}</div>
              <div className="truncate text-[13px] text-ink-muted">Step {index + 1} of {STEPS.length}{state.species && <><Sep />{state.species.subspecies || state.species.name}</>}</div>
            </div>
            <button type="button" aria-label="All steps" aria-expanded={stepsOpen} onClick={() => setStepsOpen((o) => !o)} className={cn(FRAME_BUTTON, 'text-sm px-3')}><List className="size-4" aria-hidden="true" />Steps</button>
          </div>
          <div className="grid h-16 grid-cols-[100px_minmax(0,1fr)_100px] items-center max-sm:hidden lg:h-[72px] lg:grid-cols-[140px_minmax(0,1fr)_140px] xl:grid-cols-[160px_minmax(0,1fr)_160px]">
            <button type="button" aria-label="Close" onClick={onClose} disabled={saving} className={cn(FRAME_BUTTON, 'w-11 justify-self-start')}><X className="size-[18px]" aria-hidden="true" /></button>
            <div className="flex min-w-0 items-center justify-self-center gap-2.5 whitespace-nowrap">
              <h1 className={cn('flex h-[26px] shrink-0 items-center leading-none', CARD_TITLE_CLASS)}>New character</h1>
              <span className="sr-only">: </span>
              <span className="flex min-w-0 items-center gap-2.5 overflow-hidden">{pills}</span>
            </div>
            <button type="button" onClick={() => void create()} disabled={saving} className={cn(FRAME_BUTTON, 'justify-self-end px-3 text-sm lg:px-4')}>
              <span className="lg:hidden">Save draft</span><span className="max-lg:hidden">Save as draft</span>
            </button>
          </div>
        </header>

        {/* The steps: eight bars on a phone (its menu below), eight buttons wider. */}
        <nav aria-label="Steps" className={cn('shrink-0 sm:border-b sm:border-hairline sm:py-3', GUTTER)}>
          <div aria-hidden="true" className="grid grid-cols-8 gap-1 pb-2.5 sm:hidden">
            {STEPS.map((s, i) => <span key={s.id} className={cn('h-1.5 rounded-full', BAR_LOOK[stepState(s.id, i)])} />)}
          </div>
          <div className={cn('grid gap-1.5 max-sm:pb-3', stepsOpen ? 'max-sm:grid-cols-2' : 'max-sm:hidden', 'sm:grid-cols-8')}>
            {STEPS.map((s, i) => {
              const look = stepState(s.id, i);
              return (
                <button key={s.id} type="button" onClick={() => go(i)} aria-current={i === index ? 'step' : undefined}
                  aria-label={`${s.label}${look === 'done' ? ' (done)' : look === 'skipped' ? ' (skipped)' : ''}`}
                  className={cn('flex h-11 items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] px-1.5 text-[13px] focus-visible:outline-2 focus-visible:outline-brand', STEP_LOOK[look])}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0"><path d={s.icon} /></svg>
                  <span className="md:max-lg:hidden">{s.label}</span>
                </button>
              );
            })}
          </div>
          <p className="mt-2 hidden text-[13px] text-ink-muted md:max-lg:block">Step {index + 1} of {STEPS.length}<Sep /><b className="text-ink">{step.label}</b><Sep />tap an icon to jump to a step</p>
        </nav>

        <main ref={mainRef} className={cn('flex min-h-0 flex-1 flex-col overflow-y-auto py-3 sm:py-4 lg:overflow-hidden', GUTTER)}>
          <h2 className="sr-only">{step.title}</h2>
          {loadProblem ? <p role="alert" className="text-sm text-danger-ink">{loadProblem}</p>
            : loading ? <p className="text-sm text-ink-muted">Loading the {campaign ? 'campaign' : 'library'}&apos;s options…</p>
              : (
                <div className={cn('flex flex-1 flex-col lg:min-h-0', step.id !== 'abilities' && step.id !== 'skills' ? '' : 'lg:overflow-y-auto')}>
                  {step.id === 'species' && <SpeciesStep state={state} set={set} species={speciesRows} />}
                  {step.id === 'class' && <ClassStep state={state} set={set} classes={classRows} subclasses={classesQuery.data?.subclasses ?? []} detail={detail} />}
                  {step.id === 'background' && <BackgroundStep state={state} set={set} backgrounds={optionsQuery.data?.backgrounds ?? []} numbers={numbers} />}
                  {step.id === 'abilities' && (
                    <AbilitiesStep state={state} set={set} numbers={numbers} speciesName={state.species?.name ?? ''}
                      speciesBase={numbers.abilityBonuses.length - (speciesRow?.data.subspecies.find((s) => s.name === state.species?.subspecies)?.abilityBonuses.length ?? 0)} subspecies={state.species?.subspecies}
                      className={state.cls?.name} prog={prog} feats={optionsQuery.data?.feats ?? []} facts={featFacts} rolls={rolls} onRoll={roll} methods={campaign?.abilityMethods} featsAllowed={optionalRulesOf(campaign?.optionalRules).feats} freeFeat={tableRulesOf(campaign?.rules).freeFeatAtLevel1} />
                  )}
                  {step.id === 'skills' && <SkillsStep state={state} set={set} numbers={numbers} speciesName="" background={backgroundRow} prog={prog} offers={grantOffers} />}
                  {step.id === 'equipment' && <EquipmentStep state={state} set={set} campaignId={campaignId} prog={prog} className={state.cls?.name ?? ''} background={backgroundRow} showWeight={showsItemWeight(campaign)} />}
                  {step.id === 'spells' && <SpellsStep state={state} set={set} campaignId={campaignId} prog={spellProg} className={state.cls?.name ?? ''} edition={campaign?.edition} lessons={preview.lessons} />}
                  {step.id === 'details' && <DetailsStep state={state} set={set} campaignId={campaignId} picture={picture} onPicture={setPictureFile} summary={summary} />}
                </div>
              )}
          {problem && <p role="alert" className="pt-2 text-sm text-danger-ink">{problem}</p>}
        </main>

        {/* Footer: a phone and portrait three equal buttons; from 1024 px Back | Step N of 8 | Skip, Next. */}
        <footer className={cn('grid shrink-0 grid-cols-3 items-center gap-2 border-t border-hairline pb-3 pt-2.5 sm:h-[76px] sm:py-0 lg:flex lg:h-[72px] lg:gap-2.5', GUTTER)}>
          <button type="button" onClick={() => go(index - 1)} disabled={index === 0 || saving} className={cn(FRAME_BUTTON, 'px-4 max-lg:h-12')}>
            <ArrowLeft className="size-4 max-lg:hidden" aria-hidden="true" />
            <span className="sm:hidden">‹ Back</span><span className="max-sm:hidden lg:hidden">‹ {prev?.label ?? 'Back'}</span><span className="max-lg:hidden">{prev?.label ?? 'Back'}</span>
          </button>
          <div className="flex-1 text-center text-[13px] text-ink-muted max-lg:hidden">Step {index + 1} of {STEPS.length}</div>
          <button type="button" onClick={skip} disabled={saving} className={cn(FRAME_BUTTON, 'px-4 max-lg:h-12')}>Skip</button>
          <button type="button" onClick={next} disabled={saving} className={cn(PRIMARY, 'max-lg:h-12')}>
            {last ? (<><Check className="size-4" aria-hidden="true" />{saving ? 'Creating…' : <><span className="sm:hidden">Create</span><span className="max-sm:hidden">Create character</span></>}</>) : (
              <><span className="sm:hidden">Next ›</span><span className="max-sm:hidden lg:hidden">{nextStep.label} ›</span><span className="max-lg:hidden">{nextStep.label}</span><ArrowRight className="size-4 max-lg:hidden" aria-hidden="true" /></>
            )}
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
