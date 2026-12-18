/**
 * RadioRow (pick one) and CheckRow (pick several): the same row over a real input.
 */
import { describe, it, expect, vi } from 'vitest';
import { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import RadioRow, { CheckList, CheckRow, RadioList } from '../RadioRow';

function Several({ onChange = vi.fn() }: { onChange?: (names: string[]) => void }) {
  const [on, setOn] = useState<string[]>([]);
  const toggle = (name: string) => setOn((p) => { const next = p.includes(name) ? p.filter((n) => n !== name) : [...p, name]; onChange(next); return next; });
  return (
    <CheckList label="Pick some">
      {['Ogre', 'Wisp', 'Crate'].map((n) => <CheckRow key={n} checked={on.includes(n)} onChange={() => toggle(n)} title={n} line="a line" disabled={n === 'Crate'} />)}
    </CheckList>
  );
}

describe('CheckRow', () => {
  it('chooses two, takes one back, and reports exactly what is left', () => {
    const onChange = vi.fn();
    render(<Several onChange={onChange} />);
    fireEvent.click(screen.getByRole('checkbox', { name: /Ogre/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Wisp/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Ogre/ }));
    expect(onChange).toHaveBeenLastCalledWith(['Wisp']);
    expect(screen.getByRole('checkbox', { name: /Wisp/ })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: /Ogre/ })).not.toBeChecked();
  });

  it('is a group named by its label, each row named by everything it shows, and Space toggles', async () => {
    render(<Several />);
    expect(screen.getByRole('group', { name: 'Pick some' })).toBeInTheDocument();
    const ogre = screen.getByRole('checkbox', { name: /Ogre.*a line/ });
    ogre.focus();
    await userEvent.keyboard(' ');
    expect(ogre).toBeChecked();
    await userEvent.keyboard(' ');
    expect(ogre).not.toBeChecked();
  });

  it('draws an empty square until chosen, then a filled one with a check, and a disabled row cannot be chosen', async () => {
    const onChange = vi.fn();
    const { container } = render(<Several onChange={onChange} />);
    const mark = (name: RegExp) => screen.getByRole('checkbox', { name }).closest('label')!.querySelector('.row-slot > span')!;
    expect(mark(/Ogre/).className).toMatch(/rounded-md border/);
    expect(mark(/Ogre/).querySelector('svg')).toBeNull();
    fireEvent.click(screen.getByRole('checkbox', { name: /Ogre/ }));
    expect(mark(/Ogre/).className).toMatch(/bg-brand/);
    expect(mark(/Ogre/).querySelector('svg')).not.toBeNull();
    const crate = screen.getByRole('checkbox', { name: /Crate/ });
    expect(crate).toBeDisabled();
    await userEvent.click(crate);
    expect(onChange).not.toHaveBeenCalledWith(expect.arrayContaining(['Crate']));
    expect(container.querySelectorAll('input[type=checkbox]')).toHaveLength(3);
  });
});

describe('RadioRow', () => {
  it('stays a radio in a radiogroup: one chosen, the others empty circles', () => {
    render(
      <RadioList label="Pick one">
        <RadioRow name="x" value="a" checked onChange={vi.fn()} title="A" />
        <RadioRow name="x" value="b" checked={false} onChange={vi.fn()} title="B" />
      </RadioList>,
    );
    expect(screen.getByRole('radiogroup', { name: 'Pick one' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'A' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'B' }).closest('label')!.querySelector('.rounded-full')).not.toBeNull();
  });
});
