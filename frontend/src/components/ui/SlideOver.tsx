// ============================================
// SlideOver — the shared side panel dialog
//
// A panel that slides in from the right or left edge over a backdrop. Like
// <Modal> it portals to <body>, is a labelled modal dialog, keeps Tab inside
// and closes on Escape (only the top dialog acts on the key, so a dialog the
// panel opens closes alone). Each panel keeps its own header: put its heading
// in <SlideOverTitle>, which names the dialog, and its X in <SlideOverClose>.
//
// The backdrop is a layer below the panel (z-40 under z-50). On the campaign
// page's compact layout it is on the panel's layer, before the panel: the
// sheets there are z-50 (compact/BottomSheet.tsx), and a panel opened over
// one must dim and block it.
// ============================================

import { createContext, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type HTMLAttributes, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence, useIsPresent } from 'framer-motion';
import { ArrowLeft, PanelLeftClose, X, type LucideIcon } from 'lucide-react';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { useCompactLayout, useTableLayout } from '@/contexts/LayoutContext';
import { useMotionExit } from '@/utils/motion';
import { useReducedMotion } from '@/hooks/useReducedMotion';
import { cn } from '@/utils/cn';
import { PanelHeader, UNDER_HANDLE } from './PanelHeader';
import { CLOSE_BUTTON } from './Modal';

export interface SlideOverProps {
  open: boolean;
  /** Called on backdrop click, Escape, and the Close button. */
  onClose: () => void;
  /** The edge the panel slides in from. Default 'right'. */
  side?: 'right' | 'left';
  /** Width, surface, shadow, scrolling and layout of the panel. */
  className?: string;
  /** The backdrop's tint. Default 'bg-black/50'. */
  backdropClassName?: string;
  children: ReactNode;
}

interface SlideOverContextValue {
  titleId: string;
  close: () => void;
}

const SlideOverContext = createContext<SlideOverContextValue | null>(null);

/**
 * True where a page shows its side panels in a panel of its own (the campaign
 * page's Library panel slot or sheet): a SlideOver there draws its content in
 * place, with the same title and close, and no backdrop, motion or trap.
 */
export const InPanelContext = createContext(false);

/**
 * In the campaign page's Library tab: the title its panels' headers show in
 * place of their own, with its icon and a line under it, and the sub-tabs
 * drawn under it (LibraryTabs).
 */
export const PanelTabsContext = createContext<{ title: string; subtitle: string; icon: LucideIcon; tabs: ReactNode } | null>(null);

/**
 * A Library panel's header (title line and tab tiles) may slide up out of
 * sight: its list (LibraryScroll) sets `collapsed` while it is scrolled down on
 * a compact layout, and clears it on the first scroll up. `height` is the
 * header's own: the list runs under it (LibraryScroll), so its rows stand
 * still while the header comes and goes. Null outside an in-panel SlideOver,
 * where the header never moves.
 */
export const PanelCollapseContext = createContext<{ collapsed: boolean; setCollapsed: (collapsed: boolean) => void; height: number; setHeight: (px: number) => void } | null>(null);

/**
 * On the campaign page's wide layout, what a Library panel's close does: back
 * to the tab under it (named on the button), or fold the panel, as a tab
 * panel's fold button does. Null: an X.
 */
export const PanelCloseContext = createContext<{ back: string } | 'fold' | null>(null);

/** A Library header's close: Back to the tab under it, Fold, or an X; `className` gives its look. The named one is as wide as its name, though a panel head sizes its buttons square. */
function HeaderClose({ className, iconClassName }: { className: string; iconClassName: string }) {
  const { close } = useSlideOver('HeaderClose');
  const kind = useContext(PanelCloseContext);
  // Over the whole screen, or where its panel leaves the map too little room, the tour folds a Library before a step about what lies under it.
  const tour = useMediaQuery('(max-width: 1279px)') || !kind ? 'fold-panel' : undefined;
  if (kind && kind !== 'fold') {
    return (
      <button type="button" onClick={close} data-tour={tour} aria-label={`Back to ${kind.back}`} title={`Back to ${kind.back}`} className={cn(className.replace('size-10', 'h-10'), '-mr-2.5 w-auto! shrink-0 gap-1.5 px-2.5 text-sm font-medium')}>
        <ArrowLeft className={iconClassName} aria-hidden="true" />
        <span className="max-w-28 truncate">{kind.back}</span>
      </button>
    );
  }
  const Icon = kind === 'fold' ? PanelLeftClose : X;
  const label = kind === 'fold' ? 'Fold panel' : 'Close';
  return (
    <button type="button" onClick={close} data-tour={tour} aria-label={label} title={label} className={className}>
      <Icon className={iconClassName} aria-hidden="true" />
    </button>
  );
}

function useSlideOver(part: string): SlideOverContextValue {
  const value = useContext(SlideOverContext);
  if (!value) throw new Error(`${part} must be inside a SlideOver`);
  return value;
}

/** A slide-over's classes less its width, surface and shadow, which the panel it is shown in gives (cn does not merge). */
function inPanelClasses(className: string | undefined): string {
  return (className ?? '').split(/\s+/).filter((c) => !/^(max-w-|w-|shadow|bg-|backdrop-)/.test(c)).join(' ');
}

export default function SlideOver({
  open,
  onClose,
  side = 'right',
  className,
  backdropClassName = 'bg-black/50',
  children,
}: SlideOverProps) {
  const titleId = useId();
  const compact = useCompactLayout();
  const inPanel = useContext(InPanelContext);
  const [collapsed, setCollapsed] = useState(false);
  const [height, setHeight] = useState(0);
  const collapse = useMemo(() => ({ collapsed, setCollapsed, height, setHeight }), [collapsed, height]);
  // A closed panel keeps no folded header for its next opening (its list's own cleanup does this too).
  useEffect(() => { if (!open) setCollapsed(false); }, [open]);

  if (inPanel) {
    return open ? (
      <SlideOverContext.Provider value={{ titleId, close: onClose }}>
        <PanelCollapseContext.Provider value={collapse}>
        <section
          aria-labelledby={titleId}
          className={cn(inPanelClasses(className), 'relative h-full w-full')}
          // Escape from inside closes it, as a slide-over's does; not from a window it opened, drawn elsewhere on the page.
          onKeyDown={(e) => {
            if (e.key !== 'Escape' || e.defaultPrevented || !e.currentTarget.contains(e.target as Node)) return;
            e.preventDefault();
            if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
            onClose();
          }}
        >
          {children}
        </section>
        </PanelCollapseContext.Provider>
      </SlideOverContext.Provider>
    ) : null;
  }

  // Portal to <body>: ancestors with transform/filter/backdrop-filter create
  // containing blocks that would trap position:fixed children. `propagate`
  // plays the exit when a parent AnimatePresence removes the whole panel.
  return createPortal(
    <SlideOverContext.Provider value={{ titleId, close: onClose }}>
      <AnimatePresence propagate>
        {open && (
          <>
            <motion.div
              key="slide-over-backdrop"
              data-testid="slide-over-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className={cn(compact ? 'fixed inset-0 z-50 backdrop-blur-xs' : 'fixed inset-0 z-40 backdrop-blur-xs', backdropClassName)}
              onClick={onClose}
              aria-hidden="true"
            />
            <SlideOverPanel key="slide-over-panel" onClose={onClose} side={side} className={className} titleId={titleId}>
              {children}
            </SlideOverPanel>
          </>
        )}
      </AnimatePresence>
    </SlideOverContext.Provider>,
    document.body
  );
}

interface SlideOverPanelProps {
  onClose: () => void;
  side: 'right' | 'left';
  className: string | undefined;
  titleId: string;
  children: ReactNode;
}

function SlideOverPanel({ onClose, side, className, titleId, children }: SlideOverPanelProps) {
  // The panel stays on screen while it slides or fades out, whether it was
  // closed or a parent AnimatePresence removed it; the trap lets go as the
  // exit starts, so Escape then reaches what is under it and the panel is
  // not closed twice. Read here, under the AnimatePresence above: a hook in
  // SlideOver itself would re-render that AnimatePresence mid-exit, which
  // draws the exiting panel twice.
  const isPresent = useIsPresent();
  // Escape closes from inside a field. Leave the field first, as clicking
  // Close does, so a field that saves when it is left saves its value.
  const panelRef = useFocusTrap(isPresent, () => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    onClose();
  });
  const offscreen = side === 'right' ? '100%' : '-100%';
  const panelExit = useMotionExit({ x: offscreen, opacity: 0 });

  return (
    <motion.div
      ref={panelRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      initial={{ x: offscreen, opacity: 0 }}
      animate={{ x: 0, opacity: 1 }}
      exit={panelExit}
      transition={{ type: 'spring', damping: 30, stiffness: 300, opacity: { duration: 0.2 } }}
      className={cn('fixed top-0 z-50 h-full w-full', side === 'right' ? 'right-0' : 'left-0', className)}
    >
      {children}
    </motion.div>
  );
}

/** The id that names the panel, for a heading drawn by another component (PanelHeader's titleId). */
export function useSlideOverTitleId(): string {
  return useSlideOver('useSlideOverTitleId').titleId;
}

/** The panel's heading, which names the dialog. Renders an h2. */
export function SlideOverTitle({ children, ...rest }: HTMLAttributes<HTMLHeadingElement>) {
  const { titleId } = useSlideOver('SlideOverTitle');
  return (
    <h2 {...rest} id={titleId}>
      {children}
    </h2>
  );
}

export interface SlideOverCloseProps {
  /** Placing the X in the head (a margin); its look is the dialogs' X (CLOSE_BUTTON). */
  className?: string;
  /** Hover text. */
  title?: string;
}

/**
 * The panel's X button, named "Close": the dialogs' X (ui/Modal CLOSE_BUTTON), a 44 px box on the head's right padding edge
 * whose hover fill and keyboard ring are 32 px, centred on the glyph: 6 px from the panel's edge where the card's padding is 16 (side panel, phone dialog), 14 px elsewhere. The head must have 16 px of right padding.
 */
export function SlideOverClose({ className, title }: SlideOverCloseProps) {
  const { close } = useSlideOver('SlideOverClose');
  return (
    <button type="button" onClick={close} className={cn(CLOSE_BUTTON, className)} title={title} aria-label="Close">
      <X className="size-[1.125rem]" aria-hidden="true" />
    </button>
  );
}

/**
 * The Library header's title line and tab tiles, which slide up and fade while
 * the list is scrolled down on a compact layout (PanelCollapseContext). Its
 * box keeps its height, and the list reaches up over it as far as it shows no
 * header (LibraryScroll): a header that gave its height back moved every row
 * under the finger. Away, it is inert, and focus reaching it (a screen reader, a hardware
 * keyboard) brings it back. Reduced motion: shown or hidden at once.
 */
function CollapsibleHeader({ children }: { children: ReactNode }) {
  const panel = useContext(PanelCollapseContext);
  const reduced = useReducedMotion();
  const away = panel?.collapsed === true;
  const setHeight = panel?.setHeight;
  const box = useRef<HTMLDivElement>(null);
  // Ahead of the first paint; then as its text wraps or a tab row comes.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || !setHeight) return undefined;
    const read = () => setHeight(el.offsetHeight);
    read();
    const watch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(read);
    watch?.observe(el);
    return () => watch?.disconnect();
  }, [setHeight]);
  return (
    <div
      ref={box}
      data-panel-header=""
      data-collapsed={away || undefined}
      inert={away}
      onFocusCapture={() => { if (away) panel.setCollapsed(false); }}
      className="shrink-0 overflow-hidden"
    >
      <div className={cn(!reduced && 'transition-[translate,opacity] duration-200 ease-out', away && '-translate-y-full opacity-0')}>{children}</div>
    </div>
  );
}

/**
 * A Library panel's header (Mistwarden, 2026-12-04): the tab panels'
 * PanelHeader, its heading naming the panel, the count beside it and the X
 * last, drawn 40 px with its icon 16 px from the edge (a finger gets 44,
 * touch-hit), as the Token Manager's is. In the Library tab (PanelTabsContext)
 * it is the tall header: the tab's tile, one title for all of them over a line
 * about it and the fold without a frame. A list with a group head passes no
 * count: the head says it. Outside the tab, `icon`
 * gives the panel the same tile before its title, the X as before.
 */
export function SlideOverHeader({ title, icon, count, countLabel }: { title: string; icon?: LucideIcon; count?: number; countLabel?: string }) {
  const { titleId } = useSlideOver('SlideOverHeader');
  const tabbed = useContext(PanelTabsContext);
  const phone = useTableLayout() === 'phone';
  if (tabbed) {
    return (
      <CollapsibleHeader>
        <PanelHeader
          title={tabbed.title}
          titleId={titleId}
          icon={tabbed.icon}
          subtitle={tabbed.subtitle}
          rule={!tabbed.tabs}
          className={phone ? UNDER_HANDLE : undefined}
          count={count}
          countLabel={countLabel}
          actions={
            <HeaderClose
              className="inline-flex size-10 pointer-coarse:size-11 shrink-0 items-center justify-center rounded-[12px] text-ink-secondary hover:bg-ink/5 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
              iconClassName="size-5 [stroke-width:1.92]"
            />
          }
        />
        {tabbed.tabs}
      </CollapsibleHeader>
    );
  }
  return (
    <PanelHeader
      title={title}
      titleId={titleId}
      // The panel's own icon in the TitleTile before the title, as the tabbed head's (Robin 18.12.).
      icon={icon}
      count={count}
      countLabel={countLabel}
      actions={
        <HeaderClose
          className="inline-flex size-10 pointer-coarse:size-11 shrink-0 items-center justify-center rounded-xl text-ink-muted hover:text-ink hover:bg-ink/5 focus-visible:outline-2 focus-visible:outline-brand"
          iconClassName="size-5 [stroke-width:1.92]"
        />
      }
    />
  );
}
