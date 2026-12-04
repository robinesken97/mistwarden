// Added for Mistwarden on 2026-12-04.
import { it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import ListRow from '../ListRow';

it('is a list item with the picture, the title, the meta and the actions', () => {
  render(
    <ul>
      <ListRow
        thumbnail={<img src="x.png" alt="Map 3" className="size-14" />}
        title="Map 3"
        meta="Shown to everyone"
        actions={<button type="button">Rename</button>}
      />
    </ul>
  );
  const row = screen.getByRole('listitem');
  expect(row).toContainElement(screen.getByRole('img', { name: 'Map 3' }));
  expect(row).toHaveTextContent('Map 3');
  expect(row).toHaveTextContent('Shown to everyone');
  expect(row).toContainElement(screen.getByRole('button', { name: 'Rename' }));
});

it('puts the title line at the top and the meta at the foot of the picture, or the title in its middle alone', () => {
  const { rerender } = render(<ListRow as="div" thumbnail={<span />} title="Map 3" meta="Hidden" />);
  const column = screen.getByText('Map 3').parentElement!.parentElement!;
  expect(column.className).toContain('justify-between');
  rerender(<ListRow as="div" thumbnail={<span />} title="Map 3" />);
  expect(screen.getByText('Map 3').parentElement!.parentElement!.className).toContain('justify-center');
});

it('wraps a long title rather than cutting it off', () => {
  render(<ListRow as="div" thumbnail={<span />} title="A very long picture name" />);
  const title = screen.getByText('A very long picture name');
  expect(title.className).toContain('break-words');
  expect(title.className).not.toContain('truncate');
});
