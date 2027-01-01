// Added for Mistwarden on 2026-12-06.
/** The builder's ability scores and skills steps (sketch nacht/skizzen/bauen): tiles, ruled rows and group heads. */

import { useOriginWords } from '@/hooks/useOriginWords';
import { useState } from 'react';
import { Check, Dices, Languages, Lock, Minus, Plus, Star, X, type LucideIcon } from 'lucide-react';
import { Input, Select } from '@/components/ui/Input';
import NumberField from '@/components/ui/NumberField';
import Button from '@/components/ui/Button';
import IconButton from '@/components/ui/IconButton';
import AbilityWord from '@/components/ui/AbilityWord';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import { BlockRows } from '@/components/ui/Block';
import { Row, RowGroup } from '@/components/ui/Row';
import { OnOff, SettingsRow } from '@/components/ui/SettingsBlocks';
import { moveFocus } from '@/components/ui/menu';
import { EditorField } from '@/components/campaign/EditorWindow';
import { FIELD_BOX, NUMBER_BOX, SELECT_BOX } from '@/components/campaign/npcEditor/shared';
import { SymbolDisc } from '@/components/campaign/TokenSymbol';
import { SKILL_ICONS } from '@/components/character-sheets/fifth-edition/components/skillIcons';
import { ABILITY_ICONS, PREREQUISITES } from '@/components/character-sheets/fifth-edition/levelUp/LevelUpWizard';
import { StepColumns } from '@/components/character/StepFrame';
import { CHOICE_RING } from '@/utils/optionIcons';
import { cn } from '@/utils/cn';
import { FIFTH_EDITION_SKILLS, abilityModifier } from '@/utils/rules/fifthEdition';
import {
  ABILITIES, POINT_BUY_BUDGET, POINT_BUY_COST, STANDARD_ARRAY, finalScores, flexibleValues, pointBuySpent, scoreParts, skillOrigins,
  type AbilityMethod, type BuilderExtra, type BuilderState, type Origin,
} from '@/utils/characterBuilder';
import type { Ability, ClassProgression } from '@/utils/levelUp';
import { SRD_LANGUAGES, type GrantOffer } from '@/utils/profGrants';
import type { ChoiceView, MappingRow } from '@/utils/rules/effects';
import { addPicks, type FeaturePicks } from '@/utils/featureChoices';
import { ChoicePart, GrantPicker, HEAD_UNDER_ROW } from '@/components/character/FeatureChoice';
import { Entry } from './libraryEntries';
import type { BackgroundRow, FeatRow, SpeciesNumbers } from '@/types/characterOptions';
import ScoreParts, { partsSum, type ScorePart } from '@/components/character/ScoreParts';
import { ClassRing, SHORT } from './originSteps';
import { ImprovementsCard, type FeatFacts } from './improvements';
import { centreOnInk } from '@/components/sheet-head/bearing';
import { AddRow, BARE_ROW, bareSymbol, grantIcon, Marks, PROSE, BUTTON_ROW } from './lists';

const signed = (n: number) => (n >= 0 ? `+${n}` : `−${Math.abs(n)}`);
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const CAP = '[text-box:trim-both_cap_alphabetic]';
const SELECT = cn(SELECT_BOX, 'min-w-0');
const TWO_COLUMNS = 'lg:grid lg:grid-cols-2 lg:items-start lg:gap-x-6';

interface StepProps {
  state: BuilderState;
  set: (patch: Partial<BuilderState>) => void;
  numbers: SpeciesNumbers;
  speciesName: string;
}

const METHODS: Array<[AbilityMethod, string]> = [['standard', 'Standard'], ['pointBuy', 'Point Buy'], ['roll', 'Roll'], ['manual', 'Manual']];

/** The highest score there is (SRD 5.1, Using Ability Scores). */
const HIGHEST = 30;

const SPLITS: Array<[NonNullable<BuilderState['flexibleSplit']>, string]> = [['two', '+2 and +1'], ['three', '+1 to three']];

/** What choosing a method sets: Standard array and Point buy start the scores over. */
export const methodPatch = (m: AbilityMethod): Partial<BuilderState> =>
  m === 'standard' ? { method: m, base: { strength: 15, dexterity: 14, constitution: 13, intelligence: 12, wisdom: 10, charisma: 8 } }
    : m === 'pointBuy' ? { method: m, base: { strength: 8, dexterity: 8, constitution: 8, intelligence: 8, wisdom: 8, charisma: 8 } }
      : { method: m };

export function AbilitiesStep({ state, set, numbers, speciesName, speciesBase, subspecies, className: clsName, prog, feats, facts, rolls, onRoll, methods, featsAllowed = true, freeFeat = false, stored }: StepProps & {
  /** How many of the bonuses are the species' own; the rest are its subspecies'. */
  speciesBase: number; subspecies?: string; className?: string; prog: ClassProgression | undefined; feats: FeatRow[]; facts?: FeatFacts; rolls: number[]; onRoll: () => void;
  /** The ways the campaign allows (Campaign settings, Rules); all four without a campaign. */
  methods?: readonly AbilityMethod[];
  /** The campaign's Feats rule (Campaign.optionalRules); off, an improvement offers no feat and no extra feat is added. */
  featsAllowed?: boolean;
  /** The campaign's free feat at level 1 (Rules tab, tableRules.ts); only with Feats on. */
  freeFeat?: boolean;
  /** Editing a character: `state.base` and what the sheet has on top of it, per score; nothing is worked out (no method, no improvements). `standardBase`: what was set at creation. `onParts`: the DM, who corrects a bonus. */
  stored?: { standardBase?: Partial<Record<Ability, number>>; parts: Partial<Record<Ability, ScorePart[]>>; onParts?: (ability: Ability, parts: ScorePart[]) => void; onAdd?: (ability: Ability) => void };
}) {
  const words = useOriginWords();
  const totals = finalScores(state, numbers, prog, feats);
  const parts = scoreParts(state, numbers, prog, feats);
  const over = ABILITIES.find((a) => totals[a] > HIGHEST);
  const spent = pointBuySpent(state.base);
  const main = new Set<Ability>(clsName ? [...(PREREQUISITES[clsName.toLowerCase()]?.all ?? []), ...(PREREQUISITES[clsName.toLowerCase()]?.any ?? [])] : []);
  const [shown, setShown] = useState<Ability | null>(null);
  const [adding, setAdding] = useState<{ ability: Ability; value: number; source: string } | null>(null);

  const offered = methods?.length ? METHODS.filter(([m]) => methods.includes(m)) : METHODS;
  const method = (m: AbilityMethod) => {
    set(methodPatch(m));
    if (m === 'roll' && rolls.length === 0) onRoll();
  };
  // A value from a set (array or rolls) is swapped with the ability that held it.
  const assign = (a: Ability, value: number) => {
    const holder = ABILITIES.find((b) => b !== a && state.base[b] === value);
    set({ base: { ...state.base, [a]: value, ...(holder ? { [holder]: state.base[a] } : {}) } });
  };
  const step = (a: Ability, delta: number) => set({ base: { ...state.base, [a]: state.base[a] + delta } });
  const canStep = (a: Ability, delta: number) => {
    const next = state.base[a] + delta;
    if (state.method === 'pointBuy') return next >= 8 && next <= 15 && spent - POINT_BUY_COST[state.base[a]] + POINT_BUY_COST[next] <= POINT_BUY_BUDGET;
    return next >= 1 && (delta < 0 || totals[a] + delta <= HIGHEST);
  };
  const set6 = state.method === 'standard' ? [...STANDARD_ARRAY] : rolls;
  const flexible = !!numbers.flexibleAbilities && !state.customOrigin;
  const freeChoices = state.customOrigin || flexible ? 0 : numbers.abilityChoices ?? 0;
  const pick = (i: number, a: Ability | '') => { const next = [...state.speciesChoices]; next[i] = a as Ability; set({ speciesChoices: next }); };

  if (stored) return (
    <StepColumns aside={shown ? (
      <ScoreParts ability={shown} base={state.base[shown]} standardBase={stored.standardBase?.[shown]} parts={stored.parts[shown] ?? []}
        note={stored.onParts ? 'As the DM you can correct the bonuses too.' : 'You can change Base. Only your DM corrects a bonus.'}
        onBase={(n) => set({ base: { ...state.base, [shown]: n } })}
        onParts={stored.onParts && ((parts) => stored.onParts!(shown, parts))} onAdd={stored.onAdd && (() => stored.onAdd!(shown))} />
    ) : undefined}>
      <p className={PROSE}>Press a score to see what it is made of.</p>
      <div className="mt-6 grid grid-cols-3 gap-2 lg:grid-cols-6">
        {ABILITIES.map((a) => {
          const total = partsSum(state.base[a], stored.parts[a] ?? []);
          return (
            // As on the sheet: the modifier large, the score under it; 20 px of ink between all.
            <button key={a} type="button" aria-pressed={shown === a} aria-label={`${capital(a)} ${total}, modifier ${signed(abilityModifier(total))}`} onClick={() => setShown(shown === a ? null : a)}
              className={cn('flex min-w-0 flex-col items-center gap-5 rounded-xl py-5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand short:gap-4 short:py-4',
                shown === a ? 'bg-fill-on shadow-[inset_0_0_0_1px_var(--color-brand-ink)]' : 'bg-fill hover:bg-fill-on')}>
              <AbilityWord ability={a} size={16} className={cn(CAP, 'text-ink!')} />
              <span key={total} ref={centreOnInk} className={cn(CAP, 'text-[2rem] leading-8 font-bold short:text-2xl')}>{signed(abilityModifier(total))}</span>
              <span className={cn(CAP, 'font-bold text-ink-secondary')}>{total}</span>
            </button>
          );
        })}
      </div>
    </StepColumns>
  );

  const top = (
    <>
      <ChoiceSegments label="Method" hideLabel options={offered} value={state.method} onChange={method} />
      {state.method === 'standard' && <p className={cn(PROSE, 'mt-3')}>Give each score one of 15, 14, 13, 12, 10 and 8.</p>}
      {state.method === 'pointBuy' && <p className={cn(PROSE, 'mt-3')}>Points left: {POINT_BUY_BUDGET - spent} of {POINT_BUY_BUDGET}.</p>}
      {state.method === 'manual' && <p className={cn(PROSE, 'mt-3')}>Enter each score without its {words.one} bonus{speciesName ? ` (${speciesName})` : ''} and level improvements. Both are added on top.</p>}
      {over && <p role="alert" className="mt-3 text-sm leading-5 text-danger-ink">{capital(over)} comes to {totals[over]} with what is added on top. A score is {HIGHEST} at most.</p>}
      {state.method === 'roll' && (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <p className={cn(PROSE, 'min-w-0 flex-1')}>Rolled: {rolls.join(', ')}. Give each score one of them.</p>
          <Button type="button" variant="soft" icon={Dices} onClick={onRoll} className="whitespace-nowrap">Roll again</Button>
        </div>
      )}
      {/* A typed score needs room for its box between the two buttons. */}
      <div className={cn('mt-4 grid gap-2', state.method === 'manual' ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-6' : 'grid-cols-3 sm:grid-cols-6')}>
        {ABILITIES.map((a) => {
          return (
            <div key={a} title={main.has(a) ? `${capital(a)}, a main ability of your class.` : capital(a)}
              className={cn('flex min-w-0 flex-col items-center gap-3 rounded-xl bg-fill px-2 pt-4 pb-3 short:pt-3', main.has(a) && 'shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--color-brand-ink)_50%,transparent)]')}>
              <AbilityWord ability={a} size={16} className={cn(CAP, 'text-ink!')} />
              {main.has(a) && <span className="sr-only">Class</span>}
              {/* Beside each other on a low window, so the six tiles stand whole with their selects. */}
              <span className="contents short:flex short:items-center short:gap-2">
                <span key={totals[a]} ref={centreOnInk} className={cn(CAP, 'text-[2rem] leading-8 font-bold short:text-2xl')}>{signed(abilityModifier(totals[a]))}</span>
                <span className={cn(CAP, 'font-bold text-ink-secondary')}>{totals[a]}</span>
              </span>
              {state.method === 'standard' || state.method === 'roll' ? (
                <Select aria-label={`${capital(a)} score`} value={state.base[a]} onChange={(e) => assign(a, Number(e.target.value))} className={cn(SELECT, 'pr-2! font-bold')}>
                  {[...new Set([...set6, state.base[a]])].sort((x, y) => y - x).map((v) => <option key={v} value={v}>{v}</option>)}
                </Select>
              ) : (
                <div className="flex h-11 w-full items-center justify-between">
                  <IconButton ghost size="hit" icon={Minus} label={`${capital(a)} lower`} disabled={!canStep(a, -1)} onClick={() => step(a, -1)} />
                  {state.method === 'manual'
                    ? <NumberField aria-label={`${capital(a)} score`} min={1} max={HIGHEST - (totals[a] - state.base[a])} aria-invalid={totals[a] > HIGHEST} value={state.base[a]} fallback="before" onChange={(score) => set({ base: { ...state.base, [a]: score } })} className={cn(NUMBER_BOX, 'w-12 flex-1 px-1! max-w-16')} />
                    : <span className={cn(CAP, 'font-bold tabular-nums')}>{state.base[a]}</span>}
                  <IconButton ghost size="hit" icon={Plus} label={`${capital(a)} raise`} disabled={!canStep(a, 1)} onClick={() => step(a, 1)} />
                </div>
              )}
              <span className={cn(CAP, 'text-sm whitespace-nowrap text-ink-muted')}>Base {state.base[a]}</span>
              {parts[a].map((p) => <span key={p.from} className={cn(CAP, 'text-sm whitespace-nowrap text-ink-muted')}>{p.value > 0 ? '+' : '−'} {Math.abs(p.value)} {p.from === 'species' ? words.one : p.from}</span>)}
            </div>
          );
        })}
      </div>
    </>
  );

  const fixed = state.customOrigin ? [] : numbers.abilityBonuses;
  const aside = (
    <>
      <RowGroup title={`${words.One} bonus`} count={speciesName || undefined}>
        {flexible && (
          <div className="flex flex-col gap-6">
            <ChoiceSegments label={`${words.One} bonus split`} hideLabel options={SPLITS} value={state.flexibleSplit ?? 'two'} onChange={(flexibleSplit) => set({ flexibleSplit, speciesChoices: [] })} />
            {/* One column per pick, so three fit one line at 360 px; a score already picked is not offered again. */}
            <div className="fields-mid field-row grid gap-2" style={{ gridTemplateColumns: `repeat(${flexibleValues(state).length}, minmax(0, 1fr))` }}>
              {flexibleValues(state).map((v, i) => (
                <EditorField key={i} label={`+${v} to`}>
                  <Select aria-label={`${words.One} +${v}, pick ${i + 1}`} value={state.speciesChoices[i] ?? ''} className={SELECT} onChange={(e) => pick(i, e.target.value as Ability | '')}
                    display={state.speciesChoices[i] ? SHORT[state.speciesChoices[i]] : undefined}>
                    <option value="">Choose</option>
                    {ABILITIES.filter((a) => a === state.speciesChoices[i] || !state.speciesChoices.slice(0, flexibleValues(state).length).includes(a))
                      .map((a) => <option key={a} value={a}>+{v} {SHORT[a]}</option>)}
                  </Select>
                </EditorField>
              ))}
            </div>
          </div>
        )}
        {fixed.length > 0 && (
          <Marks>
            {fixed.map((b, i) => (
              <span key={i} title={subspecies && i >= speciesBase ? subspecies : undefined}><AbilityWord ability={b.ability} inherit /> {signed(b.value)}</span>
            ))}
          </Marks>
        )}
        {(freeChoices > 0 || state.customOrigin) && (
          <div className="fields-mid field-row mt-6 grid grid-cols-2 gap-2">
            {Array.from({ length: freeChoices }, (_, i) => (
              <EditorField key={i} label="+1 to">
                <Select aria-label={`Free +1, number ${i + 1}`} value={state.speciesChoices[i] ?? ''} className={SELECT} onChange={(e) => pick(i, e.target.value as Ability)}
                  display={state.speciesChoices[i] ? SHORT[state.speciesChoices[i]] : undefined}>
                  <option value="">Choose</option>
                  {ABILITIES.map((a) => <option key={a} value={a}>+1 {SHORT[a]}</option>)}
                </Select>
              </EditorField>
            ))}
            {state.customOrigin && (['+2', '+1'] as const).map((v) => {
              const value = v === '+2' ? 2 : 1;
              const current = (Object.entries(state.customOrigin!) as Array<[Ability, number]>).find(([, n]) => n === value)?.[0] ?? '';
              return (
                <EditorField key={v} label={`${v} to`}>
                  <Select aria-label={`Custom origin ${v}`} value={current} className={SELECT} display={current ? SHORT[current] : undefined}
                    onChange={(e) => {
                      const rest = Object.fromEntries(Object.entries(state.customOrigin!).filter(([, n]) => n !== value));
                      set({ customOrigin: e.target.value ? { ...rest, [e.target.value]: value } : rest });
                    }}>
                    <option value="">Choose</option>
                    {ABILITIES.map((a) => <option key={a} value={a}>{v} {SHORT[a]}</option>)}
                  </Select>
                </EditorField>
              );
            })}
          </div>
        )}
        {numbers.flexibleAbilities && <p className={cn(PROSE, 'mt-4')}>Your {words.one} places its bonuses freely: +2 and +1 to two scores, or +1 to three.</p>}
        {/* Kept while on, so a custom origin set before a flexible subspecies was chosen can still be turned off. */}
        {(!numbers.flexibleAbilities || state.customOrigin) && (
          <SettingsRow label="Custom origin" hint="Place +2 and +1 where you like." className="mt-2">
            <OnOff label="Custom origin" checked={!!state.customOrigin} onChange={(on) => set({ customOrigin: on ? {} : null })} />
          </SettingsRow>
        )}
      </RowGroup>
      <RowGroup title="Extras">
        <BlockRows>
          {state.abilityExtras.map((e, i) => (
            <div key={i} data-row-item="">
              <Row lead={<SymbolDisc icon={ABILITY_ICONS[e.ability]} ring={CHOICE_RING} className="size-10" />} title={`${signed(e.value)} ${SHORT[e.ability]}`} line={e.source || 'No source'}
                trailing={<IconButton ghost size="hit" icon={X} label="Remove extra" onClick={() => set({ abilityExtras: state.abilityExtras.filter((_, j) => j !== i) })} />} />
            </div>
          ))}
          <div data-row-item="">
            <AddRow label="Bonus with a custom source" expanded={!!adding} onClick={() => setAdding(adding ? null : { ability: 'constitution', value: 1, source: '' })} />
            {adding && (
              <form className="flex flex-wrap items-center gap-2 pt-2" onSubmit={(e) => { e.preventDefault(); set({ abilityExtras: [...state.abilityExtras, adding] }); setAdding(null); }}>
                <Select aria-label="Bonus" value={adding.value} onChange={(e) => setAdding({ ...adding, value: Number(e.target.value) })} className={cn(SELECT, 'w-20!')}>
                  {[1, 2, -1, -2].map((v) => <option key={v} value={v}>{signed(v)}</option>)}
                </Select>
                <Select aria-label="Ability" value={adding.ability} onChange={(e) => setAdding({ ...adding, ability: e.target.value as Ability })} className={cn(SELECT, 'w-24!')}>
                  {ABILITIES.map((a) => <option key={a} value={a}>{SHORT[a]}</option>)}
                </Select>
                <Input aria-label="Source" placeholder="Source" maxLength={80} value={adding.source} onChange={(e) => setAdding({ ...adding, source: e.target.value })} className={cn(FIELD_BOX, 'flex-1')} />
                <Button type="submit" variant="soft">Add</Button>
              </form>
            )}
          </div>
        </BlockRows>
      </RowGroup>
    </>
  );

  return (
    <StepColumns top={top} aside={aside}>
      <ImprovementsCard state={state} set={set} numbers={numbers} prog={prog} feats={feats} facts={facts} featsAllowed={featsAllowed} freeFeat={freeFeat} />
    </StepColumns>
  );
}

const ORIGIN_WORD: Record<Exclude<Origin, 'species'>, string> = { background: 'Background', class: 'Class', extra: 'Extra' };
const SKILL_GROUPS = ABILITIES.map((a) => [a, FIFTH_EDITION_SKILLS.filter((d) => d.ability === SHORT[a].toLowerCase())] as const).filter(([, defs]) => defs.length);

export function SkillsStep({ state, set, numbers, speciesName, background, prog, offers, choices, picks, sheet, rows, campaignId }: StepProps & {
  background: BackgroundRow | undefined; prog: ClassProgression | undefined; offers: GrantOffer[];
  /** The sheet's choices the features bring (a Fighting Style), on `sheet`: the builder's sheet with the picks so far. */
  choices: ChoiceView[]; picks: FeaturePicks; sheet: unknown; rows: readonly MappingRow[]; campaignId: string | null;
}) {
  const words = useOriginWords();
  const origins = skillOrigins(state, numbers, background);
  const choice = prog?.skillChoices;
  const pickable = (label: string) => !!choice && (choice.from.length === 0 || choice.from.includes(label));
  const classLeft = (choice?.count ?? 0) - state.classSkills.length;
  const speciesLeft = (numbers.skillChoices ?? 0) - state.speciesSkills.length;
  const fromSpecies = (label: string) => speciesLeft > 0 && (!numbers.skillsFrom || numbers.skillsFrom.includes(label));
  const [adding, setAdding] = useState<BuilderExtra | null>(null);
  const isExtra = (label: string) => state.extras.some((e) => e.kind === 'skill' && e.name === label);

  const toggle = (label: string) => {
    if (state.classSkills.includes(label)) return set({ classSkills: state.classSkills.filter((s) => s !== label) });
    if (state.speciesSkills.includes(label)) return set({ speciesSkills: state.speciesSkills.filter((s) => s !== label) });
    if (isExtra(label)) return set({ extras: state.extras.filter((e) => !(e.kind === 'skill' && e.name === label)) });
    if (origins.has(label)) return;
    if (pickable(label) && classLeft > 0) return set({ classSkills: [...state.classSkills, label] });
    if (fromSpecies(label)) return set({ speciesSkills: [...state.speciesSkills, label] });
    set({ extras: [...state.extras, { name: label, kind: 'skill', source: '' }] });
  };

  // Free language picks: the background's and the species', each a select; `i` is its place in the saved list.
  const free = [
    ...Array.from({ length: background?.data.languageChoices ?? 0 }, () => state.background?.name || 'your background'),
    ...Array.from({ length: numbers.languageChoices ?? 0 }, () => speciesName || `your ${words.one}`),
  ].map((from, i) => ({ from, i }));
  const backgroundFree = background?.data.languageChoices ?? 0;
  const shownFree = [...free.slice(backgroundFree), ...free.slice(0, backgroundFree)];
  const fixedLanguages = [...new Set([...numbers.languages, ...(background?.data.languages ?? [])])];
  const tools = ([
    ['armor', prog?.proficiencies?.armor], ['weapon', prog?.proficiencies?.weapons], ['tool', prog?.proficiencies?.tools],
    ...numbers.proficiencies.map((name) => ['weapon', name] as const), ...(background?.data.tools ?? []).map((name) => ['tool', name] as const),
  ] as const).filter((t): t is readonly ['armor' | 'weapon' | 'tool', string] => !!t[1])
    // Class and background may give the same one ("Thieves' tools"): listed once.
    .filter((t, i, all) => all.findIndex((o) => o[1] === t[1]) === i);
  // A fixed proficiency, not a choice: a row like a skill's, with nothing to press.
  const given = (names: ReadonlyArray<readonly [LucideIcon, string]>) => (
    <BlockRows>
      {names.map(([Icon, name]) => <div key={name} data-row-item=""><Row lead={bareSymbol(Icon)} title={name} className={BARE_ROW} /></div>)}
    </BlockRows>
  );
  const picked = state.classSkills.length + state.speciesSkills.length;
  const classCount = choice?.count ?? 0;
  const speciesCount = numbers.skillChoices ?? 0;
  const toPick = classCount + speciesCount;
  const list = classCount && speciesCount ? `the class and ${words.one} lists` : classCount ? 'the class list' : `the ${words.one}`;

  const skillRow = (def: (typeof FIFTH_EDITION_SKILLS)[number]) => {
    const origin = origins.get(def.label);
    const own = state.classSkills.includes(def.label) || state.speciesSkills.includes(def.label) || isExtra(def.label);
    const offeredBy = !origin && (pickable(def.label) ? 'Class list' : numbers.skillsFrom?.includes(def.label) && speciesCount ? `${words.One} list` : '');
    const Icon = SKILL_ICONS[def.key];
    return (
      <div key={def.key} data-row-item="">
        <Row {...BUTTON_ROW} aria-pressed={!!origin} onClick={() => toggle(def.label)}
          lead={Icon ? bareSymbol(Icon) : null} title={def.label}
          className={cn('w-full text-left focus-visible:rounded-lg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand', BARE_ROW)}
          trailing={(
            <>
              <span className={cn(CAP, 'w-23 text-center text-base', offeredBy ? 'text-ink-secondary' : 'text-ink-muted')}>{origin ? (origin === 'species' ? words.One : ORIGIN_WORD[origin]) : offeredBy}</span>
              <span className="grid w-5 place-items-center">
                {origin && (own ? <Check className="size-5 text-brand-ink" aria-hidden="true" />
                  : <span title="Given, not a choice." className="text-ink-muted"><Lock className="size-4.5" aria-hidden="true" /><span className="sr-only">Given, not a choice.</span></span>)}
              </span>
            </>
          )} />
      </div>
    );
  };

  const aside = (
    <>
      <RowGroup title="Languages" icon={Languages}>
        {fixedLanguages.length > 0 ? given(fixedLanguages.map((l) => [Languages, l] as const)) : free.length === 0 && given([[Languages, 'None yet.']])}
        {shownFree.map(({ from, i }) => (
          <div key={i} className="mt-6 [.row-list+&]:mt-5">
            <EditorField label={`Free choice from ${from}`} htmlFor={`builder-language-${i}`}>
              <Select id={`builder-language-${i}`} aria-label={`Free choice from ${from}`} value={state.languages[i] ?? ''} className={SELECT}
                onChange={(e) => { const next = [...state.languages]; next[i] = e.target.value; set({ languages: next }); }}>
                <option value="">Choose a language</option>
                {SRD_LANGUAGES.filter((l) => !fixedLanguages.includes(l)).map((l) => <option key={l} value={l}>{l}</option>)}
              </Select>
            </EditorField>
          </div>
        ))}
      </RowGroup>
      <RowGroup title="Tools and weapons" icon={grantIcon('tool', '')}>
        {given(tools.length ? tools.map(([kind, name]) => [grantIcon(kind, name), name] as const) : [[grantIcon('tool', ''), 'None yet.']])}
      </RowGroup>
      {(offers.length > 0 || choices.length > 0) && (
        <RowGroup title="Features" icon={Star}>
          <BlockRows>
            {offers.map((o) => <Entry key={o.id} title={o.feature} lead={<ClassRing name={state.cls?.name ?? ''} plain />}
              below={<GrantPicker offer={o} className={HEAD_UNDER_ROW} onPick={(names) => set({ grantPicks: { ...state.grantPicks, [o.id]: names } })} />} />)}
            {choices.map((v) => <ChoicePart key={v.feature} choice={v} sheet={sheet} rows={rows} campaignId={campaignId}
              onSteps={(feature, steps) => set({ choicePicks: addPicks(picks, feature, steps) })}
              frame={(line, control, below) => <Entry title={v.name} lead={<ClassRing name={state.cls?.name ?? ''} plain />} line={line} control={control} below={below} />} />)}
          </BlockRows>
        </RowGroup>
      )}
      <RowGroup title="Extras">
        <BlockRows>
          {state.extras.map((e, i) => (
            <div key={`${e.kind}-${e.name}-${i}`} data-row-item="">
              <Row title={e.name} line={capital(e.kind)}
                trailing={<IconButton ghost size="hit" icon={X} label={`Remove ${e.name}`} onClick={() => set({ extras: state.extras.filter((_, j) => j !== i) })} />} />
              <Input aria-label={`Source of ${e.name}`} placeholder="Source" value={e.source} maxLength={80}
                onChange={(ev) => set({ extras: state.extras.map((x, j) => (j === i ? { ...x, source: ev.target.value } : x)) })}
                className={cn(FIELD_BOX, 'mb-3 w-full')} />
            </div>
          ))}
          <div data-row-item="">
            <AddRow label="Skill, tool or language" expanded={!!adding} onClick={() => setAdding(adding ? null : { kind: 'tool', name: '', source: '' })} />
            {adding && (
              <form className="flex flex-wrap items-center gap-2 pt-2" onSubmit={(e) => { e.preventDefault(); if (adding.name.trim()) { set({ extras: [...state.extras, { ...adding, name: adding.name.trim() }] }); setAdding(null); } }}>
                <Select aria-label="Kind" value={adding.kind} onChange={(e) => setAdding({ ...adding, kind: e.target.value as BuilderExtra['kind'] })} className={cn(SELECT, 'w-32!')}>
                  <option value="skill">Skill</option><option value="tool">Tool</option><option value="language">Language</option>
                </Select>
                <Input aria-label="Name" placeholder="Name" maxLength={60} value={adding.name} onChange={(e) => setAdding({ ...adding, name: e.target.value })} className={cn(FIELD_BOX, 'flex-1')} />
                <Input aria-label="Source" placeholder="Source" maxLength={80} value={adding.source} onChange={(e) => setAdding({ ...adding, source: e.target.value })} className={cn(FIELD_BOX, 'w-full')} />
                <Button type="submit" variant="soft" disabled={!adding.name.trim()} className="w-full justify-center">Add</Button>
              </form>
            )}
          </div>
        </BlockRows>
      </RowGroup>
    </>
  );

  return (
    <StepColumns aside={aside}>
      <p className={PROSE}>
        {toPick ? `Pick ${toPick} from ${list}, ${picked} of ${toPick} picked. Any other skill can be added as an extra.` : 'Any skill can be added as an extra.'}
      </p>
      {/* 24 px of ink from the note to the first head (the group head's 28 less its note's trim). */}
      <div role="group" aria-label="Skills" onKeyDown={moveFocus} className={cn(TWO_COLUMNS, '[&>div>:first-child>.group-head]:[--sub-above:0.25rem]')}>
        {[SKILL_GROUPS.slice(0, 3), SKILL_GROUPS.slice(3)].map((column, i) => (
          <div key={i}>
            {column.map(([ability, defs]) => (
              <RowGroup key={ability} title={SHORT[ability]} icon={ABILITY_ICONS[ability] as LucideIcon}>
                <BlockRows>{defs.map(skillRow)}</BlockRows>
              </RowGroup>
            ))}
          </div>
        ))}
      </div>
    </StepColumns>
  );
}
