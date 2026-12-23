/**
 * A tab's line 2 columns (useLibraryColumns) are set on the list each time it
 * is drawn. The Creature Library and the Token Manager stay mounted while
 * their panel closes, and the panel draws the list again as a new element on
 * the next open: that element too must get `--library-l2-0` and the rest, or every row's
 * cells share out its width by their own text and no column lines up.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import LibraryRow, { useLibraryColumns } from '../LibraryRow';
import { CR_WORDS } from '@/utils/libraryRowContent';
import css from '../../../index.css?raw';

/** The CR column fixed at its width, the cell after it the rest (at least 6em). */
const FIXED = '0 0 40px';
const REST = '1 1 6em';

function List({ open }: { open: boolean }) {
  const ref = useLibraryColumns<HTMLDivElement>({ line2: [CR_WORDS] });
  return open ? <div ref={ref} data-testid="rows" /> : null;
}

describe('useLibraryColumns', () => {
  beforeEach(() => {
    // jsdom lays nothing out: give every text a width, as a browser would.
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 40 } as DOMRect);
  });
  afterEach(() => vi.restoreAllMocks());

  it('gives the list its fixed CR column and the rest to the facts', () => {
    const { getByTestId } = render(<List open />);
    const rows = getByTestId('rows');
    expect(rows.style.getPropertyValue('--library-l2-0')).toBe(FIXED);
    expect(rows.style.getPropertyValue('--library-l2-1')).toBe(REST);
    expect(rows.style.getPropertyValue('--library-l2-2')).toBe('');
  });

  it('carries the 17 px gap of a later fixed column as padding in its basis', () => {
    function Two() {
      const ref = useLibraryColumns<HTMLDivElement>({ line2: [['a'], ['b']] });
      return <div ref={ref} data-testid="two" />;
    }
    const { getByTestId } = render(<Two />);
    const two = getByTestId('two');
    expect(two.style.getPropertyValue('--library-l2-0')).toBe('0 0 40px');
    expect(two.style.getPropertyValue('--library-l2-1')).toBe('0 0 57px');
    expect(two.style.getPropertyValue('--library-l2-2')).toBe(REST);
  });

  it('gives the columns again to a list drawn anew after its panel closed', () => {
    const { getByTestId, rerender } = render(<List open />);
    const first = getByTestId('rows');
    rerender(<List open={false} />);
    rerender(<List open />);
    const second = getByTestId('rows');
    expect(second).not.toBe(first);
    expect(second.style.getPropertyValue('--library-l2-0')).toBe(FIXED);
  });
});

/**
 * Line 2 never runs under the pills: a cell that does not fit wraps onto a second line the row
 * clips, so trailing columns drop whole, and a cell alone on the line truncates. jsdom lays
 * nothing out, so this pins the rules that do it (checked in the browser at 390 px).
 */
describe('line 2 of a Library row (index.css)', () => {
  const rule = (selector: string) => css.slice(css.indexOf(selector), css.indexOf('}', css.indexOf(selector)));

  it('wraps its cells and clips the second line, so trailing columns drop', () => {
    expect(rule('.library-row > .library-row-l2 {')).toContain('flex-wrap: wrap');
    expect(rule('.library-row > .library-row-l2:not(:has(> :only-child))')).toMatch(/max-height: var\(--row-l2-lh\);\s*overflow: hidden/);
  });

  it('truncates a cell that fills the line with an ellipsis, and never lets it overflow', () => {
    const cells = rule('.library-row > .library-row-l2 > * {');
    expect(cells).toContain('text-overflow: ellipsis');
    expect(cells).toContain('max-width: 100%');
    expect(cells).toContain('white-space: nowrap');
  });
});

describe('a Library row (LibraryRow)', () => {
  const sep = (line: { value: string; facts: string[] }) => {
    const { container } = render(<LibraryRow symbol={null} name="Dwarf" source={{ label: 'SRD', own: false }} line={line} expanded={false} onToggle={() => {}} />);
    return [...container.querySelectorAll('.library-row-l2 > span')].map((cell) => cell.hasAttribute('data-sep'));
  };

  it('draws its second line in regular weight: no bold cell', () => {
    const { container } = render(<LibraryRow symbol={null} name="Dwarf" source={{ label: 'SRD', own: false }} line={{ value: 'Medium', facts: ['25 ft'] }} expanded={false} onToggle={() => {}} />);
    expect(container.querySelector('.library-row-l2 b')).toBeNull();
  });

  it('names its source to a screen reader only, whatever it is: no source pill', () => {
    for (const source of [{ label: 'SRD', own: false }, { label: 'TOME', own: false }, { label: 'Campaign', own: true }]) {
      const { getByText, unmount } = render(<LibraryRow symbol={null} name="Dwarf" source={source} line={{ value: 'Medium', facts: [] }} expanded={false} onToggle={() => {}} />);
      expect(getByText(source.label)).toHaveClass('sr-only');
      unmount();
    }
  });

  it('marks a hairline in front of a column only where a value stands to its left', () => {
    expect(sep({ value: 'Medium', facts: ['25 ft', 'Darkvision'] })).toEqual([false, true, true]);
    // Nothing follows the speed: no trailing hairline.
    expect(sep({ value: 'Small', facts: ['25 ft', ''] })).toEqual([false, true, false]);
    expect(sep({ value: 'Medium', facts: ['', 'Fly 50 ft'] })).toEqual([false, false, true]);
  });
});

describe('the hairline and the pills (index.css)', () => {
  const rule = (selector: string) => css.slice(css.indexOf(selector), css.indexOf('}', css.indexOf(selector)));

  it('draws the hairline 1 px wide and as tall as the capitals, 8 px of air on each side', () => {
    expect(rule('.library-row-l2 > [data-sep]::before {\n')).toMatch(/left: 8px;[^}]*width: 1px;[^}]*height: \.625rem/);
    expect(rule('.library-row-l2 > [data-sep]::before { top')).toContain('height: 1cap');
    expect(rule('.library-row > .library-row-l2 > :not(:first-child)')).toContain('padding-left: 17px');
  });

  it('sets line 2 under the name by the row primitive\'s gap (ROWS), grey', () => {
    expect(rule('.library-row-l2 {')).toContain('margin-top: var(--row-l2)');
    expect(rule('.library-row-l2 {')).toContain('color: var(--color-ink-muted)');
  });
});
