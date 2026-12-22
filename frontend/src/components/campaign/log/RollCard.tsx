// Added for Mistwarden on 2026-12-22.
// One roll of the log as a card: what was rolled and, at the right, what it came to. An attack and its damage are one card.
// The dice, the formula, the sums by type and the card's own time are behind a press on it; its words can be selected.

import { useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { motion } from 'framer-motion';
import { ChevronDown, Dices, Heart } from 'lucide-react';
import { Formula, ModeMark, RerollNote, RIDER_TERM, RolledBoxes, rollWords, stamp } from '@/components/campaign/DiceResult';
import { StatusPill } from '@/components/ui';
import DamageTypeIcon, { damageTypeName } from '@/components/ui/DamageTypeIcon';
import { ICON_ON_CAPS_16 } from '@/components/ui/DcPart';
import { DieIcon } from '@/components/ui/DieButton';
import DiceFold, { FOLD_AT } from '@/components/ui/DiceFold';
import ItemKindIcon from '@/components/ui/ItemKindIcon';
import { What, Who } from '@/components/ui/FeedLine';
import { CastSymbol } from '@/components/ui/SpellAndLevel';
import { isRangedWeapon, spellMarkOf, spellOwnSymbol } from '@/utils/libraryRowContent';
import { srdWeaponByName } from '@/utils/rules/effects/attacks';
import { dieForExpression } from '@/utils/rollFormula';
import { autoFailed, critText, damageTermTypes, displayExpression, keptD20, KIND_WORD, rollKindLabel, rollMode, rollParts, splitReason, type RollKind } from '@/utils/rollKinds';
import { damageByType } from '@/utils/rules/effects/damageParts';
import { cn } from '@/utils/cn';
import type { DiceRolledEvent } from '@/types';
import { CAP, CARD, CritDie, Figure } from './parts';

export interface RollCardProps {
  roll: DiceRolledEvent;
  /** The damage roll of an attack (a further one of the same attack is a card of its own). */
  damage?: DiceRolledEvent;
  /** Set where the roll is someone else's than the head of its group says. */
  who?: string;
  /** The roll's name is one the players are not sent, and no head over it says so. */
  hidden?: boolean;
  userId: string | undefined;
  rollerIsGM: boolean;
}

/** What one roll says about itself. */
function read(roll: DiceRolledEvent) {
  const { kind, label } = rollKindLabel(roll);
  const what = splitReason(label, roll.purpose);
  return { kind, label, reason: what.reason, ...rollParts(kind, what.what) };
}

const diceCount = (roll: DiceRolledEvent) => (Array.isArray(roll.breakdown?.rolls) ? roll.breakdown.rolls : []).reduce((n, g) => n + (g.type === 'dice' ? g.results?.length ?? 0 : 0), 0);
/** The formula of a roll: none for an automatic failure or a flat number. */
function formulaOf(roll: DiceRolledEvent): string | null {
  const text = autoFailed(roll.purpose) ? '' : displayExpression(roll.expression, roll.breakdown);
  return text && !/^-?\d+$/.test(text) ? text : null;
}

const NAME_ICON = 'size-4 shrink-0 text-brand-ink';
/**
 * The die the roll is made of; a heart for healing; for an attack the inventory's weapon symbol by the name (a bow for a ranged one, else
 * the sword), and the spell's for a spell attack: a name that is no SRD weapon's and has a spell's symbol, or "Spell attack" itself.
 */
function DeedIcon({ roll, kind, name }: { roll: DiceRolledEvent; kind: RollKind | null; name: string }) {
  if (kind === 'attack') {
    if (!srdWeaponByName(name) && (spellOwnSymbol(name) || spellMarkOf(name) || /spell attack/i.test(name))) return <CastSymbol name={name} className="size-4 shrink-0" />;
    return <ItemKindIcon kind={isRangedWeapon({ name }) ? 'bow' : 'weapon'} size={16} className="text-brand-ink" />;
  }
  if (kind === 'heal') return <Heart aria-hidden="true" strokeWidth={1.8} className={NAME_ICON} />;
  const face = dieForExpression(displayExpression(roll.expression, roll.breakdown));
  return face === null ? <Dices aria-hidden="true" strokeWidth={1.8} className={NAME_ICON} /> : <DieIcon face={face} size={16} className="shrink-0 text-brand-ink" />;
}

// A line is as tall as its words; a 16px icon on it rises over them, so the lines below keep their air.
const ICONS_ON_LINE = '[&_:is(svg,img,[aria-hidden=true])]:my-[calc((1cap-1rem)/2)]';

/** A roll as its proof: its name where the card holds more than one, its boxes, the formula and a line per damage type. */
function DiceBlock({ roll, title }: { roll: DiceRolledEvent; title?: string }) {
  const { kind } = rollKindLabel(roll);
  const formula = formulaOf(roll);
  const boxes = <RolledBoxes roll={roll} kind={kind} />;
  const count = diceCount(roll);
  const sums = (damageByType(roll) ?? []).filter((s) => s.type);
  return (
    <div data-dice-block className="flex flex-col gap-u16">
      {/* The 16 px under a word count to its descender (the g of "Damage"), as above to the die symbol of "to hit". */}
      {title && <span className={cn('text-base leading-5 font-semibold text-brand-ink', CAP, /[gjpqy]/.test(title) && 'mb-[.1875rem]')}>{title}</span>}
      {(count > 0 || formula) && (
        <div className="flex flex-wrap items-center gap-x-u12 gap-y-u8">
          {count > FOLD_AT ? <DiceFold count={count} face={null}>{boxes}</DiceFold> : boxes}
          {formula && <span data-dice-line="expr" className={cn('min-w-0 text-base leading-5 text-ink-muted lining-nums [overflow-wrap:anywhere]', CAP)}><Formula text={formula} types={damageTermTypes(roll)} /></span>}
        </div>
      )}
      {sums.length > 1 && sums.map(({ type, amount }) => (
        <span key={type} data-dice-sum={type} className="flex items-center gap-u8 text-sm leading-5 text-ink-muted">
          <DamageTypeIcon type={type!} size={16} />
          <span className={cn('font-bold text-ink lining-nums', CAP)}>{amount}</span>
          <span className={CAP}>{damageTypeName(type!).toLowerCase()}</span>
        </span>
      ))}
    </div>
  );
}

export default function RollCard({ roll, damage, who, hidden = false, userId, rollerIsGM }: RollCardProps) {
  const [open, setOpen] = useState(false);
  const card = useRef<HTMLDivElement>(null);
  // The newest card stands at the log's lower edge: opened there its dice would come out of sight.
  useLayoutEffect(() => { if (open) card.current?.scrollIntoView?.({ block: 'nearest' }); }, [open]);

  const own = read(roll);
  const { kind } = own;
  const rolls = damage ? [roll, damage] : [roll];
  const reads = rolls.map(read);
  const attack = kind === 'attack';
  const { subject, attribution, shownRoller, secretTitle, secretWhose } = rollWords(roll, userId !== undefined && userId === roll.userId, rollerIsGM);
  const shownWho = who ?? (hidden ? subject : undefined);
  const mode = rollMode(roll.breakdown);
  const secret = rolls.some((r) => r.secret);
  const failed = autoFailed(roll.purpose);

  const name = own.what || (kind && kind !== 'custom' ? KIND_WORD[kind] : displayExpression(roll.expression, roll.breakdown));
  // "Perception check", not "Initiative initiative"; an attack's name says it alone, a heal's number does.
  const word = kind && kind !== 'custom' && kind !== 'attack' && kind !== 'heal' && !name.toLowerCase().includes(KIND_WORD[kind].toLowerCase()) ? KIND_WORD[kind].toLowerCase() : null;
  const at = reads.find((r) => r.at)?.at;
  const reason = reads.find((r) => r.reason)?.reason;

  // What is at the right: the damage (the healing) where there is one, else the roll's own number. One roll's number, never a sum of several.
  const dealt = attack ? damage : kind === 'damage' || kind === 'heal' ? roll : undefined;
  const types = [...new Set((dealt ? damageByType(dealt) ?? [] : []).flatMap((s) => (s.type ? [s.type] : [])))];
  const heal = !!dealt && rollKindLabel(dealt).kind === 'heal';
  // Types a damage roll names that the sums do not know stand in the name's line.
  const namedOnly = types.length === 0 && !heal ? [...new Set(reads.flatMap((r) => r.damageTypes ?? []))] : [];
  const d20 = keptD20(roll.breakdown);
  const face = attack ? (roll.critical || d20 === 20 ? 20 : d20 === 1 ? 1 : null) : critText(kind, roll.breakdown)?.face ?? null;
  const ownSymbol = face ? <CritDie face={face} attack={attack} /> : <Dices aria-hidden="true" strokeWidth={1.8} className="size-4 text-ink-muted" />;

  // Keyed apart: the damage arriving is a new node, which the log's live region reads out.
  const figure = dealt ? (
    <Figure
      key="dealt"
      symbol={heal ? <Heart aria-hidden="true" strokeWidth={2} className="size-4 text-success-ink" />
        : types.length > 0 ? types.map((type) => <DamageTypeIcon key={type} type={type} size={16} named />)
          : ownSymbol}
      value={<><span className="sr-only">= </span>{dealt.result}</>}
      word={heal ? 'healing' : types.length > 0 && types.length <= 2 ? types.map((t) => damageTypeName(t).toLowerCase()).join('\u00a0+ ') : undefined}
    />
  ) : (
    <Figure key="own" symbol={ownSymbol} value={<><span className="sr-only">= </span>{roll.result}</>} word={attack ? 'to\u00a0hit' : undefined} />
  );

  const terms = reads.flatMap((r) => r.terms);
  const part = (children: ReactNode) => <span className={cn('text-ink-muted', CAP)}>{children}</span>;

  // A press anywhere on the card opens it (every card: its own time is in there); not one on a tooltip or another control, nor the end of a
  // text selection (a pointer's press: the keyboard's, detail 0, opens whatever is selected).
  const press = (e: MouseEvent<HTMLDivElement>) => {
    const target = e.target as Element;
    const control = target.closest('button, [tabindex]');
    const other = control && e.currentTarget.contains(control) && !control.hasAttribute('data-card-toggle');
    if (!e.currentTarget.contains(target) || other || (e.detail > 0 && window.getSelection()?.toString())) return;
    setOpen((o) => !o);
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: -10, scale: 0.95 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.3, ease: 'easeOut' }}
      data-dice-card
      className={CARD}
    >
      {/* The keyboard's way is the button below, whose press bubbles here. */}
      <div ref={card} onClick={press} className="group relative cursor-pointer py-4">
        <button
          type="button"
          data-card-toggle
          aria-expanded={open}
          aria-label={`${subject}, ${name}, ${open ? 'hide' : 'show'} the dice`}
          className={cn('absolute -inset-x-2 top-1 bottom-1 rounded-lg transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand', !open && 'group-hover:bg-fill')}
        />
        <div className="relative">
          {/* 8, not 12: at 360 px "Secret" and the chevron stay on the name's line, the figure's own slot pads the rest. */}
          <div className="flex items-center gap-u8">
            <div className="flex min-w-0 flex-1 flex-col gap-u16">
              {!shownWho && <span className="sr-only">{subject}</span>}
              {attribution && <span className="sr-only">{attribution}</span>}
              <div data-dice-line="name" className={cn('flex min-h-[1cap] flex-wrap items-center gap-x-u8 gap-y-u16 text-base leading-5', ICONS_ON_LINE)}>
                <DeedIcon roll={roll} kind={kind} name={name} />
                {shownWho && <span className={CAP}><Who>{shownWho}</Who>{hidden && <span className="text-ink-muted">{'\u00a0'}(hidden)</span>}</span>}
                <span className={cn('min-w-0 [overflow-wrap:anywhere]', CAP)}><What>{name}</What>{word && <>{' '}<span className="text-ink-muted">{word}</span></>}</span>
                {at && part(at.replace(/ level$/, '\u00a0level'))}
                {reason && part(reason)}
                {namedOnly.map((type) => (
                  <span key={type} className="flex items-center gap-u4 text-ink-muted"><DamageTypeIcon type={type} size={16} /><span className={CAP}>{damageTypeName(type).toLowerCase()}</span></span>
                ))}
                {mode && <ModeMark mode={mode} />}
                {/* The pill and the chevron wrap together: a chevron alone on a line reads as a row of its own. */}
                <span className="flex items-center gap-u8 empty:hidden">
                  {secret && (
                    <span title={secretTitle} className="flex h-[1cap] items-center">
                      <StatusPill tone="brand">Secret{secretWhose && <span className="sr-only">{secretWhose}</span>}</StatusPill>
                    </span>
                  )}
                  {shownRoller && <span aria-hidden="true" data-roller className={cn('text-sm text-ink-muted', CAP)}>{shownRoller}</span>}
                  <ChevronDown aria-hidden="true" strokeWidth={2} className={cn('size-4 shrink-0 text-ink-muted transition-transform', open && 'rotate-180')} />
                </span>
              </div>
              {attack && dealt && (
                <div data-dice-line="to-hit" className={cn('text-sm leading-5 text-ink-muted lining-nums', CAP, open && 'mb-[.15625rem]')}>
                  {face ? <CritDie face={face} attack className={cn('mr-1', ICON_ON_CAPS_16, 'size-4')} />
                    : <Dices aria-hidden="true" strokeWidth={1.8} className={cn('mr-1 inline-block size-4', ICON_ON_CAPS_16)} />}
                  <b className="font-semibold text-ink">{roll.result}</b> to hit
                </div>
              )}
              {failed && <div data-dice-autofail className={cn('text-sm leading-5 font-bold text-danger-ink', CAP)}>Automatic failure</div>}
              {terms.length > 0 && (
                <div data-dice-terms className="flex flex-wrap gap-u8">
                  {terms.map((term, i) => {
                    // A rider's die ("Hunter's Mark +1d6") as its die beside the name, not as text.
                    const rider = term.text.match(RIDER_TERM);
                    const riderFace = rider ? dieForExpression(rider[2]) : null;
                    return rider && riderFace !== null
                      ? <StatusPill key={i} size="md" tone={term.tone} icon={<DieIcon face={riderFace} size={14} label={rider[2]} className="shrink-0" />}>{rider[1]}</StatusPill>
                      : <StatusPill key={i} size="md" tone={term.tone}>{term.text}</StatusPill>;
                  })}
                </div>
              )}
              {rolls.map((r, i) => <RerollNote key={r.id ?? i} roll={r} label={reads[i].label} />)}
            </div>
            {figure}
          </div>
          {open && (
            <div data-dice className="mt-u16 flex flex-col gap-u16">
              {rolls.map((r, i) => (diceCount(r) > 0 || formulaOf(r) !== null) && <DiceBlock key={r.id ?? i} roll={r} title={rolls.length > 1 ? (i === 0 ? 'To hit' : 'Damage') : undefined} />)}
              <div data-dice-time className={cn('text-sm leading-5 text-ink-muted', CAP)}>{stamp(roll.timestamp)}</div>
            </div>
          )}
        </div>
      </div>
    </motion.div>
  );
}
