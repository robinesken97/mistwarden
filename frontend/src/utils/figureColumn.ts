// Added for Mistwarden on 2027-01-02.
/**
 * A rehype plugin: marks the first column of a table that only counts ("1", "01–05", "3rd" under "d8" or "Level") with
 * `data-figures`, so that it is as wide as its longest entry with the figures in its middle (styles/note-markdown.css).
 */

interface HastNode {
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
}

const FIGURE = /^(?:\d*d)?\d+(?:st|nd|rd|th)?(?:\s*(?:[-\u2013\u2014/,]|or|to)\s*\d+(?:st|nd|rd|th)?)*\+?$/i;

const textOf = (node: HastNode): string => node.value ?? (node.children ?? []).map(textOf).join('');
const all = (node: HastNode, tag: string): HastNode[] => (node.children ?? []).flatMap((child) => (child.tagName === tag ? [child] : all(child, tag)));

export default function rehypeFigureColumn() {
  return (tree: unknown): void => {
    for (const table of all(tree as HastNode, 'table')) {
      const firsts = all(table, 'tr').map((row) => row.children?.find((cell) => cell.tagName === 'td' || cell.tagName === 'th')).filter((cell) => cell !== undefined);
      const cells = firsts.filter((cell) => cell.tagName === 'td');
      if (cells.length > 0 && cells.every((cell) => FIGURE.test(textOf(cell).trim()))) firsts.forEach((cell) => { cell.properties = { ...cell.properties, dataFigures: '' }; });
    }
  };
}
