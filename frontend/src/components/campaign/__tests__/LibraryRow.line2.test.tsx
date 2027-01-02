/**
 * A Library row's second line: whole parts that wrap onto the next line (.library-row-parts) and are never cut off,
 * as the long name of a player who moves a token was ("Player: Bartholomew Oakenshield...").
 */
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import LibraryRow from '../LibraryRow';

const row = (line: { value: string; facts: string[] }, source = { label: 'SRD', own: false }) =>
  render(<LibraryRow symbol={null} name="Scout" source={source} line={line} expanded={false} onToggle={() => {}} />);

describe('a Library row (LibraryRow)', () => {
  it('draws its second line as the parts that wrap, without the empty ones', () => {
    const { container } = row({ value: 'Material', facts: ['', 'Player: Bartholomew Oakenshield-Smythe'] });
    expect([...container.querySelectorAll('.library-row-parts > span')].map((part) => part.textContent)).toEqual(['Material', 'Player: Bartholomew Oakenshield-Smythe']);
    expect(container.querySelector('.library-row-parts b')).toBeNull();
  });

  it('names its source to a screen reader only, whatever it is: no source pill', () => {
    for (const source of [{ label: 'SRD', own: false }, { label: 'TOME', own: false }, { label: 'Campaign', own: true }]) {
      const { getByText, unmount } = row({ value: 'Medium', facts: [] }, source);
      expect(getByText(source.label)).toHaveClass('sr-only');
      unmount();
    }
  });
});
