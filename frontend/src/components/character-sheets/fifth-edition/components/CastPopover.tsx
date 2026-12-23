/**
 * The small window at a Cast button (Robin 21.12.): the menu of slot levels, and after a level what still needs an answer. It hangs on the
 * button like the app's menus; on a phone the menu stays one and the questions are a sheet from below (Modal's phoneSheet). It is drawn on
 * <body>, and what happens in it reaches nothing of the row it is rendered in.
 */

import { useLayoutEffect, type KeyboardEvent, type ReactNode, type SyntheticEvent } from 'react';
import { WandSparkles } from 'lucide-react';
import FloatingLayer from '@/components/ui/FloatingLayer';
import Modal, { DIALOG_HEAD_LINE, DialogHeading } from '@/components/ui/Modal';
import { placeByAnchor } from '@/components/ui/anchorPanel';
import { DiscContent } from '@/components/campaign/TokenSymbol';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { cn } from '@/utils/cn';
import type { DiscSymbol } from '@/utils/optionIcons';
import { holdEarlyPress, justShown } from './justShown';

/** Modal's phoneSheet breakpoint: below it the window is a sheet. */
export const PHONE = '(max-width: 639px)';

interface CastPopoverProps {
  anchor: React.RefObject<HTMLElement | null>;
  /** Names the window, and heads it (the menu at the button has no head of its own). */
  title: string;
  /** The symbol of the row the window opened from, shown in the head; the wand without one. */
  symbol?: Pick<DiscSymbol, 'src' | 'icon' | 'damage'>;
  /** The line under the head's title: the level of a window of questions. */
  subtitle?: string;
  /** The menu of levels: as wide as its rows. A window of questions is 22 rem. */
  menu: boolean;
  /** What the window shows now (the menu or a question): a change takes no press for its first moments. */
  shows: string;
  onClose: () => void;
  children: ReactNode;
}

const keep = (e: SyntheticEvent) => e.stopPropagation();
/** A held Enter presses nothing more: the window moves the focus on to the next control while the key is still down. */
const once = (e: KeyboardEvent) => { if (e.repeat && e.key === 'Enter') e.preventDefault(); };

/** The row's glyph inside the head's tile, at the tile's 20 px, in the ink. */
const headIcon = (symbol: CastPopoverProps['symbol']) => (symbol
  ? <span className="grid size-7.5 place-items-center text-ink"><DiscContent {...symbol} /></span> : WandSparkles);

type WindowProps = Omit<CastPopoverProps, 'shows'>;

function Floating({ anchor, title, subtitle, symbol, menu, onClose, children }: WindowProps) {
  // The menu and the questions focus themselves as they appear; the trap keeps that.
  const panel = useFocusTrap(true, onClose, { keepFocusInside: true });
  // Placed again on every draw (the steps and the read description change its height), and when the page scrolls or resizes.
  useLayoutEffect(() => {
    const place = () => { if (anchor.current && panel.current) placeByAnchor(anchor.current, panel.current, { end: true, tall: 0.8, cover: !menu }); };
    place();
    const scrolled = (e: Event) => { if (e.target !== panel.current) place(); };
    window.addEventListener('resize', place);
    window.addEventListener('scroll', scrolled, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', scrolled, true);
    };
  });
  return (
    <>
      {/* A press beside the window only closes it: it never reaches a Cast button under it. */}
      <div aria-hidden="true" data-cast-backdrop="" className="fixed inset-0 z-100" onClick={onClose} />
      <div ref={panel} role="dialog" aria-label={title}
        className={cn('fixed left-0 top-0 z-100 overflow-y-auto overscroll-contain rounded-xl border border-float-edge bg-surface text-ink', menu ? 'w-max p-1 shadow-[0_12px_32px_rgba(0,0,0,.6)]' : 'w-[22rem] p-u16 shadow-[0_12px_32px_rgba(0,0,0,.45)]')}>
        {!menu && <div data-modal-head-box="" className={cn(DIALOG_HEAD_LINE, 'mb-u16')}><DialogHeading icon={headIcon(symbol)} title={title} subtitle={subtitle} /></div>}
        {children}
      </div>
    </>
  );
}

export default function CastPopover({ shows, ...props }: CastPopoverProps) {
  const phone = useMediaQuery(PHONE);
  // Stamped as it appears and as it goes: the second tap of a double tap lands on neither the window nor what it uncovers.
  useLayoutEffect(() => { justShown(); return justShown; }, [shows]);
  return (
    // What happens in the window, in either shape (portals bubble through), stops here; an early press stops before it does anything.
    // Drawn on <body> itself: an element left in the row would take the row's place as the group's last.
    <FloatingLayer>
      <div className="contents" onClickCapture={holdEarlyPress} onPointerDown={keep} onMouseDown={keep} onClick={keep} onKeyDown={once}>
        {phone && !props.menu
          ? <Modal open onClose={props.onClose} title={props.title} subtitle={props.subtitle} icon={headIcon(props.symbol)} size="sm" phoneSheet layer="overlay">{props.children}</Modal>
          : <Floating {...props} />}
      </div>
    </FloatingLayer>
  );
}
