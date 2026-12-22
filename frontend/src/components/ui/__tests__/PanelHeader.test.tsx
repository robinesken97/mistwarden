// Added for Mistwarden on 2026-12-04.
import { it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { PanelHeader, SectionHeader } from '../PanelHeader';

const classesOf = (el: Element) => el.className.split(/\s+/);

it('titles a panel with a heading, then its count, then the actions', () => {
  render(<PanelHeader title="Scenes" count={3} countLabel="3 scenes" actions={<button type="button">Close</button>} />);
  const heading = screen.getByRole('heading', { level: 2, name: 'Scenes' });
  const count = screen.getByLabelText('3 scenes');
  const action = screen.getByRole('button', { name: 'Close' });
  expect(count).toHaveTextContent('3');
  expect(heading.compareDocumentPosition(count) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(count.compareDocumentPosition(action) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  // The title takes the room, so the count and the actions sit at the right edge.
  expect(classesOf(heading)).toContain('flex-1');
});

it('gives its heading the id a dialog is labelled by', () => {
  render(<section role="dialog" aria-labelledby="tm-title"><PanelHeader title="Token Manager" titleId="tm-title" /></section>);
  expect(screen.getByRole('dialog', { name: 'Token Manager' })).toBeInTheDocument();
});

it('shows a count of 0 and leaves it out when there is none', () => {
  const { rerender } = render(<PanelHeader title="Scenes" count={0} />);
  expect(screen.getByText('0')).toBeInTheDocument();
  rerender(<PanelHeader title="Scenes" />);
  expect(screen.queryByText('0')).toBeNull();
});

it('is the side column’s 52-px row', () => {
  const { container } = render(<PanelHeader title="Dice" />);
  expect(classesOf(container.firstElementChild!)).toContain('min-h-13');
});

it('is the tall header with an icon: the icon hidden from screen readers, the title the heading, the line under it', () => {
  const Icon = (props: React.SVGProps<SVGSVGElement>) => <svg data-testid="icon" {...props} />;
  render(<PanelHeader title="Gallery" icon={Icon as never} subtitle="Pictures to show the table" />);
  expect(screen.getByRole('heading', { level: 2, name: 'Gallery' })).toBeInTheDocument();
  expect(screen.getByText('Pictures to show the table')).toBeInTheDocument();
  expect(screen.getByTestId('icon').closest('[aria-hidden="true"]')).not.toBeNull();
});

it('uses only the panel spacing scale for its gaps and insets', () => {
  const { container } = render(<PanelHeader title="Dice" />);
  expect(classesOf(container.firstElementChild!)).toEqual(expect.arrayContaining(['gap-u8', 'px-u16']));
});

it('labels a group inside a panel with a smaller heading, its count in a pill and its actions', () => {
  render(<SectionHeader title="Act One" count={3} actions={<button type="button">Add</button>} />);
  expect(screen.getByRole('heading', { level: 3, name: 'Act One' })).toBeInTheDocument();
  expect(classesOf(screen.getByText('3'))).toContain('rounded-full');
  expect(screen.getByRole('button', { name: 'Add' })).toBeInTheDocument();
});

it('can be the summary that opens and closes a group, a finger’s height on touch', () => {
  const { container } = render(<details open><SectionHeader as="summary" title="Act One" /></details>);
  const summary = container.querySelector('summary')!;
  expect(summary).toContainElement(screen.getByRole('heading', { name: 'Act One' }));
  expect(classesOf(summary)).toEqual(expect.arrayContaining(['touch-target', 'cursor-pointer']));
});

it('closes the tall header with a line under it, unless a tab strip under it carries the line', () => {
  const Icon = (props: React.SVGProps<SVGSVGElement>) => <svg {...props} />;
  const { container, rerender } = render(<PanelHeader title="Dice" icon={Icon as never} subtitle="Roll log" />);
  expect(classesOf(container.firstElementChild!)).toEqual(expect.arrayContaining(['border-b', 'border-hairline']));
  rerender(<PanelHeader title="Scenes" icon={Icon as never} subtitle="Maps" rule={false} />);
  expect(classesOf(container.firstElementChild!)).not.toContain('border-b');
});
