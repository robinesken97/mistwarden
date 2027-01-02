// Added for Mistwarden on 2026-12-26.
/**
 * A library's Markdown as one plain line, where a place shows a text's first sentence without rendering it: tables,
 * headings' marks, emphasis and quote marks are gone, the words stay.
 */
export const plainLine = (text: string | null | undefined): string => (text ?? '')
  .split('\n')
  .filter((line) => !/^\s*\|/.test(line))
  .map((line) => line.replace(/^\s*(?:#{1,6}|>)\s*/, ''))
  .join(' ')
  .replace(/\*\*|__/g, '')
  .replace(/(^|[^\w])[*_](\S(?:.*?\S)?)[*_](?![\w])/g, '$1$2')
  .replace(/\s+/g, ' ')
  // A word the source broke at its hyphen: "self- expression", not "two- and three-story" nor a dash.
  .replace(/([a-z])- (?!(?:and|or|to|that|und|oder|bis)\b)(?=[a-z])/g, '$1-')
  .trim();

/** Whether a text carries Markdown that plain printing would show as marks. */
export const hasMarkdown = (text: string): boolean => /\*\*|__|^\s*\||^\s*#{1,6}\s/m.test(text);
