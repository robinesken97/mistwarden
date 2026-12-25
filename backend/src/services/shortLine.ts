// Added for Mistwarden on 2026-12-25.
/**
 * A feature's own short line in an imported text: a first paragraph `**In short:** One sentence.` It is stored beside the text (`shorts`,
 * by the feature's name) and taken out of it. Sent and withheld with the text (services/libraryText.ts).
 */

import { SHORT_LINE_MAX } from '../validators/classes';

/** The label, `**In short:**` or `**In short**:`, at the start of a line. */
export const IN_SHORT = /^\s*\*\*In short(?::\*\*|\*\*:)[ \t]*/i;

/** The text without its "In short" paragraph, the sentence of it, and what the import's preview says where it is left out. */
export function takeShort(text: string): { text: string; short?: string; warning?: string } {
  const label = IN_SHORT.exec(text);
  if (!label) return { text };
  const rest = text.slice(label[0].length);
  const end = rest.search(/\n\s*\n/);
  const short = (end < 0 ? rest : rest.slice(0, end)).replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim();
  const out = { text: end < 0 ? '' : rest.slice(end).trim() };
  if (!short) return { ...out, warning: '"In short" is empty: left out' };
  if (/[.!?]\s+\S/.test(short)) return { ...out, warning: '"In short" is more than one sentence: left out' };
  if (short.length > SHORT_LINE_MAX) return { ...out, warning: `"In short" has ${short.length} characters, at most ${SHORT_LINE_MAX} fit: left out` };
  return { ...out, short };
}

/**
 * An entry with the short lines of its features taken out of their texts into `shorts`; a feat's text is its description. What is left
 * out goes to `warnings`.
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
