// Added for Mistwarden on 2027-01-02.
/**
 * Another class, subclass, species or background for a finished character, in the creator's window with the creator's own
 * steps: the new one, the picks it asks for, and last what changes. Nothing is written before that page's button. The rules
 * are all in utils/originChange.ts.
 */
import { useMemo, useState, type ReactNode } from 'react';
import { Dices, Heart, Star, UserPen } from 'lucide-react';
import { useOptionalCampaign } from '@/contexts/CampaignContext';
import { ChoicePart, GrantPicker, HEAD_UNDER_ROW } from '@/components/character/FeatureChoice';
import StepFrame, { StepColumns, type FrameStep } from '@/components/character/StepFrame';
import { FlexibleBonus, FreeBonus, ScoreTiles } from '@/components/character/builder/abilitySkillSteps';
import ClassSpells from '@/components/character/builder/ClassSpells';
import { LessonCard, SpellsStep, StartingLine } from '@/components/character/builder/gearSteps';
import { ImprovementsCard } from '@/components/character/builder/improvements';
import { Entry } from '@/components/character/builder/libraryEntries';
import { PROSE } from '@/components/character/builder/lists';
import { BackgroundStep, ClassRing, ClassStep, SpeciesStep, backgroundDisc, speciesDisc } from '@/components/character/builder/originSteps';
import { AbilitiesSymbol, BackgroundSymbol, ClassSymbol, EquipmentSymbol, SkillsSymbol, SpeciesSymbol, SpellsSymbol } from '@/components/character/stepSymbols';
import { HitDieTiles } from '@/components/character-sheets/fifth-edition/levelUp/LevelUpWizard';
import { NUMBER_BOX } from '@/components/campaign/npcEditor/shared';
import { Change, ListGroup } from '@/components/common/ChangeList';
import { BlockRows } from '@/components/ui/Block';
import { DieIcon } from '@/components/ui/DieButton';
import { Input } from '@/components/ui/Input';
import { Row, RowGroup } from '@/components/ui/Row';
import { SheetCharacterContext } from '@/hooks/useHeldEntries';
import { BooksOf } from '@/hooks/useBookTitle';
import { EditionContext } from '@/hooks/useOriginWords';
import api from '@/services/api';
import type { Character } from '@/types';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import type { SpellSummary } from '@/types/spells';
import { builderSpells } from '@/utils/builderSpells';
import type { BuilderState } from '@/utils/characterBuilder';
import { ABILITIES, speciesNumbers } from '@/utils/characterBuilder';
import { cn } from '@/utils/cn';
import { apiErrorMessage, apiErrorStatus } from '@/utils/errors';
import { addPicks, leftOutNote } from '@/utils/featureChoices';
import { speciesNamesOf } from '@/utils/featPrerequisite';
import { averageHitDie, withSubclassCasting, type Ability } from '@/utils/levelUp';
import { pickedRow, sameName } from '@/utils/onePerName';
import { OriginChangeError, addedPick, bringsBack, hitDieLevels, leavesForGood, planChange, storedState, withHitDieRolls, type OpenChoice, type OriginChange } from '@/utils/originChange';
import { wasStored } from '@/utils/originUndo';
import { originWords } from '@/utils/originWords';
import type { DieFace } from '@/utils/rollFormula';
import { optionalRulesOf } from '@/utils/rules/optionalRules';
import { levelUpHpDie, levelUpHpWays, tableRulesOf } from '@/utils/rules/tableRules';
import { sameValue } from '@/utils/reapplyEdits';
import { settleDerivedStats } from '@/utils/sheetMechanics';
import { GoesAndComes, NewValues, StartingGear, WhatStays } from './WhatChanges';
import { WHERE_UNDO_IS } from './undoChange';
import { useChangeLibrary } from './useChangeLibrary';

type Sheet = FifthEditionCharacterData;
type Ask = OpenChoice['kind'];

/** What is told of the change, and for the undo the sheet from before and right `after` it. `forGood`: no undo, the server would not let this person. */
export interface ChangeDone { was: string; told: string; before: Sheet; after: Sheet; forGood: boolean }

export interface ChangeOriginWindowProps {
  character: Character;
  what: OriginChange['what'];
  /** The class that goes, for a character of several. */
  of?: string;
  isGm: boolean;
  onClose: () => void;
  /** `bonusesKept`: the abilities whose bonuses the server left as they were. */
  onApplied: (character: Character, done: ChangeDone, bonusesKept?: string[]) => void;
}

/** The steps after the choice itself, each only where one of its kinds is asked for. */
const withArticle = (name: string) => `${/^[aeiou]/i.test(name) ? 'an' : 'a'} ${name}`;
const ASKED: ReadonlyArray<{ id: string; label: string; title: string; icon: ReactNode; asks: readonly Ask[] }> = [
  { id: 'abilities', label: 'Abilities', title: 'Ability scores and feats', icon: <AbilitiesSymbol />, asks: ['abilities', 'feats', 'improvement'] },
  { id: 'skills', label: 'Skills', title: 'Skills, languages and features', icon: <SkillsSymbol />, asks: ['skills', 'languages', 'grant', 'feature'] },
  { id: 'equipment', label: 'Equipment', title: 'Equipment', icon: <EquipmentSymbol />, asks: ['gear'] },
  { id: 'spells', label: 'Spells', title: 'Spells', icon: <SpellsSymbol />, asks: ['spells', 'lesson'] },
];

/** Scores a player's later save cannot bring (backend utils/originBonuses.ts): they are made here or not at all. */
const SCORES = ASKED[0].asks;

/** Told while a try is unsettled. */
const UNANSWERED = 'No answer from the server, so it is not known whether the change was saved. Try again, or reload the page to see.';

/** What is still open, as "2 skills", and where it can be picked later. */
function openWords(open: readonly OpenChoice[]): string {
  const counts = new Map<string, number>();
  const places = new Set<string>();
  const add = (n: number, word: string, place = 'All fields') => { if (n > 0) { counts.set(word, (counts.get(word) ?? 0) + n); places.add(place); } };
  for (const o of open) {
    if (o.kind === 'skills') add(o.left, 'skill');
    else if (o.kind === 'languages') add(o.left, 'language');
    else if (o.kind === 'grant') add(o.left, o.offer.expertise ? 'expertise' : o.offer.what);
    else if (o.kind === 'spells') { add(Math.max(0, o.cantrips.count - o.cantrips.chosen), 'cantrip'); add(Math.max(0, o.spells.count - o.spells.chosen), 'spell'); }
    else if (o.kind === 'lesson') add(o.left, 'spell');
    else if (o.kind === 'gear') add(o.left, 'weapon');
    else if (o.kind === 'subclass') add(o.left, 'subclass', 'Class');
    else if (o.kind === 'feature') add(o.left, o.choice.name, 'sheet');
  }
  if (!counts.size) return '';
  const plural = (n: number, word: string) => (n === 1 || !/^(skill|language|tool|cantrip|spell|weapon)$/.test(word) ? word : `${word}s`);
  const edit = ['Class', 'All fields'].filter((p) => places.has(p)).join(' or ');
  const where = [edit && `in Edit, under ${edit}`, places.has('sheet') && 'on the sheet, under Features'].filter(Boolean).join(', or ');
  const all = [...counts.values()].reduce((sum, n) => sum + n, 0);
  return `Still open: ${[...counts].map(([word, n]) => `${n} ${plural(n, word)}`).join(', ')}. You can pick ${all === 1 ? 'it' : 'them'} later ${where}.`;
}

export default function ChangeOriginWindow(props: ChangeOriginWindowProps) {
  const here = useOptionalCampaign()?.campaign;
  const campaignId = props.character.campaignId ?? null;
  const campaign = here?.id === campaignId ? here : props.character.campaign;
  const edition = (campaign as { edition?: string } | null | undefined)?.edition;
  return (
    <SheetCharacterContext.Provider value={props.character.id}>
      <EditionContext.Provider value={edition}>
        <BooksOf.Provider value={campaignId}>
          <ChangeWindow {...props} campaignId={campaignId} edition={edition} optional={campaign?.optionalRules} rules={campaign?.rules} />
        </BooksOf.Provider>
      </EditionContext.Provider>
    </SheetCharacterContext.Provider>
  );
}

function ChangeWindow({ character, what, of, isGm, onClose, onApplied, campaignId, edition, optional, rules }: ChangeOriginWindowProps & { campaignId: string | null; edition?: string; optional: unknown; rules: unknown }) {
  /** What was sent and not answered: the server may have stored it. Settled before anything else happens, so there is never more than one; until then the page stands on the sheet from before it. */
  const [tried, setTried] = useState<{ before: Sheet; sent: Sheet; done: Omit<ChangeDone, 'before' | 'after'> } | null>(null);
  const sheet = tried?.before ?? (character.data as Sheet);
  const words = originWords(edition);
  const noun = { class: 'class', species: words.one, background: 'background' }[what];
  const [picks, setPicks] = useState<Partial<BuilderState>>({});
  const [keepGear, setKeepGear] = useState(false);
  /** The new class's hit dice, by class level; they are another class's once another is picked. */
  const [dice, setDice] = useState<{ of?: string; rolled: boolean; by: Record<number, number> }>({ rolled: false, by: {} });
  const [at, setAt] = useState('pick');
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const { library, held, loading, reading, failed, offered, details } = useChangeLibrary(sheet, campaignId, edition, picks.cls?.id);

  const stored = useMemo(() => (loading ? null : storedState(sheet, library, of)), [loading, sheet, library, of]);
  const change = useMemo<OriginChange>(() => ({ what, of, state: picks, keepGear }), [what, of, picks, keepGear]);
  const planned = useMemo(() => {
    if (loading || reading || !Object.keys(picks).length) return null;
    try { return { plan: planChange(sheet, change, library) }; } catch (err) {
      if (err instanceof OriginChangeError) return { refused: err.message };
      throw err;
    }
  }, [loading, reading, picks, sheet, change, library]);
  const plan = planned?.plan;
  const changed = !!plan && plan.preview !== sheet;

  // The steps know a row by its id, which neither the sheet nor the plan keeps.
  const shown = useMemo<BuilderState | null>(() => {
    if (!stored) return null;
    const state = { ...(plan?.state ?? { ...stored, ...picks }) };
    if (state.cls) { const row = pickedRow(library.classes as typeof offered.classes, picks.cls ?? state.cls); state.cls = { ...state.cls, id: row?.id, source: row?.source, ...(picks.cls?.subclassSource && { subclassSource: picks.cls.subclassSource }) }; }
    if (state.species) { const row = pickedRow(library.species, picks.species ?? state.species); state.species = { ...state.species, id: row?.id, source: row?.source }; }
    if (state.background) { const row = pickedRow(library.backgrounds, picks.background ?? state.background); state.background = { ...state.background, id: row?.id, source: row?.source }; }
    return state;
  }, [stored, plan, picks, library, offered]);
  const set = (patch: Partial<BuilderState>) => { if (stored) setPicks((p) => addedPick(what, stored, p, patch)); setProblem(null); };

  const nameOf = (state: Partial<BuilderState> | null | undefined, part = true): string => (what === 'class' ? state?.cls?.name : what === 'species' ? (part && state?.species?.subspecies) || state?.species?.name : state?.background?.name) ?? '';
  const same = !!stored && !!shown && sameName(nameOf(stored, false), nameOf(shown, false));
  // Only the subclass or subspecies is another one: that is what the button and the page name.
  const partly = (state: BuilderState | null) => (same && (what === 'class' ? state?.cls?.subclass : what === 'species' ? state?.species?.subspecies : undefined)) || nameOf(state) || `the old ${noun}`;
  const was = changed ? partly(stored) : nameOf(stored) || `the old ${noun}`, now = partly(shown);

  /** The new class's whole list, as the creator shows it; what is open in it takes the plan's place, which knows no number to prepare. */
  const spells = useMemo(() => {
    const cls = plan?.state.cls;
    if (!plan || what !== 'class' || !cls || !library.spells || (same && !plan.open.some((o) => o.kind === 'spells'))) return null;
    return builderSpells(plan.preview, cls.name, plan.state, plan.lessons, library.spells as readonly SpellSummary[], { classes: library.classes, subclasses: library.subclasses, mappings: library.mappings, edition });
  }, [plan, what, library, same, edition]);
  const open = useMemo<OpenChoice[]>(() => {
    if (!spells) return plan?.open ?? [];
    const { left } = spells.task, levelled = left.spells + left.prepare;
    return [...plan!.open.filter((o) => o.kind !== 'spells'), { kind: 'spells', field: 'spells', cantrips: { count: left.cantrips, chosen: 0 }, spells: { count: levelled, chosen: 0 }, left: left.cantrips + levelled }];
  }, [plan, spells]);
  const asked = (kinds: readonly Ask[]) => open.filter((o) => kinds.includes(o.kind) && !(o.kind === 'gear' && keepGear));
  const classRow = library.classes.find((c) => shown?.cls && sameName(c.name, shown.cls.name));
  const newClass = what === 'class' && changed && !same && !!shown?.cls;
  const levels = newClass && plan ? hitDieLevels(plan.preview, shown!.cls!.name) : [];
  const rule = isGm ? 'choose' as const : tableRulesOf(rules).levelUpHp;
  const ways = levelUpHpWays(rule);
  const rolledFor = dice.of === shown?.cls?.name ? dice : { rolled: !ways.average, by: {} };
  const rolls = rolledFor.rolled ? rolledFor.by : {};
  const rollsMissing = levels.length > 0 && !ways.average && levels.some((n) => rolls[n] === undefined);
  const maximum = plan && (levels.length ? withHitDieRolls(plan.preview, shown!.cls!.name, rolls) : plan.preview).hp?.maximum;

  const pickIcon = { class: <ClassSymbol className="size-[1.0625rem]" />, species: <SpeciesSymbol name={stored?.species?.name} />, background: <BackgroundSymbol /> }[what];
  const pickLabel = { class: 'Class', species: words.One, background: 'Background' }[what];
  const steps: FrameStep[] = [
    { id: 'pick', label: pickLabel, title: pickLabel, icon: pickIcon },
    // An average that no rule lets one leave is nothing to choose.
    ...(levels.length && ways.roll ? [{ id: 'hp', label: 'Hit points', title: 'Hit points of the new class', icon: <Heart aria-hidden="true" /> }] : []),
    ...ASKED.filter((s) => asked(s.asks).length > 0).map(({ id, label, title, icon }) => ({ id, label, title, icon })),
    { id: 'changes', label: 'What changes', title: 'What changes', icon: <UserPen aria-hidden="true" /> },
  ];
  const index = Math.max(0, steps.findIndex((s) => s.id === at));
  const step = steps[index].id;
  const last = index === steps.length - 1;
  const waiting = Object.fromEntries(steps.map((s, i) => [i, asked(s.id === 'pick' ? ['subclass'] : ASKED.find((a) => a.id === s.id)?.asks ?? []).reduce((sum, o) => sum + o.left, 0) + (s.id === 'hp' && rollsMissing ? levels.filter((n) => rolls[n] === undefined).length : 0)]));
  const scoresLeft = asked(SCORES).reduce((sum, o) => sum + o.left, 0);
  // A player in a campaign: the server keeps their scores and bonuses to what the rows they are sent give.
  const bound = !isGm && campaignId !== null;
  const first = [
    rollsMissing && 'First enter the Hit Dice under Hit points.',
    scoresLeft > 0 && `First make the ${scoresLeft === 1 ? 'choice' : `${scoresLeft} choices`} under Abilities.`,
  ].filter(Boolean).join(' ');
  const blocked = `${first}${scoresLeft > 0 && bound ? ' Only your DM can set ability scores later.' : ''}`;
  // Asked before anything is saved: what they are sent lacks what the DM keeps back, which the sheet itself is read with.
  const forGood = !!plan && changed && !isGm && last && (leavesForGood(plan.preview, sheet, library, held) || (bound && !bringsBack(plan.preview, sheet, { what, of, now: nameOf(shown, false) },
    { ...library, species: offered.species, classes: library.classes.filter((c) => offered.classes.some((o) => sameName(o.name, c.name))) })));
  const go = (to: number) => { setAt(steps[Math.max(0, Math.min(steps.length - 1, to))].id); setProblem(null); };

  /** One press that reads or saves; what goes wrong is told, and the window stays. */
  const guarded = async <T,>(work: () => Promise<T>): Promise<T | undefined> => {
    if (saving) return undefined;
    setSaving(true);
    setProblem(null);
    try { return await work(); } catch (err) {
      setProblem(err instanceof OriginChangeError ? err.message
        : apiErrorStatus(err) === 409 ? 'The character was changed while you saved. Your choices are kept: save again.'
          : apiErrorMessage(err) ?? `The new ${noun} could not be saved. Try again.`);
      return undefined;
    } finally {
      setSaving(false);
    }
  };

  /** The character as stored now, once a try without an answer is settled. Null where the server had stored it: the change is done, and the window closes. */
  const settled = async (): Promise<Character | null> => {
    const { character: fresh } = await api.getCharacter(character.id).catch((err: unknown) => {
      // Refused (deleted, no access any more): no later read would settle it. Too many requests is no such answer.
      const status = apiErrorStatus(err);
      if (tried && (!status || status >= 500 || status === 429)) throw new OriginChangeError(UNANSWERED);
      setTried(null);
      throw err;
    });
    if (!tried) return fresh;
    const { before, sent, done } = tried, is = fresh.data as Sheet;
    if (!wasStored(is, tried)) { setTried(null); return fresh; }
    const bonuses = (of: Sheet, a: Ability) => of.scoreParts?.[a]?.bonuses ?? [];
    onApplied(fresh, { ...done, before, after: sent }, ABILITIES.filter((a) => !sameValue(bonuses(sent, a), bonuses(before, a)) && sameValue(bonuses(is, a), bonuses(before, a))));
    return null;
  };

  const apply = () => guarded(async () => {
    if (!changed) return;
    // Worked out again on the character as stored now, and saved with the version it was read at.
    const fresh = await settled();
    if (!fresh) return;
    const before = fresh.data as Sheet;
    const { sheet: made } = planChange(before, change, library);
    const who = sheet.characterName || character.name;
    const told = (is: string) => (what === 'class' && same ? `${who}'s subclass is ${is} ${now}.` : `${who} is ${is} ${withArticle(now)}.`);
    // Somebody made the same change meanwhile: nothing to save, so nothing to undo. A subclass they chose and this person left open stays.
    const leftOpen = !same && !(what === 'class' ? shown!.cls?.subclass : what === 'species' && shown!.species?.subspecies);
    if (made === before || (leftOpen && sameName(nameOf(storedState(before, library, of), false), nameOf(shown, false)))) { onApplied(fresh, { was, forGood: true, told: told('already'), before, after: before }); return; }
    const sent = settleDerivedStats(levels.length ? withHitDieRolls(made, shown!.cls!.name, rolls) : made);
    const done = { was, forGood, told: told('now') };
    setTried({ before, sent, done });
    const { character: saved, scoreBonusesKept } = await api.updateCharacter(character.id, { data: sent, updatedAt: fresh.updatedAt }).catch((err: unknown) => {
      // Refused is not stored; without an answer, or from a server that broke, nobody knows. A 409 may be this very try, arrived late.
      const status = apiErrorStatus(err);
      if (!status || status >= 500) throw new OriginChangeError(UNANSWERED);
      if (status !== 409) setTried(null);
      throw err;
    });
    onApplied(saved, { ...done, before, after: saved.data as Sheet }, scoreBonusesKept);
  });

  const ring = () => (what === 'class' ? <ClassRing name={nameOf(shown, false)} plain /> : what === 'species' ? speciesDisc(pickedRow(library.species, shown?.species) ?? { name: nameOf(shown, false) }) : backgroundDisc());
  const body = () => {
    if (failed) return <p role="alert" className="pt-4 text-sm text-danger-ink">{apiErrorMessage(failed) ?? 'The library could not be loaded.'}</p>;
    if (!shown) return <p className={cn(PROSE, 'mt-4')}>Loading the library.</p>;
    const numbers = speciesNumbers(pickedRow(library.species, shown.species), shown.species?.subspecies);
    if (step === 'pick') {
      if (what === 'species') return <SpeciesStep state={shown} set={set} another species={offered.species} />;
      if (what === 'background') return <BackgroundStep state={shown} set={set} another backgrounds={offered.backgrounds} numbers={numbers} />;
      // A class the character has already is no other class: its levels are its own.
      const others = (sheet.classes ?? []).filter((c) => !sameName(c.name, stored?.cls?.name));
      return <ClassStep state={shown} set={set} another classes={offered.classes.filter((c) => !others.some((o) => sameName(o.name, c.name)))} subclasses={offered.subclasses} detail={details.find((d) => d?.id === shown.cls?.id)} />;
    }
    if (!plan) return <p className={cn(PROSE, 'mt-4')}>Loading the library.</p>;
    if (step === 'hp') {
      return <HitDice die={classRow?.progression.hitDie ?? 8} levels={levels} rule={rule} rolled={rolledFor.rolled} by={rolls} was={sheet.hp?.maximum} now={rollsMissing ? undefined : maximum}
        onChange={(rolled, by) => setDice({ of: shown.cls!.name, rolled, by })} />;
    }
    if (step === 'abilities') {
      const improvements = open.flatMap((o) => (o.kind === 'improvement' ? [o.level] : []));
      const feats = open.some((o) => o.kind === 'feats');
      const bonus = open.find((o) => o.kind === 'abilities');
      return (
        <StepColumns wide aside={bonus?.kind === 'abilities' && (
          <RowGroup title={`Bonuses of ${now}`} count={`${bonus.chosen.length} of ${bonus.values.length}`} icon={<AbilitiesSymbol />} as="div">
            {numbers.flexibleAbilities ? <FlexibleBonus state={shown} set={set} />
              : <div className="fields-mid field-row grid grid-cols-2 gap-2">{bonus.values.map((_, i) => <FreeBonus key={i} state={shown} set={set} numbers={numbers} at={i} />)}</div>}
          </RowGroup>
        )}>
          <RowGroup title="Ability scores" count={`As ${now}`} as="div"><ScoreTiles totals={Object.fromEntries(ABILITIES.map((a) => [a, plan.preview.stats?.[a]?.score ?? 10])) as Record<Ability, number>} /></RowGroup>
          {(improvements.length > 0 || feats) && (
            <ImprovementsCard state={shown} set={set} numbers={numbers} prog={classRow?.progression} feats={[...library.feats ?? []]} only={{ levels: improvements, speciesFeats: feats }}
              facts={{ sheet: plan.preview, species: speciesNamesOf([...library.species]), holdsChoice: true }} featsAllowed={optionalRulesOf(optional).feats} />
          )}
        </StepColumns>
      );
    }
    if (step === 'skills') {
      const mappings = library.mappings ?? [];
      const features = open.filter((o) => o.kind === 'grant' || o.kind === 'feature');
      return (
        <StepColumns>
          {open.map((o) => o.kind === 'skills' && (
            <GrantPicker key={o.field} title={`Skills of ${now}`} offer={{ id: o.field, feature: now, what: 'skill', expertise: false, count: o.count, from: o.from, chosen: o.chosen }} onPick={(names) => set({ [o.field]: names })} />
          ))}
          {open.map((o) => o.kind === 'languages' && (
            <GrantPicker key="languages" title={`Languages of ${now}`} offer={{ id: 'languages', feature: now, what: 'language', expertise: false, count: o.count, from: o.from, chosen: o.chosen }} onPick={(names) => {
              // The species' free languages stand first in the list, then the background's.
              const first = numbers.languageChoices ?? 0;
              const mine = Array.from({ length: o.count }, (_, i) => names[i] ?? '');
              set({ languages: what === 'species' ? [...mine, ...shown.languages.slice(o.count)] : [...Array.from({ length: first }, (_, i) => shown.languages[i] ?? ''), ...mine] });
            }} />
          ))}
          {features.length > 0 && (
            <RowGroup title="Features" icon={Star}>
              <BlockRows>
                {features.map((o) => (o.kind === 'grant'
                  ? <Entry key={o.offer.id} title={o.offer.feature} lead={ring()} below={<GrantPicker offer={o.offer} className={HEAD_UNDER_ROW} onPick={(names) => set({ grantPicks: { ...shown.grantPicks, [o.offer.id]: names } })} />} />
                  : o.kind === 'feature' && <ChoicePart key={o.choice.feature} choice={o.choice} sheet={plan.preview} rows={mappings} campaignId={campaignId}
                    onSteps={(feature, chosen) => set({ choicePicks: addPicks(shown.choicePicks ?? {}, feature, chosen) })}
                    frame={(line, control, below) => <Entry title={o.choice.name} lead={ring()} line={line} control={control} below={below} />} />))}
              </BlockRows>
            </RowGroup>
          )}
        </StepColumns>
      );
    }
    if (step === 'equipment') {
      const lines = classRow?.progression.startingEquipment ?? [];
      return <StepColumns>{open.filter((o) => o.kind === 'gear').map((o, i) => <StartingLine key={o.line} note={i === 0 ? 'A usual set is already chosen. Change what you like.' : undefined} state={shown} set={set} campaignId={campaignId} lines={lines} line={o.line} />)}</StepColumns>;
    }
    if (step === 'spells') {
      const lessons = open.flatMap((o) => (o.kind === 'lesson' ? [o.lesson] : []));
      if (!open.some((o) => o.kind === 'spells')) return <StepColumns>{lessons.map((l) => <LessonCard key={l.key} lesson={l} state={shown} set={set} campaignId={campaignId} />)}</StepColumns>;
      if (spells) return <ClassSpells state={shown} set={set} campaignId={campaignId} {...spells} lessons={lessons} />;
      const sub = classRow && pickedRow(library.subclasses?.filter((s) => sameName(s.className, classRow.name)) as typeof offered.subclasses, { name: shown.cls?.subclass, source: shown.cls?.subclassSource });
      return <SpellsStep state={shown} set={set} campaignId={campaignId} prog={classRow && withSubclassCasting(classRow, sub).progression} className={shown.cls?.name ?? ''} edition={edition} lessons={lessons} sheet={plan.preview} />;
    }
    const page = { rows: plan.rows, maximum, was, now, before: sheet, after: plan.preview };
    return (
      <StepColumns halves top={(
        <>
          <p className={PROSE}>Nothing is saved yet. {blocked || <>Press <b className="font-semibold text-ink">Change to {now}</b> to write this to the sheet.{!forGood && ` ${WHERE_UNDO_IS}`}</>}
            {forGood && <span className="mt-1.5 block text-ink">{campaignId === null ? `${was} cannot be brought back.` : `Only your DM can bring ${was} back.`} This change has no Undo.</span>}</p>
          {(keepGear || plan.rows.some((r) => r.what === 'item')) && <StartingGear was={was} now={now} keep={keepGear} onKeep={setKeepGear} />}
        </>
      )} aside={<><NewValues {...page} /><WhatStays {...page} /></>}>
        <GoesAndComes {...page} />
      </StepColumns>
    );
  };

  const none = !!stored && !reading && !changed && !planned?.refused && at === 'pick';
  return (
    <StepFrame title={`Change ${noun}`} icon={UserPen} steps={steps} index={index} marks={[]} open={waiting}
      facts={[sheet.characterName || character.name, changed ? `${was} to ${now}` : was].filter(Boolean)}
      onStep={go} backOnly={!changed} onNext={() => (last ? void apply() : go(index + 1))} nextDisabled={!changed || (last && !!blocked)}
      finish={`Change to ${now}`} finishing="Changing" busy={saving} cancel unsaved={Object.keys(picks).length > 0 && (!plan || changed) && (!nameOf(stored) || `${sheet.characterName || character.name} stays ${withArticle(nameOf(stored))}. Your choices here are lost.`)} onClose={onClose} beforeLeave={tried ? async () => !!(await guarded(settled)) : undefined}
      problem={problem ?? planned?.refused}
      note={[none && `${was} is what the sheet has. Choose ${what !== 'class' ? 'another one' : stored?.cls?.subclass ? 'another class or subclass' : (offered.classes.find((c) => sameName(c.name, was))?.progression?.subclassLevel ?? 21) <= (stored?.cls?.level ?? 0) ? 'a subclass or another class' : 'another class'} to go on.`, !last && 'Nothing is saved yet.', last && openWords(asked([...ASKED.slice(1).flatMap((a) => a.asks), 'subclass'])), leftOutNote(plan?.leftOut ?? [])].filter(Boolean).join(' ') || undefined}>
      <fieldset disabled={saving} className="contents">{body()}</fieldset>
    </StepFrame>
  );
}

/** The new class's hit dice: their average, rolled here, or as rolled at the table. */
function HitDice({ die, levels, rule, rolled, by, was, now, onChange }: {
  die: number; levels: readonly number[]; rule: Parameters<typeof levelUpHpWays>[0]; rolled: boolean; by: Readonly<Record<number, number>>; was?: number; now?: number;
  onChange: (rolled: boolean, by: Record<number, number>) => void;
}) {
  const ways = levelUpHpWays(rule);
  const done = rolled && levels.every((n) => by[n] !== undefined);
  const total = (of: (level: number) => number) => levels.reduce((sum, n) => sum + of(n), 0);
  const roll = () => onChange(true, Object.fromEntries(levels.map((n) => [n, levelUpHpDie(rule, die, (sides) => 1 + Math.floor(Math.random() * sides))])));
  return (
    <StepColumns halves aside={(
      <>
        <RowGroup title="Each level" icon={Dices} note={ways.average ? 'Rolled real dice? Enter them here. An empty level counts its average.' : 'Rolled real dice? Enter them here.'}>
          <BlockRows>
            {levels.map((n) => (
              <div key={n} data-row-item="">
                <Row title={`Level ${n}`} trailing={(
                  <Input aria-label={`d${die} rolled for level ${n}`} type="number" inputMode="numeric" min={1} max={die} className={cn(NUMBER_BOX, 'w-16!')} placeholder={ways.average ? String(averageHitDie(die)) : '–'} value={by[n] ?? ''}
                    onChange={(e) => {
                      const value = Number(e.target.value);
                      const { [n]: _old, ...rest } = by;
                      if (e.target.value && (!Number.isInteger(value) || value < 1 || value > die)) return;
                      onChange(true, e.target.value ? { ...rest, [n]: value } : rest);
                    }} />
                )} />
              </div>
            ))}
          </BlockRows>
        </RowGroup>
      </>
    )}>
      <RowGroup title="Hit Dice of the new class" icon={Heart} as="div" note="Your Constitution is added either way. The character's first level is always the whole die.">
        <HitDieTiles die={die} rule={rule} mode={rolled ? 'roll' : 'average'} title={`Roll ${levels.length}d${die}`} average={total(() => averageHitDie(die))}
          rolled={done ? <><DieIcon face={die as DieFace} size={30} />{total((n) => by[n])}</> : undefined} onRoll={roll} onAverage={() => onChange(false, {})} />
      </RowGroup>
      {now !== undefined && was !== undefined && <ListGroup name="What you get" rows={[{ id: 'max', symbol: <Heart aria-hidden="true" />, title: 'Hit point maximum', trailing: <Change words from={was} to={now} /> }]} />}
    </StepColumns>
  );
}
