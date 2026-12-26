// Added for Mistwarden on 2026-12-18.

/** The confirmation's title tile: the shared tile fill, the icon in the variant's own ink. */

import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import ConfirmDialog, { type ConfirmVariant } from '../ConfirmDialog';

const INK: Record<ConfirmVariant, string> = { danger: 'text-danger-ink', warning: 'text-warning-ink', quiet: 'text-brand-ink', info: 'text-brand-ink' };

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
