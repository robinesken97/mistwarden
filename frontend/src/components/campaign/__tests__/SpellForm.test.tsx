// Added for Mistwarden on 2026-12-25.
/**
 * The spell editor (sketch bibliothek ed-spell): what it hands to the library is what it was opened with plus what
 * was changed, "For" is asked only of a new spell, and a refusal stays in the window.
 */

import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import { SpellForm, type SpellDraft } from '../SpellLibrary';
import { COARSE_POINTER } from '@/hooks/useMediaQuery';
import { waitForDialogFocus } from '@/test/dialogFocus';

const MIST: SpellDraft = {
  id: 's1', scope: 'campaign', name: 'Harbour Mist', level: '2', school: 'Tide magic', castingTime: '1 action', range: '60 ft.', components: 'V, S', material: '',
  duration: '1 minute', concentration: true, ritual: false, description: 'A grey mist.', shape: 'line', sizeFt: '30', widthFt: '10', element: 'cold',
};

function renderForm(initial: SpellDraft, onSave = vi.fn<(d: SpellDraft) => Promise<void>>().mockResolvedValue(undefined)) {
  render(<SpellForm initial={initial} campaignName="Harbour of Glass" isAdmin isGM onSave={onSave} onClose={() => {}} />);
  return { dialog: screen.getByRole('dialog'), onSave };
}

describe('SpellForm', () => {
  it('saves every value it was opened with, an own school too', async () => {
    const { dialog, onSave } = renderForm(MIST);
    expect(within(dialog).queryByRole('radiogroup', { name: 'For' })).toBeNull();
    expect(within(dialog).getByRole('combobox', { name: 'School' })).toHaveTextContent('Tide magic');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ritual' }));
    fireEvent.change(within(dialog).getByLabelText('Length (ft)'), { target: { value: '4' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith({ ...MIST, ritual: true, sizeFt: '4' }));
  });

  it('has a field for the material', async () => {
    const { dialog, onSave } = renderForm({ ...MIST, components: 'V, S, M', material: 'a feather' });
    fireEvent.change(within(dialog).getByLabelText('Material'), { target: { value: 'a pearl worth 100 gp' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith({ ...MIST, components: 'V, S, M', material: 'a pearl worth 100 gp' }));
  });

  it('opens on the name, but not on a touch screen, where the keyboard would come up', async () => {
    const { unmount } = render(<SpellForm initial={MIST} isAdmin isGM onSave={vi.fn()} onClose={() => {}} />);
    await waitForDialogFocus();
    expect(screen.getByLabelText('Name')).toHaveFocus();
    unmount();
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === COARSE_POINTER, media: query, addEventListener: () => {}, removeEventListener: () => {} }));
    try {
      renderForm(MIST);
      const dialog = await waitForDialogFocus();
      expect(dialog.querySelector('input:focus, textarea:focus')).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('asks a new spell whom it is for, and keeps a refusal in the window', async () => {
    const onSave = vi.fn<(d: SpellDraft) => Promise<void>>().mockRejectedValue(new Error('no'));
    const { dialog } = renderForm({ ...MIST, id: null }, onSave);
    fireEvent.click(within(dialog).getByRole('radio', { name: 'All campaigns' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Could not save the spell');
    expect(onSave).toHaveBeenCalledWith({ ...MIST, id: null, scope: 'instance' });
  });
});
