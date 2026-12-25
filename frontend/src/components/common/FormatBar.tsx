// Added for Mistwarden on 2026-12-25.
// ============================================
// The formatting buttons under a text field that holds Markdown (a note, a document): each puts Markdown round the selection or at
// the start of its lines. The text goes in as typed text does, so the browser's undo takes it back and the field's own onChange hears it.
// ============================================

import type { RefObject } from 'react';
import { Bold, Heading, Italic, Link, List, Quote, type LucideIcon } from 'lucide-react';
import IconButton from '@/components/ui/IconButton';
import { cn } from '@/utils/cn';
import { formatMarkdown, type MarkdownFormat } from '@/utils/markdownFormat';

const FORMATS: Array<[MarkdownFormat, string, LucideIcon]> = [
  ['heading', 'Heading', Heading], ['bold', 'Bold', Bold], ['italic', 'Italic', Italic], ['list', 'List', List], ['quote', 'Quote', Quote], ['link', 'Link', Link],
];

/** `text` in place of what is selected, as if typed. */
function insertText(field: HTMLTextAreaElement, text: string) {
  // Deprecated, and the one way that keeps the field's undo; where a browser no longer has it the text goes in without.
  if (document.execCommand?.('insertText', false, text)) return;
  field.setRangeText(text);
  field.dispatchEvent(new Event('input', { bubbles: true }));
}

export default function FormatBar({ field, disabled, className }: { field: RefObject<HTMLTextAreaElement | null>; disabled?: boolean; className?: string }) {
  const press = (format: MarkdownFormat) => {
    const el = field.current;
    if (!el) return;
    const { from, to, text, start, end } = formatMarkdown(format, el.value, el.selectionStart, el.selectionEnd);
    // No room left: half a mark would be worse than none.
    if (el.maxLength >= 0 && el.value.length - (to - from) + text.length > el.maxLength) return;
    el.focus({ preventScroll: true });
    if (text !== el.value.slice(from, to)) {
      el.setSelectionRange(from, to);
      insertText(el, text);
    }
    el.setSelectionRange(start, end);
  };
  return (
    <div role="group" aria-label="Formatting" className={cn('flex gap-2', className)}>
      {FORMATS.map(([format, label, icon]) => (
        <IconButton key={format} icon={icon} label={label} title={`${label}.`} ghost disabled={disabled}
          // The field keeps the focus and what is selected in it, and a phone its keyboard.
          onMouseDown={(e) => e.preventDefault()} onClick={() => press(format)} />
      ))}
    </div>
  );
}
