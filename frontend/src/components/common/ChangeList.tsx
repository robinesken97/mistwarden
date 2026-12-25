// Added for Mistwarden on 2026-12-25.
// The parts of a window that lists what happens (design rules 5), as the rest window draws them: RestWindow and the
// dialogs that ask through ConfirmDialog's `list`.
import type { ComponentProps, ReactNode } from 'react';
import { ArrowRight } from 'lucide-react';
import { SCROLL_TO_EDGE } from '@/components/ui/Modal';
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

/** One figure or word at a row's end, in its column. */
export function Value({ children }: { children: ReactNode }) {
  return <span className="min-w-7 text-center text-base leading-5 font-bold text-ink tabular-nums lining-nums [text-box:trim-both_cap_alphabetic]">{children}</span>;
}

export type ListRow = { id: string } & ComponentProps<typeof SheetRow>;

/** A group head and its rows; nothing for an empty list. */
export function ListGroup({ name, count, rows }: { name: string; count?: number; rows: readonly ListRow[] }) {
  if (!rows.length) return null;
  return (
    <RowGroup title={name} count={count}>
      <ul>{rows.map(({ id, ...row }) => <li key={id} data-row-item=""><SheetRow {...row} /></li>)}</ul>
    </RowGroup>
  );
}

/** The same, for rows whose ring is a picture: a token, a scene, a member. */
export function PictureGroup({ name, count, rows }: { name: string; count?: number; rows: readonly ({ id: string } & RowProps)[] }) {
  if (!rows.length) return null;
  return (
    <RowGroup title={name} count={count}>
      <ul>{rows.map(({ id, ...row }) => <li key={id} data-row-item=""><Row {...row} /></li>)}</ul>
    </RowGroup>
  );
}

/** A symbol in the ring of a row's leading slot, where the row is no SheetRow. */
export function RingSymbol({ children }: { children: ReactNode }) {
  return <span aria-hidden="true" className="grid size-10 place-items-center rounded-full border-[1.5px] border-ink/22 text-ink-secondary [&>svg]:size-5">{children}</span>;
}

/** The lead line and what it lists, scrolling above the dialog's buttons (the Modal takes `fitContent`). */
export function ListBody({ lead, children }: { lead: ReactNode; children?: ReactNode }) {
  const { ref, more } = useScrollMore<HTMLDivElement>(undefined, 'y');
  return (
    <div ref={ref} className={cn('-mt-1 min-h-0 overflow-y-auto pt-1', SCROLL_TO_EDGE, scrollFade(more, { axis: 'y' }))}>
      <p className="text-sm text-ink-muted [text-box:trim-both_cap_alphabetic] not-supports-[text-box:trim-both_cap_alphabetic]:-my-[.3125rem]">{lead}</p>
      {children}
    </div>
  );
}
