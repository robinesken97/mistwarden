// Added for Mistwarden on 2026-12-04.
/**
 * The outlined icon button. jsdom applies no stylesheet and evaluates no
 * media query, so the sizes are checked as classes; the geometry sweep
 * (scripts/geometry-sweep.mjs) measures them in a browser.
 */
import { it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { Pencil } from 'lucide-react';
import IconButton from '../IconButton';

const classesOf = (el: Element) => (el.getAttribute('class') ?? '').split(/\s+/);

it('is a button named by its label that a press runs, never a form submit', () => {
  const onClick = vi.fn();
  render(<IconButton icon={Pencil} label="Rename Map 3" title="Rename" onClick={onClick} />);
  const button = screen.getByRole('button', { name: 'Rename Map 3' });
  fireEvent.click(button);
  expect(onClick).toHaveBeenCalledTimes(1);
  expect(button).toHaveAttribute('type', 'button');
  expect(button).toHaveAttribute('title', 'Rename');
  expect(button.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
});

it('is 32 px with a mouse, 36 on a touch screen, with a 44-px hit area and the icon half the box', () => {
  render(<IconButton icon={Pencil} label="Rename" />);
  const button = screen.getByRole('button', { name: 'Rename' });
  expect(classesOf(button)).toEqual(expect.arrayContaining(['size-8', 'pointer-coarse:size-9', 'touch-hit', 'border', 'rounded-[10px]']));
  expect(classesOf(button.querySelector('svg')!)).toEqual(expect.arrayContaining(['size-4', 'pointer-coarse:size-[18px]']));
});

it('keeps the browser’s own focus ring, as the Gallery buttons it replaced', () => {
  render(<IconButton icon={Pencil} label="Rename" />);
  expect(classesOf(screen.getByRole('button')).filter((c) => c.startsWith('focus'))).toEqual([]);
});

it('writes its label beside the icon when asked, and the text names it', () => {
  render(<IconButton icon={Pencil} label="Rename" showLabel />);
  const button = screen.getByRole('button', { name: 'Rename' });
  expect(button).not.toHaveAttribute('aria-label');
  expect(button).toHaveTextContent('Rename');
  expect(classesOf(button)).toEqual(expect.arrayContaining(['h-8', 'pointer-coarse:h-9']));
  expect(classesOf(button)).not.toContain('size-8');
});

it('turns its icon the danger colour on hover for a destructive action', () => {
  render(<IconButton icon={Pencil} label="Remove" tone="danger" />);
  expect(classesOf(screen.getByRole('button'))).toContain('hover:text-danger-ink');
  expect(classesOf(screen.getByRole('button'))).not.toContain('hover:text-accent-ink');
});

it('is drawn pressed while its toggle is on, without aria-pressed beside a label that says the state', () => {
  const { rerender } = render(<IconButton icon={Pencil} label="Reveal identity" active />);
  const button = screen.getByRole('button', { name: 'Reveal identity' });
  expect(classesOf(button)).toEqual(expect.arrayContaining(['border-brand', 'bg-brand/15', 'text-brand-ink']));
  expect(classesOf(button)).not.toContain('text-warm-gray');
  expect(button).not.toHaveAttribute('aria-pressed');
  rerender(<IconButton icon={Pencil} label="Obscure identity" />);
  expect(classesOf(screen.getByRole('button', { name: 'Obscure identity' }))).not.toContain('border-brand');
});
