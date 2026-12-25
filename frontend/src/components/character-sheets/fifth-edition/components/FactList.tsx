// Added for Mistwarden on 2026-12-20.
// ============================================
// The calm list of facts (rules §5, Robin 16.12. "A": symbol, label, value in columns, one line per fact) as the sheet's Proficiencies &
// senses and a form's stat block write it, rows ruled by hairlines (rules §2: 12 px of ink, line, 12 px of ink). The value is words, or
// parts (`parts`): a line of parts with a short hairline between two (index.css .parts-line), each with its symbol.
//   Senses       [symbol] Darkvision 60 ft. | [skill] Passive Perception 15 | [skill] Passive Insight 13
//   Conditions   [state] Charmed | [state] Exhaustion 2
// The spell's facts (SpellLibrary SPELL_FACTS) are the same look without the rules; they are not changed here.
// ============================================

import type { ReactNode } from 'react';
import { Footprints, Ruler } from 'lucide-react';
import ActionIcon from '@/components/ui/ActionIcon';
import { npcSpeedOf, npcWalkSpeed } from '@/utils/rules/effects/npcStat';
import { cn } from '@/utils/cn';
import { conditionKey } from '@/utils/conditions';
import { conditionState, type StateKind } from '@/utils/tokenStates';
import { CONDITION_TEXTS } from '@/constants/conditionTexts';
import { ICON_ON_CAPS_14, ICON_ON_CAPS_18 } from '@/components/ui/AbilityWord';
import StateIcon from '@/components/ui/StateIcon';
import DamageTypeIcon from '@/components/ui/DamageTypeIcon';
import { DAMAGE_TYPES, type DamageType } from '@/utils/rules/effects/model';
import Tooltip from '@/components/ui/Tooltip';
import { SKILL_ICONS } from './skillIcons';

/** A fact's label symbol, 14 px before the label (the spell facts' look). */
export const FACT_ICON = cn('mr-2 inline-block size-3.5 text-ink-secondary', ICON_ON_CAPS_14);
export const PART_ICON = cn('mr-1 inline-block size-3.5', ICON_ON_CAPS_14);
/** A row with a 14 px symbol: the symbol rises over the capitals by half the difference, and the 12 px of air count to its top and bottom (rules §2, the row's highest ink), so the row takes that rise on both sides. */
const SYMBOL_ROW = 'py-[calc(.75rem+var(--ov))] first:pt-(--ov) last:pb-(--ov) [--ov:.125rem] supports-[width:1cap]:[--ov:calc((.875rem-1cap)/2)]';
/** Text on its capitals and its baseline: the 12 px of the row's air is ink. */
const TRIM = '[text-box:trim-both_cap_alphabetic]';

export function FactList({ children, className, ...rest }: { children: ReactNode; className?: string } & Omit<React.HTMLAttributes<HTMLDListElement>, 'children'>) {
  return <dl {...rest} data-fact-list="" className={cn('grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 text-sm leading-5', className)}>{children}</dl>;
}

/**
 * One fact: its symbol and label (muted), its value (ink). `parts`: the value is a line of parts, which trim themselves.
 * `bare`: the value has the whole row, no label or symbol shown (the label stays for a screen reader), for a row under a head of the same name.
 */
export function Fact({ icon, label, children, parts = false, bare = false }: { icon?: ReactNode; label: string; children: ReactNode; parts?: boolean; bare?: boolean }) {
  return (
    <div data-fact={label} className={cn('col-span-2 grid grid-cols-subgrid items-start border-t border-hairline first:border-t-0', icon || (bare && parts) ? SYMBOL_ROW : 'py-3 first:pt-0 last:pb-0')}>
      <dt className={bare ? 'sr-only' : cn('whitespace-nowrap text-ink-muted', TRIM)}>{bare ? label : <>{icon}{label}</>}</dt>
      <dd className={cn('min-w-0 text-ink', !parts && TRIM, bare && 'col-span-2')}>{children}</dd>
    </div>
  );
}

/** A value that says nothing ("None"): muted. */
export const NoFact = ({ children = 'None' }: { children?: ReactNode }) => <span className="text-ink-muted">{children}</span>;

// ── Speeds ──

const MOVES = ['fly', 'swim', 'climb', 'burrow'] as const;
const MOVE_WORD = { fly: 'Fly', swim: 'Swim', climb: 'Climb', burrow: 'Burrow' };

/** A printed speed ("40 ft., climb 30 ft.") as one part a movement, each with its symbol (burrowing has none: its word alone). */
export function speedParts(speed: string | null | undefined, symbol: string, size: number): ReactNode[] {
  if (!speed) return [];
  const walk = npcWalkSpeed(speed);
  const moves = [
    ...(walk ? [{ word: 'Walk', feet: walk, icon: <Footprints className={symbol} strokeWidth={2} aria-hidden="true" /> }] : []),
    ...MOVES.flatMap((kind) => {
      const feet = npcSpeedOf(speed, kind);
      return feet ? [{ word: MOVE_WORD[kind], feet, icon: kind === 'burrow' ? null : <ActionIcon name={kind} size={size} className={symbol} /> }] : [];
    }),
  ];
  return moves.map(({ word, feet, icon }) => <span key={word} className="whitespace-nowrap">{icon}{word} {feet} ft.{word === 'Fly' && /hover/i.test(speed) && ' (hover)'}</span>);
}

// ── Senses ──

export interface Sense {
  /** "Darkvision", "Passive Perception". */
  label: string;
  /** "60 ft.", "15": a figure, bold. Empty: the label stands alone. */
  value: string;
  /** A passive score's skill (SKILL_ICONS key), or a distance's ruler. */
  skill?: string;
  distance?: boolean;
  /** The score's breakdown. */
  title?: string;
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** "Sleight of Hand" as the key of SKILL_ICONS ("sleightOfHand"). */
const skillKey = (name: string) => name.trim().replace(/\s+(\w)/g, (_, c: string) => c.toUpperCase()).replace(/^./, (c) => c.toLowerCase());

/** A creature's printed senses ("blindsight 10 ft., passive Perception 12") as parts. */
export function parseSenses(text: string): Sense[] {
  return text.split(',').map((part) => part.trim()).filter(Boolean).map((part): Sense => {
    const passive = /^passive\s+(.+?)\s+(\d+)$/i.exec(part);
    if (passive) return { label: `Passive ${passive[1]}`, value: passive[2], skill: skillKey(passive[1]) };
    const feet = /^(.+?)\s+(\d+\s*ft\.?.*)$/i.exec(part);
    if (feet) return { label: capital(feet[1]), value: feet[2], distance: true };
    return { label: capital(part), value: '' };
  });
}

/** The senses as a line of parts: each passive score with its skill's symbol, each distance with the ruler. */
export function SenseParts({ senses }: { senses: readonly Sense[] }) {
  return (
    <p className="parts-line">
      <span className="library-row-parts">
        {senses.map((sense) => {
          const Icon = sense.distance ? Ruler : sense.skill ? SKILL_ICONS[sense.skill] : undefined;
          return (
            <span key={sense.label} className="whitespace-nowrap" title={sense.title}>
              {Icon && <Icon aria-hidden="true" strokeWidth={1.6} className={cn(PART_ICON, 'text-ink-secondary')} />}
              <span className="text-ink-secondary">{sense.label}</span>
              {sense.value && <> <span className="font-semibold text-ink lining-nums tabular-nums">{sense.value}</span></>}
            </span>
          );
        })}
      </span>
    </p>
  );
}

// ── Conditions ──

const KIND_INK: Readonly<Record<StateKind, string>> = { harmful: 'text-danger-ink', beneficial: 'text-success-ink', neutral: 'text-info-ink' };
const SUMMARIES = new Map(Object.entries(CONDITION_TEXTS).map(([name, { summary }]) => [conditionKey(name), summary]));

/** The conditions as a line of parts: each its state symbol in its kind's colour, a tooltip with its few words. */
export function ConditionParts({ conditions }: { conditions: readonly string[] }) {
  const states = conditions.map((name, index) => ({ ...conditionState(name), key: `${index}:${name}`, name }));
  if (states.length === 0) return <p className={TRIM}><NoFact /></p>;
  return (
    <p className="parts-line">
      <span className="library-row-parts">
        {states.map((state) => {
          const summary = SUMMARIES.get(conditionKey(state.name));
          const part = (
            <>
              <StateIcon name={state.icon} size={14} className={cn(PART_ICON, KIND_INK[state.kind])} />
              <span className="capitalize">{state.name}</span>
            </>
          );
          // The tooltip's own box is the part (index.css .parts-line > *), so its words trim as the other parts' do.
          return summary
            ? <Tooltip key={state.key} content={summary} tap className="whitespace-nowrap text-ink">{part}</Tooltip>
            : <span key={state.key} className="whitespace-nowrap text-ink">{part}</span>;
        })}
      </span>
    </p>
  );
}

/** The exhaustion level: its state symbol before the label (a tooltip says what it is), "0" muted, the level in ink. */
export const exhaustionIcon = () => <StateIcon name={conditionState('Exhaustion').icon} size={14} className={FACT_ICON} />;
export const ExhaustionValue = ({ level }: { level: number }) => (level > 0
  ? <span className="font-semibold lining-nums tabular-nums">{level}</span>
  : <NoFact><span className="lining-nums tabular-nums">0</span></NoFact>);

// ── Damage types in running words ──

const DAMAGE_WORD = new RegExp(`\\b(${DAMAGE_TYPES.join('|')})\\b`, 'gi');

/** A creature's resistances, immunities or vulnerabilities as it prints them ("bludgeoning, piercing from nonmagical attacks"): each damage type with its symbol, the rest as written. */
/** `big`: the 18 px symbol of a row's second line. */
export function DamageWords({ text, big }: { text: string; big?: boolean }) {
  return <>{text.split(DAMAGE_WORD).map((part, i) => (i % 2 === 1
    ? <span key={i} className="whitespace-nowrap"><DamageTypeIcon type={part.toLowerCase() as DamageType} size={big ? 18 : 14} className={big ? cn('mr-1 inline-block', ICON_ON_CAPS_18) : PART_ICON} />{part}</span>
    : part))}</>;
}
