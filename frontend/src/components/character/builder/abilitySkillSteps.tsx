// Added for Mistwarden on 2026-12-06.
/** The builder's ability scores and skills steps (sketch nacht/skizzen/bauen): tiles, ruled rows and group heads. */

import { useOriginWords } from '@/hooks/useOriginWords';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Check, ChevronDown, Dices, Languages, Lock, Minus, PencilLine, Plus, Sigma, Star, X, type LucideIcon } from 'lucide-react';
import { Input, Select } from '@/components/ui/Input';
import NumberField from '@/components/ui/NumberField';
import Button from '@/components/ui/Button';
import IconButton from '@/components/ui/IconButton';
import AbilityWord from '@/components/ui/AbilityWord';
import Tooltip from '@/components/ui/Tooltip';
import { nameOption, nameSymbol } from '@/components/ui/nameSymbol';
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
import { HowItWorks, SuggestButton, Task, TaskCount, Warnings, type Term } from '@/components/character/StepTask';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { abilityUses, mainAbility, pointBuyStop, suggestScores } from '@/utils/abilitySuggestions';
import { aClass, takeBack } from '@/utils/spellTask';
import { CHOICE_RING } from '@/utils/optionIcons';
import { cn } from '@/utils/cn';
import { FIFTH_EDITION_SKILLS, abilityModifier } from '@/utils/rules/fifthEdition';
import {
  ABILITIES, POINT_BUY_BUDGET, POINT_BUY_COST, STANDARD_ARRAY, customPlaces, finalScores, flexibleValues, originValues, pointBuySpent, scoreParts, skillOrigins,
  type AbilityMethod, type BuilderExtra, type BuilderState, type Origin,
} from '@/utils/characterBuilder';
import type { Ability, ClassProgression } from '@/utils/levelUp';
import { SRD_LANGUAGES, type GrantOffer } from '@/utils/profGrants';
import type { ChoiceView, MappingRow } from '@/utils/rules/effects';
import { addPicks, type FeaturePicks } from '@/utils/featureChoices';
import { ChoicePart, GrantPicker, HEAD_UNDER_ROW } from '@/components/character/FeatureChoice';
import { Entry } from './libraryEntries';
import type { BackgroundRow, FeatRow, SpeciesNumbers } from '@/types/characterOptions';
import { ClassRing, SHORT } from './originSteps';
import { ImprovementsCard, type FeatFacts } from './improvements';
import { centreOnInk } from '@/components/sheet-head/bearing';
import { AddRow, BARE_ROW, bareSymbol, grantIcon, PROSE, BUTTON_ROW, Ruled } from './lists';

const signed = (n: number) => (n >= 0 ? `+${n}` : `−${Math.abs(n)}`);
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const CAP = '[text-box:trim-both_cap_alphabetic]';
const SELECT = cn(SELECT_BOX, 'min-w-0');
const ABILITY_OPTION = nameOption('ability');
const TWO_COLUMNS = 'lg:grid lg:grid-cols-2 lg:items-start lg:gap-x-6';

interface StepProps {
  state: BuilderState;
  set: (patch: Partial<BuilderState>) => void;
  numbers: SpeciesNumbers;
  speciesName: string;
}

const METHODS: Array<[AbilityMethod, string]> = [['pointBuy', 'Point Buy'], ['standard', 'Standard'], ['roll', 'Roll'], ['manual', 'Manual']];

/** The highest score there is (SRD 5.1, Using Ability Scores). */
const HIGHEST = 30;

const SPLITS: Array<[NonNullable<BuilderState['flexibleSplit']>, string]> = [['two', '+2 and +1'], ['three', '+1 to three']];

/** What choosing a method sets: Standard array and Point buy start the scores over, Roll places its results in order. */
export const methodPatch = (m: AbilityMethod, rolls: readonly number[] = []): Partial<BuilderState> =>
  m === 'standard' ? { method: m, base: { strength: 15, dexterity: 14, constitution: 13, intelligence: 12, wisdom: 10, charisma: 8 } }
    : m === 'pointBuy' ? { method: m, base: { strength: 8, dexterity: 8, constitution: 8, intelligence: 8, wisdom: 8, charisma: 8 } }
      : m === 'roll' && rolls.length === 6 ? { method: m, base: { strength: rolls[0], dexterity: rolls[1], constitution: rolls[2], intelligence: rolls[3], wisdom: rolls[4], charisma: rolls[5] } }
        : { method: m };

/** Six scores as on the sheet: the modifier large, the score under it. With `onPress` each is a button. */
export function ScoreTiles({ totals, pressed, onPress }: { totals: Record<Ability, number>; pressed?: Ability | null; onPress?: (ability: Ability) => void }) {
  return (
    <div className="grid grid-cols-3 gap-2 lg:grid-cols-6">
      {ABILITIES.map((a) => {
        const Tile = onPress ? 'button' : 'div';
        return (
          // 20 px of ink between all.
          <Tile key={a} {...(onPress ? { type: 'button' as const, 'aria-pressed': pressed === a, onClick: () => onPress(a) } : { role: 'img' })} aria-label={`${capital(a)} ${totals[a]}, modifier ${signed(abilityModifier(totals[a]))}`}
            className={cn('flex min-w-0 flex-col items-center gap-5 rounded-xl py-5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand short:gap-4 short:py-4',
              pressed === a ? 'bg-fill-on shadow-[inset_0_0_0_1px_var(--color-brand-ink)]' : cn('bg-fill', onPress && 'hover:bg-fill-on'))}>
            <AbilityWord ability={a} size={16} className={cn(CAP, 'text-ink!')} />
            <span key={totals[a]} ref={centreOnInk} className={cn(CAP, 'text-[2rem] leading-8 font-bold short:text-2xl')}>{signed(abilityModifier(totals[a]))}</span>
            <span className={cn(CAP, 'font-bold text-ink-secondary')}>{totals[a]}</span>
          </Tile>
        );
      })}
    </div>
  );
}

/** The scores of a character that is edited, as they stand: each opens what it is made of (`details`) beside them. Nothing is worked out here. */
export function StoredAbilities({ totals, details }: { totals: Record<Ability, number>; details: (ability: Ability) => ReactNode }) {
  const [shown, setShown] = useState<Ability | null>(null);
  return (
    <StepColumns wide aside={shown ? details(shown) : undefined}>
      <p className={PROSE}>Press a score to see what it is made of.</p>
      <div className="mt-6"><ScoreTiles totals={totals} pressed={shown} onPress={(a) => setShown(shown === a ? null : a)} /></div>
    </StepColumns>
  );
}

const withPick = (state: BuilderState, at: number, ability: Ability | '') => { const next = [...state.speciesChoices]; next[at] = ability as Ability; return { speciesChoices: next }; };

/** One choice of where a bonus goes: one that stands already is not offered again. */
const BonusSelect = ({ label, value, name, taken, onChange }: { label: string; value: Ability | '' | undefined; name: string; taken: readonly (Ability | '')[]; onChange: (a: Ability | '') => void }) => (
  <EditorField label={label}>
    <Select aria-label={name} optionIcon={ABILITY_OPTION} value={value ?? ''} className={SELECT} display={value ? SHORT[value] : undefined} onChange={(e) => onChange(e.target.value as Ability | '')}>
      <option value="">Choose</option>
      {ABILITIES.filter((a) => a === value || !taken.includes(a)).map((a) => <option key={a} value={a}>{capital(a)}</option>)}
    </Select>
  </EditorField>
);

/** The species' bonuses placed freely: +2 and +1, or +1 to three, a pick each. */
export function FlexibleBonus({ state, set }: Pick<StepProps, 'state' | 'set'>) {
  const words = useOriginWords();
  const split = flexibleValues(state);
  return (
    <div className="flex flex-col gap-6">
      <ChoiceSegments label={`${words.One} bonus split`} hideLabel options={SPLITS} value={state.flexibleSplit ?? 'two'} onChange={(flexibleSplit) => set({ flexibleSplit, speciesChoices: [] })} />
      {/* One column per pick, so three fit one line at 360 px. */}
      <div className="fields-mid field-row grid gap-2" style={{ gridTemplateColumns: `repeat(${split.length}, minmax(0, 1fr))` }}>
        {split.map((v, i) => (
          <BonusSelect key={i} label={`+${v} to`} value={state.speciesChoices[i]} name={`${words.One} +${v}, pick ${i + 1}`} taken={state.speciesChoices.slice(0, split.length)} onChange={(a) => set(withPick(state, i, a))} />
        ))}
      </div>
    </div>
  );
}

/** A free +1 of the species, to an ability it does not raise already; to any, where it raises all of them. */
export function FreeBonus({ state, set, numbers, at }: Pick<StepProps, 'state' | 'set' | 'numbers'> & { at: number }) {
  const others = state.speciesChoices.filter((a, i) => a && i !== at);
  const taken = [...others, ...numbers.abilityBonuses.map((b) => b.ability)];
  return <BonusSelect label="+1 to" value={state.speciesChoices[at]} name={`Free +1, number ${at + 1}`} taken={ABILITIES.every((a) => taken.includes(a)) ? others : taken} onChange={(a) => set(withPick(state, at, a))} />;
}

const listed = (all: readonly string[]) => (all.length > 1 ? `${all.slice(0, -1).join(', ')} and ${all[all.length - 1]}` : all[0]);

/** "Custom origin": the species' own bonuses placed where the player likes, each on a different ability, and the switch for it. Nothing where there is nothing to move: bonuses placed freely anyway, or one on every ability. */
export function CustomOrigin({ state, set, numbers }: Pick<StepProps, 'state' | 'set' | 'numbers'>) {
  const words = useOriginWords();
  const own = originValues(numbers);
  const on = state.customOrigin;
  // Kept while on, so that one set before can still be turned off.
  if (!on && (numbers.flexibleAbilities || own.length >= ABILITIES.length)) return null;
  const places = on ? customPlaces(numbers, on) : [];
  const beyond = places.some((p) => p.beyond) && own.length > 0;
  const placed = places.filter((p) => p.ability);
  return (
    <>
      {on && (
        <div className="fields-mid field-row grid grid-cols-2 gap-2">
          {places.map(({ value, ability }, i) => (
            <BonusSelect key={i} label={`${signed(value)} to`} value={ability} name={`Custom origin ${signed(value)}${places.findIndex((p) => p.value === value) < i ? `, number ${places.slice(0, i + 1).filter((p) => p.value === value).length}` : ''}`}
              taken={placed.map((p) => p.ability!)} onChange={(a) => {
                const { [ability ?? a as Ability]: _was, ...rest } = on;
                set({ customOrigin: a ? { ...rest, [a]: value } : rest });
              }} />
          ))}
        </div>
      )}
      <div role="status"><Warnings of={beyond ? [`${listed(placed.map((p) => signed(p.value)))} placed. Your ${words.one} gives ${listed(own.map(signed))}. ${takeBack(Math.max(1, placed.length - own.length))}`] : []} /></div>
      <SettingsRow label="Custom origin" hint={`Place ${own.length ? `your ${words.one}'s ${listed(own.map(signed))}` : '+2 and +1'} where you like, if your DM allows it.`} className="mt-3">
        <OnOff label="Custom origin" checked={!!on} onChange={(next) => set({ customOrigin: next ? {} : null })} />
      </SettingsRow>
    </>
  );
}

/** What each way of setting the scores asks for. */
const TASKS: Readonly<Record<AbilityMethod, string>> = {
  standard: 'Give each ability one of 15, 14, 13, 12, 10 and 8.',
  pointBuy: `Spend ${POINT_BUY_BUDGET} points. Higher scores cost more, and 15 is the most before your `,
  roll: 'Roll four dice for each, the lowest falls away. Then place the six results.',
  manual: 'Type the scores your DM gives you.',
};
const NUMBER_WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six'];
/** Says what the control sets: the total stands above it, often the same number. */
const BASE = <span className={cn(CAP, 'text-sm text-ink-muted')}>Base</span>;
const points = (n: number) => `${n} ${n === 1 ? 'point' : 'points'}`;

export function AbilitiesStep({ state, set, numbers, speciesName, className: clsName, prog, feats, facts, rolls, onRoll, methods, featsAllowed = true, freeFeat = false }: StepProps & {
  className?: string; prog: ClassProgression | undefined; feats: FeatRow[]; facts?: FeatFacts; rolls: number[]; onRoll: () => void;
  /** The ways the campaign allows (Campaign settings, Rules); all four without a campaign. */
  methods?: readonly AbilityMethod[];
  /** The campaign's Feats rule (Campaign.optionalRules); off, an improvement offers no feat and no extra feat is added. */
  featsAllowed?: boolean;
  /** The campaign's free feat at level 1 (Rules tab, tableRules.ts); only with Feats on. */
  freeFeat?: boolean;
}) {
  const words = useOriginWords();
  const phone = useMediaQuery('(max-width: 639px)');
  const totals = finalScores(state, numbers, prog, feats);
  const parts = scoreParts(state, numbers, prog, feats);
  const over = ABILITIES.find((a) => totals[a] > HIGHEST);
  const left = POINT_BUY_BUDGET - pointBuySpent(state.base);
  const main = new Set<Ability>(clsName ? [...(PREREQUISITES[clsName.toLowerCase()]?.all ?? []), ...(PREREQUISITES[clsName.toLowerCase()]?.any ?? [])] : []);
  const [adding, setAdding] = useState<{ ability: Ability; value: number; source: string } | null>(null);
  /** The help tells what the six are for, after a press on one of them. */
  const [uses, setUses] = useState(false);
  const help = useRef<HTMLDivElement>(null);
  useEffect(() => { if (uses) help.current?.scrollIntoView?.({ block: 'nearest' }); }, [uses]);
  /** The suggestion, which can be taken back while nothing has come after it. */
  const [last, setLast] = useState<{ before: BuilderState['base']; after: BuilderState['base'] } | null>(null);

  const offered = methods?.length ? METHODS.filter(([m]) => methods.includes(m)) : METHODS;
  const method = (m: AbilityMethod) => {
    if (m === state.method) return; // pressed again: what is placed stays
    set(methodPatch(m, rolls));
    if (m === 'roll' && rolls.length === 0) onRoll();
  };
  const set6 = state.method === 'standard' ? [...STANDARD_ARRAY] : rolls;
  const idea = suggestScores(clsName, state.method, state.base, set6);
  const holder = (a: Ability, value: number) => ABILITIES.find((b) => b !== a && state.base[b] === value);
  // A value from a set (array or rolls) is swapped with the ability that held it.
  const assign = (a: Ability, value: number) => {
    const had = state.base[a] === value ? undefined : holder(a, value);
    set({ base: { ...state.base, [a]: value, ...(had ? { [had]: state.base[a] } : {}) } });
  };
  const step = (a: Ability, delta: number) => set({ base: { ...state.base, [a]: state.base[a] + delta } });
  const canStep = (a: Ability, delta: number) => state.base[a] + delta >= 1 && (delta < 0 || totals[a] + delta <= HIGHEST);
  /** Point Buy: a step that cannot be taken rests and says why when it is pressed. */
  const buy = (a: Ability, delta: 1 | -1) => {
    const stop = pointBuyStop(state.base, a, delta, words.one);
    return (
      <Tooltip content={stop} flash={2500} press float>
        <IconButton ghost size="box" icon={delta > 0 ? Plus : Minus} label={`${capital(a)} ${delta > 0 ? 'raise' : 'lower'}`} aria-disabled={!!stop} aria-description={stop || undefined}
          className={stop ? 'opacity-50' : undefined} onClick={() => { if (!stop) step(a, delta); }} />
      </Tooltip>
    );
  };
  const flexible = !!numbers.flexibleAbilities && !state.customOrigin;
  const freeChoices = state.customOrigin || flexible ? 0 : numbers.abilityChoices ?? 0;

  const control = (a: Ability) => {
    if (state.method === 'standard' || state.method === 'roll') {
      return (
        <span className="fields-mid flex w-full flex-col items-center gap-3 pt-1">
          {BASE}
          <Select aria-label={`${capital(a)} score`} value={state.base[a]} display={String(state.base[a])} onChange={(e) => assign(a, Number(e.target.value))} className={cn(SELECT, 'font-bold')}>
            {[...new Set([...set6, state.base[a]])].sort((x, y) => y - x).map((v) => {
              const had = v === state.base[a] ? undefined : holder(a, v);
              return <option key={v} value={v}>{had ? `${v}, now ${SHORT[had]}` : v}</option>;
            })}
          </Select>
        </span>
      );
    }
    if (state.method === 'pointBuy') {
      return (
        <>
          <span className="-mt-1 flex h-11 w-full max-w-40 items-center justify-between">
            {buy(a, -1)}
            <span className="flex items-center gap-1.5 sm:gap-2">{BASE}<span className={cn(CAP, 'font-bold')}>{state.base[a]}</span></span>
            {buy(a, 1)}
          </span>
          <span className={cn(CAP, 'mt-px text-sm text-ink-muted')}>{`Costs ${points(POINT_BUY_COST[state.base[a]])}`}</span>
        </>
      );
    }
    return (
      <span className="flex w-full flex-col items-center gap-3 pt-1">
        {BASE}
        <span className="flex h-11 w-full max-w-40 items-center justify-between">
          <IconButton ghost size="hit" icon={Minus} label={`${capital(a)} lower`} disabled={!canStep(a, -1)} onClick={() => step(a, -1)} />
          <NumberField aria-label={`${capital(a)} score`} min={1} max={HIGHEST - (totals[a] - state.base[a])} aria-invalid={totals[a] > HIGHEST} value={state.base[a]} fallback="before" onChange={(score) => set({ base: { ...state.base, [a]: score } })} className={cn(NUMBER_BOX, 'w-12 flex-1 px-1! max-w-16')} />
          <IconButton ghost size="hit" icon={Plus} label={`${capital(a)} raise`} disabled={!canStep(a, 1)} onClick={() => step(a, 1)} />
        </span>
      </span>
    );
  };

  const why = mainAbility(clsName)?.why;
  const task = (
    <Task title="Set your six abilities" warnings={over ? [`${capital(over)} comes to ${totals[over]} with what is added on top. A score is ${HIGHEST} at most.`] : []}
      end={<>
        {state.method === 'pointBuy' && <TaskCount word="Points left" count={left} limit={POINT_BUY_BUDGET} over={left < 0} />}
        {state.method === 'roll' && <Button type="button" variant="soft" icon={Dices} onClick={onRoll} className="whitespace-nowrap">Roll again</Button>}
        <SuggestButton label={`Suggest for ${aClass(clsName ?? '')}`} onSuggest={idea ? () => { setLast({ before: state.base, after: idea }); set({ base: idea }); } : undefined}
          onUndo={last && last.after === state.base ? () => { set({ base: last.before }); setLast(null); } : undefined} />
      </>}>
      {TASKS[state.method]}{state.method === 'pointBuy' && `${words.one} bonus.`}{why && ` ${why}`}
    </Task>
  );

  const top = (
    <>
      <ChoiceSegments label="Method" hideLabel fit={phone} options={offered} value={state.method} onChange={method} />
      <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {ABILITIES.map((a) => {
          const added = parts[a].map((p) => `${signed(p.value)} ${p.from === 'species' ? words.one : p.from}`).join(', ');
          return (
            <div key={a} className="flex min-w-0 flex-col items-center gap-3 rounded-xl bg-fill px-2 py-4 sm:px-3 short:py-3">
              <button type="button" aria-label={`${capital(a)}${main.has(a) ? ', a main ability of your class' : ''}`} aria-expanded={uses} title="What the abilities are for." onClick={() => setUses(!uses)}
                className="relative flex items-center gap-2 before:absolute before:-inset-x-3 before:-inset-y-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand">
                <AbilityWord ability={a} size={16} className={cn(CAP, 'text-ink!')} />
                {main.has(a) && <span className={cn(CAP, 'text-sm font-semibold text-brand-ink')}>Main</span>}
                <ChevronDown className={cn('-ml-0.5 size-4 text-ink-muted', uses && 'rotate-180')} aria-hidden="true" />
              </button>
              {/* Beside each other on a low window, so the six tiles stand whole with their controls. */}
              <span className="contents short:flex short:items-center short:gap-2">
                {/* A pixel for the large digits' overshoot: 12 by ink to the word and to the total. */}
                <span key={totals[a]} ref={centreOnInk} className={cn(CAP, 'my-px text-[2rem] leading-8 font-bold short:text-2xl')}>{signed(abilityModifier(totals[a]))}</span>
                <span className={cn(CAP, 'text-center font-semibold')}>{totals[a]}{added && <span className="text-sm font-normal text-ink-muted"> with {added}</span>}</span>
              </span>
              {/* On one line across the tiles, whatever a total is made of. */}
              <div className="mt-auto flex w-full flex-col items-center gap-2">{control(a)}</div>
            </div>
          );
        })}
      </div>
    </>
  );

  const gives = [...numbers.abilityBonuses.map((b) => `${signed(b.value)} ${capital(b.ability)}`), ...(freeChoices ? [`+1 to ${NUMBER_WORDS[freeChoices] ?? freeChoices}${numbers.abilityBonuses.length ? ' other' : ''} ${freeChoices === 1 ? 'ability' : 'abilities'} you choose`] : [])];
  const bonusText = state.customOrigin ? '' // the row under it says what it does
    : numbers.flexibleAbilities ? `Your ${words.one} places its bonuses freely: +2 and +1 to two scores, or +1 to three.`
      : gives.length ? `Your ${words.one} gives ${listed(gives)}.`
        : speciesName ? `Your ${words.one} gives no ability bonus.` : `Choose a ${words.one} first, its bonus is then added here.`;
  const terms: readonly Term[] = uses
    ? abilityUses(clsName).map(([a, text]) => [capital(a), nameSymbol(a, { what: 'ability' }), text])
    : [
      ['Modifier', <Dices key="i" aria-hidden="true" />, 'The big number, added to d20 rolls: +0 at 10 or 11, +1 at 12 or 13, −1 at 8 or\u00a09.'],
      ['Total', <Sigma key="i" aria-hidden="true" />, `The number under it: your base and the ${words.one} bonus together.`],
      ['Base', <PencilLine key="i" aria-hidden="true" />, 'The number at the bottom, which you set here.'],
    ];

  const extras = (
    <>
      {state.abilityExtras.map((e, i) => (
        <div key={i} data-row-item="">
          <Row lead={<SymbolDisc icon={ABILITY_ICONS[e.ability]} ring={CHOICE_RING} className="size-10" />} title={`${signed(e.value)} ${SHORT[e.ability]}`} line={e.source || 'No source'}
            trailing={<IconButton ghost size="hit" icon={X} label="Remove extra" onClick={() => set({ abilityExtras: state.abilityExtras.filter((_, j) => j !== i) })} />} />
        </div>
      ))}
      <Ruled>
        <AddRow label="Bonus from something else" expanded={!!adding} onClick={() => setAdding(adding ? null : { ability: 'constitution', value: 1, source: '' })} />
        {adding && (
          <form className="flex flex-wrap items-center gap-2 pt-2 pb-3" onSubmit={(e) => { e.preventDefault(); set({ abilityExtras: [...state.abilityExtras, adding] }); setAdding(null); }}>
            <Select aria-label="Bonus" value={adding.value} onChange={(e) => setAdding({ ...adding, value: Number(e.target.value) })} className={cn(SELECT, 'w-20!')}>
              {[1, 2, -1, -2].map((v) => <option key={v} value={v}>{signed(v)}</option>)}
            </Select>
            <Select aria-label="Ability" optionIcon={ABILITY_OPTION} value={adding.ability} onChange={(e) => setAdding({ ...adding, ability: e.target.value as Ability })} className={cn(SELECT, 'w-28!')}>
              {ABILITIES.map((a) => <option key={a} value={a}>{SHORT[a]}</option>)}
            </Select>
            <Input aria-label="Source" placeholder="Source" maxLength={80} value={adding.source} onChange={(e) => setAdding({ ...adding, source: e.target.value })} className={cn(FIELD_BOX, 'flex-1')} />
            <Button type="submit" variant="soft">Add</Button>
          </form>
        )}
      </Ruled>
    </>
  );

  return (
    <StepColumns halves task={task} top={top} aside={(
      <ImprovementsCard state={state} set={set} numbers={numbers} prog={prog} feats={feats} facts={facts} featsAllowed={featsAllowed} freeFeat={freeFeat}>{extras}</ImprovementsCard>
    )}>
      <div ref={help}><HowItWorks key={String(uses)} title={uses ? 'What each one is for' : undefined} rows={terms} start={uses || !phone} /></div>
      <RowGroup title={`${words.One} bonus`} count={speciesName || undefined} as="div">
        {bonusText && <p className={PROSE}>{bonusText}</p>}
        {flexible && (
          <div className="mt-6"><FlexibleBonus state={state} set={set} /></div>
        )}
        {freeChoices > 0 && (
          <div className="fields-mid field-row mt-6 grid grid-cols-2 gap-2">
            {Array.from({ length: freeChoices }, (_, i) => <FreeBonus key={i} state={state} set={set} numbers={numbers} at={i} />)}
          </div>
        )}
        <CustomOrigin state={state} set={set} numbers={numbers} />
      </RowGroup>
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
      <div role="group" aria-label="Skills" onKeyDown={moveFocus} className={TWO_COLUMNS}>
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
