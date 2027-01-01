// Added for Mistwarden on 2026-12-25.
// ============================================
// OpenRow: a row (ui/Row) that opens something. The whole row is one button named for what it does; a control at the row's
// end (a "...") stands above it, so it is never a button inside a button.
// ============================================

import { useId } from 'react';
import { ChevronRight } from 'lucide-react';
import { Row, type RowProps } from '@/components/ui/Row';

/** The sign at the end of a row that opens a page or a window. */
export const ROW_CHEVRON = <ChevronRight className="-mr-0.5 size-5 text-ink-muted" aria-hidden="true" />;

/** The same with its ink on the row's right edge, where segments and hairlines above it end there too (the top bar's card). */
export const ROW_CHEVRON_FLUSH = <ChevronRight className="-mr-[calc(1.25rem*8/24)] size-5 text-ink-muted" aria-hidden="true" />;

type OpenRowProps = Omit<RowProps, 'fill' | 'lineId'> & {
  /** The button's name. */
  label: string;
  onOpen: () => void;
  /** What the leading ring says, as its tooltip and for a screen reader. */
  leadTitle?: string;
  /** For a row that opens in its place: whether it is open. */
  expanded?: boolean;
};

export default function OpenRow({ label, onOpen, leadTitle, expanded, lead, line, disabled, ...row }: OpenRowProps) {
  const lineId = useId();
  const hintId = useId();
  const described = [leadTitle && hintId, line && lineId].filter(Boolean).join(' ');
  return (
    <Row
      {...row}
      line={line}
      lineId={lineId}
      // Above the button, so its tooltip shows; a press on it opens all the same.
      lead={leadTitle ? <span title={leadTitle} onClick={disabled ? undefined : onOpen} className="relative z-10 cursor-pointer">{lead}<span id={hintId} className="sr-only">{leadTitle}</span></span> : lead}
      fill="hover:before:bg-ink/[.06]"
    >
      <button
        type="button"
        aria-label={label}
        aria-expanded={expanded}
        aria-describedby={described || undefined}
        disabled={disabled}
        onClick={onOpen}
        className="absolute inset-0 rounded-lg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand"
      />
    </Row>
  );
}
