// Added for Mistwarden on 2026-12-23.
// SheetRow: ui/Row (ring, title, second line, trailing) with what the sheet's tabs add and the log's opened row
// does not share: a mark for the action type on the ring, a dice line, and an opened state (lighter surface, lilac
// edge, facts, text, source). Values: nacht/skizzen/bogen-zustaende (.row, .opn, .det). Controlled: the tab holds
// which row is open (TabProps.openRow).

import { Fragment, useId, useLayoutEffect, useRef, type HTMLAttributes, type ReactElement, type Ref, type ReactNode } from 'react';
import { ChevronDown, ChevronRight, Hourglass } from 'lucide-react';
import Button, { type ButtonProps } from '@/components/ui/Button';
import { Row } from '@/components/ui/Row';
import Tooltip from '@/components/ui/Tooltip';
import TurnSymbol from '@/components/sheet-head/TurnSymbol';
import { SKETCH_LINE } from '@/components/sheet-head/InkIcon';
import { RING_TONE, type RingKind } from '@/utils/spellKinds';
import { cn } from '@/utils/cn';

export type ActionMark = 'bonus' | 'reaction' | 'long';

export interface SheetFact {
  icon?: ReactNode;
  label: string;
  value: ReactNode;
}

export interface SheetDetails {
  /** "3rd-level evocation". */
  school?: ReactNode;
  facts?: SheetFact[];
  text?: ReactNode;
  /** "At Higher Levels". */
  higher?: ReactNode;
  /** What is pressed, with what it needs said: first under the row's lines, before the facts. */
  first?: ReactNode;
  /** What follows the facts (an item's place and text, a use), above the source. */
  actions?: ReactNode;
  source?: string;
  /** Fields of the row's own across the full width, in place of everything above (the period editor). */
  body?: ReactNode;
}

export interface SheetRowProps {
  /** The 40 px ring's symbol. */
  symbol: ReactNode;
  /** `symbol` is a whole 40 px disc of its own (a creature's token or picture): no ring round it. */
  bare?: boolean;
  /** What the ring says: helps, harms or neutral, concentration lilac; none, a plain line. */
  tone?: RingKind;
  /** Pressed, its target still to be chosen: the row stands on the fill, as an attack's does (AttackBlock). */
  aiming?: boolean;
  /** The mark at the ring's lower right: a bonus action, a reaction or a longer casting time, never a plain action. */
  mark?: ActionMark;
  title: string;
  /** The title button's name where the title alone does not tell two rows apart. */
  titleLabel?: string;
  /** The name does something else than open the row (it starts an attack): how the row opens, said on hover and focus. */
  openHint?: string;
  /** What is wrong with it (an item's): one badge on the ring, its tooltip lists them. It takes the mark's place. */
  warnings?: string[];
  /** The second line's parts, split by short hairlines. */
  parts?: ReactNode[];
  /** The line of dice under it. */
  dice?: ReactNode;
  /** Status pills under the second line (StatusPill size md), as ui/EffectRow has them. */
  chips?: ReactNode;
  /** A button (SheetRowButton), a switch or a value, never inside the title's button. */
  trailing?: ReactNode;
  /** What stands under the row and belongs to it (an attack's dice and switches): inside the opened surface, above its details. */
  children?: ReactNode;
  /** Spent or out of reach: ring and trailing control at .42. */
  dim?: boolean;
  /** With details and `onToggle` the whole row opens. */
  details?: SheetDetails;
  open?: boolean;
  onToggle?: () => void;
  /** A chevron at the row's end, pointing down while it is open; it opens the row like the rest of it (no `trailing` beside it). */
  chevron?: boolean;
  /** The key of its list's menu (useRowMenu): right click, long press and the context menu key on the row open it. */
  menuKey?: string;
  /** For the row's outer box: a mark on it, or the hold that opens a row whose name starts an action. */
  rowProps?: HTMLAttributes<HTMLDivElement>;
}

const MARK_LABEL: Record<ActionMark, string> = { bonus: 'Bonus action', reaction: 'Reaction', long: 'Longer casting time' };

const TRIM = '[text-box:trim-both_cap_alphabetic]';
// A fact's symbol is 1.6 px of line at any size; the sketches draw the casting time's clock thinner, 1.75 units scaled with it.
const FACT = 'flex h-5 items-center gap-1.5 whitespace-nowrap text-ink-muted [&>svg]:size-3.5 [&>svg]:[stroke-width:1.6] [&>svg>*]:[vector-effect:non-scaling-stroke] [&>svg.lucide-clock]:[stroke-width:1.75] [&>svg.lucide-clock>*]:[vector-effect:none]';
// The plus between two dice groups is bold ink here, 4 px after the symbol and a plain space before its dice (sketch `also`);
// DiceTerm's muted one with more air belongs to the roll rows.
const PLUS = '[&_[data-plus-gap]]:[word-spacing:calc(.25rem-.276em)] [&_[data-plus-in]]:font-bold [&_[data-plus-in]]:text-ink [&_[data-plus-in]]:[word-spacing:normal]';
// The value's capitals stand where the label's do, which is trimmed and centred on 20 px.
const VALUE = cn(TRIM, 'block supports-[text-box:trim-both_cap_alphabetic]:py-[calc((1.25rem-1cap)/2)]');

// Static: the button's ::after has to go on covering the row, and the bubble stands under the row.
const hinted = (hint: string | undefined, button: ReactElement) => (hint ? <Tooltip className="static! block! min-w-0" side="bottom" content={hint}>{button}</Tooltip> : button);

// A text block taller than the ring (a wrapped name or second line) has nothing to centre in: marked, index.css keeps 12 px of
// ink under its last line's symbols too, which reach 4 px under the baseline.
function useTallText() {
  const parts = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = parts.current;
    const text = el?.closest<HTMLElement>('.row-text');
    const ring = text?.previousElementSibling as HTMLElement | null | undefined;
    if (!el || !text || !ring || typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(() => el.toggleAttribute('data-tall', text.offsetHeight > ring.offsetHeight));
    watch.observe(text);
    return () => watch.disconnect();
  });
  return parts;
}

/** The row's one button: 72 px wide, 44 high (sketch .btn.w). */
export function SheetRowButton({ className, ...rest }: ButtonProps & { ref?: Ref<HTMLButtonElement> }) {
  return <Button type="button" variant="soft" className={cn('w-18 px-0! text-sm', className)} {...rest} />;
}

export default function SheetRow({ symbol, bare, tone, mark, title, titleLabel, openHint, warnings, parts, dice, chips, trailing, dim, details, open, onToggle, chevron, children, menuKey, rowProps, aiming }: SheetRowProps) {
  const panel = useId();
  const line = useTallText();
  const opens = !!details && !!onToggle;
  const shown = opens && !!open;
  const Chevron = shown ? ChevronDown : ChevronRight;
  // The 2 px round a disc on the ring, in the card's colour (sketch .am).
  const discRing = shown ? 'shadow-[0_0_0_2px_var(--color-fill)]' : 'shadow-[0_0_0_2px_var(--color-surface)]';
  return (
    <div
      data-row-item=""
      data-open={shown || undefined}
      data-aiming={aiming || undefined}
      data-menu={menuKey}
      {...rowProps}
      className={cn(
        PLUS,
        aiming && !shown && 'mx-[-0.5rem] mt-2 [.group-head+&]:mt-3 mb-1 [&_.row-trail]:-my-0.5 rounded-xl bg-fill px-2 [&_button]:[--color-fill:var(--color-fill-on)] [&>:first-child]:border-t-0! [&+[data-row-item]>:first-child]:border-t-0!',
        // The row's own hairline is gone inside the opened surface and under it (index.css ROWS draws them between items).
        shown && '[&_[role=switch][aria-checked=false]>span]:bg-[color-mix(in_srgb,var(--color-ink)_10%,var(--color-fill-on))] mx-[-0.5rem] mt-1 mb-2 [.group-head+&]:mt-4 [.group-head+[data-attack-entry]>&:first-child]:mt-3 [.row-group>&:last-child]:mb-7 rounded-xl bg-fill-on px-2 pb-3 [&_button]:[--color-fill:color-mix(in_srgb,var(--color-ink)_10%,var(--color-fill-on))] [&_button]:[--color-hover:color-mix(in_srgb,var(--color-ink)_16%,var(--color-fill-on))] shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--color-brand-ink)_50%,transparent)] [&>:first-child]:border-t-0! [&+[data-row-item]>:first-child]:border-t-0!',
        rowProps?.className,
      )}
    >
      <Row
        className={cn(opens && 'relative', opens && !chevron && '[&>.row-trail]:relative [&>.row-trail]:z-10', shown && 'min-h-0! pt-2.5! pb-0!', dim && '[&>.row-trail]:opacity-[.42] [&_.row-title]:text-ink-muted')}
        lead={
          <span className="relative grid size-10">
            {bare ? symbol : <span className={cn('grid size-10 place-items-center rounded-full border-[1.5px] [&>svg]:size-5', tone ? RING_TONE[tone] : 'border-ink/22 text-ink-secondary', dim && 'opacity-[.42]')}>{symbol}</span>}
            {!!warnings?.length && (
              <span className="absolute -right-[2.5px] -bottom-[2.5px] z-10 flex">
                <Tooltip content={warnings.join('\n')} tap>
                  <span role="img" aria-label={`Warning: ${warnings.join(' ')}`}
                    className={cn('grid size-4.5 place-items-center rounded-full bg-warning-ink text-xs font-bold text-[rgb(40_24_0)] light:text-surface', discRing)}>
                    !
                  </span>
                </Tooltip>
              </span>
            )}
            {mark && !warnings?.length && (
              <span className="absolute -right-[4.5px] -bottom-[4.5px] z-10 flex">
                <Tooltip content={`${MARK_LABEL[mark]}.`}>
                  <span role="img" aria-label={MARK_LABEL[mark]}
                    className={cn('grid size-4.5 place-items-center rounded-full text-brand-ink [&_svg]:size-3!', SKETCH_LINE, dim && '[&_svg]:opacity-[.42]', shown ? 'bg-fill' : 'bg-surface', discRing)}>
                    {mark === 'long' ? <Hourglass aria-hidden="true" /> : <TurnSymbol slot={mark} size={16} />}
                  </span>
                </Tooltip>
              </span>
            )}
          </span>
        }
        title={opens ? (
          // Its ::after covers the row, so a press anywhere but on the trailing control opens it. A button's lines are not trimmed
          // by the title round it: it trims its own, or a name over two lines grows up into the row above.
          // The finger's size is the row's, so the 44 px of `touch-fingers` and `finger-controls` stay off the words.
          hinted(openHint, <button type="button" aria-expanded={shown} aria-controls={shown ? panel : undefined} onClick={onToggle} aria-label={titleLabel} aria-keyshortcuts={openHint && 'Shift+Enter'}
            className={cn(TRIM, 'block min-h-0! min-w-0! text-left outline-hidden after:absolute after:inset-0 after:rounded-lg focus-visible:after:outline-2 focus-visible:after:outline-brand')}>
            {title}
          </button>)
        ) : title}
        line={parts?.length || dice || chips ? (
          <>
            {!!parts?.length && <span ref={line} className="library-row-parts">{parts.map((part, i) => <span key={i}>{part}</span>)}</span>}
            {dice && <span className="mt-2.5 block text-ink">{dice}</span>}
            {chips && <span className="mt-1.5 flex gap-1.5">{chips}</span>}
          </>
        ) : undefined}
        trailing={chevron ? <Chevron aria-hidden="true" className="size-5 text-ink-secondary" /> : trailing}
      />
      {shown && children ? <div className="pt-3">{children}</div> : children}
      {shown && <Details id={panel} details={details} />}
    </div>
  );
}

/** The opened facts in the text column: school, buttons, the calm list, text, source. */
function Details({ id, details: { school, first, facts, text, higher, actions, source, body } }: { id: string; details: SheetDetails }) {
  if (body) return <div id={id} className="px-1 pt-4">{body}</div>;
  return (
    // The row's 12 px end under the last line's ink, whatever stands last (the surface brings them): no margin, no half leading.
    <div id={id} className="pt-3 pl-13 text-sm text-ink-secondary [&:not(:has(:not(div)))]:hidden [&>:last-child]:mb-0 [&>dl:last-child]:mb-[calc((1cap-1.25rem)/2)] [text-box:trim-end_cap_alphabetic]">
      {school && <p className={cn(TRIM, 'mb-3 text-ink-muted')}>{school}</p>}
      {first && <div className="mb-4">{first}</div>}
      {!!facts?.length && (
        <dl className="mb-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
          {facts.map((fact) => (
            <Fragment key={fact.label}>
              <dt className={FACT}>{fact.icon}<span className={TRIM}>{fact.label}</span></dt>
              <dd className="text-ink"><span className={VALUE}>{fact.value}</span></dd>
            </Fragment>
          ))}
        </dl>
      )}
      {text && <p>{text}</p>}
      {higher && <><h4 className="mt-3 mb-1 font-body font-bold text-ink">At Higher Levels</h4><p>{higher}</p></>}
      {actions && <div className="mt-3 first:mt-0">{actions}</div>}
      {source && <p className={cn(TRIM, actions ? 'mt-4' : 'mt-3', 'text-ink-muted')}><b className="font-bold text-ink">Source:</b> {source}</p>}
    </div>
  );
}
