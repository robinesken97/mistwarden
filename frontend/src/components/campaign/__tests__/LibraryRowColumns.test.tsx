/**
 * A tab's line 2 columns (useLibraryColumns) are set on the list each time it
 * is drawn. The Creature Library and the Token Manager stay mounted while
 * their panel closes, and the panel draws the list again as a new element on
 * the next open: that element too must get `--library-l2`, or every row's
 * cells share out its width by their own text and no column lines up.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import { useLibraryColumns } from '../LibraryRow';
import { CR_WORDS } from '@/utils/libraryRowContent';

/** The CR column's width, the rest for the facts; jsdom may write the 0 as 0px. */
const COLUMNS = /^40px minmax\(0(px)?, ?1fr\)$/;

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
    expect(getByTestId('rows').style.getPropertyValue('--library-l2')).toMatch(COLUMNS);
  });

  it('gives the columns again to a list drawn anew after its panel closed', () => {
    const { getByTestId, rerender } = render(<List open />);
    const first = getByTestId('rows');
    rerender(<List open={false} />);
    rerender(<List open />);
    const second = getByTestId('rows');
    expect(second).not.toBe(first);
    expect(second.style.getPropertyValue('--library-l2')).toMatch(COLUMNS);
  });
});
