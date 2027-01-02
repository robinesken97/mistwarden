// A choice in a list of rows (ui/Row): the row is a label over a real radio, hidden, so a click anywhere, the arrows and a
// screen reader work as on any radio group, and the radio is named by everything the row shows. CheckRow is its sibling for
// picking SEVERAL: the same row over a real checkbox (Space toggles), an empty rounded square at the right, a filled one with a
// check once chosen. Where exactly one can be chosen, use RadioRow. The chosen row is filled as
// the menu's chosen row is (reaching 12 px past the text lines) and keeps its check, which stands in the trailing button
// slot's column (as ItemEditor's Material); the others show an empty circle there (its ink ends on the row's right line), so a list with nothing chosen yet asks for a choice. The fill and the focus ring are one box behind the row, inside RadioList's room.
import type { ReactNode } from 'react';
import { Check } from 'lucide-react';
import { Row } from '@/components/ui/Row';
import { scrollFade, useScrollMore } from '@/components/ui/ScrollCue';
import { cn } from '@/utils/cn';

interface ChoiceProps {
  checked: boolean;
  onChange: () => void;
  title: ReactNode;
  /** A muted pill beside the title (Row's). */
  pill?: ReactNode;
  line?: ReactNode;
  lead?: ReactNode;
  /** Before the mark, in the row's trailing slots. */
  trailing?: ReactNode;
  disabled?: boolean;
}

interface RadioRowProps extends ChoiceProps {
  name: string;
  value: string;
  /** Only the picked row carries a mark, a plain check: no empty circles. 'brand': the check in lilac, as a menu's. */
  quiet?: boolean | 'brand';
}

/**
 * The list of RadioRows: 12 px of room each side for the chosen row's fill and the focus ring, which a scrolling list would cut: the dialog scrolls, never the list.
 * Not a `row-list` (its negative bottom margin would take the air under the last row from the hairline to the next group).
 * The fill is the list's frame: its end, not the last row's ink, is what stands 16 px from the footer. The hairlines
 * beside a filled row (chosen among radios, or hovered) go, as a select row's do (index.css .select-rows); the row after a chosen one is named (`label`), see hasUniversal.test.ts. A one-line row is 44 px tall (a pressable row with no ring, index.css ROWS). The check overhangs its slot by 4 px.
 * `scrolls`, a max-height class, makes the list scroll in itself where a dialog cannot (a card in a panel, a short window):
 * it then fades where there is more (ScrollCue) and keeps 4 px of room above and below for the first line's tops and the focus ring.
 * `groups`: its children are RowGroups, each holding a list of its own, which draw their rows' hairlines, so this one only frames and scrolls them.
 */
function ChoiceList({ several, label, children, scrolls, groups }: { several?: boolean; label?: string; children: ReactNode; scrolls?: string; groups?: boolean }) {
  const { ref, more } = useScrollMore<HTMLDivElement>(undefined, 'y');
  return (
    <div ref={scrolls ? ref : undefined} role={label ? (several ? 'group' : 'radiogroup') : undefined} aria-label={label} className={cn('-mx-3 px-3', !groups && (several ? '[&>:hover]:border-t-transparent! [&>:hover+*]:border-t-transparent!' : '[&>:is(:hover,:has(:checked))]:border-t-transparent! [&>:is(:hover,:has(:checked))+label]:border-t-transparent!'), scrolls && ['-my-1 overflow-y-auto overscroll-contain py-1', scrolls, scrollFade(more, { axis: 'y' })].filter(Boolean).join(' '))}>
      {children}
    </div>
  );
}

export function RadioList(props: { label?: string; children: ReactNode; scrolls?: string }) {
  return <ChoiceList {...props} />;
}

/** The list of CheckRows (several can be chosen): a group named by `label`. */
export function CheckList(props: { label?: string; children: ReactNode; scrolls?: string; groups?: boolean }) {
  return <ChoiceList several {...props} />;
}

/** The one row of both: `type` and `mark` are all that tell them apart. */
function ChoiceRow({ type, name, value, mark, checked, onChange, title, pill, line, lead, trailing, disabled }: ChoiceProps & { type: 'radio' | 'checkbox'; name?: string; value?: string; mark: ReactNode }) {
  return (
    <Row
      as="label"
      lead={lead}
      title={title}
      pill={pill}
      line={line}
      className={cn(
        'relative isolate cursor-pointer before:absolute before:-inset-x-3 before:inset-y-0 before:-z-10 before:rounded-lg before:content-[""]',
        // Several ticked rows in a run would be one block of fill against the heads and buttons: their filled box says it.
        'hover:before:bg-ink/[.08]', type === 'radio' && 'has-[:checked]:before:bg-ink/[.08]',
        'has-[:focus-visible]:before:outline-2 has-[:focus-visible]:before:-outline-offset-2 has-[:focus-visible]:before:outline-brand',
        'has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50 has-[:disabled]:hover:before:bg-transparent',
      )}
      trailing={<>{trailing}<span className="row-slot row-slot-end -my-1" aria-hidden="true">{mark}</span></>}
    >
      <input type={type} name={name} value={value} checked={checked} onChange={onChange} disabled={disabled}
        className="absolute inset-0 m-0 size-full appearance-none opacity-0 focus:outline-none" />
    </Row>
  );
}

export default function RadioRow({ checked, quiet, ...rest }: RadioRowProps) {
  const off = quiet ? null : <span className="size-5 rounded-full border border-ink/40" />;
  return <ChoiceRow type="radio" checked={checked} mark={checked ? <Check className={cn('size-5', quiet === true ? 'text-ink' : 'text-brand-ink')} /> : off} {...rest} />;
}

/** A row that goes along or not, among several: an empty rounded square when it is not chosen, a filled one with a check when it is. */
export function CheckRow({ checked, ...rest }: ChoiceProps) {
  return <ChoiceRow type="checkbox" checked={checked} mark={checked ? <span className="grid size-5 place-items-center rounded-md bg-brand text-brand-text"><Check className="size-4" /></span> : <span className="size-5 rounded-md border border-ink/40" />} {...rest} />;
}
