// A choice in a list of rows (ui/Row): the row is a label over a real radio, hidden, so a click anywhere, the arrows and a
// screen reader work as on any radio group, and the radio is named by everything the row shows. The chosen row is filled as
// the menu's chosen row is (reaching 12 px past the text lines) and keeps its check, which stands in the trailing button
// slot's column (as ItemEditor's Material); the others show an empty circle there, so a list with nothing chosen yet asks for a choice. The fill and the focus ring are one box behind the row, inside RadioList's room.
import type { ReactNode } from 'react';
import { Check } from 'lucide-react';
import { Row } from '@/components/ui/Row';
import { cn } from '@/utils/cn';

interface RadioRowProps {
  name: string;
  value: string;
  checked: boolean;
  onChange: () => void;
  title: ReactNode;
  line?: ReactNode;
  lead?: ReactNode;
  /** Before the check, in the row's trailing slots. */
  trailing?: ReactNode;
  disabled?: boolean;
}

/**
 * The list of RadioRows: 12 px of room each side for the chosen row's fill and the focus ring, which a scrolling list would cut: the dialog scrolls, never the list.
 * Not a `row-list` (its negative bottom margin would take the air under the last row from the hairline to the next group).
 * The fill is the list's frame: its end, not the last row's ink, is what stands 16 px from the footer. The hairlines
 * beside a filled row (chosen or hovered) go, as a select row's do (index.css .select-rows). A list of one-line rows is
 * as tall as its ink with a mouse (the 34 px text block of index.css ROWS would put 11 px more air above and below the
 * words); on a touch screen it keeps that block, for the 44 px target. The check overhangs its slot by 4 px for the same reason.
 */
export function RadioList({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <div role={label ? 'radiogroup' : undefined} aria-label={label} className={cn('-mx-3 px-3', 'pointer-fine:[&:not(:has(.row-line))>.row>.row-text]:min-h-0!', '[&>:is(:hover,:has(:checked))]:border-t-transparent! [&>:is(:hover,:has(:checked))+*]:border-t-transparent!')}>
      {children}
    </div>
  );
}

export default function RadioRow({ name, value, checked, onChange, title, line, lead, trailing, disabled }: RadioRowProps) {
  return (
    <Row
      as="label"
      lead={lead}
      title={title}
      line={line}
      className={cn(
        'relative isolate cursor-pointer before:absolute before:-inset-x-3 before:inset-y-0 before:-z-10 before:rounded-lg before:content-[""]',
        'hover:before:bg-ink/[.08] has-[:checked]:before:bg-ink/[.08]',
        'has-[:focus-visible]:before:outline-2 has-[:focus-visible]:before:-outline-offset-2 has-[:focus-visible]:before:outline-brand',
        'has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50 has-[:disabled]:hover:before:bg-transparent',
      )}
      trailing={<>{trailing}<span className="row-slot -my-1" aria-hidden="true">{checked ? <Check className="size-5 text-brand-ink" /> : <span className="size-5 rounded-full border border-ink/40" />}</span></>}
    >
      <input type="radio" name={name} value={value} checked={checked} onChange={onChange} disabled={disabled}
        className="absolute inset-0 m-0 size-full appearance-none opacity-0 focus:outline-none" />
    </Row>
  );
}
