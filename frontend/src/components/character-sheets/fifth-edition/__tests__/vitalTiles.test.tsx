// Added for Mistwarden on 2026-12-16.
/** The six vital tiles: one look, no symbol on a label, the Hit Dice die beside its count, and a line or flag only where there is a fact to give. */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, within, fireEvent } from '@testing-library/react';
import { FifthEditionCharacterView } from '../FifthEditionCharacterView';
import { fifthEditionCharacter } from './fifthEditionFixture';

const tile = (label: string) => screen.getByText(label, { selector: '[data-tile-label]' }).parentElement as HTMLElement;
const pool = (cls: string, die: string, maximum: number, remaining: number) => ({ class: cls, die, maximum, remaining });
const sheet = (over: Record<string, unknown> = {}) => fifthEditionCharacter({ level: 5, proficiencyBonus: 3, hitDice: [pool('Fighter', 'd10', 5, 4)], ...over });

describe('the six tiles in the normal case', () => {
  it('has a label and a value each, no symbol on a label and no note line', () => {
    render(<FifthEditionCharacterView character={sheet()} />);
    for (const label of ['Armor Class', 'Hit Points', 'Speed', 'Initiative', 'Proficiency', 'Hit Dice']) {
      const t = tile(label);
      expect(t.querySelector('[data-tile-label] svg')).toBeNull();
      expect(t.querySelector('[data-tile-value]')).not.toBeNull();
      expect(t.querySelector('[data-tile-note]')?.textContent ?? '').toBe('');
    }
    // "level 5" is in the header already.
    expect(within(tile('Proficiency')).queryByText(/level/)).toBeNull();
  });

  it('shows the Hit Dice count and, right of it on the same line, the die, spoken in the tile', () => {
    render(<FifthEditionCharacterView character={sheet()} />);
    const value = tile('Hit Dice').querySelector('[data-tile-value]')!;
    expect(value.textContent).toBe('4/5');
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
    expect(tile('Hit Dice').querySelector('[data-tile-value]')!.textContent).toBe('4/6');
    expect(tile('Hit Dice').querySelectorAll('[data-hit-die] svg')).toHaveLength(3);
    expect(screen.getByRole('button', { name: /d10 and d6 and d8/ })).toBeTruthy();
  });

  it('has no Hit Dice tile without Hit Dice, and shows an empty pool as 0', () => {
    const { unmount } = render(<FifthEditionCharacterView character={sheet({ hitDice: [] })} />);
    expect(screen.queryByText('Hit Dice', { selector: '[data-tile-label]' })).toBeNull();
    unmount();
    render(<FifthEditionCharacterView character={sheet({ hitDice: [pool('Fighter', 'd10', 5, 0)] })} />);
    expect(tile('Hit Dice').querySelector('[data-tile-value]')!.textContent).toBe('0/5');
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
    expect(screen.getByText('Fighter')).toBeTruthy();
    expect(screen.getByText('Wizard')).toBeTruthy();
  });
});

describe('a fact or a flag', () => {
  it('keeps the line of a fact in every tile of the row once one tile has it, empty in the others', () => {
    render(<FifthEditionCharacterView character={sheet({ initiativeAdvantage: true })} />);
    expect(within(tile('Initiative')).getByText('With advantage')).toBeTruthy();
    for (const label of ['Speed', 'Proficiency', 'Hit Dice']) expect(tile(label).querySelector('[data-tile-note]')!.className).not.toContain('hidden');
  });

  it('flags a typed Armor Class and speaks its words', () => {
    render(<FifthEditionCharacterView character={sheet({ armorClass: 18, inventory: [{ name: 'Leather armor', equipped: true, armor: { kind: 'light', base: 11 } }] })} />);
    expect(tile('Armor Class').querySelector('[data-tile-flag="manual"]')).not.toBeNull();
  });
});
