/**
 * The hit point field of a token editor: no `onAmount`, so it stays as it was: digits only, a typed number sets, − and + step one point.
 * The roster's field, which takes signs, is tested in campaign/__tests__/CampaignRosterRows.test.tsx.
 */

import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import HpStepper from '../HpField';

function setup() {
  const onSet = vi.fn();
  const onStep = vi.fn();
  render(<HpStepper current={10} max={20} temp={3} label="Orc" onSet={onSet} onStep={onStep} />);
  return { onSet, onStep, input: screen.getByLabelText('Hit points of Orc, out of 20') as HTMLInputElement };
}

describe('HpStepper without onAmount (the token editor)', () => {
  it('drops signs, and a typed number sets the hit points', () => {
    const { input, onSet, onStep } = setup();
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '-8' } });
    expect(input.value).toBe('8');
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.blur(input);
    expect(onSet).toHaveBeenCalledWith(8);
    expect(onStep).not.toHaveBeenCalled();
  });

  it('commits the typed number on the press of + (the blur comes first), then steps', () => {
    const { input, onSet, onStep } = setup();
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '8' } });
    fireEvent.pointerDown(screen.getByTitle('+1 HP'));
    fireEvent.blur(input);
    fireEvent.click(screen.getByTitle('+1 HP'));
    expect(onSet).toHaveBeenCalledWith(8);
    expect(onStep).toHaveBeenCalledWith(1);
  });

  it('shows the temporary points and the maximum while typing', () => {
    const { input } = setup();
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '8' } });
    expect(input.closest('label')!.textContent).toContain('+3');
    expect(input.closest('label')!.textContent).toContain('/ 20');
    expect(input.closest('label')).not.toHaveAttribute('title');
  });
});
