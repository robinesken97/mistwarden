// Added for Mistwarden on 2026-12-25.
/** What a formatting button does to a Markdown text (components/common/FormatBar.tsx). Pure: the field puts it in. */

export type MarkdownFormat = 'heading' | 'bold' | 'italic' | 'list' | 'quote' | 'link';

/** `text` goes in the place of `from` to `to`; `start` and `end` are the selection after it. */
export interface MarkdownEdit { from: number; to: number; text: string; start: number; end: number }

const AROUND = { bold: '**', italic: '*' } as const;
const LINE_START = { heading: '## ', list: '- ', quote: '> ' } as const;
const LINK_TO = 'https://';

export function formatMarkdown(format: MarkdownFormat, value: string, start: number, end: number): MarkdownEdit {
  const selected = value.slice(start, end);
  if (format === 'bold' || format === 'italic') {
    const mark = AROUND[format];
    // Nothing to mark: the cursor goes between the marks.
    if (!selected.trim()) return { from: start, to: end, text: `${mark}${mark}${selected}`, start: start + mark.length, end: start + mark.length };
    // Marks hold within one line and never beside a space, so each line has its own, round its words.
    const text = selected.replace(/\S(?:.*\S)?/g, (words) => `${mark}${words}${mark}`);
    return { from: start, to: end, text, start, end: start + text.length };
  }
  if (format === 'link') {
    const text = `[${selected}](${LINK_TO})`;
    // The words first; where they stand already, the address.
    const at = start + 1 + (selected ? selected.length + 2 : 0);
    return { from: start, to: end, text, start: at, end: at + (selected ? LINK_TO.length : 0) };
  }
  const mark = LINE_START[format];
  const from = value.lastIndexOf('\n', start - 1) + 1;
  // A selection that ends at a line's start does not mean that line.
  const last = end > start && value[end - 1] === '\n' ? end - 1 : end;
  const next = value.indexOf('\n', last);
  const to = next === -1 ? value.length : next;
  const lines = value.slice(from, to).split('\n');
  const text = lines.map((line) => (line.startsWith(mark) || (!line.trim() && lines.length > 1) ? line : `${mark}${line}`)).join('\n');
  const grown = text.length - (to - from);
  return start === end ? { from, to, text, start: start + grown, end: start + grown } : { from, to, text, start: from, end: from + text.length };
}
