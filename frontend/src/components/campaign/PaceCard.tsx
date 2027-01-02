// Added for Mistwarden on 2027-01-02.
/** The travel pace while it lasts ("Fast pace, passive Perception -5"), with Clear: the DM's, in the top cards' row, and under it where that has no room. */
import { Footprints } from 'lucide-react';
import Button from '@/components/ui/Button';
import Tooltip from '@/components/ui/Tooltip';
import { cardMotion, useMotionRef } from '@/components/ui/slideAway';
import { TABLE_CARD } from '@/constants/layout';
import socket from '@/services/socket';
import { useBeforeFight } from '@/stores/beforeFightStore';
import { floatingPace, useTableChrome } from '@/stores/tableChromeStore';
import { paceWords } from '@/utils/beforeFight';
import { cn } from '@/utils/cn';
import { useAsk } from './combat/TableCards';

export default function PaceCard({ inRow }: { inRow: boolean }) {
  const pace = useBeforeFight((s) => s.pace);
  const banner = useTableChrome((s) => s.banner);
  // Looking as a player: what only the DM is told steps aside.
  const preview = useTableChrome((s) => s.playerPreview);
  const { busy, ask } = useAsk();
  const moved = useMotionRef(cardMotion.above, inRow ? null : floatingPace);
  if (!pace || preview) return null;
  const words = paceWords(pace);
  const short = words.split(',')[0];
  const card = (
    <section
      ref={moved} data-table-card="" aria-label="Travel pace"
      style={inRow ? undefined : { top: `calc(4.25rem + ${banner}px)` }}
      className={cn(TABLE_CARD, 'pointer-events-auto flex h-13 w-fit items-center gap-1.5 pl-4 pr-1 text-sm font-semibold text-ink-secondary', !inRow && 'absolute left-[max(0.5rem,env(safe-area-inset-left))] z-[31]')}
    >
      <Footprints className="size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
      {/* Short of room the pace alone, what it does in the tooltip. */}
      <span className={cn('whitespace-nowrap [text-box:trim-both_cap_alphabetic]', inRow && 'hidden @min-[23rem]:block')}>{words}</span>
      {inRow && <Tooltip content={`${words}.`} side="bottom" tap><span className="whitespace-nowrap [text-box:trim-both_cap_alphabetic] @min-[23rem]:hidden">{short}</span></Tooltip>}
      <Button variant="ghost" className="ml-1 min-h-10 px-3! py-0! rounded-xl! text-sm pointer-coarse:min-h-11" title="The day's march is over: the pace counts no longer." loading={busy} onClick={() => void ask(socket.clearTravelPace())}>Clear</Button>
    </section>
  );
  return inRow ? <div className="@container flex min-w-0 flex-1">{card}</div> : card;
}
