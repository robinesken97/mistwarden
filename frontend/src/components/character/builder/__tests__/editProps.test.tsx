// Added for Mistwarden on 2027-01-01.
/** What the creator's blocks take when they edit a stored character: saving from every step, and the scores as they stand. */
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { User } from 'lucide-react';
import StepFrame, { type StepFrameProps } from '../../StepFrame';
import { AbilitiesStep } from '../abilitySkillSteps';
import { emptyBuilderState, speciesNumbers } from '@/utils/characterBuilder';

const noop = () => {};

describe('the creator blocks editing a character', () => {
  const steps = [{ id: 'a', label: 'One' }, { id: 'b', label: 'Two' }].map((s) => ({ ...s, title: s.label, icon: null }));
  const frame = (index: number, props: Partial<StepFrameProps> = {}) => (
    <StepFrame title="Edit character" icon={User} steps={steps} index={index} marks={[]} facts={[]}
      onStep={noop} onNext={noop} finish="Save" finishing="Saving" onSave={noop} onClose={noop} {...props}>
      <div />
    </StepFrame>
  );

  it('saves from every step, and the head has the flow’s own button', async () => {
    const onSave = vi.fn(), onAll = vi.fn();
    const { rerender } = render(frame(0, { onSave, extra: { label: 'All fields', onClick: onAll } }));
    expect(screen.getByRole('button', { name: 'Next: Two' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await userEvent.click(screen.getByRole('button', { name: 'All fields' }));
    rerender(frame(1, { onSave }));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSave).toHaveBeenCalledTimes(2);
    expect(onAll).toHaveBeenCalledOnce();
    expect(screen.queryByText('Save as draft')).not.toBeInTheDocument();
  });

  it('does not count an entry beside the steps', () => {
    const all = [...steps, { id: 'all', label: 'All fields', title: 'All fields', icon: null, apart: true }];
    const { rerender } = render(frame(1, { steps: all }));
    expect(screen.getByRole('group', { name: 'Step 2 of 2' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Next/ })).not.toBeInTheDocument();
    rerender(frame(2, { steps: all }));
    expect(screen.queryByRole('group', { name: /^Step/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'All fields' })).toHaveAttribute('aria-current', 'step');
    expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument();
  });

  it('shows the stored scores, each opening into what it is made of', async () => {
    const empty = emptyBuilderState();
    const state = { ...empty, method: 'manual' as const, base: { ...empty.base, strength: 25 } };
    const set = vi.fn();
    const parts = { strength: [{ id: 'species', source: 'Half-Orc', what: 'Species', amount: 4, symbol: null }] };
    render(<AbilitiesStep stored={{ parts }} state={state} set={set} numbers={speciesNumbers(undefined, undefined)} speciesName="" speciesBase={0} className="" prog={undefined} feats={[]} rolls={[]} onRoll={noop} />);
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument();
    expect(screen.queryByText('Species bonus')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Base raise' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Strength 29, modifier +9' }));
    expect(screen.getByText('+4')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Base raise' }));
    expect(set).toHaveBeenCalledWith({ base: { ...state.base, strength: 26 } });
  });
});
