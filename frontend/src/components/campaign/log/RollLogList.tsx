// Added for Mistwarden on 2026-12-22.
// The roll log's one list, the Dice tab's at the table and the character page's: round bars, heads and cards (model.ts).

import { type CSSProperties, type ReactNode } from 'react';
import EventEntry, { type EventEntryProps } from '@/components/campaign/combat/EventLog';
import { LOG_AIR } from '@/components/campaign/DiceResult';
import { cn } from '@/utils/cn';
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
  /** What the events' entries take (combat/EventLog). */
  events: Pick<EventEntryProps, 'columns' | 'viewerIsGm' | 'form' | 'attackInHead' | 'lineGrid'>;
  /** Drawn under the card that holds this roll (the reroll button). */
  below?: { rollId: string; node: ReactNode };
  style?: CSSProperties;
  /** A character's picture by its name, for a head with no token. */
  pictures?: Readonly<Record<string, string>>;
}

/**
 * The events' result column (narrow list) stands with its middle on the cards' numbers: --log-result wide, pulled into the card's inset
 * by half of that less half the cards' number box (--roll-box, as wide as an entry's total of that many figures). Set on the column itself, over the entry's own --roll-result; a long
 * word reaches into the inset like the cards', so the entry's row does not clip sideways here.
 */
const COLUMN = { '--roll-box': '1.9375rem', '--log-result': '4.75rem', '--roll-pull': '1.40625rem' };
const COLUMN_WIDE = { '--roll-box': '2.9375rem', '--log-result': '5.5rem', '--roll-pull': '1.28125rem' };
const EVENT_COLUMN = '[&_.row]:[overflow-x:visible] [&_.row-trail]:-mr-(--roll-pull) [&_.row-trail]:[--roll-result:var(--log-result)] [&_.row-trail_.grid.w-full]:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] [&_.row-trail_[data-outcome]]:[translate:calc(-1*max(0px,50%-var(--roll-box)/2-.5rem))]';

export default function RollLogList({ items, userId, isGmRoller, events, below, style, pictures }: RollLogListProps) {
  // Three figures anywhere in the list widen the number column of all of it.
  const wide = events.columns.digits > 2 || items.some((i) => i.kind === 'roll' && String(i.roll.result).length > 2);
  // One flat list, keyed by the entry: a card keeps its element when the entry at the top drops off.
  const rows: ReactNode[] = [];
  logBlocks(items).forEach((block: LogBlock, i, blocks) => {
    if (block.kind === 'round') {
      rows.push(<li key={block.key} className={cn(i > 0 && 'pt-6')}><RoundBar round={block.round} /></li>);
      return;
    }
    // 24 px, a hairline, 24 px between two heads; 16 px from a round's bar to the first head.
    const apart = i === 0 ? '' : blocks[i - 1].kind === 'round' ? 'pt-4' : 'mt-6 border-t border-ink/12 pt-6';
    if (block.head) {
      rows.push(<li key={block.key} className={apart}><div className="pb-1"><GroupHead head={block.head} at={block.at} picture={pictures?.[block.head.name]} /></div></li>);
    }
    block.rows.forEach((row, r) => {
      const gap = r > 0 || block.head ? 'mt-u8' : apart;
      if (row.kind === 'event') {
        // The head over the group already says who and when: the event's own line of it goes, unless it carries the Secret pill.
        const said = !!block.head && !row.who && (row.event.actor && 'realName' in row.event.actor ? row.event.actor.realName ?? row.event.actor.name : row.event.actor?.name) === block.head.name && !row.event.secret;
        rows.push(<li key={row.key} data-log-ids={row.key} className={cn(gap, said && '[&_[data-log-entry=head]_.row-title]:hidden')}><div className={CARD}><EventEntry event={row.event} rolls={row.rolls} {...events} time /></div></li>);
      } else if (row.kind === 'line') {
        rows.push(<li key={row.key} data-log-ids={row.key} className={gap}><LineCard text={row.text} who={row.who ?? block.head?.name} named={row.who} /></li>);
      } else {
        const ids = [row.roll.id, row.damage?.id];
        rows.push(
          // The ids the card holds, for the log to follow an entry that lands in it (follow.ts).
          <li key={row.key} data-log-ids={[row.key, ...ids].join(' ')} className={cn('flex flex-col gap-u8', gap)}>
            <RollCard roll={row.roll} damage={row.damage} who={row.who} hidden={row.hidden} userId={userId} rollerIsGM={row.roll.userId !== null && isGmRoller(row.roll.userId)} />
            {below && ids.includes(below.rollId) && below.node}
          </li>,
        );
      }
    });
  });
  return <ul data-roll-log className={cn('m-0 flex list-none flex-col p-0 @container [--row-lead-gap:.5rem] [--row-ring:2rem]', EVENT_COLUMN, LOG_AIR)} style={{ ...style, ...(wide ? COLUMN_WIDE : COLUMN) } as CSSProperties}>{rows}</ul>;
}
