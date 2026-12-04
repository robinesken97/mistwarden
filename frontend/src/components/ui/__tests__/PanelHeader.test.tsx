// Added for Mistwarden on 2026-12-04.
import { it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { PanelHeader, SectionHeader } from '../PanelHeader';

it('titles a panel with a heading, its count in a pill and the actions after it', () => {
  render(<PanelHeader title="Gallery" count={12} actions={<button type="button">Fold panel</button>} />);
  const heading = screen.getByRole('heading', { level: 2, name: 'Gallery' });
  const pill = screen.getByText('12');
  const action = screen.getByRole('button', { name: 'Fold panel' });
  expect(heading).not.toContainElement(pill);
  expect(heading.compareDocumentPosition(pill) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(pill.compareDocumentPosition(action) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it('shows a count of 0 and leaves the pill out when there is no count', () => {
  const { rerender } = render(<PanelHeader title="Gallery" count={0} />);
  expect(screen.getByText('0')).toBeInTheDocument();
  rerender(<PanelHeader title="Gallery" />);
  expect(screen.queryByText('0')).toBeNull();
});

it('labels a group inside a panel with a smaller heading, its count and its actions', () => {
  render(<SectionHeader title="Act One" count={3} actions={<button type="button">Add</button>} />);
  expect(screen.getByRole('heading', { level: 3, name: 'Act One' })).toBeInTheDocument();
  expect(screen.getByText('3')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Add' })).toBeInTheDocument();
});

it('uses only the panel spacing scale for its gaps and insets', () => {
  const { container } = render(<PanelHeader title="Dice" actions={<span>x</span>} />);
  const row = container.firstElementChild!;
  expect(row.className.split(/\s+/)).toEqual(expect.arrayContaining(['gap-u8', 'pl-u16', 'pr-u4']));
});
