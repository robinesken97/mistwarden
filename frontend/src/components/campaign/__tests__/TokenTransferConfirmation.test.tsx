import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import TokenTransferConfirmation from '../TokenTransferConfirmation';
import { useGameStore } from '@/stores/gameStore';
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

  it('says "Dead" for a token whose character is dead', () => {
    useGameStore.getState().setCharacterHp('c-a', { current: 0, max: 9, temp: 0, dead: true });
    show(false, [{ id: 'a', name: 'Ogre', characterId: 'c-a', layer: 'token', hp: { current: 0, max: 9, temp: 0 } }] as unknown as Token[]);
    expect(document.querySelector('.row')).toHaveTextContent('Dead');
    expect(document.querySelector('.row')).not.toHaveTextContent('Down');
    useGameStore.getState().setCharacterHp('c-a', null);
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
    fireEvent.click(screen.getByRole('button', { name: 'Switch scene' }));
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

  // The dialog's footer in every state: Cancel soft, the main button filled.
  it('keeps one footer row in every state: Cancel soft, Switch scene filled', () => {
    for (const switching of [false, true]) {
      const { unmount } = render(<TokenTransferConfirmation tokens={tokens} fromMap={null} targetMap={{ name: 'Cellar' } as CampaignMap} onConfirm={vi.fn()} onCancel={vi.fn()} isSwitching={switching} />);
      const cancel = screen.getByRole('button', { name: 'Cancel' });
      const main = screen.getByRole('button', { name: /Switch/ });
      expect(cancel.parentElement).toBe(main.parentElement);
      expect(cancel.className).toMatch(/bg-fill/);
      expect(main.className).toMatch(/bg-accent/);
      const all = screen.getByRole('button', { name: 'Select all' });
      expect(all.className).toMatch(/bg-fill/);
      unmount();
    }
  });
  describe('in groups', () => {
    const mixed = [
      { id: 'o1', name: 'Ogre 10', type: 'npc', disposition: 'hostile', layer: 'token' },
      { id: 'w', name: 'Wisp', type: 'npc', disposition: 'neutral', layer: 'token' },
      { id: 'o2', name: 'Ogre 2', type: 'npc', disposition: 'hostile', layer: 'token' },
      { id: 'a', name: 'Aria', type: 'player', disposition: 'friendly', layer: 'token' },
      { id: 'm', name: 'Mule', type: 'npc', disposition: 'friendly', layer: 'token' },
    ] as unknown as Token[];
    const group = () => screen.getByRole('group', { name: 'Tokens to bring' });

    it('lists Party, Friendly, Indifferent and Hostile under heads with their counts, names sorted inside', () => {
      show(false, mixed);
      expect(within(group()).getAllByRole('heading').map((h) => h.textContent)).toEqual(['Party1', 'Friendly1', 'Indifferent1', 'Hostile2']);
      const names = within(group()).getAllByRole('checkbox').filter((c) => !/, all \d/.test(c.getAttribute('aria-label') ?? '')).map((c) => c.closest('label')?.querySelector('.row-title')?.textContent);
      expect(names).toEqual(['Aria', 'Mule', 'Wisp', 'Ogre 2', 'Ogre 10']);
    });

    it('shows no head for one group alone', () => {
      show(false, mixed.filter((t) => t.disposition === 'hostile'));
      expect(within(group()).queryAllByRole('heading')).toHaveLength(0);
      expect(within(group()).getAllByRole('checkbox')).toHaveLength(2);
    });

    it("checks and clears a whole group from its head, which is checked only while all of the group is", () => {
      const { onConfirm } = show(false, mixed);
      const head = within(group()).getByRole('checkbox', { name: 'Hostile, all 2' });
      const ogre2 = within(group()).getByRole('checkbox', { name: /Ogre 2/ });
      expect(head).not.toBeChecked();
      fireEvent.click(head);
      expect(head).toBeChecked();
      expect(ogre2).toBeChecked();
      expect(within(group()).getByRole('checkbox', { name: /Wisp/ })).not.toBeChecked();
      fireEvent.click(ogre2);
      expect(head).not.toBeChecked();
      fireEvent.click(head);
      expect(ogre2).toBeChecked();
      fireEvent.click(head);
      expect(within(group()).queryAllByRole('checkbox', { checked: true })).toHaveLength(0);
      fireEvent.click(within(group()).getByRole('checkbox', { name: 'Party, all 1' }));
      fireEvent.click(screen.getByRole('button', { name: 'Switch scene' }));
      expect(onConfirm).toHaveBeenCalledWith(['a']);
    });

    it('names a group heading by its word and count alone, the check box beside it', () => {
      show(false, mixed);
      const heading = within(group()).getByRole('heading', { name: /^Hostile ?2$/ });
      expect(within(heading).queryByRole('checkbox')).toBeNull();
    });

    it('keeps Select all and Select none across the groups', () => {
      show(false, mixed);
      fireEvent.click(screen.getByRole('button', { name: 'Select all' }));
      expect(within(group()).getByRole('checkbox', { name: 'Hostile, all 2' })).toBeChecked();
      expect(within(group()).getByRole('checkbox', { name: 'Party, all 1' })).toBeChecked();
      fireEvent.click(screen.getByRole('button', { name: 'Select none' }));
      expect(within(group()).queryAllByRole('checkbox', { checked: true })).toHaveLength(0);
    });
  });
});
