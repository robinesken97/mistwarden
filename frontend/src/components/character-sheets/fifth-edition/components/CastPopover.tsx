/**
 * The small window at a Cast button (Robin 21.12.): the menu of slot levels, and after a level what still needs an answer. It hangs on the
 * button like the app's menus; on a phone it is the sheet from below (Modal's phoneSheet). It is drawn on <body>, and what happens in it
 * reaches nothing of the row it is rendered in.
 */

import { useLayoutEffect, type KeyboardEvent, type ReactNode, type SyntheticEvent } from 'react';
import { WandSparkles } from 'lucide-react';
import FloatingLayer from '@/components/ui/FloatingLayer';
import Modal, { DialogHeading } from '@/components/ui/Modal';
import { placeByAnchor } from '@/components/ui/anchorPanel';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { cn } from '@/utils/cn';

/** Modal's phoneSheet breakpoint: below it the window is a sheet. */
export const PHONE = '(max-width: 639px)';

interface CastPopoverProps {
  anchor: React.RefObject<HTMLElement | null>;
  /** Names the window, and heads it (the menu at the button has no head of its own). */
  title: string;
  /** The line under the head's title: the level of a window of questions. */
  subtitle?: string;
  /** The menu of levels: as wide as its rows. A window of questions is 22 rem. */
  menu: boolean;
  onClose: () => void;
  children: ReactNode;
}

const keep = (e: SyntheticEvent) => e.stopPropagation();
/** A held Enter presses nothing more: the window moves the focus on to the next control while the key is still down. */
const once = (e: KeyboardEvent) => { if (e.repeat && e.key === 'Enter') e.preventDefault(); };

function Floating({ anchor, title, subtitle, menu, onClose, children }: CastPopoverProps) {
  // The menu and the questions focus themselves as they appear; the trap keeps that.
  const panel = useFocusTrap(true, onClose, { keepFocusInside: true });
  // Placed again on every draw (the steps and the read description change its height), and when the page scrolls or resizes.
  useLayoutEffect(() => {
    const place = () => { if (anchor.current && panel.current) placeByAnchor(anchor.current, panel.current, { end: true, tall: 0.8 }); };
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
    <FloatingLayer>
      {/* A press beside the window only closes it: it never reaches a Cast button under it. The second click of a double click is not one. */}
      <div aria-hidden="true" data-cast-backdrop="" className="fixed inset-0 z-100" onPointerDown={keep} onMouseDown={keep} onClick={(e) => { e.stopPropagation(); if (e.detail <= 1) onClose(); }} />
      <div ref={panel} role="dialog" aria-label={title} onPointerDown={keep} onMouseDown={keep} onClick={keep} onKeyDown={once}
        className={cn('fixed left-0 top-0 z-100 overflow-y-auto overscroll-contain rounded-xl border border-ink/10 bg-surface text-ink shadow-[0_12px_32px_rgba(0,0,0,.45)]', menu ? 'w-max p-1.5' : 'w-[22rem] p-u16')}>
        {!menu && <div className="mb-u24"><DialogHeading icon={WandSparkles} title={title} subtitle={subtitle} /></div>}
        {children}
      </div>
    </FloatingLayer>
  );
}

export default function CastPopover(props: CastPopoverProps) {
  const phone = useMediaQuery(PHONE);
  if (!phone) return <Floating {...props} />;
  return (
    <div className="contents" onPointerDown={keep} onMouseDown={keep} onClick={keep} onKeyDown={once}>
      <Modal open onClose={props.onClose} title={props.title} subtitle={props.subtitle} icon={WandSparkles} size="sm" phoneSheet layer="overlay">{props.children}</Modal>
    </div>
  );
}
