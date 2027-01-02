// Added for Mistwarden on 2027-01-01.
/** What the creator's blocks take when they edit a stored character: saving from every step, and the scores as they stand. */
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { User } from 'lucide-react';
import StepFrame, { type StepFrameProps } from '../../StepFrame';
import { StoredAbilities } from '../abilitySkillSteps';

const noop = () => {};

describe('the creator blocks editing a character', () => {
  const steps = [{ id: 'a', label: 'One' }, { id: 'b', label: 'Two' }].map((s) => ({ ...s, title: s.label, icon: null }));
  const frame = (index: number, props: Partial<StepFrameProps> = {}) => (
    <StepFrame title="Edit character" icon={User} steps={steps} index={index} marks={[]} facts={[]}
      onStep={noop} onNext={noop} finish="Save" finishing="Saving" onSave={noop} onClose={noop} {...props}>
      <div />
    </StepFrame>
  );

  it('saves from every step', async () => {
    const onSave = vi.fn();
    const { rerender } = render(frame(0, { onSave }));
    expect(screen.getByRole('button', { name: 'Next: Two' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    rerender(frame(1, { onSave }));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSave).toHaveBeenCalledTimes(2);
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
    const totals = { strength: 29, dexterity: 10, constitution: 10, intelligence: 10, wisdom: 10, charisma: 8 };
    render(<StoredAbilities totals={totals} details={(ability) => <p>{`Parts of ${ability}`}</p>} />);
    expect(screen.queryByText(/^Parts of/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Strength 29, modifier +9' }));
    expect(screen.getByText('Parts of strength')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Charisma 8, modifier −1' }));
    expect(screen.queryByText('Parts of strength')).not.toBeInTheDocument();
    expect(screen.getByText('Parts of charisma')).toBeInTheDocument();
  });
});
