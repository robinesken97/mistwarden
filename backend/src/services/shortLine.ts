// Added for Mistwarden on 2026-12-25.
/**
 * A feature's own short line in an imported text: a first paragraph `**In short:** One sentence.` It is stored beside the text (`shorts`,
 * by the feature's name) and taken out of it. Sent and withheld with the text (services/libraryText.ts).
 */

import { SHORT_LINE_MAX } from '../validators/classes';

/** The label, `**In short:**` or `**In short**:`, at the start of a line. */
export const IN_SHORT = /^\s*\*\*In short(?::\*\*|\*\*:)[ \t]*/i;

/**
 * The text without its "In short" paragraph, and the sentence of it. No text is ever lost: where the line is refused the text stays as
 * it is and `warning` says why for the import's preview, and a line that is all there is stays the text too.
 */
export function takeShort(text: string): { text: string; short?: string; warning?: string } {
  const label = IN_SHORT.exec(text);
  if (!label) return { text };
  const rest = text.slice(label[0].length);
  const end = rest.search(/\n\s*\n/);
  const short = (end < 0 ? rest : rest.slice(0, end)).replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim();
  const refused = (why: string) => ({ text, warning: `"In short" ${why}: not taken as the short line, the text is kept as it is` });
  if (!short) return refused('is empty');
  if (/[.!?]\s+\S/.test(short)) return refused('is more than one sentence');
  if (short.length > SHORT_LINE_MAX) return refused(`has ${short.length} characters, at most ${SHORT_LINE_MAX} fit`);
  return { text: (end < 0 ? '' : rest.slice(end).trim()) || short, short };
}

/**
 * An entry with the short lines of its features taken out of their texts into `shorts`; a feat's text is its description. What is
 * refused goes to `warnings`.
 */
export function withShorts<T extends { name: string; description: string; featureTexts: Record<string, string>; shorts: Record<string, string> }>(
  entry: T, feat: boolean, warnings: string[],
): T {
  const shorts = { ...entry.shorts };
  const take = (feature: string, text: string) => {
    const read = takeShort(text);
    if (read.short) shorts[feature] = read.short;
    if (read.warning) warnings.push(`"${feature}": ${read.warning}`);
    return read.text;
  };
  return {
    ...entry,
    description: feat ? take(entry.name, entry.description) : entry.description,
    featureTexts: Object.fromEntries(Object.entries(entry.featureTexts).map(([name, text]) => [name, take(name, text)])),
    shorts,
  };
}
