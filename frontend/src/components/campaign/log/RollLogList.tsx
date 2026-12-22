// Added for Mistwarden on 2026-12-22.
// The roll log's one list, the Dice tab's at the table and the character page's: round bars, heads and cards (model.ts).

import { type CSSProperties, type ReactNode } from 'react';
import EventEntry, { type EventEntryProps } from '@/components/campaign/combat/EventLog';
import { LOG_AIR } from '@/components/campaign/DiceResult';
import { cn } from '@/utils/cn';
import type { DiceRolledEvent } from '@/types';
import { logBlocks, type LogBlock, type LogSource } from './model';
import { CARD, GroupHead, RoundBar } from './parts';
import RollCard from './RollCard';
import LineCard from './LineCard';

export interface RollLogListProps {
  /** The log's entries, oldest first. */
  items: ReadonlyArray<LogSource>;
  userId: string | undefined;
  /** Whether a roll's roller is a GM of the campaign. */
  isGmRoller: (userId: string) => boolean;
  /** Name who pressed the button where someone else did (the sheet's log). */
  showRoller?: boolean;
  /** What the events' entries take (combat/EventLog). */
  events: Pick<EventEntryProps, 'columns' | 'viewerIsGm' | 'form' | 'attackInHead' | 'lineGrid'>;
  /** The events stand in cards (the sheet's log, where they always did). */
  framedEvents?: boolean;
  /** Drawn under the card that holds this roll (the reroll button). */
  below?: { rollId: string; node: ReactNode };
  style?: CSSProperties;
}

export default function RollLogList({ items, userId, isGmRoller, showRoller, events, framedEvents = false, below, style }: RollLogListProps) {
  // One pass over the list as given: nothing is sorted here.
  const blocks = logBlocks(items);
  return (
    <div data-roll-log className={cn('flex flex-col @container', LOG_AIR)} style={style}>
      {blocks.map((block: LogBlock, i) => (block.kind === 'round' ? (
        <div key={block.key} className={cn(i > 0 && 'pt-6')}><RoundBar round={block.round} /></div>
      ) : (
        // 24 px, a hairline, 24 px between two heads; 16 px from a round's bar to the first head.
        <div key={block.key} data-log-group className={cn('flex flex-col gap-u8', i > 0 && (blocks[i - 1].kind === 'round' ? 'pt-4' : 'mt-6 border-t border-ink/12 pt-6'))}>
          {block.head && <div className="pb-1"><GroupHead head={block.head} at={block.at} /></div>}
          {block.rows.map((row) => {
            // An event draws itself as before, on the list's full width at the table: in a card of the dice panel its head's columns run into each other. Its right inset is a card's, so both kinds' totals share one column, where the list is wide enough for the head.
            if (row.kind === 'event') return <div key={row.key} className={framedEvents ? CARD : 'border-y border-ink/12 @min-[22rem]:pr-[calc(1rem+1px)]'}><EventEntry event={row.event} rolls={row.rolls} {...events} time /></div>;
            if (row.kind === 'line') return <LineCard key={row.key} text={row.text} who={row.who ?? block.head?.name} named={row.who} />;
            const rerolls = below && [row.roll, ...row.damage].some((r: DiceRolledEvent) => r.id === below.rollId);
            return (
              <div key={row.key} className="flex flex-col gap-u8">
                <RollCard roll={row.roll} damage={row.damage} who={row.who} userId={userId} rollerIsGM={row.roll.userId !== null && isGmRoller(row.roll.userId)} showRoller={showRoller && row.roll.userId !== userId} />
                {rerolls && below.node}
              </div>
            );
          })}
        </div>
      )))}
    </div>
  );
}
