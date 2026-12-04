// Added for Mistwarden on 2026-12-04.
import { it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import ListRow from '../ListRow';

const row = (extra: Partial<React.ComponentProps<typeof ListRow>> = {}) => (
  <ul>
    <ListRow
      thumbnail={<img src="x.png" alt="Map 3" className="size-20" />}
      title="Map 3"
      actions={<button type="button">Rename</button>}
      {...extra}
    />
  </ul>
);

it('is a list item with the picture, the title, the actions, the meta and the footer', () => {
  render(row({ meta: 'Hidden from players', footer: <div role="group" aria-label="Who sees Map 3" /> }));
  const item = screen.getByRole('listitem');
  expect(item).toContainElement(screen.getByRole('img', { name: 'Map 3' }));
  expect(item).toHaveTextContent('Map 3');
  expect(item).toHaveTextContent('Hidden from players');
  expect(item).toContainElement(screen.getByRole('button', { name: 'Rename' }));
  expect(item).toContainElement(screen.getByRole('group', { name: 'Who sees Map 3' }));
});

it('places every cell, so a row without meta keeps the footer at its foot', () => {
  render(row({ footer: <div role="group" aria-label="pills" /> }));
  const footerCell = screen.getByRole('group', { name: 'pills' }).parentElement!;
  expect(footerCell.className).toContain('row-start-3');
  expect(screen.getByRole('img').parentElement!.className).toContain('row-span-3');
});

it('puts the footer under the picture on a touch screen', () => {
  render(row({ footer: <div role="group" aria-label="pills" /> }));
  const classes = screen.getByRole('group', { name: 'pills' }).parentElement!.className.split(/\s+/);
  expect(classes).toEqual(expect.arrayContaining(['pointer-coarse:col-start-1', 'pointer-coarse:col-span-2']));
});

it('wraps a long title rather than cutting it off', () => {
  render(row({ title: 'A very long picture name' }));
  const title = screen.getByText('A very long picture name');
  expect(title.className).toContain('break-words');
  expect(title.className).not.toContain('truncate');
});
