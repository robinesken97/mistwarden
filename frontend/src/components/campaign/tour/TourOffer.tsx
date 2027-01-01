// Added for Mistwarden on 2027-01-01.
/**
 * One line at the first visit to a table: the guided tour, offered once. Taking the tour, from here or from ⋯, or closing
 * the line puts it away for good on this device, apart for the DM's tour and the player's (tourSteps.ts).
 */

import { useCallback, useEffect, useState } from 'react';
import { Signpost, X } from 'lucide-react';
import Button from '@/components/ui/Button';
import IconButton from '@/components/ui/IconButton';
import { keepTourOffered, startTour, tourOffered, TOUR_START_EVENT, type TourKind } from './tourSteps';

/** Whether the line stands, and what puts it away. */
export function useTourOffer(kind: TourKind): { offered: boolean; close: () => void } {
  const [closed, setClosed] = useState<TourKind | null>(null);
  const offered = closed !== kind && !tourOffered(kind);
  const close = useCallback(() => {
    keepTourOffered(kind);
    setClosed(kind);
  }, [kind]);
  useEffect(() => {
    if (!offered) return undefined;
    window.addEventListener(TOUR_START_EVENT, close);
    return () => window.removeEventListener(TOUR_START_EVENT, close);
  }, [offered, close]);
  return { offered, close };
}

export default function TourOffer({ onClose }: { onClose: () => void }) {
  return (
    <div role="region" aria-label="Guided tour" className="flex items-center gap-2 py-1 pr-1 pl-4">
      <Signpost className="size-4.5 shrink-0 text-brand-ink" aria-hidden="true" />
      <p className="min-w-0 flex-1 text-sm text-ink">New here?</p>
      <Button variant="soft-accent" className="touch-hit h-10!" onClick={startTour}>Take the tour</Button>
      <IconButton icon={X} label="Close the tour offer" ghost size="box" onClick={onClose} />
    </div>
  );
}
