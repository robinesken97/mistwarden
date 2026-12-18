// Added for Mistwarden on 2026-12-18.
// ============================================
// Step 6 of /dev/target-pick: the cast and the saves it asked for as log
// entries, in the two forms Robin approved on 16.12.:
//   narrow = the Dice tab, "Fassung 3" (name + SAVE + symbol and ability in one line, the consequence beside the dice
//            where it fits, else on a line of its own),
//   wide   = the sheet's protocol (picture 57): ring and text 264 px | dice | consequence | outcome | symbol and sum,
//            a short hairline between the columns that hold something, the same x in every entry.
// Neither form is built in the app yet (DiceResult has no consequence column): this is an ARRANGEMENT of the app's
// own parts (the row classes, RIGHT_COLUMN, TotalLine, TOTAL, the damage and state symbols, the dice boxes of
// DiceResult) after the spec, fed by a CombatEvent. The consequence symbols are placeholders (parts.tsx).
// Round 3 (Robin 18.12.): the saves of a cast are one group, indented under it on a line from the cast's ring (Z1);
// an amount shows only once the result is applied (Z3); the consequence marks stand before the number (Z4); value
// columns are centred on their own line; "Save WIS DC 15" is one line, no "vs."; the narrow form breaks every entry
// the same way (name | kind, ability, DC | dice | consequence); lines 16 px of ink apart (rules R2).
// ============================================

import type { ReactNode } from 'react';
import { Dices, Hourglass, WandSparkles } from 'lucide-react';
import DamageTypeIcon from '@/components/ui/DamageTypeIcon';
import StateIcon from '@/components/ui/StateIcon';
import { DieIcon } from '@/components/ui/DieButton';
import StatusPill from '@/components/ui/StatusPill';
import { What } from '@/components/ui/FeedLine';
import { TOTAL, TotalLine, RIGHT_COLUMN, KIND_INK } from '@/components/campaign/DiceResult';
import type { CombatConsequence, CombatCreature, CombatEvent, CombatTargetSent } from '@/utils/rules/effects/combatEvent';
import type { DamageType } from '@/utils/rules/effects/model';
import { cn } from '@/utils/cn';
import { AbilityWord, CAP, ConsequenceMark, Parts } from './parts';
import { FACTS, SPELLS, sentTo, tokenById, type SpellKey, type Viewer } from './data';

export type LogForm = 'narrow' | 'wide';
/** The list switches by its own width, never by the viewport (spec 15.12.): the wide form from 56 rem of list, the Dice tab's form under it. */
export function AutoLog({ event, spell, viewer = 'gm' }: { event: CombatEvent; spell: SpellKey; viewer?: Viewer }) {
  return (
    <div className="@container">
      <div className="@min-[56rem]:hidden"><LogList event={event} spell={spell} form="narrow" viewer={viewer} /></div>
      <div className="hidden @min-[56rem]:block"><LogList event={event} spell={spell} form="wide" viewer={viewer} /></div>
    </div>
  );
}

const LEVEL_WORD = ['', '1st', '2nd', '3rd', '4th'];

/** The dice boxes of DiceResult after its class string, at the log rule's size (R2): 20 px high, the digits 16 px like the formula. */
function DieBox({ children }: { children: ReactNode }) {
  return <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-md border border-ink/20 bg-fill px-1.5 font-mono text-base lining-nums text-ink">{children}</span>;
}
/** A line of boxes or symbols: 16 px of visible air to the line above and below, the boxes counted (rules R2, Robin 18.12.). */
const NEXT_LINE = 'mt-(--row-l2)';

// 14 px beside the 16 px name (rules 3: the middle of the capitals is shared; the fonts differ by 0.7 px in the checker's two passes, not nudged).
const KIND_WORD = cn('text-sm leading-5 font-bold uppercase tracking-[.05em] whitespace-nowrap', CAP);

/**
 * What followed for a target (for a player: no amount unless it is theirs, only the "half" mark of the defenses): the marks of half
 * and its defense FIRST (Z4), then the damage symbol and the amount, or a condition. The amount shows only once the result is applied
 * (Z3): before that the log says what will happen, not how much.
 */
function Consequences({ target, rolled, slots = false }: { target: CombatTargetSent; /** The cast's rolled sum, struck where the save or a defense changed the amount (Z4: marks, struck sum, symbol, amount). */ rolled?: number; /** The wide form's column: one fixed slot each for the marks, the symbol and the amount, each centred, so every row stands on the same x. */ slots?: boolean }) {
  const items: ReactNode[] = [];
  const hit = target.damage;
  const struck = hit && hit.applied && hit.amount !== undefined && rolled !== undefined && rolled !== hit.amount ? rolled : '';
  if (hit && slots) {
    items.push(
      <span key="damage" className="grid grid-cols-[2.5rem_1.75rem_1rem_1.75rem] items-center justify-items-center gap-x-u8 whitespace-nowrap" data-consequence="damage">
        <span className="flex items-center gap-u4">
          {hit.half && <ConsequenceMark kind="half" />}
          {(hit.defenses ?? []).map((level) => level !== 'both' && <ConsequenceMark key={level} kind={level} />)}
        </span>
        <span className={cn('text-base leading-5 lining-nums tabular-nums text-ink-muted line-through', CAP)}>{struck}</span>
        <DamageTypeIcon type={'fire' as DamageType} size={16} />
        <span className={cn('text-base leading-5 font-bold lining-nums tabular-nums text-ink', CAP)}>{hit.amount !== undefined && hit.applied ? hit.amount : ''}</span>
      </span>,
    );
  } else if (hit) {
    items.push(
      <span key="damage" className="inline-flex items-center gap-u8 whitespace-nowrap" data-consequence="damage">
        {hit.half && <ConsequenceMark kind="half" />}
        {(hit.defenses ?? []).map((level) => level !== 'both' && <ConsequenceMark key={level} kind={level} />)}
        {struck !== '' && <span className={cn('text-base leading-5 lining-nums tabular-nums text-ink-muted line-through', CAP)}>{struck}</span>}
        <DamageTypeIcon type={'fire' as DamageType} size={16} />
        {hit.amount !== undefined && hit.applied && <span className={cn('text-base leading-5 font-bold lining-nums tabular-nums text-ink', CAP)}>{hit.amount}</span>}
      </span>,
    );
  }
  for (const c of target.consequences ?? []) items.push(<ConsequenceItem key={c.kind} c={c} />);
  return <>{items}</>;
}

function ConsequenceItem({ c }: { c: CombatConsequence }) {
  if (c.kind !== 'condition') return null;
  return (
    <span className="inline-flex items-center gap-u8 whitespace-nowrap" data-consequence="condition">
      <StateIcon name={c.condition} size={16} className="text-warning-ink" />
      <span className={cn('text-base leading-5 font-bold capitalize text-ink', CAP)}>{c.condition}</span>
    </span>
  );
}

const hasConsequence = (t: CombatTargetSent) => !!t.damage || !!t.consequences?.length;

/** The outcome word (Fail, Success): bold in the kind's colour. */
function Outcome({ outcome }: { outcome: 'success' | 'fail' | 'hit' | 'miss' | null | undefined }) {
  if (!outcome) return null;
  const good = outcome === 'success';
  return <span data-outcome={outcome} className={cn('text-base leading-5 font-bold capitalize', good ? 'text-success-ink' : 'text-danger-ink', CAP)}>{outcome}</span>;
}

/**
 * The ring of an entry. A thin line joins the rings of one roll (dice log rule, 16.12.): the cast's ring reaches down to its group,
 * clipped by its own entry; its saves hang off the same line (GroupSpine).
 */
const RING = (children: ReactNode, down = false) => (
  <span aria-hidden="true" className={cn('row-ring relative', down && 'after:absolute after:left-1/2 after:top-full after:h-40 after:w-px after:-translate-x-1/2 after:bg-ink/20')}>
    <span className="grid size-full place-items-center rounded-full bg-surface-light text-ink ring-2 ring-inset ring-ink-muted">{children}</span>
  </span>
);
const ENTRY = 'group/entry overflow-clip';
/** How far a save is indented under its cast (Z1): to the cast's text column, as opened row details (rules 2), from the row tokens. */
const INDENT = 'pl-[calc(var(--row-ring)+var(--row-lead-gap))]';
/** The cast's line through its group: down the whole entry (to the ring's middle in the last one), an arm to the save's ring. */
const GroupSpine = () => (
  <>
    <span aria-hidden="true" className="absolute left-[calc(var(--row-ring)/2)] top-0 h-full w-px bg-ink/20 group-last/entry:h-1/2" />
    <span aria-hidden="true" className="absolute left-[calc(var(--row-ring)/2)] top-1/2 h-px w-[calc(var(--row-ring)/2+var(--row-lead-gap))] bg-ink/20" />
  </>
);

const COLUMNS = '[--roll-total:2ch] [--roll-slot:1]';
/** One width for each column of the wide form, the same x in every entry: ring + text, dice (the rest), consequence, outcome, symbol + sum. A save's text column is 2 rem narrower: its indent. */
const WIDE_REST = 'minmax(9rem,1fr) 9rem 8.5rem 5.5rem';
const wideGrid = (indented: boolean) => `var(--row-ring) minmax(0,${indented ? 'calc(16.5rem - var(--row-ring) - var(--row-lead-gap))' : '16.5rem'}) ${WIDE_REST}`;
/** A column's hairline at its left, as tall as the entry's text block (rules 2, R19), 16 px of air to its content. */
const SEP = 'relative self-stretch pl-4 before:absolute before:left-0 before:inset-y-0 before:w-px before:bg-ink/12';
/** A value column: its content centred on the column's own line (rules 2, Robin 18.12.). */
const VALUE = cn(SEP, 'flex items-center justify-center');

/** What a viewer may see of an entry: the GM all of it; a player the DC only on their own save or own cast. */
const owns = (viewer: Viewer, tokenId: string) => viewer === 'gm' || tokenById(tokenId).controlledBy === `u-${viewer}`;

const D6 = <DieIcon face={6} size={14} className="shrink-0" />;

interface CastProps { spell: SpellKey; event: CombatEvent; form: LogForm; viewer?: Viewer }

export function CastEntry({ spell, event, form, viewer = 'gm' }: CastProps) {
  const s = SPELLS[spell];
  // The DC of a cast is its caster's own (the sheet); everyone else is not sent it.
  const dc = owns(viewer, event.actor!.tokenId) ? s.dc : null;
  // The caster's damage roll is public: every player sees the formula, the dice and the sum as the server sends them. Per-target amounts stay on a target whose HP the viewer may read.
  const mine = true;
  const total = event.damage?.total;
  // Z3: until the DM applies the result, the log says so once, on the cast.
  const pending = event.stage === 'resolved';
  const dice = mine ? (s.damage?.dice ?? []) : [];
  const wide = form === 'wide';
  const lines = (
    <>
      <div className="row-title text-base"><span className={CAP}><span className="font-semibold text-brand-ink">Maren</span></span></div>
      <div className={cn('row-line [overflow-wrap:anywhere]', 'text-base')}>
        casts <WandSparkles aria-hidden="true" strokeWidth={1.6} className="mr-1 inline-block size-4 [vertical-align:calc(.35em-7px)] text-ink" />
        <What>{s.name}</What>
      </div>
      <div className="row-line text-sm"><Parts parts={[`${LEVEL_WORD[s.slot]} level`, dc !== null && `DC ${dc}`, <AbilityWord key="a" ability={s.ability as 'dex' | 'wis'} />]} /></div>
      {pending && <div className="row-line text-sm text-ink-muted">Not applied yet</div>}
    </>
  );
  const dicebox = (
    <div className="flex flex-wrap items-center gap-u4">
      {dice.map((d, i) => <DieBox key={i}>{d}</DieBox>)}
      {dice.length === 0 && <span className="text-sm text-ink-muted">No damage rolled</span>}
    </div>
  );
  const formula = s.damage && mine && (
    <span className={cn('inline-flex items-center gap-u4 text-base leading-5 text-ink-muted lining-nums', CAP)}>
      {D6}{s.damage.expression}<DamageTypeIcon type={s.damage.type} size={14} />
    </span>
  );
  const totalNode = total !== undefined ? <TotalLine type={s.damage?.type}><span className={TOTAL}>{total}</span></TotalLine> : null;
  if (wide) {
    return (
      <li data-log-entry="cast" className={cn('row row-lead', ENTRY, COLUMNS)} style={{ gridTemplateColumns: wideGrid(false), columnGap: '1rem' }}>
        {RING(<WandSparkles className="size-5 text-brand-ink" aria-hidden="true" />, true)}
        <div className="row-text">{lines}</div>
        <div className={cn(SEP, 'flex flex-col justify-center gap-(--row-l2)')}>{mine && dicebox}{formula}</div>
        <div aria-hidden="true" />
        <div aria-hidden="true" />
        {totalNode ? <div className={VALUE}><span className={RIGHT_COLUMN}>{totalNode}</span></div> : <div aria-hidden="true" />}
      </li>
    );
  }
  return (
    <li data-log-entry="cast" className={cn('row row-lead', ENTRY, COLUMNS)}>
      {RING(<WandSparkles className="size-5 text-brand-ink" aria-hidden="true" />, true)}
      <div className="row-text">
        {lines}
        {/* The boxes on a line of their own, the formula under them, so every cast breaks the same way. */}
        {mine && <div className={NEXT_LINE}>{dicebox}</div>}
        {formula && <div className="mt-(--row-l2)">{formula}</div>}
      </div>
      {totalNode && <span className="row-trail"><span className={RIGHT_COLUMN}>{totalNode}</span></span>}
    </li>
  );
}

/** "1d20 +3" after the rolled face: the d20 symbol, the die's face, the modifier. */
function D20Term({ bonus }: { bonus: number }) {
  return <span className={cn('inline-flex items-center gap-u4 text-base leading-5 text-ink-muted lining-nums', CAP)}><DieIcon face={20} size={14} className="shrink-0" />1d20 {bonus < 0 ? `-${-bonus}` : `+${bonus}`}</span>;
}

/** "SAVE [symbol] DEX DC 15": the kind word, the ability, and the DC where the viewer may see it, inline on one baseline. */
function SaveKind({ ability, dc }: { ability: 'dex' | 'wis'; dc: number | null }) {
  return (
    <div className="row-line text-base text-ink-secondary">
      <span className={cn(KIND_WORD, KIND_INK.save?.text)}>Save</span>{' '}<AbilityWord ability={ability} />{dc !== null && <>{' '}<span className="whitespace-nowrap text-ink">DC {dc}</span></>}
    </div>
  );
}

/** One target's save, from the stored event as `viewer` is sent it: indented under its cast, on the cast's line (Z1). */
export function SaveEntry({ spell, target, form, viewer = 'gm', rolled }: { spell: SpellKey; target: CombatTargetSent; form: LogForm; viewer?: Viewer; rolled?: number }) {
  const s = SPELLS[spell];
  const id = (target.creature as CombatCreature).tokenId;
  const bonus = s.ability === 'dex' ? FACTS[id].dexBonus : FACTS[id].wisBonus;
  const roll = target.roll;
  const wide = form === 'wide';
  const ability = s.ability as 'dex' | 'wis';
  const name = <div className="row-title text-base"><span className={CAP}><span className="font-semibold text-brand-ink">{target.creature.name}</span></span></div>;
  const kind = <SaveKind ability={ability} dc={owns(viewer, id) ? s.dc : null} />;
  // A player is sent an NPC target's outcome only: no die, no bonus, no total.
  const dice = roll && (
    <div className="flex flex-wrap items-center gap-x-u12 gap-y-(--row-l2)">
      <span className="inline-flex items-center gap-u4"><DieBox>{roll.face}</DieBox></span>
      <D20Term bonus={bonus} />
    </div>
  );
  const sum = roll ? <span className={RIGHT_COLUMN}><TotalLine><span className={TOTAL}>{roll.total}</span></TotalLine></span> : null;
  const ring = RING(<Dices className="size-5 text-accent-ink" aria-hidden="true" />);
  const entry = cn('row row-lead relative', ENTRY, COLUMNS, INDENT);
  if (wide) {
    return (
      <li data-log-entry="save" data-target={id} className={entry} style={{ gridTemplateColumns: wideGrid(true), columnGap: '1rem' }}>
        <GroupSpine />
        {ring}
        <div className="row-text">{name}{kind}</div>
        {dice ? <div className={cn(SEP, 'flex items-center')}>{dice}</div> : <div aria-hidden="true" />}
        {hasConsequence(target) ? <div className={cn(VALUE, 'flex-col gap-(--row-l2)')}><Consequences target={target} rolled={rolled} slots /></div> : <div aria-hidden="true" />}
        <div className={VALUE}><Outcome outcome={target.outcome} /></div>
        {sum ? <div className={VALUE}>{sum}</div> : <div aria-hidden="true" />}
      </li>
    );
  }
  return (
    <li data-log-entry="save" data-target={id} className={entry}>
      <GroupSpine />
      {ring}
      <div className="row-text">
        {name}
        {kind}
        {dice && <div className={NEXT_LINE}>{dice}</div>}
        {/* The consequence always on a line of its own, so every entry breaks the same way (Robin 18.12., 06e). */}
        {hasConsequence(target) && <div className={cn(NEXT_LINE, 'flex items-center gap-u12')}><Consequences target={target} rolled={rolled} /></div>}
      </div>
      <span className="row-trail">
        {/* Beside the total from 384 px of list; under it on a narrower list (the iPad's Dice tab is 351), in the total's own column so its word and the sum stand on one centre line. */}
        <span className={cn('flex items-center gap-u12', roll && '@max-[24rem]:hidden')}>
          <Outcome outcome={target.outcome} />
          {sum}
        </span>
        {roll && (
          <span className="hidden @max-[24rem]:block">
            <span className={RIGHT_COLUMN} style={{ minWidth: '5.5rem' }}>
              <TotalLine><span className={TOTAL}>{roll.total}</span></TotalLine>
              <span className="text-center"><Outcome outcome={target.outcome} /></span>
            </span>
          </span>
        )}
      </span>
    </li>
  );
}

/** A player's own save that has not been rolled: the DC is theirs to see (the only place a player sees it), the roll is theirs to make. */
export function PendingSaveEntry({ spell, tokenId, viewer = 'gm' }: { spell: SpellKey; tokenId: string; viewer?: Viewer }) {
  const s = SPELLS[spell];
  return (
    <li data-log-entry="pending" data-target={tokenId} className={cn('row row-lead relative', ENTRY, COLUMNS, INDENT)}>
      <GroupSpine />
      {RING(<Dices className="size-5 text-accent-ink" aria-hidden="true" />)}
      <div className="row-text">
        <div className="row-title text-base"><span className={CAP}><span className="font-semibold text-brand-ink">{tokenById(tokenId).name}</span></span></div>
        <SaveKind ability={s.ability as 'dex' | 'wis'} dc={owns(viewer, tokenId) ? s.dc : null} />
      </div>
      <span className="row-trail"><StatusPill size="md" tone="muted" icon={Hourglass}>Waiting</StatusPill></span>
    </li>
  );
}

/** The entries of a cast in order: the cast, then a save per target, as `viewer` is sent it. */
export function LogList({ event, spell, form, viewer = 'gm' }: { event: CombatEvent; spell: SpellKey; form: LogForm; viewer?: Viewer }) {
  const sent = sentTo(event, viewer);
  return (
    // Rules R2: 16 px of ink between an entry's lines and to its hairlines.
    <ul className={cn('row-list [--row-air:1rem] [--row-l2:1rem]', form === 'narrow' && '@container')} aria-label={`Rolls of ${event.spell?.name}`}>
      <CastEntry spell={spell} event={event} form={form} viewer={viewer} />
      {sent.targets.map((t) => t.outcome === null
        ? <PendingSaveEntry key={(t.creature as CombatCreature).tokenId} spell={spell} tokenId={(t.creature as CombatCreature).tokenId} viewer={viewer} />
        : <SaveEntry key={(t.creature as CombatCreature).tokenId} spell={spell} target={t} form={form} viewer={viewer} rolled={event.damage?.total} />)}
    </ul>
  );
}
