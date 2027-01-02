// Added for Mistwarden on 2026-12-06.
/**
 * The guided character builder (stage 3): species → class → background →
 * ability scores → skills, tools and languages → equipment → spells → name
 * and picture, on the engine in utils/characterBuilder.ts, in the window the
 * level-up shares (StepFrame). Every step can be skipped and takes an entry
 * of the player's own. The options are the campaign's (its class library and
 * character options), so a player builds with that campaign's sources;
 * without a campaign the instance's library (2026-12-11). "Create as it is"
 * and the last step's "Create character" both create the character from what
 * is chosen so far; the first, and closing with something chosen, ask first.
 * With a `draft` key the choices are kept on this device as they are made and
 * come back when the builder opens again (utils/builderDraft.ts).
 */

import { EditionContext } from '@/hooks/useOriginWords';
import { originWords } from '@/utils/originWords';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Backpack, Sparkles, User } from 'lucide-react';
import Button from '@/components/ui/Button';
import { DieWord } from '@/components/ui/DieButton';
import Modal from '@/components/ui/Modal';
import StepFrame from '@/components/character/StepFrame';
import { SymbolDisc } from '@/components/campaign/TokenSymbol';
import { CHOICE_RING } from '@/utils/optionIcons';
import api from '@/services/api';
import { useCampaignItemsQuery, useCampaignSpellsQuery } from '@/hooks/queries';
import { useFeatureMappingsQuery } from '@/hooks/useFeatureMappings';
import { cn } from '@/utils/cn';
import { apiErrorMessage, apiErrorStatus } from '@/utils/errors';
import { uploadTokenPicture } from '@/utils/tokenPicture';
import { dropDraft, keepDraft, readDraft, settleDraft, settleSpells, creationId, stillGone, stillMoved, type BuilderDraft, type Gone, type Moved } from '@/utils/builderDraft';
import { POINT_BUY_BUDGET, buildCharacter, chosenExtraFeats, chosenImprovements, chosenSpeciesFeats, emptyBuilderState, featBonus, previewBuild, rollAbility, speciesNumbers, lessonSpells, pointBuySpent, spellRulesOf, startingItems, traitUnder, withClassFields, type BuilderFeat, type BuilderState } from '@/utils/characterBuilder';
import { GameSystem, type Campaign, type Character } from '@/types';
import { optionalRulesOf } from '@/utils/rules/optionalRules';
import { pickedRow, sameName } from '@/utils/onePerName';
import { randomId } from '@/utils/uuid';
import { speciesNamesOf } from '@/utils/featPrerequisite';
import { tableRulesOf } from '@/utils/rules/tableRules';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { BackgroundStep, ClassRing, ClassStep, SpeciesStep, backgroundDisc, speciesDisc } from './originSteps';
import { AbilitiesStep, SkillsStep, methodPatch } from './abilitySkillSteps';
import { DetailsStep, EquipmentStep, SpellsStep, type SheetGets } from './gearSteps';
import ClassSpells from './ClassSpells';
import { openChoices } from './openChoices';
import { leftOutNote, withPicks } from '@/utils/featureChoices';
import { classSpells, openSpells } from '@/utils/rules/classSpells';
import { settleDerivedStats } from '@/utils/sheetMechanics';
import { leftWords, spellKey, spellTask } from '@/utils/spellTask';
import { sheetChoices } from '@/utils/rules/effects';
import { Marks, PROSE } from './lists';
import { AbilitiesSymbol, BackgroundSymbol, ClassSymbol, EquipmentSymbol, SkillsSymbol, SpeciesSymbol, SpellsSymbol } from '../stepSymbols';
import { showsItemWeight } from '@/utils/encumbrance';
import { BooksOf, useBookTitle } from '@/hooks/useBookTitle';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { withSubclassCasting } from '@/utils/levelUp';

type StepId = 'species' | 'class' | 'background' | 'abilities' | 'skills' | 'equipment' | 'spells' | 'details';

const MAYBE = 'This character may have been created already. Look in your characters before you create it again.';

/** What no number reads: typing it must not work the sheet and the spells out again. */
const WORDS: ReadonlySet<string> = new Set<keyof BuilderState>(['name', 'portraitUrl', 'alignment', 'personality', 'backstory', 'appearance']);

/** The steps with their board icons. */
const STEPS: Array<{ id: StepId; label: string; title: string; icon: ReactNode }> = [
  // Named by the edition (utils/originWords.ts).
  { id: 'species', label: '', title: '', icon: <SpeciesSymbol /> },
  { id: 'class', label: 'Class', title: 'Class', icon: <ClassSymbol className="size-[1.0625rem]" /> },
  { id: 'background', label: 'Background', title: 'Background', icon: <BackgroundSymbol /> },
  { id: 'abilities', label: 'Abilities', title: 'Ability scores', icon: <AbilitiesSymbol /> },
  { id: 'skills', label: 'Skills', title: 'Skills, tools and languages', icon: <SkillsSymbol /> },
  { id: 'equipment', label: 'Equipment', title: 'Equipment', icon: <EquipmentSymbol /> },
  { id: 'spells', label: 'Spells', title: 'Spells', icon: <SpellsSymbol /> },
  { id: 'details', label: 'Details', title: 'Name and picture', icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4 4-6 8-6s8 2 8 6" /></svg> },
];

export interface CharacterBuilderProps {
  /** null: the instance's library, and the character stays unassigned. */
  campaign: Campaign | null;
  /** false: build with the campaign's books but leave the character unassigned. */
  join?: boolean;
  /** Where this device keeps the choices (utils/builderDraft.ts draftKey); without one they are lost on closing. */
  draft?: string;
  /** `kept`: closed with its choices kept as a draft. */
  onClose: (kept?: boolean) => void;
  /** Closing leads back to the table one came from. */
  toTable?: boolean;
  onCreated: (character: Character) => void;
  /** Where to open, for the dev page's pictures (pages/dev/Builder.tsx). */
  initial?: { step?: number; state?: BuilderState };
}

export default function CharacterBuilder({ campaign, join = true, draft, onClose, toTable, onCreated, initial }: CharacterBuilderProps) {
  const campaignId = campaign?.id ?? null;
  const joins = join && campaignId !== null;
  /** Nothing chosen yet: what closing compares with before it asks. */
  const [start] = useState<BuilderState>(() => {
    const blank = emptyBuilderState();
    const allowed = campaign?.abilityMethods;
    // A campaign that does not allow Point Buy starts on the first way it allows.
    return allowed?.length && !allowed.includes(blank.method) ? { ...blank, ...methodPatch(allowed[0]) } : blank;
  });
  const [kept] = useState(() => (draft ? readDraft(draft) : null));
  const [state, setState] = useState<BuilderState>(() => {
    const first = kept?.state ?? initial?.state ?? start;
    // The campaign may have changed the ways it allows since the draft.
    return kept && campaign?.abilityMethods?.length && !campaign.abilityMethods.includes(first.method) ? { ...first, ...methodPatch(campaign.abilityMethods[0]) } : first;
  });
  const set = (patch: Partial<BuilderState>) => setState((s) => ({ ...s, ...patch }));
  const [index, setIndex] = useState(Math.min(kept?.step ?? initial?.step ?? 0, STEPS.length - 1));
  const [skipped, setSkipped] = useState<ReadonlySet<StepId>>(new Set(kept?.skipped as StepId[]));
  const [visited, setVisited] = useState<ReadonlySet<StepId>>(new Set(STEPS.slice(0, index + 1).map((s) => s.id)));
  const [rolls, setRolls] = useState<number[]>(kept?.rolls ?? []);
  const [pictureFile, setPictureFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  /** What the draft names and the library no longer has; null until both have been compared. */
  const [gone, setGone] = useState<Gone[] | null>(kept ? null : []);
  /** What the draft had from a book that is gone, and has from another now. */
  const [moved, setMoved] = useState<Moved[]>([]);
  /** The class is another book's now, and the chosen spells are not compared with its list yet. Kept in the draft, so that a reload goes on with it. */
  const [spellsUnread, setSpellsUnread] = useState(!!kept?.spellsUnread);
  /** Nothing to compare without a class of the library, or without spells. */
  const spellsOpen = spellsUnread && !!state.cls?.id && state.spells.length > 0;
  /** The chosen spells its list did not hold. */
  const [spellsLeft, setSpellsLeft] = useState<string[]>([]);
  const [draftId] = useState(() => kept?.id ?? randomId());
  /** Set from the press on, before the page shows it: a second press in the same moment creates nothing. */
  const creating = useRef(false);
  /** Whether this device took the choices. */
  const [keeps, setKeeps] = useState(false);
  /** Sent to the server before, here or by the tab the draft is from, without an answer. */
  const [maybe, setMaybe] = useState(!!kept?.creating);
  /** Asked already whether a second character is meant. */
  const [sure, setSure] = useState(false);
  const phone = useMediaQuery('(max-width: 639px)');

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
  const speciesRows = optionsQuery.data?.species;
  const detail = useMemo(() => detailQuery.data && withClassFields(detailQuery.data), [detailQuery.data]);
  useEffect(() => {
    if (gone || !optionsQuery.data || !classesQuery.data) return;
    const settled = settleDraft(state, { species: optionsQuery.data.species, backgrounds: optionsQuery.data.backgrounds, classes: classRows, subclasses: classesQuery.data.subclasses, feats: optionsQuery.data.feats });
    setState(settled.state);
    setGone(settled.gone);
    setMoved(settled.moved);
    if (settled.state.cls && settled.state.cls.source !== state.cls?.source) setSpellsUnread(true);
  }, [gone, state, classRows, optionsQuery.data, classesQuery.data]);
  const speciesRow = pickedRow(speciesRows, state.species?.id ? state.species : null);
  const backgroundRow = pickedRow(optionsQuery.data?.backgrounds, state.background?.id ? state.background : null);
  const subclass = pickedRow(detail?.subclasses, { name: state.cls?.subclass, source: state.cls?.subclassSource });
  const classRow = classRows.find((c) => c.id === state.cls?.id);
  const prog = (detail ?? classRow)?.progression;
  // A subclass that casts where its class does not (a third caster) makes the spell step a caster's.
  const spellProg = detail ? withSubclassCasting(detail, subclass).progression : prog;
  const numbers = speciesNumbers(speciesRow, state.species?.subspecies);
  const itemRows = useCampaignItemsQuery(campaignId, true).data;
  const itemNames = useMemo(() => itemRows?.map((i) => i.name), [itemRows]);
  // Read for the create: what the class itself gives (Domain Spells) is written as the library holds it.
  const spellQuery = useCampaignSpellsQuery(campaignId, true);

  /** The choices as the numbers last read them. */
  const [read, setRead] = useState(state);
  if (read !== state && Object.entries(state).some(([key, v]) => !WORDS.has(key) && v !== read[key as keyof BuilderState])) setRead(state);
  // The proficiencies and expertise the chosen features offer, worked out from the sheet the choices would build.
  const preview = useMemo(() => previewBuild(read, {
    species: speciesRow, background: backgroundRow, cls: detail, subclass, library: classRows, feats: optionsQuery.data?.feats, edition: campaign?.edition, mappings: mappingsQuery.data, items: itemNames,
  }), [read, speciesRow, backgroundRow, detail, subclass, classRows, optionsQuery.data?.feats, campaign?.edition, mappingsQuery.data, itemNames]);
  const grantOffers = preview.offers;
  // The sheet's choices the features bring, on the sheet with the picks so far (utils/featureChoices).
  const mappingList = useMemo(() => mappingsQuery.data ?? [], [mappingsQuery.data]);
  const made = useMemo(() => withPicks(preview.sheet, mappingList, state.choicePicks ?? {}), [preview.sheet, mappingList, state.choicePicks]);
  const choices = made.sheet ? sheetChoices(made.sheet, mappingList) : [];
  const spellRows = spellQuery.data;
  const spells = useMemo(() => {
    // The 2024 rules have no list of their own here yet: their step stays the library beside what is chosen.
    if (!spellRows || !made.sheet || !read.cls || campaign?.edition === '2024') return null;
    const { classes, others } = openSpells(made.sheet, spellRows, spellRulesOf({ cls: detail, subclass, library: classRows, mappings: mappingList, edition: campaign?.edition }));
    const cls = classes.find((c) => c.listed && sameName(c.name, read.cls!.name));
    if (!cls) return null;
    const taughtBy = (lessons: typeof preview.lessons) => new Set(lessons.flatMap((l) => lessonSpells(l, read).map((s) => spellKey(s.name))));
    const open = { cantrips: 0, within: 0, beside: 0 };
    for (const { key, pick } of preview.lessons) if (pick) open[pick.level === 0 ? 'cantrips' : pick.withinKnown ? 'within' : 'beside'] += Math.max(0, pick.count - (read.lessons?.[key]?.spells.length ?? 0));
    const taught = { all: taughtBy(preview.lessons), beside: taughtBy(preview.lessons.filter((l) => !l.pick?.withinKnown)), within: open.within };
    const task = spellTask(cls, taught);
    /** With what a species, a feat or a feature lets one choose on a card of its own. */
    const left = { ...task.left, cantrips: task.left.cantrips + open.cantrips, spells: task.left.spells + open.within + open.beside };
    return { cls, others, taught, task, left, sheet: made.sheet };
  }, [spellRows, made.sheet, read, preview, detail, subclass, classRows, mappingList, campaign?.edition]);
  useEffect(() => {
    // A species, a feat or a mapping may add a spell to the class's list, so they come first; mappings that cannot be read hold nothing up.
    if (!spellsOpen || !gone || mappingsQuery.isLoading || !spellRows || !detail || !made.sheet || !state.cls) return;
    const { spells, left } = settleSpells(state.spells, spellRows, state.cls.name, made.sheet);
    setSpellsUnread(false);
    setSpellsLeft(left);
    setState((s) => ({ ...s, spells }));
  }, [spellsOpen, gone, mappingsQuery.isLoading, spellRows, detail, made.sheet, state.cls, state.spells]);
  // Once the class or its spells are gone the question is, too: what is chosen next comes from the new list.
  useEffect(() => { if (gone && spellsUnread && !spellsOpen) setSpellsUnread(false); }, [gone, spellsUnread, spellsOpen]);
  const featFacts = { sheet: preview.sheet, species: speciesNamesOf(optionsQuery.data?.species ?? []), holdsChoice: true };

  const picture = useMemo(() => (pictureFile ? URL.createObjectURL(pictureFile) : null), [pictureFile]);
  useEffect(() => () => { if (picture) URL.revokeObjectURL(picture); }, [picture]);

  const words = originWords(campaign?.edition);
  const named = STEPS.map((s) => (s.id === 'species' ? { ...s, label: words.One, title: words.One } : s));
  const step = STEPS[index];
  // A class that casts nothing yet has no Spells step, unless a species or feat lets one choose.
  const noSpells = !!detail && campaign?.edition !== '2024' && !!made.sheet && !classSpells(made.sheet, spellRulesOf({ cls: detail, subclass, library: classRows, mappings: mappingList })).length
    && !preview.lessons.some((l) => l.pick) && !state.spells.length && step.id !== 'spells';
  /** The steps that are there, by their place among all: the draft and the marks keep those. */
  const shown = STEPS.flatMap((s, i) => (noSpells && s.id === 'spells' ? [] : [i]));
  const at = shown.indexOf(index);
  const last = at === shown.length - 1;
  const go = (to: number) => {
    const next = shown[Math.max(0, Math.min(shown.length - 1, to))];
    setIndex(next);
    setVisited((v) => new Set(v).add(STEPS[next].id));
    setProblem(null);
  };
  const skip = () => { setSkipped((s) => new Set(s).add(step.id)); if (!last) go(at + 1); else void create(); };
  const next = () => { setSkipped((s) => { const n = new Set(s); n.delete(step.id); return n; }); if (!last) go(at + 1); else void create(); };
  const roll = () => {
    const six = Array.from({ length: 6 }, () => rollAbility()).sort((a, b) => b - a);
    setRolls(six);
    set(methodPatch('roll', six));
  };

  const create = async () => {
    if (creating.current) return;
    // A draft sent off before, or gone since: another tab or the page before the reload may have made the character.
    const stored = draft && keeps ? readDraft(draft) : undefined;
    if (!sure && (maybe || stored === null || stored?.creating)) {
      setSure(true);
      setProblem(`${MAYBE} Press again to create it anyway.`);
      return;
    }
    creating.current = true;
    setSaving(true);
    setProblem(null);
    let sent = false;
    try {
      // A draft's choices are compared with the library first, so that none is written without its row.
      if (!gone) {
        await Promise.all([optionsQuery.refetch({ throwOnError: true }), classesQuery.refetch({ throwOnError: true })]);
        throw new Error('Your choices were still loading. Look them over and try again.');
      }
      if (spellsOpen) {
        await Promise.all([spellQuery.refetch({ throwOnError: true }), detailQuery.refetch({ throwOnError: true })]);
        throw new Error('Your choices were still loading. Look them over and try again.');
      }
      const starter = (await api.getStarterSheet(GameSystem.FIFTH_EDITION, 'blank')).data as unknown as FifthEditionCharacterData;
      const portraitUrl = pictureFile ? await uploadTokenPicture(pictureFile, state.name || 'Character', joins ? campaignId : null) : undefined;
      // Still on its way, or failed: waited for or read again, never written without it.
      const spellLibrary = spellQuery.data ?? (await spellQuery.refetch({ throwOnError: true })).data;
      const mappings = mappingsQuery.data ?? (await mappingsQuery.refetch({ throwOnError: true })).data;
      const loaded = state.cls?.id && !detail ? (await detailQuery.refetch({ throwOnError: true })).data : undefined;
      const cls = loaded ? withClassFields(loaded) : detail;
      const context = {
        species: speciesRow, background: backgroundRow, cls, subclass: pickedRow(cls?.subclasses, { name: state.cls?.subclass, source: state.cls?.subclassSource }), library: classRows, feats: optionsQuery.data?.feats, edition: campaign?.edition, mappings, items: itemNames,
      };
      // The picks anew: those of a class just read are not in `made`.
      const { changes } = withPicks(previewBuild(state, context).sheet, mappings ?? [], state.choicePicks ?? {});
      // Armor too heavy for the character slows it from the start, not from the first save on.
      const data = settleDerivedStats(buildCharacter(starter, { ...state, portraitUrl }, { ...context, spellLibrary }));
      if (draft && keeps) keepDraft(draft, { ...current, creating: true });
      sent = true;
      const { character } = await api.createCharacter({ requestId: creationId(draftId, current), name: data.characterName, campaignId: joins ? campaignId : undefined, gameSystem: GameSystem.FIFTH_EDITION, data: data as unknown as import('@/types').CharacterData, ...(changes.length && { choiceChanges: changes }) });
      if (draft) dropDraft(draft);
      onCreated(character);
    } catch (err) {
      // Only an answer that refuses is a no; without one, or from a proxy, the server may have made it.
      const lost = sent && (apiErrorStatus(err) ?? 500) >= 500;
      if (sent) {
        // A refusal now says nothing of a try before it.
        if (draft && keeps) keepDraft(draft, { ...current, creating: lost || maybe });
        setMaybe(lost || maybe);
        setSure(lost || sure);
      }
      setProblem(lost ? `The server did not answer. ${MAYBE} Press again to create it anyway.` : apiErrorMessage(err) ?? (err instanceof Error ? err.message : 'The character could not be created. Try again.'));
    } finally {
      creating.current = false;
      setSaving(false);
    }
  };

  const loading = optionsQuery.isLoading || classesQuery.isLoading || (!gone && !optionsQuery.isError && !classesQuery.isError);
  const loadProblem = optionsQuery.isError || classesQuery.isError ? apiErrorMessage(optionsQuery.error ?? classesQuery.error) ?? `The ${campaign ? 'campaign' : 'library'}'s options could not be loaded.` : null;
  const scores = (asi: ReturnType<typeof featBonus>) => Object.entries(asi ?? {}).map(([a, n]) => `+${n} ${a.charAt(0).toUpperCase()}${a.slice(1)}`);
  const featText = (f: BuilderFeat) => [f.name, ...scores(featBonus(f, optionsQuery.data?.feats))].join(', ');
  const species = state.species?.subspecies || state.species?.name;
  const speciesRing = () => speciesDisc(speciesRow ?? { name: state.species!.name });
  const classRing = () => <ClassRing name={state.cls!.name} />;
  const disc = (icon: typeof Backpack) => <SymbolDisc icon={icon} ring={CHOICE_RING} className="size-10" />;
  const items = startingItems(state, prog ? { name: '', source: '', progression: prog } : undefined, backgroundRow, itemNames).length + state.items.length;
  const summary: SheetGets[] = [
    ...(state.species ? [{ key: 's', lead: speciesRing(), title: species!, text: numbers.traits.map((t) => traitUnder(species!, t)).join(', ') || undefined }] : []),
    ...(state.cls ? [{ key: 'c', lead: classRing(), title: `${state.cls.name} ${state.cls.level}`, text: <Marks>{[state.cls.subclass, <DieWord key="die" die={state.cls.hitDie} />].filter(Boolean)}</Marks> }] : []),
    ...chosenImprovements(state, prog).map(({ level, asi, feat }) => ({ key: `asi${level}`, lead: classRing(), title: `Level ${level}`, text: feat ? featText(feat) : scores(asi).join(', ') })),
    ...chosenSpeciesFeats(state, numbers).map((f, i) => ({ key: `sf${i}`, lead: speciesRing(), title: `${words.One} feat`, text: featText(f) })),
    ...chosenExtraFeats(state).map((f, i) => ({ key: `f${i}`, lead: disc(Sparkles), title: 'Feat', text: featText(f) })),
    ...(state.background ? [{ key: 'b', lead: backgroundDisc(), title: state.background.name, text: [backgroundRow?.data.feature, backgroundRow?.data.feat].filter(Boolean).join(', ') || undefined }] : []),
    ...(items ? [{ key: 'i', lead: disc(Backpack), title: 'Equipment', text: items === 1 ? '1 item' : `${items} items` }] : []),
    ...(state.spells.length ? [{ key: 'sp', lead: disc(Sparkles), title: 'Spells', text: state.spells.length === 1 ? '1 spell' : `${state.spells.length} spells` }] : []),
  ];

  const open = openChoices(state, numbers, prog, grantOffers, (backgroundRow?.data.languageChoices ?? 0) + (numbers.languageChoices ?? 0), choices, preview.lessons, itemRows);
  // Open before the step was seen, too: "Create as it is" would keep the six 8s.
  const unspent = state.method === 'pointBuy' ? POINT_BUY_BUDGET - pointBuySpent(state.base) : 0;
  const openAt: Partial<Record<StepId, number>> = { abilities: unspent > 0 ? 1 : 0, skills: open.skills, equipment: open.gear, spells: spells ? spells.left.cantrips + spells.left.spells + spells.left.prepare : open.spells };
  const differsAt: Partial<Record<StepId, number>> = { spells: spells?.task.notes.length };
  const byPlace = (counts: Partial<Record<StepId, number>>) => Object.fromEntries(shown.map((i, place) => [place, counts[STEPS[i].id] ?? 0]));
  // The steps that choose one thing are done once it is chosen, the others once they were seen.
  const unchosen = (id: StepId) => (id === 'species' && !state.species) || (id === 'class' && !state.cls) || (id === 'background' && !state.background);
  const marks = STEPS.map((s) => (skipped.has(s.id) ? 'skipped' as const : visited.has(s.id) && !unchosen(s.id) ? 'done' as const : undefined));
  // A phone's head names only what is chosen.
  const yet = (what: string) => (phone ? '' : `No ${what} yet`);
  const facts = [state.name.trim(), species || yet(words.one), state.cls ? `${state.cls.name} ${state.cls.level}` : yet('class'), state.background?.name || yet('background')].filter(Boolean);
  // Text typed for the AI writing help, or its draft, is in no choice yet and goes with the builder too.
  const writing = useRef(false);
  const onWritten = useCallback((written: boolean) => { writing.current = written; }, []);
  // The free feat's empty slot, which the Abilities step adds by itself, is nothing chosen.
  const picked = rolls.length > 0 || JSON.stringify({ ...state, extraFeats: state.extraFeats.filter(Boolean) }) !== JSON.stringify(start);
  const chosen = () => !!pictureFile || writing.current || picked;
  const current = useMemo<BuilderDraft>(() => ({ state, step: index, rolls, skipped: [...skipped], id: draftId, join, ...(spellsOpen && { spellsUnread: true }) }), [state, index, rolls, skipped, draftId, join, spellsOpen]);
  useEffect(() => {
    if (!draft) return;
    if (picked) setKeeps(keepDraft(draft, { ...current, creating: maybe }));
    else { dropDraft(draft); setKeeps(false); }
  }, [draft, picked, current, maybe]);
  const missing = stillGone(gone ?? [], state).map((g) => g.name).join(', ');
  const title = useBookTitle(campaignId);
  const elsewhere = stillMoved(moved, state).map((m) => `${m.name} (${title(m.source)})`).join(', ');
  const pointsLeft = unspent > 0 && `You have ${unspent} ability ${unspent === 1 ? 'point' : 'points'} left. `;
  const close = () => { if (saving) return; if (chosen()) setLeaving(true); else onClose(); };

  return (
    <EditionContext.Provider value={campaign?.edition}>
    <BooksOf.Provider value={campaignId}>
      <StepFrame title="New character" icon={User} steps={shown.map((i) => named[i])} index={at} marks={shown.map((i) => marks[i])}
        open={byPlace(openAt)} differs={byPlace(differsAt)} left={step.id === 'abilities' ? '' : step.id === 'spells' && spells ? leftWords(spells.left) : undefined} facts={facts} onStep={go} onNext={next} onSkip={skip}
        finish="Create character" finishing="Creating" busy={saving} onCreateNow={() => setLeaving(true)} toTable={toTable} onClose={close} note={[maybe && !problem && MAYBE, missing && `No longer in the library: ${missing}. Pick something else instead.`, elsewhere && `Now from another book, check the choices: ${elsewhere}.`, leftOutNote([...made.leftOut, ...spellsLeft.filter((name) => !state.spells.some((s) => sameName(s.name, name))).map((name) => `${name} is left out.`)])].filter(Boolean).join(' ') || undefined}>
        {loadProblem ? <p role="alert" className="pt-4 text-sm text-danger-ink">{loadProblem}</p>
          : loading ? <p className={cn(PROSE, 'mt-4')}>Loading the {campaign ? 'campaign' : 'library'}&apos;s options.</p>
            : (
              // What is sent is what stood here at the press: nothing changes while it is under way.
              <fieldset disabled={saving} className="contents">
                {step.id === 'species' && <SpeciesStep state={state} set={set} species={speciesRows ?? []} />}
                {step.id === 'class' && <ClassStep state={state} set={set} classes={classRows} subclasses={classesQuery.data?.subclasses ?? []} detail={detail} />}
                {step.id === 'background' && <BackgroundStep state={state} set={set} backgrounds={optionsQuery.data?.backgrounds ?? []} numbers={numbers} />}
                {step.id === 'abilities' && (
                  <AbilitiesStep state={state} set={set} numbers={numbers} speciesName={species ?? ''}
                    className={state.cls?.name} prog={prog} feats={optionsQuery.data?.feats ?? []} facts={featFacts} rolls={rolls} onRoll={roll} methods={campaign?.abilityMethods} featsAllowed={optionalRulesOf(campaign?.optionalRules).feats} freeFeat={tableRulesOf(campaign?.rules).freeFeatAtLevel1} />
                )}
                {step.id === 'skills' && <SkillsStep state={state} set={set} numbers={numbers} speciesName={species ?? ''} background={backgroundRow} prog={prog} offers={grantOffers} choices={choices} picks={made.kept} sheet={made.sheet} rows={mappingList} campaignId={campaignId} />}
                {step.id === 'equipment' && <EquipmentStep state={state} set={set} campaignId={campaignId} prog={prog} className={state.cls?.name ?? ''} background={backgroundRow} showWeight={showsItemWeight(campaign)} />}
                {step.id === 'spells' && (spells ? <ClassSpells state={state} set={set} campaignId={campaignId} {...spells} lessons={preview.lessons} />
                  : spellQuery.isLoading && state.cls ? <p className={cn(PROSE, 'mt-4')}>Loading the spells.</p>
                    : <SpellsStep state={state} set={set} campaignId={campaignId} prog={spellProg} className={state.cls?.name ?? ''} edition={campaign?.edition} lessons={preview.lessons} sheet={made.sheet} />)}
                {step.id === 'details' && <DetailsStep state={state} set={set} campaignId={campaignId} picture={picture} onPicture={setPictureFile} summary={summary} onWritten={onWritten} />}
              </fieldset>
            )}
        {problem && <p role="alert" className="shrink-0 pb-2 text-sm text-danger-ink">{problem}</p>}
      </StepFrame>
      {leaving && (
        <Modal open onClose={() => setLeaving(false)} title="Leave the builder?" icon={User} size="sm" layer="overlay"
          footer={(
            <div className="grid w-full grid-cols-2 gap-u8 [&>button]:h-11 [&>button]:justify-center [&>button]:rounded-[10px]">
              {keeps && <Button type="button" variant="primary" className="col-span-2" onClick={() => onClose(true)}>Save as draft</Button>}
              <Button type="button" variant={keeps ? 'soft' : 'primary'} className="col-span-2" disabled={saving} onClick={() => { setLeaving(false); void create(); }}>Create as it is</Button>
              <Button type="button" variant="soft" className="!text-danger-ink" onClick={() => { if (draft) dropDraft(draft); onClose(); }}>Discard</Button>
              <Button type="button" variant="soft" onClick={() => setLeaving(false)}>Keep editing</Button>
            </div>
          )}>
          {keeps
            ? <p className={PROSE}>{pointsLeft}A draft keeps these choices on this device, and Create character brings you back to them. Create as it is makes the character now, and you fill in the rest on its sheet with Edit.{(pictureFile || writing.current) && ' A picture and unfinished AI text are not kept in the draft.'}</p>
            : <p className={PROSE}>{pointsLeft}{state.name.trim() || 'This character'} is not saved yet. Create it as it is and fill in the rest on its sheet with Edit. You cannot come back to these steps.</p>}
        </Modal>
      )}
    </BooksOf.Provider>
    </EditionContext.Provider>
  );
}
