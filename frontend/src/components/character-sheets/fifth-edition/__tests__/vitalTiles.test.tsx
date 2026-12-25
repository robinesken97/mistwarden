// Added for Mistwarden on 2026-12-16.
/** The six vital tiles: one look, the element's symbol on each label (B20), the Hit Dice die beside its count, and a line or flag only where there is a fact to give. */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, within, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FifthEditionCharacterView } from '../FifthEditionCharacterView';
import { fifthEditionCharacter } from './fifthEditionFixture';

// AC and HP are the words on the tiles (rules §5); the full names are in the tooltip and the accessible name.
const SHOWN: Record<string, string> = { 'Armor Class': 'AC', 'Hit Points': 'HP' };
const tile = (label: string) => screen.getByText(SHOWN[label] ?? label, { selector: '[data-tile-label] span' }).closest('[data-tile-label]')!.parentElement as HTMLElement;
const pool = (cls: string, die: string, maximum: number, remaining: number) => ({ class: cls, die, maximum, remaining });
const sheet = (over: Record<string, unknown> = {}) => fifthEditionCharacter({ level: 5, proficiencyBonus: 3, hitDice: [pool('Fighter', 'd10', 5, 4)], ...over });

describe('the six tiles in the normal case', () => {
  it('has a label with its symbol and a value each and no note line', () => {
    render(<FifthEditionCharacterView character={sheet()} />);
    for (const label of ['Armor Class', 'Hit Points', 'Speed', 'Initiative', 'Proficiency', 'Hit Dice']) {
      const t = tile(label);
      expect(t.querySelector('[data-tile-label] svg')).not.toBeNull();
      expect(t.querySelector('[data-tile-value]')).not.toBeNull();
      expect(t.querySelector('[data-tile-note]')?.textContent ?? '').toBe('');
    }
    // "level 5" is in the header already.
    expect(within(tile('Proficiency')).queryByText(/level/)).toBeNull();
  });

  it('shows the Hit Dice count and, right of it on the same line, the die, spoken in the tile', () => {
    render(<FifthEditionCharacterView character={sheet()} />);
    const value = tile('Hit Dice').querySelector('[data-tile-value]')!;
    expect(value.textContent).toBe('4 / 5');
    expect(value.querySelector('[data-hit-die] svg')).not.toBeNull();
    // Static tile: the symbol names itself (a tooltip and an accessible name).
    expect(within(tile('Hit Dice')).getByRole('img', { name: 'd10' })).toBeTruthy();
  });

  it('names the die of a tile that is a button in its accessible name', () => {
    render(<FifthEditionCharacterView character={sheet()} onRoll={vi.fn()} />);
    expect(screen.getByRole('button', { name: /Hit Dice.*d10/ })).toBeTruthy();
  });

  it('puts one symbol per kind of die for a multiclass, and the sum of the pools', () => {
    render(<FifthEditionCharacterView character={sheet({ hitDice: [pool('Fighter', 'd10', 3, 2), pool('Wizard', 'd6', 2, 1), pool('Rogue', 'd8', 1, 1)] })} onRoll={vi.fn()} />);
    expect(tile('Hit Dice').querySelector('[data-tile-value]')!.textContent).toBe('4 / 6');
    expect(tile('Hit Dice').querySelectorAll('[data-hit-die] svg')).toHaveLength(3);
    expect(screen.getByRole('button', { name: /d10 and d6 and d8/ })).toBeTruthy();
  });

  it('has no Hit Dice tile without Hit Dice, and shows an empty pool as 0', () => {
    const { unmount } = render(<FifthEditionCharacterView character={sheet({ hitDice: [] })} />);
    expect(screen.queryByText('Hit Dice', { selector: '[data-tile-label] span' })).toBeNull();
    unmount();
    render(<FifthEditionCharacterView character={sheet({ hitDice: [pool('Fighter', 'd10', 5, 0)] })} />);
    expect(tile('Hit Dice').querySelector('[data-tile-value]')!.textContent).toBe('0 / 5');
  });

  it('still spends a die and opens the pools by a tap on the tile', () => {
    const onRoll = vi.fn();
    const onSpendHitDie = vi.fn();
    const { unmount } = render(<FifthEditionCharacterView character={sheet()} onRoll={onRoll} onSpendHitDie={onSpendHitDie} />);
    fireEvent.click(tile('Hit Dice'));
    expect(onSpendHitDie).toHaveBeenCalledWith(0, expect.objectContaining({ expression: expect.stringMatching(/^d10/) }));
    unmount();
    render(<FifthEditionCharacterView character={sheet({ hitDice: [pool('Fighter', 'd10', 3, 2), pool('Wizard', 'd6', 2, 1)] })} onRoll={onRoll} />);
    fireEvent.click(tile('Hit Dice'));
    expect(screen.getByText('Fighter', { ignore: '[data-identity] *' })).toBeTruthy(); // the pools', not the head's class
    expect(screen.getByText('Wizard', { ignore: '[data-identity] *' })).toBeTruthy();
  });
});

describe('what a tap does', () => {
  it('is in a styled tooltip and the accessible name, never a native title or a word in the tile', async () => {
    render(<FifthEditionCharacterView character={sheet()} onRoll={vi.fn()} live={{ followSheet: vi.fn() } as never} />);
    for (const label of ['Hit Points', 'Initiative', 'Hit Dice']) {
      const t = tile(label);
      expect(t.tagName).toBe('BUTTON');
      expect(t.hasAttribute('title')).toBe(false);
      expect(t.textContent ?? '').not.toMatch(/roll|spend|pools/i);
      expect(t.getAttribute('aria-label')).toContain(label);
    }
    expect(tile('Initiative').getAttribute('aria-label')).toMatch(/Roll initiative/);
    expect(tile('Hit Dice').getAttribute('aria-label')).toMatch(/Spend one hit die/);
    await userEvent.hover(tile('Initiative'));
    expect((await screen.findByRole('tooltip', undefined, { timeout: 2000 })).textContent).toMatch(/^Initiative [+-]\d/);
  });

  it('says the full name of AC in the tile\'s tooltip, its label being the abbreviation', async () => {
    render(<FifthEditionCharacterView character={sheet()} />);
    await userEvent.hover(tile('Armor Class'));
    expect((await screen.findByRole('tooltip', undefined, { timeout: 2000 })).textContent).toMatch(/^Armor Class/);
  });
});

describe('a fact or a flag', () => {
  it('gives a fact one line under the value of its own tile only, so no value moves', () => {
    render(<FifthEditionCharacterView character={sheet({ initiativeAdvantage: true })} />);
    expect(within(tile('Initiative')).getByText('With advantage')).toBeTruthy();
    expect(document.querySelectorAll('[data-tile-note]')).toHaveLength(1);
  });

  it('keeps the fact and the temporary hit points in the accessible name of a tile that is a button', () => {
    render(<FifthEditionCharacterView character={sheet({ initiativeAdvantage: true, hp: { maximum: 44, current: 40, temporary: 6 } })} onRoll={vi.fn()} live={{ followSheet: vi.fn() } as never} />);
    expect(tile('Initiative').getAttribute('aria-label')).toContain('With advantage');
    expect(tile('Hit Points').getAttribute('aria-label')).toContain('6 temporary');
  });

  it('flags a typed Armor Class in the tile\'s tooltip and accessible name, with no second control', () => {
    render(<FifthEditionCharacterView character={sheet({ armorClass: 18, inventory: [{ name: 'Leather armor', equipped: true, armor: { kind: 'light', base: 11 } }] })} />);
    expect(tile('Armor Class').querySelector('[data-tile-flag="manual"]')).not.toBeNull();
    expect(tile('Armor Class').getAttribute('aria-label')).toContain('Typed by hand');
  });
});
