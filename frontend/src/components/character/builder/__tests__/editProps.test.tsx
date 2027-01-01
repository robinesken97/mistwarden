// Added for Mistwarden on 2027-01-01.
/** What the creator's blocks take when they edit a stored character: own head buttons, and the scores as they stand. */
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { User } from 'lucide-react';
import StepFrame from '../../StepFrame';
import { AbilitiesStep } from '../abilitySkillSteps';
import { emptyBuilderState, speciesNumbers } from '@/utils/characterBuilder';

const noop = () => {};

describe('the creator blocks editing a character', () => {
  it('saves and opens every field from the head', async () => {
    const onSave = vi.fn(), onAll = vi.fn();
    render(
      <StepFrame title="Edit character" icon={User} steps={['a', 'b'].map((id) => ({ id, label: id, title: id, icon: null }))} index={0} marks={[]} facts={[]}
        onStep={noop} onNext={noop} finish="Save changes" finishing="Saving" onDraft={onSave} draftLabel="Save" extra={{ label: 'All fields', onClick: onAll }} onClose={noop}>
        <div />
      </StepFrame>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await userEvent.click(screen.getByRole('button', { name: 'All fields' }));
    expect(onSave).toHaveBeenCalledOnce();
    expect(onAll).toHaveBeenCalledOnce();
    expect(screen.queryByText('Save as draft')).not.toBeInTheDocument();
  });

  it('keeps both buttons on a phone and leaves saving on the last step to the footer', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('639'), addEventListener: noop, removeEventListener: noop }));
    const steps = [{ id: 'a', label: 'One', title: 'One', icon: null }, { id: 'b', label: 'Two', title: 'Two', icon: null }];
    const frame = (index: number) => (
      <StepFrame title="Edit character" icon={User} steps={steps} index={index} marks={[]} facts={[]}
        onStep={noop} onNext={noop} finish="Save changes" finishing="Saving" onDraft={noop} draftLabel="Save" extra={{ label: 'All fields', onClick: noop }} onClose={noop}>
        <div />
      </StepFrame>
    );
    const { rerender } = render(frame(0));
    expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'All fields' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'More' })).not.toBeInTheDocument();
    rerender(frame(1));
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeInTheDocument();
    vi.unstubAllGlobals();
  });

  it('shows the stored scores with nothing worked out', () => {
    const empty = emptyBuilderState();
    const state = { ...empty, method: 'manual' as const, base: { ...empty.base, strength: 27 } };
    render(<AbilitiesStep stored state={state} set={noop} numbers={speciesNumbers(undefined, undefined)} speciesName="" speciesBase={0} className="" prog={undefined} feats={[]} rolls={[]} onRoll={noop} />);
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument();
    expect(screen.queryByText(/^Base /)).not.toBeInTheDocument();
    expect(screen.queryByText('Species bonus')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Strength raise' })).toBeInTheDocument();
    expect(screen.getAllByText('27')).toHaveLength(1);
  });
});
