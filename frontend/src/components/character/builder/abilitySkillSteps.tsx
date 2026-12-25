// Added for Mistwarden on 2026-12-06.
/** The builder's ability scores and skills steps (boards "Ability scores" and "Skills with extras"). */

import { useState } from 'react';
import { Dices, Minus, Plus } from 'lucide-react';
import { Input, Select } from '@/components/ui/Input';
import Button from '@/components/ui/Button';
import { cn } from '@/utils/cn';
import { FIFTH_EDITION_SKILLS, ABILITY_LABELS, abilityModifier } from '@/utils/rules/fifthEdition';
import {
  ABILITIES, POINT_BUY_BUDGET, POINT_BUY_COST, STANDARD_ARRAY, finalScores, flexibleValues, pointBuySpent, skillOrigins,
  type AbilityMethod, type BuilderExtra, type BuilderState, type Origin,
} from '@/utils/characterBuilder';
import type { Ability, ClassProgression } from '@/utils/levelUp';
import { offerLabel, type GrantOffer } from '@/utils/profGrants';
import type { BackgroundRow, FeatRow, SpeciesNumbers } from '@/types/characterOptions';
import { ABILITY_ICONS, PREREQUISITES } from '@/components/character-sheets/fifth-edition/levelUp/LevelUpWizard';
import { AddButton, CARD, CARD_TITLE, Dot, DotList, LABEL_ICON, ORIGIN_TINT, PICKABLE, RemoveButton, Segmented, Sep } from './ui';
import { SHORT } from './originSteps';
import { ImprovementsCard, type FeatFacts } from './improvements';

const signed = (n: number) => (n >= 0 ? `+${n}` : `−${Math.abs(n)}`);
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

interface StepProps {
  state: BuilderState;
  set: (patch: Partial<BuilderState>) => void;
  numbers: SpeciesNumbers;
  speciesName: string;
}

const METHODS: Array<{ value: AbilityMethod; label: string }> = [
  { value: 'standard', label: 'Standard' }, { value: 'pointBuy', label: 'Point Buy' }, { value: 'roll', label: 'Roll' }, { value: 'manual', label: 'Manual' },
];

const SPLITS: Array<{ value: NonNullable<BuilderState['flexibleSplit']>; label: string }> = [{ value: 'two', label: '+2 and +1' }, { value: 'three', label: '+1 to three' }];

/** What choosing a method sets: Standard array and Point buy start the scores over. */
export const methodPatch = (m: AbilityMethod): Partial<BuilderState> =>
  m === 'standard' ? { method: m, base: { strength: 15, dexterity: 14, constitution: 13, intelligence: 12, wisdom: 10, charisma: 8 } }
    : m === 'pointBuy' ? { method: m, base: { strength: 8, dexterity: 8, constitution: 8, intelligence: 8, wisdom: 8, charisma: 8 } }
      : { method: m };

export function AbilitiesStep({ state, set, numbers, speciesName, speciesBase, subspecies, className: clsName, prog, feats, facts, rolls, onRoll, methods, featsAllowed = true, freeFeat = false }: StepProps & {
  /** How many of the bonuses are the species' own; the rest are its subspecies'. */
  speciesBase: number; subspecies?: string; className?: string; prog: ClassProgression | undefined; feats: FeatRow[]; facts?: FeatFacts; rolls: number[]; onRoll: () => void;
  /** The ways the campaign allows (Campaign settings, Rules); all four without a campaign. */
  methods?: readonly AbilityMethod[];
  /** The campaign's Feats rule (Campaign.optionalRules); off, an improvement offers no feat and no extra feat is added. */
  featsAllowed?: boolean;
  /** The campaign's free feat at level 1 (Rules tab, tableRules.ts); only with Feats on. */
  freeFeat?: boolean;
}) {
  const totals = finalScores(state, numbers, prog, feats);
  const spent = pointBuySpent(state.base);
  const main = new Set<Ability>(clsName ? [...(PREREQUISITES[clsName.toLowerCase()]?.all ?? []), ...(PREREQUISITES[clsName.toLowerCase()]?.any ?? [])] : []);
  const [adding, setAdding] = useState<{ ability: Ability; value: number; source: string } | null>(null);

  const offered = methods?.length ? METHODS.filter((m) => methods.includes(m.value)) : METHODS;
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
    return next >= 1 && next <= 30;
  };
  const set6 = state.method === 'standard' ? [...STANDARD_ARRAY] : rolls;
  const flexible = !!numbers.flexibleAbilities && !state.customOrigin;
  const freeChoices = state.customOrigin || flexible ? 0 : numbers.abilityChoices ?? 0;
  const pick = (i: number, a: Ability | '') => { const next = [...state.speciesChoices]; next[i] = a as Ability; set({ speciesChoices: next }); };

  return (
    <div className="flex flex-col gap-3 lg:gap-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:gap-4">
        <Segmented label="Method" options={offered} value={state.method} onChange={method} className="w-full lg:w-[560px] lg:shrink-0" />
        <div className="flex min-h-11 flex-1 flex-col justify-center gap-1.5">
          {state.method === 'pointBuy' && (
            <>
              <div className="flex justify-between text-[13px]"><span className="text-ink-muted">Points left</span><b className="text-ink">{POINT_BUY_BUDGET - spent} of {POINT_BUY_BUDGET}</b></div>
              <div className="h-2 overflow-hidden rounded-full bg-surface-light"><div className="h-full bg-brand" style={{ width: `${Math.max(0, (POINT_BUY_BUDGET - spent) / POINT_BUY_BUDGET) * 100}%` }} /></div>
            </>
          )}
          {state.method === 'standard' && <p className="text-[13px] text-ink-muted">Give each score one of 15, 14, 13, 12, 10 and 8.</p>}
          {state.method === 'roll' && (
            <div className="flex items-center gap-3">
              <p className="flex-1 text-[13px] text-ink-muted">Rolled: {rolls.join(', ')}. Give each score one of them.</p>
              <Button type="button" variant="secondary" icon={Dices} onClick={onRoll} className="h-11 rounded-[10px] whitespace-nowrap">Roll again</Button>
            </div>
          )}
          {state.method === 'manual' && <p className="text-[13px] text-ink-muted">Enter the scores your table agreed on.</p>}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
        {ABILITIES.map((a) => {
          const bonus = totals[a] - state.base[a];
          const Icon = ABILITY_ICONS[a];
          return (
            <div key={a} className={cn('relative flex flex-col gap-2 rounded-[14px] border-2 bg-surface p-3 pt-4', main.has(a) ? 'border-info-ink/70' : 'border-hairline')}>
              <div className="flex h-5 items-center justify-center">
                <span className="inline-flex items-center gap-1 text-xs font-bold tracking-[.06em] text-brand-ink"><Icon className={LABEL_ICON} aria-hidden="true" />{SHORT[a]}</span>
                {/* A badge on the top border, so it never crowds the centred label at any width. */}
                {main.has(a) && <span className="absolute -top-[10px] left-1/2 -translate-x-1/2 rounded-full bg-surface"><span className="inline-flex h-[18px] items-center rounded-full border border-info-ink/60 bg-info-ink/15 px-1.5 text-[11px] font-semibold text-info-ink">Class</span></span>}
              </div>
              <div className="-mt-1.5 text-center text-xs leading-4 text-ink-muted">{capital(a)}</div>
              <div className="mt-1 text-center font-heading text-[40px] font-bold leading-none text-ink">{totals[a]}</div>
              <div className="self-center rounded-full border border-brand/45 bg-brand/12 px-2.5 text-[13px] font-bold leading-[22px] text-brand-ink">{signed(abilityModifier(totals[a]))}</div>
              <div className="mt-1">
                {state.method === 'standard' || state.method === 'roll' ? (
                  <Select aria-label={`${capital(a)} score`} value={state.base[a]} onChange={(e) => assign(a, Number(e.target.value))} className="min-h-11! rounded-[10px] text-center! text-base font-semibold">
                    {[...new Set([...set6, state.base[a]])].sort((x, y) => y - x).map((v) => <option key={v} value={v}>{v}</option>)}
                  </Select>
                ) : (
                  <div className="grid grid-cols-[44px_minmax(0,1fr)_44px] items-center gap-1">
                    <button type="button" aria-label={`${capital(a)} lower`} disabled={!canStep(a, -1)} onClick={() => step(a, -1)} className="grid h-11 place-items-center rounded-[10px] border border-ink/12 bg-surface-light disabled:opacity-40"><Minus className="size-4" aria-hidden="true" /></button>
                    <span className="text-center text-base font-semibold text-ink">{state.base[a]}</span>
                    <button type="button" aria-label={`${capital(a)} raise`} disabled={!canStep(a, 1)} onClick={() => step(a, 1)} className="grid h-11 place-items-center rounded-[10px] border border-ink/12 bg-surface-light disabled:opacity-40"><Plus className="size-4" aria-hidden="true" /></button>
                  </div>
                )}
              </div>
              <div className="grid h-10 grid-cols-2 items-center border-t border-hairline pt-2 text-center">
                <div><div className="text-[11px] leading-[14px] tracking-[.04em] text-ink-muted">BASE</div><div className="text-sm font-semibold leading-5 tabular-nums text-ink">{state.base[a]}</div></div>
                <div className="border-l border-hairline"><div className="text-[11px] leading-[14px] tracking-[.04em] text-ink-muted">BONUS</div><div className={cn('text-sm font-semibold leading-5 tabular-nums', bonus ? 'text-brand-ink' : 'text-ink-muted')}>{bonus ? signed(bonus) : '—'}</div></div>
              </div>
            </div>
          );
        })}
      </div>

      <ImprovementsCard state={state} set={set} numbers={numbers} prog={prog} feats={feats} facts={facts} featsAllowed={featsAllowed} freeFeat={freeFeat} />

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <div className={cn(CARD, 'flex flex-col gap-2.5 p-4')}>
          <div className={CARD_TITLE}>Species bonus{speciesName && <><Sep />{speciesName}</>}</div>
          {flexible && (
            <>
              <Segmented label="Species bonus split" options={SPLITS} value={state.flexibleSplit ?? 'two'} onChange={(flexibleSplit) => set({ flexibleSplit, speciesChoices: [] })} />
              {/* One column per pick, so three fit one line at 360 px; a score already picked is not offered again. */}
              <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${flexibleValues(state).length}, minmax(0, 1fr))` }}>
                {flexibleValues(state).map((v, i) => (
                  // Three +1s show the score alone when closed, so each fits one line at 360 px (the split above says +1).
                  <Select key={i} aria-label={`Species +${v}, pick ${i + 1}`} value={state.speciesChoices[i] ?? ''} className="min-h-11! min-w-0 rounded-[10px]" onChange={(e) => pick(i, e.target.value as Ability | '')}
                    display={state.flexibleSplit === 'three' && state.speciesChoices[i] ? SHORT[state.speciesChoices[i]] : undefined}>
                    <option value="">+{v}</option>
                    {ABILITIES.filter((a) => a === state.speciesChoices[i] || !state.speciesChoices.slice(0, flexibleValues(state).length).includes(a))
                      .map((a) => <option key={a} value={a}>+{v} {SHORT[a]}</option>)}
                  </Select>
                ))}
              </div>
            </>
          )}
          {(!flexible || numbers.abilityBonuses.length > 0) && <div className="flex min-h-11 flex-wrap items-center gap-1.5">
            {!state.customOrigin && numbers.abilityBonuses.map((b, i) => (
              <span key={i} className="inline-flex h-8 items-center rounded-full border border-brand/60 bg-brand/14 px-3 text-[13px] font-semibold text-brand-ink">{signed(b.value)} {SHORT[b.ability]}{subspecies && i >= speciesBase ? ` · ${subspecies}` : ''}</span>
            ))}
            {Array.from({ length: freeChoices }, (_, i) => (
              <Select key={i} aria-label={`Free +1, number ${i + 1}`} value={state.speciesChoices[i] ?? ''} className="min-h-11! w-36! rounded-[10px]"
                onChange={(e) => pick(i, e.target.value as Ability)}>
                <option value="">+1 to…</option>
                {ABILITIES.map((a) => <option key={a} value={a}>+1 {SHORT[a]}</option>)}
              </Select>
            ))}
            {state.customOrigin && (['+2', '+1'] as const).map((v) => {
              const value = v === '+2' ? 2 : 1;
              const current = (Object.entries(state.customOrigin!) as Array<[Ability, number]>).find(([, n]) => n === value)?.[0] ?? '';
              return (
                <Select key={v} aria-label={`Custom origin ${v}`} value={current} className="min-h-11! w-36! rounded-[10px]"
                  onChange={(e) => {
                    const rest = Object.fromEntries(Object.entries(state.customOrigin!).filter(([, n]) => n !== value));
                    set({ customOrigin: e.target.value ? { ...rest, [e.target.value]: value } : rest });
                  }}>
                  <option value="">{v} to…</option>
                  {ABILITIES.map((a) => <option key={a} value={a}>{v} {SHORT[a]}</option>)}
                </Select>
              );
            })}
            {/* Kept while on, so a custom origin set before a flexible subspecies was chosen can still be turned off. */}
            {(!numbers.flexibleAbilities || state.customOrigin) && <button type="button" aria-pressed={!!state.customOrigin} onClick={() => set({ customOrigin: state.customOrigin ? null : {} })}
              className={cn('inline-flex h-8 items-center rounded-full border px-3 text-[13px]', state.customOrigin ? 'border-brand/60 bg-brand/14 font-semibold text-brand-ink' : 'border-dashed border-ink/30 text-ink-muted')}>
              Custom origin
            </button>}
          </div>}
          <p className="flex min-h-11 items-center text-[13px] leading-[1.35] text-ink-muted">
            {numbers.flexibleAbilities ? 'Your species places its bonuses freely: +2 and +1 to two scores, or +1 to three.' : '“Custom origin” moves the species bonuses freely (+2 and +1), if your table plays that way.'}
          </p>
        </div>
        <div className={cn(CARD, 'flex flex-col gap-2.5 p-4')}>
          <div className={CARD_TITLE}>Extras</div>
          {state.abilityExtras.map((e, i) => (
            <div key={i} className="flex min-h-11 items-center gap-2 text-[13px]">
              <span className="inline-flex h-8 items-center rounded-full border border-warning-ink/60 bg-warning-ink/12 px-3 font-semibold text-warning-ink">{signed(e.value)} {SHORT[e.ability]}</span>
              <span className="min-w-0 flex-1 truncate text-ink-muted">Source: {e.source || '—'}</span>
              <RemoveButton label="Remove extra" onClick={() => set({ abilityExtras: state.abilityExtras.filter((_, j) => j !== i) })} />
            </div>
          ))}
          {adding ? (
            <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); set({ abilityExtras: [...state.abilityExtras, adding] }); setAdding(null); }}>
              <Select aria-label="Bonus" value={adding.value} onChange={(e) => setAdding({ ...adding, value: Number(e.target.value) })} className="min-h-11! w-20! rounded-[10px]">
                {[1, 2, -1, -2].map((v) => <option key={v} value={v}>{signed(v)}</option>)}
              </Select>
              <Select aria-label="Ability" value={adding.ability} onChange={(e) => setAdding({ ...adding, ability: e.target.value as Ability })} className="min-h-11! w-24! rounded-[10px]">
                {ABILITIES.map((a) => <option key={a} value={a}>{SHORT[a]}</option>)}
              </Select>
              <Input aria-label="Source" placeholder="Source" maxLength={80} value={adding.source} onChange={(e) => setAdding({ ...adding, source: e.target.value })} className="h-11 min-w-0 flex-1 rounded-[10px]" />
              <Button type="submit" className="h-11 rounded-[10px]">Add</Button>
            </form>
          ) : (
            <AddButton onClick={() => setAdding({ ability: 'constitution', value: 1, source: '' })}>Bonus with a custom source</AddButton>
          )}
        </div>
      </div>
    </div>
  );
}

/** One choice a feature gives (expertise, a subclass's skills): its options as pills, or a free line where the feature lists none. */
function GrantOfferRow({ offer, onPick }: { offer: GrantOffer; onPick: (names: string[]) => void }) {
  const full = offer.chosen.length >= offer.count;
  const toggle = (name: string) => onPick(offer.chosen.includes(name) ? offer.chosen.filter((n) => n !== name) : full ? [...offer.chosen.slice(1), name] : [...offer.chosen, name]);
  return (
    <div className="flex flex-col gap-1.5">
      <div className="text-sm text-ink"><span className="font-semibold">{offer.feature}</span><span className="text-ink-muted"> · choose {offerLabel(offer)} ({offer.chosen.length} of {offer.count})</span></div>
      {offer.from ? (
        <div role="group" aria-label={`${offer.feature}: choose ${offerLabel(offer)}`} className="flex flex-wrap gap-1.5">
          {offer.from.map((name) => {
            const on = offer.chosen.includes(name);
            return (
              <button key={name} type="button" aria-pressed={on} onClick={() => toggle(name)}
                className={cn('inline-flex h-11 items-center rounded-full border-2 px-3 text-base focus-visible:outline-2 focus-visible:outline-brand', on ? 'border-brand bg-brand/14 text-ink' : 'border-ink/12 text-ink-muted hover:border-ink/25')}>
                {name}
              </button>
            );
          })}
        </div>
      ) : (
        <Input aria-label={`${offer.feature}: choose ${offerLabel(offer)}`} maxLength={100} placeholder={offer.count > 1 ? 'Names, separated by commas' : 'Name'} className="h-11 rounded-[10px]"
          defaultValue={offer.chosen.join(', ')} onChange={(e) => onPick(e.target.value.split(',').map((n) => n.trim()).filter(Boolean))} />
      )}
    </div>
  );
}

const LANGUAGES = ['Common', 'Dwarvish', 'Elvish', 'Giant', 'Gnomish', 'Goblin', 'Halfling', 'Orc', 'Abyssal', 'Celestial', 'Draconic', 'Deep Speech', 'Infernal', 'Primordial', 'Sylvan', 'Undercommon'];
const LEGEND: Array<[Origin | 'pickable', string]> = [['background', 'background'], ['class', 'class'], ['species', 'species'], ['extra', 'extra with a source'], ['pickable', 'pickable from class']];

export function SkillsStep({ state, set, numbers, background, prog, offers }: StepProps & { background: BackgroundRow | undefined; prog: ClassProgression | undefined; offers: GrantOffer[] }) {
  const origins = skillOrigins(state, numbers, background);
  const choice = prog?.skillChoices;
  const pickable = (label: string) => !!choice && (choice.from.length === 0 || choice.from.includes(label));
  const classLeft = (choice?.count ?? 0) - state.classSkills.length;
  const speciesLeft = (numbers.skillChoices ?? 0) - state.speciesSkills.length;
  const fromSpecies = (label: string) => speciesLeft > 0 && (!numbers.skillsFrom || numbers.skillsFrom.includes(label));
  const [adding, setAdding] = useState<BuilderExtra | null>(null);

  const toggle = (label: string) => {
    if (state.classSkills.includes(label)) return set({ classSkills: state.classSkills.filter((s) => s !== label) });
    if (state.speciesSkills.includes(label)) return set({ speciesSkills: state.speciesSkills.filter((s) => s !== label) });
    if (state.extras.some((e) => e.kind === 'skill' && e.name === label)) return set({ extras: state.extras.filter((e) => !(e.kind === 'skill' && e.name === label)) });
    if (origins.has(label)) return;
    if (pickable(label) && classLeft > 0) return set({ classSkills: [...state.classSkills, label] });
    if (fromSpecies(label)) return set({ speciesSkills: [...state.speciesSkills, label] });
    set({ extras: [...state.extras, { name: label, kind: 'skill', source: '' }] });
  };

  // Free language picks: the species' and the background's, each a select.
  const free: Array<{ key: string; origin: Origin; label: string }> = [
    ...Array.from({ length: background?.data.languageChoices ?? 0 }, (_, i) => ({ key: `b${i}`, origin: 'background' as const, label: '1 free · background' })),
    ...Array.from({ length: numbers.languageChoices ?? 0 }, (_, i) => ({ key: `s${i}`, origin: 'species' as const, label: '1 free · species' })),
  ];
  const fixedLanguages: Array<[string, Origin]> = [...numbers.languages.map((l) => [l, 'species'] as [string, Origin]), ...(background?.data.languages ?? []).map((l) => [l, 'background'] as [string, Origin])];
  const tools: Array<{ key: string; origin: Origin; children: string }> = [
    ...[prog?.proficiencies?.armor, prog?.proficiencies?.weapons, prog?.proficiencies?.tools].filter(Boolean).map((t, i) => ({ key: `c${i}`, origin: 'class' as const, children: t! })),
    ...numbers.proficiencies.map((t, i) => ({ key: `s${i}`, origin: 'species' as const, children: t })),
    ...(background?.data.tools ?? []).map((t, i) => ({ key: `b${i}`, origin: 'background' as const, children: t })),
  ];
  const picked = state.classSkills.length + state.speciesSkills.length;
  const toPick = (choice?.count ?? 0) + (numbers.skillChoices ?? 0);

  return (
    <div className="flex flex-1 flex-col gap-3 lg:min-h-0 lg:flex-row lg:gap-4">
      <section className="flex min-w-0 flex-col gap-3 lg:flex-1">
        <div className="flex items-center gap-2.5">
          <div className="min-w-0 flex-1">
            <div className="text-base font-bold text-ink">Skills</div>
            <div className="text-[13px] text-ink-muted">{toPick ? `Pick ${toPick} of the dashed ones · tap any other to add it as an extra` : 'Tap a skill to add it as an extra'}</div>
          </div>
          {toPick > 0 && <span className="inline-flex h-8 shrink-0 items-center rounded-full border border-brand/60 bg-brand/14 px-3 text-sm font-bold text-brand-ink">{picked} of {toPick} picked</span>}
        </div>
        <div role="group" aria-label="Skills" className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
          {FIFTH_EDITION_SKILLS.map((def) => {
            const origin = origins.get(def.label);
            const dashed = !origin && ((pickable(def.label) && classLeft > 0) || fromSpecies(def.label));
            return (
              <button key={def.key} type="button" aria-pressed={!!origin} onClick={() => toggle(def.label)}
                className={cn('flex h-11 items-center gap-2 rounded-[10px] border-2 px-2.5 text-[0.875rem] focus-visible:outline-2 focus-visible:outline-brand',
                  origin ? cn(ORIGIN_TINT[origin], 'text-ink') : dashed ? cn(PICKABLE, 'text-ink') : 'border-ink/12 text-ink-muted')}>
                <Dot origin={origin ?? (dashed ? 'pickable' : 'none')} />
                <span className="min-w-0 flex-1 truncate text-left">{def.label}</span>
                <span className="w-[30px] shrink-0 text-right text-[11px] font-semibold tracking-[.03em] text-ink-muted">{ABILITY_LABELS[def.ability].slice(0, 3).toUpperCase()}</span>
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-2 text-[13px] text-ink-muted">
          {LEGEND.map(([origin, label]) => <span key={label} className="flex items-center gap-1.5"><Dot origin={origin} />{label}</span>)}
        </div>
        {offers.length > 0 && (
          <div className={cn(CARD, 'flex flex-col gap-2 p-4')}>
            <div className={CARD_TITLE}>Given by features</div>
            {offers.map((o) => <GrantOfferRow key={o.id} offer={o} onPick={(names) => set({ grantPicks: { ...state.grantPicks, [o.id]: names } })} />)}
          </div>
        )}
        <div className={cn(CARD, 'flex flex-col gap-2 p-4')}>
          <div className={CARD_TITLE}>Extras</div>
          <div className="grid grid-cols-1 items-center gap-x-4 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
            {state.extras.map((e, i) => (
              <div key={`${e.kind}-${e.name}-${i}`} className="flex items-center gap-2">
                <Dot origin="extra" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold text-ink">{e.name}</div>
                  <Input aria-label={`Source of ${e.name}`} placeholder="Source" value={e.source} maxLength={80}
                    onChange={(ev) => set({ extras: state.extras.map((x, j) => (j === i ? { ...x, source: ev.target.value } : x)) })}
                    className="h-6 border-0 bg-transparent p-0 text-xs text-ink-muted shadow-none" />
                </div>
                <RemoveButton label={`Remove ${e.name}`} onClick={() => set({ extras: state.extras.filter((_, j) => j !== i) })} />
              </div>
            ))}
            {adding ? (
              <form className="col-span-full flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (adding.name.trim()) { set({ extras: [...state.extras, { ...adding, name: adding.name.trim() }] }); setAdding(null); } }}>
                <Select aria-label="Kind" value={adding.kind} onChange={(e) => setAdding({ ...adding, kind: e.target.value as BuilderExtra['kind'] })} className="min-h-11! w-32! rounded-[10px]">
                  <option value="skill">Skill</option><option value="tool">Tool</option><option value="language">Language</option>
                </Select>
                <Input aria-label="Name" placeholder="Name" maxLength={60} value={adding.name} onChange={(e) => setAdding({ ...adding, name: e.target.value })} className="h-11 min-w-0 flex-1 rounded-[10px]" />
                <Input aria-label="Source" placeholder="Source" maxLength={80} value={adding.source} onChange={(e) => setAdding({ ...adding, source: e.target.value })} className="h-11 min-w-0 flex-1 rounded-[10px]" />
                <Button type="submit" disabled={!adding.name.trim()} className="h-11 rounded-[10px]">Add</Button>
              </form>
            ) : (
              <AddButton onClick={() => setAdding({ kind: 'tool', name: '', source: '' })}>Skill, tool or language</AddButton>
            )}
          </div>
        </div>
      </section>

      <aside className="flex flex-col gap-3 lg:w-[296px] lg:shrink-0">
        <div className={cn(CARD, 'flex flex-col gap-2 p-4')}>
          <div className={CARD_TITLE}>Languages</div>
          <div className="flex flex-wrap gap-1.5">
            {fixedLanguages.map(([l, origin]) => <span key={`${origin}-${l}`} className={cn('inline-flex h-[30px] items-center rounded-full border px-2.5 text-[13px] text-ink', ORIGIN_TINT[origin])}>{l}</span>)}
            {fixedLanguages.length === 0 && free.length === 0 && <span className="text-[13px] text-ink-muted">None yet</span>}
          </div>
          {free.map((f, i) => (
            <label key={f.key} className="flex flex-col gap-1 text-xs text-ink-muted">{f.label}
              <Select value={state.languages[i] ?? ''} onChange={(e) => { const next = [...state.languages]; next[i] = e.target.value; set({ languages: next }); }}
                className={cn('h-11 rounded-[10px] border-2', state.languages[i] ? (f.origin === 'background' ? 'border-damage-ink/60' : 'border-success-ink/60') : cn('border-dashed', f.origin === 'background' ? 'border-damage-ink/60' : 'border-success-ink/60'))}>
                <option value="">Choose a language…</option>
                {LANGUAGES.filter((l) => !fixedLanguages.some(([x]) => x === l)).map((l) => <option key={l} value={l}>{l}</option>)}
              </Select>
            </label>
          ))}
        </div>
        <div className={cn(CARD, 'flex flex-col gap-2 p-4')}>
          <div className={CARD_TITLE}>Tools &amp; weapons</div>
          {tools.length ? <DotList items={tools} /> : <p className="text-[13px] text-ink-muted">None yet</p>}
        </div>
      </aside>
    </div>
  );
}
