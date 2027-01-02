// Added for Mistwarden on 2026-12-18.

/** The confirmation's title tile: the shared tile fill, the icon in the variant's own ink. */

import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import ConfirmDialog, { UnsavedDialog, type ConfirmVariant } from '../ConfirmDialog';

const INK: Record<ConfirmVariant, string> = { danger: 'text-danger-ink', warning: 'text-warning-ink', unsaved: 'text-warning-ink', quiet: 'text-brand-ink', info: 'text-brand-ink' };

describe('ConfirmDialog title tile', () => {
  it.each(Object.entries(INK))('%s: the icon takes the variant ink on the shared tile fill', (variant, ink) => {
    render(<ConfirmDialog isOpen title="Sure?" message="m" variant={variant as ConfirmVariant} onConfirm={vi.fn()} onCancel={vi.fn()} />);
    const tile = screen.getByRole('dialog').querySelector('[data-title-tile]');
    expect(tile).not.toBeNull();
    expect(tile!.className).toContain('bg-fill');
    expect(tile!.className).toContain(ink);
    if (INK[variant as ConfirmVariant] !== 'text-brand-ink') expect(tile!.className).not.toContain('text-brand-ink');
  });
});

describe('ConfirmDialog, the quiet question', () => {
  it('has two soft buttons, the word of the confirm one in red', () => {
    render(<ConfirmDialog isOpen title="Clear roll history?" message="m" variant="quiet" confirmLabel="Clear history" onConfirm={vi.fn()} onCancel={vi.fn()} />);
    const confirm = screen.getByRole('button', { name: 'Clear history' });
    const cancel = screen.getByRole('button', { name: 'Cancel' });
    expect(confirm.className).toContain('bg-fill');
    expect(cancel.className).toContain('bg-fill');
    expect(confirm.className).toContain('text-danger-ink');
    expect(cancel.className).not.toContain('text-danger-ink');
  });
});

describe('UnsavedDialog', () => {
  it('asks the one question, keeps editing by default, and says Discard in red', () => {
    const onCancel = vi.fn();
    render(<UnsavedDialog isOpen onConfirm={vi.fn()} onCancel={onCancel} />);
    expect(screen.getByRole('dialog', { name: 'Close without saving?' })).toHaveTextContent('Your changes will be lost.');
    const keep = screen.getByRole('button', { name: 'Keep editing' });
    const discard = screen.getByRole('button', { name: 'Discard' });
    expect(keep.className).toContain('btn-primary');
    expect(discard.className).toContain('text-danger-ink!');
    expect(discard.className).not.toContain('btn-primary');
    fireEvent.click(keep);
    expect(onCancel).toHaveBeenCalledOnce();
  });
});
