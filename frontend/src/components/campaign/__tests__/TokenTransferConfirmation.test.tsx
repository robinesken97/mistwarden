import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import TokenTransferConfirmation from '../TokenTransferConfirmation';
import type { CampaignMap, Token } from '@/types';

const tokens = [{ id: 'a', name: 'Ogre', layer: 'token' }, { id: 'b', name: 'Wisp', layer: 'spirit' }] as unknown as Token[];

const three = [{ id: 'a', name: 'Ogre', layer: 'token' }, { id: 'b', name: 'Wisp', layer: 'spirit' }, { id: 'c', name: 'Crate', layer: 'token' }] as unknown as Token[];

function show(isSwitching = false, list: Token[] = tokens) {
  const onConfirm = vi.fn();
  render(<TokenTransferConfirmation tokens={list} fromMap={{ name: 'Keep' }} targetMap={{ name: 'Cellar' } as CampaignMap} onConfirm={onConfirm} onCancel={vi.fn()} isSwitching={isSwitching} />);
  return { onConfirm };
}

describe('TokenTransferConfirmation', () => {
  it("gives each token its ring and its name in the title's line, the spirit tag after the name's last word", () => {
    show();
    const rows = Array.from(document.querySelectorAll('.row'));
    const wisp = rows.find((r) => r.textContent?.includes('Wisp'))!;
    expect(wisp.querySelector('.row-ring')).not.toBeNull();
    expect(wisp.querySelector('.row-title .row-pill')).toHaveTextContent('spirit');
    expect(rows.find((r) => r.textContent?.includes('Ogre'))!.querySelector('.row-pill')).toBeNull();
  });

  it('names a downed token on its second line, as Start Combat does', () => {
    show(false, [{ id: 'a', name: 'Ogre', layer: 'token', hp: { current: 0, max: 9, temp: 0 } }, { id: 'b', name: 'Wisp', layer: 'token' }] as unknown as Token[]);
    const rows = Array.from(document.querySelectorAll('.row'));
    expect(rows.find((r) => r.textContent?.includes('Ogre'))).toHaveTextContent('Down');
    expect(rows.find((r) => r.textContent?.includes('Wisp'))).not.toHaveTextContent('Down');
  });

  it('chooses several tokens, takes one back, and sends the ones left chosen', () => {
    const { onConfirm } = show(false, three);
    const group = screen.getByRole('group', { name: 'Tokens to bring' });
    const [ogre, wisp, crate] = ['Ogre', 'Wisp', 'Crate'].map((name) => within(group).getByRole('checkbox', { name: new RegExp(name) }));
    expect(ogre).not.toBeChecked();
    fireEvent.click(ogre);
    fireEvent.click(wisp);
    expect(ogre).toBeChecked();
    expect(wisp).toBeChecked();
    expect(crate).not.toBeChecked();
    fireEvent.click(ogre);
    expect(ogre).not.toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Switch Map' }));
    expect(onConfirm).toHaveBeenCalledWith(['b']);
  });

  it('selects all and none, and keeps the spirit tag', () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Select all' }));
    expect(within(screen.getByRole('group', { name: 'Tokens to bring' })).getAllByRole('checkbox', { checked: true })).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Select none' }));
    expect(within(screen.getByRole('group', { name: 'Tokens to bring' })).queryAllByRole('checkbox', { checked: true })).toHaveLength(0);
    expect(screen.getByText('spirit')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /Wisp.*spirit/ })).toBeInTheDocument();
  });

  it('disables both buttons while switching', () => {
    show(true);
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Switching/ })).toBeDisabled();
  });

  // One two-column grid at every width and in every state, every button 44 px (soft), Cancel soft and Switch Map the one filled.
  it('keeps one footer grid in every state: Cancel soft, Switch Map filled, Select all and none soft too (a ghost pair floated, no button to see)', () => {
    for (const switching of [false, true]) {
      const { unmount } = render(<TokenTransferConfirmation tokens={tokens} fromMap={null} targetMap={{ name: 'Cellar' } as CampaignMap} onConfirm={vi.fn()} onCancel={vi.fn()} isSwitching={switching} />);
      const cancel = screen.getByRole('button', { name: 'Cancel' });
      const main = screen.getByRole('button', { name: /Switch/ });
      expect(cancel.parentElement).toBe(main.parentElement);
      expect(cancel.parentElement?.className).toMatch(/grid grid-cols-2/);
      expect(cancel.className).toMatch(/h-11/);
      expect(cancel.className).toMatch(/bg-fill/);
      expect(main.className).toMatch(/h-11/);
      expect(main.className).toMatch(/bg-accent/);
      const all = screen.getByRole('button', { name: 'Select all' });
      expect(all.className).toMatch(/h-11/);
      expect(all.className).toMatch(/bg-fill/);
      unmount();
    }
  });
});
