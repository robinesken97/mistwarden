// Added for Mistwarden on 2026-12-21.
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import TermParts, { WEAPON_FACTS, WeaponFact, weaponFactIcon } from '../TermParts';
import { FIFTH_EDITION_WEAPON_PROPERTIES } from '@/utils/weaponProperties';

describe('the symbols of a weapon\'s facts', () => {
  it('has one for every SRD weapon property and both kinds of attack', () => {
    for (const word of [...FIFTH_EDITION_WEAPON_PROPERTIES, 'Melee Weapon', 'Ranged Weapon', 'Weapon']) expect(weaponFactIcon(word), word).toBeDefined();
  });

  it('gives no two facts the same symbol, but the plain weapon the melee one', () => {
    const icons = Object.entries(WEAPON_FACTS).filter(([name]) => name !== 'weapon').map(([, icon]) => icon);
    expect(new Set(icons).size).toBe(icons.length);
  });

  it('reads a fact by its first words and leaves a word of its own without a symbol', () => {
    expect(weaponFactIcon('Thrown (20/60)')).toBe(WEAPON_FACTS.thrown);
    expect(weaponFactIcon('Versatile (1d10)')).toBe(WEAPON_FACTS.versatile);
    expect(weaponFactIcon('Two-handed')).toBe(WEAPON_FACTS['two-handed']);
    expect(weaponFactIcon('Lightning')).toBeUndefined();
    const { container } = render(<WeaponFact word="Keen" />);
    expect(container.innerHTML).toBe('Keen');
  });
});

it('a list before the terms stands as parts of its own, so a hairline is between two', () => {
  const { container } = render(<TermParts terms={[]} before={['Two-handed', 'slashing']} />);
  expect(container.querySelectorAll('.library-row-parts > span')).toHaveLength(2);
});
