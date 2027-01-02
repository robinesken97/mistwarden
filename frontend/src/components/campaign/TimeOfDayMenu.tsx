/**
 * The atmosphere in the top bar: the symbol says the weather of the scene on
 * screen (without any, the time of day's own), the word the time of day.
 * Players read both as plain text. The DM presses them, which opens one card
 * with the moods, the time of day and the weather over the undimmed map; on a
 * phone held upright it is a sheet on the dock.
 */

import { hidesPanel } from '@/utils/pageMarks';
import { createElement, useEffect, useState, type ReactNode } from 'react';
import { ChevronDown, Cloud, Sun } from 'lucide-react';
import { BottomSheet, type SheetHeight } from '@/components/campaign/compact/BottomSheet';
import { ScrollBody } from '@/components/ui/Modal';
import Tooltip from '@/components/ui/Tooltip';
import { PHONE_SHEET_EDGES, SIDEWAYS_QUERY } from '@/constants/layout';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { useWeatherStore } from '@/stores/weatherStore';
import { cn } from '@/utils/cn';
import { periodIcon } from '@/utils/periodPicture';
import { hasWeather, WEATHER_LABELS } from '@/utils/weather';
import type { Campaign } from '@/types';
import { BarCard } from './AiWriteCard';
import { MoodGrid, useMoods, WEATHER_ICONS } from './AtmosphereMoods';
import AtmosphereWeather from './AtmosphereWeather';
import PassTime from './PassTime';
import VibeTracker from './VibeTracker';

const TITLE = 'Atmosphere';
const SUBTITLE = 'Players see time, tint and weather';
const SYMBOL = 'size-4 shrink-0';

/**
 * The symbol and the word. On a card too narrow for the word the time of day's
 * own symbol stands in its place, so neither of the two is lost.
 */
function useFace(period: string | null | undefined, hidesWord: string, showsSymbol: string) {
  const kind = useWeatherStore((s) => (s.scene && hasWeather(s.scene.weather) ? s.scene.weather.kind : null));
  const word = period ? period.charAt(0).toUpperCase() + period.slice(1) : 'Time of day';
  return {
    /** What both say, for the tooltip and a screen reader. */
    says: `${period ? word : 'Time of day not set'}, ${kind ? WEATHER_LABELS[kind].toLowerCase() : 'no weather'}.`,
    face: (
      <span aria-hidden="true" className="flex items-center gap-1.5">
        {kind && createElement(WEATHER_ICONS[kind], { className: SYMBOL, strokeWidth: 1.75 })}
        {createElement(period ? periodIcon(period) : Sun, { className: cn(SYMBOL, kind && 'hidden', kind && showsSymbol), strokeWidth: 1.75 })}
        <span className={cn('[text-box:trim-both_cap_alphabetic]', hidesWord)}>{word}</span>
      </span>
    ),
  };
}

/** A player's: text. */
export function TimeOfDayText({ period }: { period: string }) {
  const { says, face } = useFace(period, '@max-[19rem]:hidden', '@max-[19rem]:block');
  return (
    <Tooltip content={says} side="bottom" tap>
      <span className="ml-1 inline-flex items-center text-sm font-semibold text-ink-secondary">
        {face}
        <span className="sr-only">{says}</span>
      </span>
    </Tooltip>
  );
}

export default function TimeOfDayMenu({ campaign, phone, wide, dockTab = null, onFoldDock, className }: {
  campaign: Campaign;
  /** A phone: upright a sheet rather than a card under the bar. */
  phone?: boolean;
  /** The wide layout: the card is as wide as the title card above it. */
  wide?: boolean;
  /** An upright phone's tab whose panel is open: it and the sheet take each other's place on the dock. */
  dockTab?: string | null;
  onFoldDock?: () => void;
  className?: string;
}) {
  const { says, face } = useFace(campaign.currentVibe, '@max-[20rem]:hidden', '@max-[20rem]:block');
  const [open, setOpen] = useState(false);
  /** A phone's sheet stays mounted once used, so it can slide away. */
  const [used, setUsed] = useState(false);
  const [height, setHeight] = useState<SheetHeight>('full');
  const sideways = useMediaQuery(SIDEWAYS_QUERY);
  const asSheet = phone && !sideways;
  /** The Pass time window, as in the initiative panel; null until first opened. It keeps its unanswered day when closed. */
  const [passing, setPassing] = useState<boolean | null>(null);
  const moods = useMoods(open ? campaign.id : undefined);
  const close = () => setOpen(false);
  useEffect(() => { if (dockTab) setOpen(false); }, [dockTab]);

  const groups = (
    <>
      <MoodGrid campaignId={campaign.id} {...moods} />
      <VibeTracker onPassTime={() => setPassing(true)} />
      <AtmosphereWeather campaignId={campaign.id} open={open} onEditShelters={close} />
    </>
  );

  return (
    <>
      <Tooltip content={says} side="bottom" className={className}>
        <button
          type="button"
          aria-label={says}
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => { setOpen(!open); setUsed(true); if (!open && dockTab) onFoldDock?.(); }}
          className="inline-flex min-h-11 items-center gap-0.5 rounded-[10px] pr-1 pl-2 text-sm font-semibold text-ink-secondary transition-colors hover:bg-ink/[.06] aria-expanded:bg-ink/[.06] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand @max-[20rem]:min-w-11 @max-[20rem]:justify-center @max-[20rem]:bg-fill @max-[20rem]:px-0 @max-[20rem]:hover:bg-fill-on @max-[20rem]:aria-expanded:bg-fill-on"
        >
          {face}
          <ChevronDown aria-hidden="true" className="size-5 shrink-0 text-ink-muted @max-[20rem]:hidden" />
        </button>
      </Tooltip>
      {asSheet ? used && (
        <BottomSheet open={open} title={TITLE} subtitle={SUBTITLE} icon={Cloud} height={height} onHeightChange={setHeight} onClose={close} edges={PHONE_SHEET_EDGES}>
          {/* The head's own 2 px under its tile count towards the first group head's 28. */}
          <ScrollBody clearFoot className="h-full overflow-y-auto overscroll-contain px-u16 pb-u16 [&>:first-child>:first-child]:[--sub-above:.125rem]">{groups}</ScrollBody>
        </BottomSheet>
      ) : open && <Card wide={wide} toFoot={wide || phone} onClose={close}>{groups}</Card>}
      {passing !== null && <PassTime open={passing} rules={campaign.rules} onClose={() => setPassing(false)} />}
    </>
  );
}

function Card({ wide, toFoot, onClose, children }: { wide?: boolean; /** Nothing stands at the screen's foot, so the card reaches it. */ toFoot?: boolean; onClose: () => void; children: ReactNode }) {
  const trap = useFocusTrap(true, onClose);
  return (
    <>
      {/* A press beside the card only closes it, as beside a spell's window: nothing on the map moves by it. */}
      <div ref={toFoot ? hidesPanel : undefined} aria-hidden="true" data-hides-panel={toFoot || undefined} className="pointer-events-auto fixed inset-0" onClick={onClose} />
      <BarCard
        ref={trap}
        role="dialog"
        open
        title={TITLE}
        subtitle={SUBTITLE}
        icon={Cloud}
        onClose={onClose}
        // Under the title card, as wide as it and the panel below it; on a tablet it ends above the tab bar.
        className={cn('pointer-events-auto left-0 flex flex-col', wide ? 'w-[29.375rem]' : 'w-[25rem]', toFoot ? 'max-h-[calc(100dvh-var(--notice-h,0px)-4.75rem)]' : 'max-h-[calc(100dvh-var(--notice-h,0px)-8.875rem)]')}
      >
        {/* The body's own 16 px count towards the first head's 28. */}
        <div className="[&>:first-child>:first-child]:[--sub-above:1rem]">{children}</div>
      </BarCard>
    </>
  );
}
