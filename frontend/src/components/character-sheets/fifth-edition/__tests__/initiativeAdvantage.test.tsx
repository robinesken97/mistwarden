/**
 * Advantage on initiative, on the 5E sheet.
 *
 * The editor's box on the Combat tab saves it, and the sheet says so at
 * Initiative. Advantage and disadvantage together cancel to one d20,
 * so a level of exhaustion or the poisoned condition on the sheet cancels it,
 * and the sheet says that instead.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { FifthEditionCharacterEditor } from '../FifthEditionCharacterEditor';
import WideSheet from '@/test/wideSheet';
import { fifthEditionCharacter } from './fifthEditionFixture';

vi.mock('@/hooks/queries', () => ({
  useServerConfigQuery: () => ({ data: undefined }),
  useCampaignItemsQuery: () => ({ data: undefined }),
  useCampaignSpellsQuery: () => ({ data: undefined }),
}));

function openEditor(overrides: Record<string, unknown> = {}) {
  const onSave = vi.fn().mockResolvedValue(undefined);
  render(<FifthEditionCharacterEditor character={fifthEditionCharacter(overrides)} onSave={onSave} onCancel={vi.fn()} />);
  fireEvent.click(screen.getByRole('radio', { name: /Stats/ }));
  return onSave;
}

async function saved(onSave: ReturnType<typeof vi.fn>): Promise<Record<string, unknown>> {
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(onSave).toHaveBeenCalled());
  return onSave.mock.calls[0][0] as Record<string, unknown>;
}

function openView(overrides: Record<string, unknown> = {}) {
  render(<WideSheet character={fifthEditionCharacter(overrides)} />);
}

/** What the head's Initiative fact says to a screen reader, its mark in words. */
const initiative = () => document.querySelector('[data-head-facts] [aria-label^="Initiative"]')!.getAttribute('aria-label');

describe('the 5E editor', () => {
  it('offers the box unticked on a sheet without it', () => {
    openEditor();
    expect(screen.getByRole('switch', { name: 'Advantage on initiative' })).not.toBeChecked();
  });

  it('saves the box once it is ticked', async () => {
    const onSave = openEditor();
    fireEvent.click(screen.getByRole('switch', { name: 'Advantage on initiative' }));
    expect((await saved(onSave)).initiativeAdvantage).toBe(true);
  });

  it('saves the box unticked again', async () => {
    const onSave = openEditor({ initiativeAdvantage: true });
    const box = screen.getByRole('switch', { name: 'Advantage on initiative' });
    expect(box).toBeChecked();
    fireEvent.click(box);
    expect((await saved(onSave)).initiativeAdvantage).toBe(false);
  });

  it('adds nothing to a sheet stored before the box existed', async () => {
    const onSave = openEditor();
    expect('initiativeAdvantage' in (await saved(onSave))).toBe(false);
  });
});

describe('the 5E sheet', () => {
  it('says initiative is rolled with advantage', () => {
    openView({ initiativeAdvantage: true });
    expect(initiative()).toBe('Initiative +0, with advantage');
  });

  it.each([
    ['without the box', {}],
    ['with the box unticked', { initiativeAdvantage: false }],
  ])('says nothing of it %s', (_label, overrides) => {
    openView(overrides);
    expect(initiative()).toBe('Initiative +0');
  });

  it.each([
    ['a level of exhaustion', { exhaustionLevel: 2 }],
    ['the poisoned condition', { conditions: ['poisoned'] }],
    ['exhaustion recorded as a condition before it had levels', { conditions: ['exhausted'] }],
  ])('says the advantage is cancelled by %s', (_label, overrides) => {
    openView({ initiativeAdvantage: true, ...overrides });
    expect(initiative()).toBe('Initiative +0, advantage cancelled');
  });
});
