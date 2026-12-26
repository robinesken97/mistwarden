// Added for Mistwarden on 2026-12-25: a switch in a menu says its state in the touch sheet too, and a refused confirm says why.
import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import SheetMenuRows from '../compact/SheetMenuRows';
import ConfirmDialog from '@/components/common/ConfirmDialog';

it('says which command of a sheet is switched on', () => {
  render(<SheetMenuRows onClose={vi.fn()} items={[
    { kind: 'command', id: 'a', label: 'Templates', checked: true, run: vi.fn() },
    { kind: 'command', id: 'b', label: 'Global assets', checked: false, run: vi.fn() },
    { kind: 'command', id: 'c', label: 'Delete', run: vi.fn() },
  ]} />);
  expect(screen.getByRole('button', { name: 'Templates', pressed: true }).querySelector('svg')).not.toBeNull();
  expect(screen.getByRole('button', { name: 'Global assets', pressed: false }).querySelector('svg')).toBeNull();
  expect(screen.getByRole('button', { name: 'Delete' })).not.toHaveAttribute('aria-pressed');
});

it('writes a map menu in ink, only its danger entry in red', () => {
  render(<SheetMenuRows calm onClose={vi.fn()} items={[
    { kind: 'command', id: 'a', label: 'Roll', run: vi.fn() },
    { kind: 'command', id: 'b', label: 'Remove from Map', tone: 'danger', run: vi.fn() },
  ]} />);
  const roll = screen.getByRole('button', { name: 'Roll' }).classList;
  expect([...roll].filter((c) => /^text-(ink|stone-gray)/.test(c))).toEqual(['text-ink']);
  expect(screen.getByRole('button', { name: 'Remove from Map' })).toHaveClass('text-danger-ink');
  // 44 px, not the plain sheet's 52.
  expect(screen.getByRole('button', { name: 'Roll' })).not.toHaveClass('min-h-13');
});

it('shows why a confirm was refused, without a list too', () => {
  render(<ConfirmDialog isOpen title="Reset MFA" message="Reset it?" problem="The server refused." onConfirm={vi.fn()} onCancel={vi.fn()} />);
  expect(screen.getByRole('alert')).toHaveTextContent('The server refused.');
});
