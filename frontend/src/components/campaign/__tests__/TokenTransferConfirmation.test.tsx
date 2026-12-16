import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import TokenTransferConfirmation from '../TokenTransferConfirmation';
import type { CampaignMap, Token } from '@/types';

const tokens = [{ id: 'a', name: 'Ogre', layer: 'token' }, { id: 'b', name: 'Wisp', layer: 'spirit' }] as unknown as Token[];

function show(isSwitching = false) {
  const onConfirm = vi.fn();
  render(<TokenTransferConfirmation tokens={tokens} fromMap={{ name: 'Keep' }} targetMap={{ name: 'Cellar' } as CampaignMap} onConfirm={onConfirm} onCancel={vi.fn()} isSwitching={isSwitching} />);
  return { onConfirm };
}

describe('TokenTransferConfirmation', () => {
  it('presses a token on and off in its group, and sends the pressed ones', () => {
    const { onConfirm } = show();
    const group = screen.getByRole('group', { name: 'Tokens to bring' });
    const ogre = within(group).getByRole('button', { name: 'Ogre' });
    expect(ogre).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(ogre);
    expect(ogre).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Switch Map' }));
    expect(onConfirm).toHaveBeenCalledWith(['a']);
  });

  it('selects all and none, and keeps the spirit tag', () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Select all' }));
    expect(within(screen.getByRole('group', { name: 'Tokens to bring' })).getAllByRole('button', { pressed: true })).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Select none' }));
    expect(within(screen.getByRole('group', { name: 'Tokens to bring' })).queryAllByRole('button', { pressed: true })).toHaveLength(0);
    expect(screen.getByText('spirit')).toBeInTheDocument();
  });

  it('disables both buttons while switching', () => {
    show(true);
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Switching/ })).toBeDisabled();
  });
});
