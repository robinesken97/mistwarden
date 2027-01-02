// ============================================
// Modal — the shared dialog primitive
//
// Lifts the scaffold every hand-rolled modal previously duplicated
// (AnimatePresence + backdrop + focus trap + labelled dialog + X button),
// styled with theme tokens so every theme recolors it — NOT the old
// hardcoded parchment rgba() that broke non-default themes.
// ============================================

import { useId, useLayoutEffect, useRef, useState, type ReactElement } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { useSheetPull } from './sheetPull';
import { useMotionExit } from '@/utils/motion';
import { X, type LucideIcon } from 'lucide-react';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { cn } from '@/utils/cn';
import TitleTile from './TitleTile';
import { scrollFade, useScrollMore } from './ScrollCue';
import Tooltip from './Tooltip';
import { PartsLine } from './TermParts';
import { Hint } from './Block';
import { CARD_TITLE_CLASS } from '@/components/ui/PanelHeader';

export type ModalSize = 'sm' | 'md' | 'lg' | 'xl';

export interface ModalProps {
  open: boolean;
  /**
   * Called on Escape and the X button. A click beside the window never closes
   * it, so typed input survives a stray click.
   */
  onClose: () => void;
  /** Dialog heading — wired to aria-labelledby. */
  title: string;
  /** The id of the sentence read out with the title as the window opens. */
  describedBy?: string;
  /** The title in full, where it is written short ("DEX Save"): its tooltip. Plain head only. */
  titleTip?: string;
  /** The lucide icon in the TitleTile before the title, at every width (one look with the panels' and prompt cards' heads, Robin 18.12.); or a drawn 20 px element (a class's symbol, SymbolGlyph). */
  icon?: LucideIcon | ReactElement;
  /** The tile icon's ink class (brand ink by default). */
  iconInk?: string;
  /**
   * A small icon inside the title, before its first line and centred on it
   * (ConfirmDialog's variant mark, in the variant's colour). Hidden from
   * screen readers: the title alone names the dialog.
   */
  titleIcon?: React.ReactNode;
  size?: ModalSize;
  /** The action row below the body, laid out by DIALOG_ACTIONS: the buttons as siblings, the primary last. */
  footer?: React.ReactNode;
  /** Disables closing (X/Escape) while an operation is in flight. */
  closeDisabled?: boolean;
  /** z-index tier — 'overlay' sits above other modals (confirm-on-modal). */
  layer?: 'base' | 'overlay';
  /**
   * Pin the dialog to the viewport and let only the body scroll. Header and
   * footer stay in view whatever the body holds. By default the whole dialog
   * scrolls, which suits a long form; a reader with a footer of controls wants
   * this instead, or the controls end up below the fold. The body's children
   * should size themselves with flex-1 and min-h-0.
   */
  fitViewport?: boolean;
  /**
   * Status pills beside the title: the header becomes one centred row,
   * title and pills side by side, never stacked (Mistwarden, 2026-12-06),
   * always on the dialog's middle.
   */
  titleAside?: React.ReactNode;
  /**
   * A line under the centred title (status pills on a line of their own),
   * the same at every width (Mistwarden, 2026-12-12). Gives the header of
   * titleAside even without it.
   */
  titleBelow?: React.ReactNode;
  /** Buttons before the X of a plain head (HEAD_ACTION). */
  headActions?: React.ReactNode;
  /** A line under the title of the plain, left-aligned head; several parts are set apart by short hairlines. */
  subtitle?: string | readonly React.ReactNode[];
  /** A title of one or two lines, 20 px apart and on the tile's middle (the log sketch's questions). */
  titleCentred?: boolean;
  /** A window with labelled boxes: labels, values and notes stand in the middle (index.css .fields-mid). Lists and switch rows stay left. */
  mid?: boolean;
  /** Below 640 px, a sheet from the bottom edge, full width, with a grab handle, instead of a window. */
  phoneSheet?: boolean;
  /** Off for a phone sheet opened over another sheet (the Party dock), which already shows its grab handle. */
  phoneSheetHandle?: boolean;
  /**
   * Like fitViewport, header and footer stay in view and only the body
   * scrolls, but the dialog is as tall as its content, up to 90 % of the
   * screen (Mistwarden, 2026-12-06).
   */
  fitContent?: boolean;
  /** Width, padding and background of the panel, in place of size's (Mistwarden, 2026-12-06). */
  panelClassName?: string;
  /** The backdrop's tint, as SlideOver's. Default 'bg-black/50'; a shown handout picture darkens to 70 (Robin, 2026-12-25). */
  backdropClassName?: string;
  /** More classes on the footer's row (New character: its form ends in a button, 8 px over the row). */
  footClassName?: string;
  children: React.ReactNode;
}

/**
 * A dialog's row of buttons, the one rule for every footer (Modal's `footer`,
 * and a row a dialog draws in its body). In a narrow dialog (size sm or md,
 * whose panel carries `data-narrow`) the buttons share the row at every
 * screen size: one fills it, two take a half each, and a label too long for
 * half a row, or a third button, stacks them full width (Robin 19.12.: the
 * button the whole width of the bar). A label fits its half as long as 8 px
 * stay on either side of it (the button's own 16 would stack "Leave
 * Campaign" at 360). In a wide dialog they keep their own
 * width, at least 96 px, at the right from 640 px (sm), the primary last in
 * the DOM, so it is rightmost and last in the focus order. Nothing is cut short.
 */
export const DIALOG_ACTIONS = cn(
  // The sketches' dialog buttons, the older variants too: 44 px, radius 10, 14 semibold with a mouse and 16 on touch.
  '[&>button]:h-11 [&>button]:rounded-[10px] [&>button]:text-sm [&>button]:font-semibold pointer-coarse:[&>button]:text-base',
  // A label stays on one line, so one too long for half a row wraps the row, not the label;
  // min-w-fit, as touch-target's 44-px min-width would let the label run out of its button.
  'flex flex-wrap gap-u8 *:justify-center *:whitespace-nowrap *:min-w-fit *:grow *:basis-[calc(50%-0.25rem)] has-[>:nth-child(3)]:flex-col',
  'max-sm:*:px-u8 in-data-[narrow]:*:px-u8',
  'sm:not-in-data-[narrow]:justify-end sm:not-in-data-[narrow]:*:grow-0 sm:not-in-data-[narrow]:*:basis-auto sm:not-in-data-[narrow]:*:min-w-24 sm:not-in-data-[narrow]:has-[>:nth-child(3)]:flex-row'
);

/**
 * DIALOG_ACTIONS for a window inside a row (the cast window), judged by its own width (an `@container` above it), not the screen's:
 * narrow, the buttons share the row and a third stacks them; from 32 rem (an md dialog) they stand at the right. The top air is 12 px,
 * as under the buttons to the next row's hairline (a row's air, not a dialog's). Buttons as siblings, the primary last.
 */
export const WINDOW_ACTIONS = cn(
  'flex flex-wrap gap-u8 pt-u12 *:justify-center *:whitespace-nowrap *:min-w-fit *:grow *:basis-[calc(50%-0.25rem)] *:px-u8 has-[>:nth-child(3)]:flex-col [&>:nth-last-child(n+3)]:basis-auto [&>:nth-last-child(n+3)~*]:basis-auto',
  '@lg:justify-end @lg:*:grow-0 @lg:*:basis-auto @lg:*:min-w-24 @lg:has-[>:nth-child(3)]:flex-row',
);

/** The head sketch's hairline between two parts of the second line is 14 px tall (a row's is as tall as its capitals). */
const HEAD_PARTS = '[&_.library-row-parts>*]:before:top-[calc((1cap-.875rem)/2)]! [&_.library-row-parts>*]:before:h-3.5!';

/**
 * A plain head's title: the icon tile, the title, and under it a line about it (`subtitle`, the cast window's level: title and line
 * stand together on the tile's middle). A popover that is headed like a dialog draws it itself.
 */
/** A plain head with a tile: tile (and the X) stand on the middle of the title, of one line or of two. */
const headAlign = (tile: unknown, subtitle: unknown, centred?: boolean, titleIcon?: unknown) => (tile && !subtitle && !centred && titleIcon == null ? 'items-center' : 'items-start');

export function DialogHeading({ icon: Icon, iconInk, title, titleTip, subtitle, centred, titleId, titleIcon, titleRef, baselineRef, as: Heading = 'h2' }: {
  /** 'h1' where the heading is a page's own (the sign-in cards). */
  as?: 'h1' | 'h2';
  icon?: LucideIcon | ReactElement; iconInk?: string; title: string; titleTip?: string; subtitle?: string | readonly React.ReactNode[]; centred?: boolean; titleId?: string; titleIcon?: React.ReactNode;
  titleRef?: React.Ref<HTMLHeadingElement>; baselineRef?: React.Ref<HTMLSpanElement>;
}) {
  const words = titleTip ? <Tooltip content={titleTip} side="bottom" tap className="inline!">{title}</Tooltip> : title;
  const heading = (
    <Heading ref={titleRef} data-modal-title="" id={titleId} className={cn('relative min-w-0 break-words', CARD_TITLE_CLASS,
      subtitle ? 'leading-6 [text-box:trim-both_cap_alphabetic]' : centred ? 'leading-5 [text-box:trim-both_cap_alphabetic]' : cn('leading-7', !Icon ? 'mt-2' : titleIcon != null ? 'py-1.5' : 'modal-title-tile'), titleIcon != null && 'flex items-start gap-u8')}>
      {titleIcon ? (<>
        {/* As tall as the title's first line, so the icon sits on its middle. */}
        <span aria-hidden="true" className="flex h-7 shrink-0 items-center">{titleIcon}</span>
        <span className="min-w-0">{words}</span>
      </>) : words}
      {/* Zero-size, on the last line's baseline: where the title's ink ends. */}
      <span ref={baselineRef} aria-hidden="true" className="inline-block size-0" />
    </Heading>
  );
  return (
    <div data-modal-head="" className={cn('flex gap-u12 min-w-0', headAlign(Icon, subtitle, centred, titleIcon))}>
      {Icon && <TitleTile icon={Icon} ink={iconInk} />}
      {subtitle || centred ? (
        <div className="flex min-h-10 min-w-0 flex-col justify-center gap-3">
          {heading}
          {typeof subtitle === 'string'
            ? <p className="text-sm leading-5 text-ink-muted [text-box:trim-both_cap_alphabetic]">{subtitle}</p>
            : subtitle && <PartsLine spoken parts={subtitle} className={HEAD_PARTS} />}
        </div>
      ) : heading}
    </div>
  );
}

/**
 * The body of a dialog with a footer that asked for no layout of its own: it alone scrolls, so head and buttons stay in view (the footer
 * is always outside the scroll area), and it fades where there is more. It reaches the card's edges, so no focus ring is cut and the
 * scrollbar lies on no control; the 4 px up and down are room for a ring at its ends. A window that lays its body out itself
 * (the scene windows, the sheet editor) draws the same area with its own classes.
 */
export function ScrollBody({ children, className = '-mx-u16 -my-1 min-h-0 overflow-y-auto px-u16 py-1', label, slack = 12, cutRow }: { children: React.ReactNode; className?: string; /** What may be hidden at the foot without a fade. */ slack?: number; /** Its foot runs through a row while there is more. */ cutRow?: boolean; /** For a body with nothing to focus: a named region the keyboard can reach and scroll. */ label?: string }) {
  // A last row's 12 px of air may be hidden: a fade there would only dim a row that is all there.
  const { ref, more } = useScrollMore<HTMLDivElement>(undefined, 'y', slack, cutRow);
  const keys = label ? { tabIndex: 0, role: 'region', 'aria-label': label } : {};
  return <div ref={ref} {...keys} data-scroll-body="" className={cn(className, label && 'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand', scrollFade(more, { axis: 'y' }))}>{children}</div>;
}

/** The text under a dialog's head that says what it asks (14/20 muted, ink to ink 24 px from the head above and 24 to what follows; index.css .modal-lead). */
export function ModalLead({ children, className, id }: { children: React.ReactNode; className?: string; id?: string }) {
  return <Hint id={id} className={cn('modal-lead', className)}>{children}</Hint>;
}

/**
 * The X: a ghost icon button (rules §3, Robin 15.12.). No fill at rest, secondary ink as the sketches. The 44 px box is the hit area and keeps
 * the head exactly as tall as before; it is moved 16 px right, to the dialog's edge (never past its padding, so nothing scrolls sideways), and
 * the 20 px icon's box ends on the right head line, where the footer's buttons end (the approved head sketch, 22.12.). The hover fill and the
 * keyboard ring (focus-visible only) belong to the icon, not to the box (Robin 19.12., "Delete this scene": the fill ran to the card's edge):
 * the svg is a 32 px square (Robin 20.12.: 6 px of padding round the 20 px icon, 2 px of right margin put the icon on the head line), so both
 * stand centred on the glyph, 11 px from a dialog's edge (400 wide) and more than 8 px from a side panel's (the owner chose that from a picture), whatever the box's own position.
 */
const CLOSE_BASE = cn(
  'grid size-11 shrink-0 items-center justify-items-end pr-2 text-ink-secondary transition-colors duration-200 hover:text-ink outline-hidden disabled:opacity-50 disabled:cursor-not-allowed',
  '[&>svg]:box-content [&>svg]:size-5 [&>svg]:[stroke-width:1.92] [&>svg]:p-[0.375rem] [&>svg]:mr-0.5 [&>svg]:rounded-[0.625rem] [&>svg]:transition-colors [&>svg]:duration-200',
  'hover:[&>svg]:bg-fill active:[&>svg]:bg-fill-on focus-visible:[&>svg]:outline-2 focus-visible:[&>svg]:-outline-offset-2 focus-visible:[&>svg]:outline-brand'
);
export const CLOSE_BUTTON = cn('relative left-4', CLOSE_BASE);
/** The X in a head row that is not Modal's own (the sheet editor's): no move to the dialog's edge. */
export const CLOSE_BUTTON_FLUSH = CLOSE_BASE;
/** A head button beside the X (Modal's `headActions`): the X's size, ink and hover. */
export const HEAD_ACTION = CLOSE_BASE;

/**
 * The same X in a flex row with a control before it (a card's Pin, a tour's Fold): the box is pulled 16 px into the card's padding by a
 * negative margin instead of being shifted, so the control before it moves with it and stands 44 px from the X's box, not 60.
 */
export const CLOSE_BUTTON_IN_ROW = cn('-mr-4', CLOSE_BASE);

/**
 * A dialog's head (Modal's, and one a dialog draws itself in a card that pads 16): a hairline over the card's full width, 16 px of
 * ink above it, as the pixel-checked windows draw it. The caller adds the gap under it: mb-u16 to text or a box (index.css makes it
 * 24 to a first row and 28 to a group head).
 */
export const DIALOG_HEAD_LINE = '-mx-u16 border-b border-hairline px-u16 pb-u16';

/**
 * The air over a dialog's footer buttons equals the card's padding under them (16 px; Robin 20.12.): the footer's own top padding. A line that stands directly over the buttons (a refusal, what a pick did) is closer: 12 px of ink, so it
 * takes that much back from the footer's air with this negative margin.
 */
export const OVER_FOOTER = 'mb-[calc(var(--spacing-u12)-var(--foot-air))] empty:mb-0';
/** The footer's top air as a variable on the panel: the footer's padding and OVER_FOOTER both read it, so they cannot drift apart. */
const FOOT_AIR = '[--foot-air:var(--spacing-u16)]';

/**
 * A scroll area that reaches the card's right edge while its content stays where it is: the bar stands in the card's free margin, never on the
 * trailing controls (Robin 20.12.: it lay on the Choose buttons). The margin and the padding are the card's own (16 px); a hairline
 * that must stay on the text line belongs to the area's parent.
 */
export const SCROLL_TO_EDGE = '-mr-u16 pr-u16';
/** The same for a card that pads 16 px at every width (a prompt card, a token card, the area card). */
export const SCROLL_TO_EDGE_CARD = SCROLL_TO_EDGE;

/**
 * A dialog card's radius and edge. The hairline is a ring outside the card, as the sketches draw it (a border would take 1 px of the 16
 * on every side); forced colours drop the ring's shadow, so there the edge is a border.
 */
export const DIALOG_CARD = 'rounded-2xl ring-1 ring-float-edge shadow-2xl forced-colors:border';

const SIZE_CLASSES: Record<ModalSize, string> = {
  sm: 'max-w-sm',
  md: 'max-w-lg',
  lg: 'max-w-2xl',
  xl: 'max-w-4xl',
};

export default function Modal({
  open,
  onClose,
  title,
  describedBy,
  titleTip,
  icon: Icon,
  iconInk,
  titleIcon,
  size = 'md',
  footer,
  closeDisabled = false,
  layer = 'base',
  children,
  fitViewport = false,
  titleAside,
  phoneSheet = false,
  phoneSheetHandle = true,
  fitContent = false,
  panelClassName,
  backdropClassName = 'bg-black/50',
  titleBelow,
  headActions,
  subtitle,
  titleCentred,
  mid = false,
  footClassName,
}: ModalProps) {
  const titleId = useId();
  const dialogExit = useMotionExit({ opacity: 0, scale: 0.95, y: 20 });
  // An element passed as the icon is new on every render; the head measures again only when a tile appears or goes.
  const hasIcon = !!Icon;

  const handleClose = () => {
    if (!closeDisabled) onClose();
  };

  // A title of two lines or more is taller than its tile, so the head ends at the title's last baseline, not at the tile: the body's 24 px
  // are measured from there. `titleDrop` is what hangs below that baseline (its line's descent and the box's padding); in layout px (the rects are divided by the
  // dialog's opening scale). Zero for a one-line title, where the tile is the lowest ink.
  const titleRef = useRef<HTMLHeadingElement>(null);
  const baselineRef = useRef<HTMLSpanElement>(null);
  const [titleDrop, setTitleDrop] = useState(0);
  useLayoutEffect(() => {
    const h2 = titleRef.current;
    const probe = baselineRef.current;
    if (!open || !h2 || !probe || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const tile = h2.previousElementSibling as HTMLElement | null;
      const box = h2.getBoundingClientRect();
      const scale = h2.offsetHeight > 0 ? box.height / h2.offsetHeight : 1;
      const drop = tile && h2.offsetHeight > tile.offsetHeight + 1 ? (box.bottom - probe.getBoundingClientRect().bottom) / scale : 0;
      // The head's 24 px must stay >= 0: a drop outside 0..24 means the probe is not on the last line, so no trim.
      setTitleDrop(drop > 0 && drop <= 24 ? drop : 0);
    };
    measure();
    // A resize is measured in the next animation frame, not in the observer's callback: the new margin can change the dialog's height and
    // so its scrollbar and the h2's width, and a layout change made inside the callback is a second resize in the same frame, which the
    // browser reports as "ResizeObserver loop completed with undelivered notifications". The frame's callback runs before that frame's
    // layout and paint, and flushSync commits the margin there, so the margin lags the resize by one frame at most (it never shows a stale
    // margin for longer). Several resizes before the frame are one measure. The web font arrives later and moves the baseline without
    // resizing the h2.
    let frame = 0;
    const observer = new ResizeObserver(() => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        flushSync(measure);
      });
    });
    observer.observe(h2);
    let live = true;
    const remeasure = () => { if (live) measure(); };
    void document.fonts?.ready.then(remeasure);
    document.fonts?.addEventListener?.('loadingdone', remeasure);
    return () => {
      live = false;
      cancelAnimationFrame(frame);
      observer.disconnect();
      document.fonts?.removeEventListener?.('loadingdone', remeasure);
    };
  }, [open, title, hasIcon]);

  const handle = phoneSheet && phoneSheetHandle;
  /** Only a head with a line below and no grab handle (the Party overview) stands between the left edge and the X; every other head stays on the dialog's middle. */
  const between = titleBelow != null && !handle;

  const modalRef = useFocusTrap(open, handleClose);
  // The handle is for a phone (below sm); a window that cannot be closed cannot be pulled away.
  const pull = useSheetPull(handleClose, handle && !closeDisabled, 'sm:hidden');
  // The backdrop shares the dialog's layer, so a window opened from a side
  // panel (z-50, see SlideOver) dims the panel too; it comes later in the
  // page, so it is drawn over it.
  const zBackdrop = layer === 'overlay' ? 'z-60' : 'z-50';
  const zDialog = layer === 'overlay' ? 'z-60' : 'z-50';

  // Portal to <body>: ancestors with transform/filter/backdrop-filter (e.g.
  // .glass-panel) create containing blocks that would trap position:fixed
  // children and clip the dialog inside scrollable panels.
  return createPortal(
    <AnimatePresence>
      {open && (
        <>
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className={cn('fixed inset-0 backdrop-blur-xs', backdropClassName, zBackdrop)}
            aria-hidden="true"
          />

          {/* Dialog. On a phone (below sm) its margin is 8 px where it was
              16, its padding 16 px where it was 24, and its footer's buttons
              share the row (DIALOG_ACTIONS); from sm up it is laid out as it always was. Paddings and
              gaps are on the panel spacing scale.
              Its height is a share of what the browser shows (dvh), so a
              phone's toolbar never covers its foot. */}
          <div className={cn('fixed inset-0 flex items-center justify-center p-u8 sm:p-u16', phoneSheet && 'max-sm:items-end max-sm:p-0', zDialog)}>
            <motion.div
              ref={modalRef}
              {...pull.motionProps}
              role="dialog"
              aria-modal="true"
              // Its footer's buttons fill the row at every screen size (DIALOG_ACTIONS). A panel that sets its own width is judged by that: the wide rule.
              data-narrow={!panelClassName && (size === 'sm' || size === 'md') ? '' : undefined}
              aria-labelledby={titleId}
              aria-describedby={describedBy}
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={dialogExit}
              transition={{ duration: 0.2 }}
              className={cn(
                'w-full relative',
                DIALOG_CARD,
                panelClassName ?? cn('p-u16 border-float-edge bg-surface', SIZE_CLASSES[size]),
                FOOT_AIR,
                mid && 'fields-mid',
                fitViewport ? 'h-[90dvh] flex flex-col overflow-hidden' : fitContent || footer ? 'max-h-[90dvh] flex flex-col overflow-hidden' : 'max-h-[90dvh] overflow-y-auto',
                phoneSheet && 'max-sm:max-w-none max-sm:rounded-b-none'
              )}
              onClick={(e) => e.stopPropagation()}
            >
              {handle && <span className="mx-auto mb-u8 block h-[0.3125rem] w-10 shrink-0 rounded-full bg-ink/25 sm:hidden" aria-hidden="true" />}
              {pull.grip}
              {/* Header */}
              {/* Top-aligned, so a title that wraps keeps the X level with
                  its first line: a line is 32 px, the icon tile 40, and the
                  X's 36-px box is centred on whichever the first line is
                  centred on. Its icon ends on the right padding edge, where
                  the footer's buttons end, as the title starts on the left
                  one (the box's 8 px of padding hang past it). */}
              {titleAside != null || titleBelow != null ? (
                // One centred row: a spacer as wide as the X keeps the title on the dialog's middle. A head with a line below and no grab handle
                // (the Party overview) drops spacer and gap: title and line stand in the middle of the space between the left padding edge and the X.
                // With a tile and a line below, the X stays on the title's row (the tile's middle, as in the plain head), not on the middle of both lines.
                <div data-modal-head-box="" className={cn('mb-u16 flex shrink-0', DIALOG_HEAD_LINE, Icon && titleBelow != null ? 'items-start' : 'items-center', !between && 'gap-u8 sm:gap-u12')}>
                  {!between && <span className="w-11 shrink-0" aria-hidden="true" />}
                  <div className="flex-1 min-w-0 flex flex-col items-center">
                    <div className={cn('inline-flex items-center gap-u8 sm:gap-[0.625rem] min-w-0', between ? 'max-w-[calc(100%-0.5rem)]' : 'max-w-full')}>
                      {/* The tile 12 px from the title, as in the plain head: the row's gap (8, 10 from sm) and the rest as its margin. */}
                      {Icon && <TitleTile icon={Icon} ink={iconInk} className="mr-u4 sm:mr-0.5" />}
                      <h2 id={titleId} className={cn('shrink-0 whitespace-nowrap leading-[1.625rem]', CARD_TITLE_CLASS)}>{title}</h2>
                      {titleAside != null && <div className="inline-flex items-center gap-u8 sm:gap-[0.625rem] min-w-0 overflow-hidden whitespace-nowrap">{titleAside}</div>}
                    </div>
                    {titleBelow != null && <div className={cn('mt-u12 flex flex-wrap items-center justify-center gap-u8', between ? 'max-w-[calc(100%-0.5rem)]' : 'max-w-full')}>{titleBelow}</div>}
                  </div>
                  <button
                    type="button"
                    onClick={handleClose}
                    disabled={closeDisabled}
                    className={cn(CLOSE_BUTTON, 'z-20', Icon && '-my-0.5')}
                    aria-label="Close dialog"
                  >
                    <X className="size-[1.125rem]" aria-hidden="true" />
                  </button>
                </div>
              ) : (
              // The head's 16 px over its line stay on the scale: the wrapper has them, the head pulls back what hangs below the title's last baseline (a negative margin).
              <div data-modal-head-box="" className={cn(DIALOG_HEAD_LINE, 'mb-u16 shrink-0')}>
              <div className={cn('flex justify-between gap-u12', headAlign(Icon, subtitle, titleCentred, titleIcon))} style={titleDrop > 0 ? { marginBottom: `${-titleDrop}px` } : undefined}>
                {/* With an icon (look 2 of the head, 16.12., at every width since 18.12.): the tile at the top of the title's box, which has 6 px (4 from
                    sm) above and below its 28 px (32) lines, so a one-line title is as tall as the 40 px tile, and tile and X (-2 px) stand on the middle of a title that wraps (headAlign). */}
                <DialogHeading icon={Icon} iconInk={iconInk} title={title} titleTip={titleTip} subtitle={subtitle} centred={titleCentred} titleId={titleId} titleIcon={titleIcon} titleRef={titleRef} baselineRef={baselineRef} />

                {/* 44 px for every pointer, its middle on the title's: with a tile on the tile's middle, as the pixel-checked windows draw it. */}
                {headActions != null ? (
                  <div className={cn('relative left-4 z-20 flex shrink-0', Icon && '-my-0.5')}>
                    {headActions}
                    <button
                      data-modal-x=""
                      type="button"
                      onClick={handleClose}
                      disabled={closeDisabled}
                      className={CLOSE_BASE}
                      aria-label="Close dialog"
                    >
                      <X className="size-[1.125rem]" aria-hidden="true" />
                    </button>
                  </div>
                ) : (
                  <button
                    data-modal-x=""
                    type="button"
                    onClick={handleClose}
                    disabled={closeDisabled}
                    className={cn(CLOSE_BUTTON, 'z-20', Icon && '-my-0.5')}
                    aria-label="Close dialog"
                  >
                    <X className="size-[1.125rem]" aria-hidden="true" />
                  </button>
                )}
              </div>
              </div>
              )}

              {/* Body */}
              {fitViewport || fitContent ? <div className="flex-1 min-h-0 flex flex-col">{children}</div> : footer ? <ScrollBody>{children}</ScrollBody> : children}

              {/* Footer */}
              {footer && <div data-modal-foot="" className={cn(DIALOG_ACTIONS, 'pt-(--foot-air) shrink-0', footClassName)}>{footer}</div>}
            </motion.div>
          </div>
        </>
      )}
    </AnimatePresence>,
    document.body
  );
}
