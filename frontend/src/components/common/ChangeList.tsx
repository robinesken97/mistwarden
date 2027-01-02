// Added for Mistwarden on 2026-12-25.
// The parts of a window that lists what happens (design rules 5), as the rest window draws them: RestWindow and the
// dialogs that ask through ConfirmDialog's `list`.
import type { ComponentProps, ReactNode } from 'react';
import { ArrowRight } from 'lucide-react';
import { OVER_FOOTER, SCROLL_TO_EDGE } from '@/components/ui/Modal';
import { Row, RowGroup, type RowProps } from '@/components/ui/Row';
import { scrollFade, useScrollMore } from '@/components/ui/ScrollCue';
import SheetRow from '@/components/sheet/SheetRow';
import { cn } from '@/utils/cn';

/** A value that changes, "38 → 44", in fixed columns so the figures of all rows stand under each other. `words` for two words in place of figures. */
export function Change({ from, to, words }: { from: ReactNode; to: ReactNode; words?: boolean }) {
  return (
    <span className={cn('grid items-center justify-items-center gap-1.5 text-base leading-5 font-bold whitespace-nowrap text-ink tabular-nums lining-nums', words ? 'grid-cols-[minmax(3.5rem,auto)_1rem_minmax(3.5rem,auto)]' : 'grid-cols-[minmax(1.75rem,auto)_1rem_minmax(1.75rem,auto)]')}>
      <span className="font-normal text-ink-muted [text-box:trim-both_cap_alphabetic]">{from}</span>
      <ArrowRight aria-hidden="true" className="size-4 text-ink-muted" />
      <span className="sr-only"> to </span>
      <span className="[text-box:trim-both_cap_alphabetic]">{to}</span>
    </span>
  );
}

/** One figure or word at a row's end, in its column. `words` for a column of words, wide enough that "Fallback" and a figure share a centre. */
export function Value({ children, words }: { children: ReactNode; words?: boolean }) {
  return <span className={cn('text-center text-base leading-5 font-bold text-ink tabular-nums lining-nums [text-box:trim-both_cap_alphabetic]', words ? 'min-w-18' : 'min-w-7')}>{children}</span>;
}

export type ListRow = { id: string } & ComponentProps<typeof SheetRow>;

interface GroupProps {
  name: string;
  /** The symbol of the element the group counts, before the head's word (6 px). */
  symbol?: ReactNode;
  count?: number;
  /** A line on the whole group, under its head. */
  note?: ReactNode;
  /** How many more there are than the rows list: said in a last row, centred. */
  more?: number;
}

function MoreRow({ more }: { more?: number }) {
  if (!more || more < 0) return null;
  // The list's last row, centred; `.row-more` gives it no least height, so the line's own ink counts (12 above it).
  return <li data-row-item=""><Row className="row-more" title={<span className="block text-center font-normal text-ink-muted">and {more.toLocaleString()} more</span>} /></li>;
}

/** A group head and its rows; nothing for an empty list. */
export function ListGroup({ name, symbol, count, note, more, rows }: GroupProps & { rows: readonly ListRow[] }) {
  if (!rows.length) return null;
  return (
    <RowGroup title={name} icon={symbol} count={count} note={note}>
      <ul aria-label={name}>
        {/* An opened row stands on its own surface: no hairline on it or under it. */}
        {rows.map(({ id, ...row }) => <li key={id} data-row-item="" className={cn(row.open && '[&>*]:border-t-0! [&+li>*]:border-t-0!')}><SheetRow {...row} /></li>)}
        <MoreRow more={more} />
      </ul>
    </RowGroup>
  );
}

/** The same, for rows whose ring is a picture: a token, a scene, a member. */
export function PictureGroup({ name, count, note, more, rows }: GroupProps & { rows: readonly ({ id: string } & RowProps)[] }) {
  if (!rows.length) return null;
  return (
    <RowGroup title={name} count={count} note={note}>
      <ul aria-label={name}>
        {rows.map(({ id, ...row }) => <li key={id} data-row-item=""><Row {...row} /></li>)}
        <MoreRow more={more} />
      </ul>
    </RowGroup>
  );
}

/** A symbol in the ring of a row's leading slot, where the row is no SheetRow. */
export function RingSymbol({ children, grey = false, ring, className }: { children: ReactNode; /** A grey ring round a white symbol, for a row that names a thing (the dashboard's campaigns and playlists). */ grey?: boolean; /** Colour classes in place of the ring's own (cn does not merge, so a second colour in className would not win). */ ring?: string; className?: string }) {
  return <span aria-hidden="true" className={cn('grid size-10 place-items-center rounded-full border-[1.5px] [&>svg]:size-5', ring ?? (grey ? 'border-ink-muted text-ink' : 'border-ink/22 text-ink-secondary'), className)}>{children}</span>;
}

/** What scrolls between a dialog's head and its buttons, fading where there is more (the Modal takes `fitContent`). */
export function ListScroll({ children }: { children: ReactNode }) {
  // A last row's 12 px of air may be hidden: a fade there would only dim a row that is all there.
  const { ref, more } = useScrollMore<HTMLDivElement>(undefined, 'y', 12);
  // The 6 px below keep the descenders of a last line whose box ends on its baseline.
  return <div ref={ref} data-list-scroll="" className={cn('-mt-1 -mb-1.5 -ml-u16 min-h-0 overflow-y-auto pt-1 pb-1.5 pl-u16', SCROLL_TO_EDGE, scrollFade(more, { axis: 'y' }))}>{children}</div>;
}

/** The lead line and what it lists, and under them a refusal, which stands over the buttons whatever the list's length. */
export function ListBody({ lead, problem, children }: { lead: ReactNode; problem?: ReactNode; children?: ReactNode }) {
  return (
    <>
      <ListScroll>
        <p className="text-sm text-ink-muted [text-box:trim-both_cap_alphabetic] not-supports-[text-box:trim-both_cap_alphabetic]:-my-[.3125rem]">{lead}</p>
        {children}
      </ListScroll>
      {problem && <p role="alert" className={cn(OVER_FOOTER, 'shrink-0 pt-3 text-sm text-danger-ink')}>{problem}</p>}
    </>
  );
}
