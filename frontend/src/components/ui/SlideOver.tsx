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

import { createContext, useContext, useId, type HTMLAttributes, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence, useIsPresent } from 'framer-motion';
import { ArrowLeft, PanelLeftClose, X, type LucideIcon } from 'lucide-react';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { useCompactLayout } from '@/contexts/LayoutContext';
import { useMotionExit } from '@/utils/motion';
import { cn } from '@/utils/cn';
import { PanelHeader } from './PanelHeader';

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
 * On the campaign page's wide layout, what a Library panel's close does: back
 * to the tab under it (named on the button), or fold the panel, as a tab
 * panel's fold button does. Null: an X.
 */
export const PanelCloseContext = createContext<{ back: string } | 'fold' | null>(null);

/** A Library header's close: Back to the tab under it, Fold, or an X; `className` gives its look. */
function HeaderClose({ className, iconClassName }: { className: string; iconClassName: string }) {
  const { close } = useSlideOver('HeaderClose');
  const kind = useContext(PanelCloseContext);
  if (kind && kind !== 'fold') {
    return (
      <button type="button" onClick={close} aria-label={`Back to ${kind.back}`} title={`Back to ${kind.back}`} className={cn(className.replace('size-10', 'h-10'), 'gap-1.5 px-2.5 text-sm font-medium')}>
        <ArrowLeft className={iconClassName} aria-hidden="true" />
        <span className="max-w-28 truncate">{kind.back}</span>
      </button>
    );
  }
  const Icon = kind === 'fold' ? PanelLeftClose : X;
  const label = kind === 'fold' ? 'Fold panel' : 'Close';
  return (
    <button type="button" onClick={close} aria-label={label} title={label} className={className}>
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

  if (inPanel) {
    return open ? (
      <SlideOverContext.Provider value={{ titleId, close: onClose }}>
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
  /** The button's look; each panel keeps the one it had. */
  className?: string;
  /** The X icon's size and colour. Default 'w-5 h-5'. */
  iconClassName?: string;
  /** Hover text. */
  title?: string;
}

/**
 * The panel's X button, named "Close". On a touch screen it is at least 44 by
 * 44 px with its icon centred, as <Button iconOnly> is; with a mouse it keeps
 * the size the panel's own look gives it.
 */
export function SlideOverClose({ className, iconClassName = 'w-5 h-5', title }: SlideOverCloseProps) {
  const { close } = useSlideOver('SlideOverClose');
  return (
    <button
      type="button"
      onClick={close}
      className={cn('touch-target pointer-coarse:[&>svg]:mx-auto', className)}
      title={title}
      aria-label="Close"
    >
      <X className={iconClassName} aria-hidden="true" />
    </button>
  );
}

/**
 * A Library panel's header (Mistwarden, 2026-12-04): the tab panels'
 * PanelHeader, its heading naming the panel, the count beside it and the X
 * last, drawn 40 px with its icon 16 px from the edge (a finger gets 44,
 * touch-hit), as the Token Manager's is. In the Library tab (PanelTabsContext,
 * 2026-12-05) it is taller: a 40 px tile with the tab's icon, the title in
 * 21 px over a line about it, the count 10 px beside the title, and the X
 * framed. The Scenes panel draws the same header (MapManager).
 */
export function SlideOverHeader({ title, count, countLabel }: { title: string; count?: number; countLabel?: string }) {
  const { titleId } = useSlideOver('SlideOverHeader');
  const tabbed = useContext(PanelTabsContext);
  if (tabbed) {
    const Icon = tabbed.icon;
    return (
      <>
        <div className="flex shrink-0 items-center gap-3 pt-3.5 pr-3 pb-3 pl-4">
          <span aria-hidden="true" className="inline-flex size-10 shrink-0 items-center justify-center rounded-[12px] border border-brand/35 bg-brand/16 text-brand-ink">
            <Icon className="w-5 h-5" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2.5">
              <h2 id={titleId} className="min-w-0 truncate font-heading text-[21px] leading-[1.1] font-bold text-brand-ink">{tabbed.title}</h2>
              {/* A fixed 20 px pill, centred on the title's line. */}
              {count !== undefined && <span className="h-5 shrink-0 rounded-full bg-ink/10 px-u8 text-xs leading-5 font-medium tabular-nums text-warm-gray" aria-label={countLabel}>{count}</span>}
            </div>
            <p className="mt-0.5 truncate text-[12.5px] text-ink-secondary">{tabbed.subtitle}</p>
          </div>
          <HeaderClose
            className="touch-hit inline-flex size-10 shrink-0 items-center justify-center rounded-[12px] border border-ink/18 text-ink-secondary hover:bg-ink/5 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            iconClassName="w-[18px] h-[18px]"
          />
        </div>
        {tabbed.tabs}
      </>
    );
  }
  return (
    <PanelHeader
      title={title}
      titleId={titleId}
      count={count}
      countLabel={countLabel}
      actions={
        <HeaderClose
          // A compact layout's sheet (finger-controls) draws it 44 px: 2 px further out keeps the icon 16 px in.
          className="touch-hit in-[.finger-controls]:-mr-0.5 inline-flex size-10 shrink-0 items-center justify-center rounded-xl text-ink-muted hover:text-ink hover:bg-ink/5 focus-visible:outline-2 focus-visible:outline-brand"
          iconClassName="w-4 h-4"
        />
      }
    />
  );
}
