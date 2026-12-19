// Added for Mistwarden on 2026-12-12.
import { describe, it, expect } from 'vitest';
import { choiceSymbol, optionIconKey, OPTION_RING, SRD_SPECIES_NAMES } from '../optionIcons';

describe('optionIconKey', () => {
  it('finds each SRD species by name', () => {
    for (const name of SRD_SPECIES_NAMES) expect(optionIconKey('species', name)).toBe(`species:${name}`);
  });

  it('ignores case, spacing and a space for the hyphen', () => {
    expect(optionIconKey('species', ' ELF ')).toBe('species:elf');
    expect(optionIconKey('species', 'Half Elf')).toBe('species:half-elf');
  });

  it('gives any other name the tab’s generic icon', () => {
    expect(optionIconKey('species', 'Moss Folk')).toBe('species');
    expect(optionIconKey('species', '')).toBe('species');
  });

  it('gives the other tabs their generic icon, a class too (its symbol is a picture, classPicture)', () => {
    for (const kind of ['class', 'background', 'feat', 'condition'] as const) expect(optionIconKey(kind, 'Wizard')).toBe(kind);
  });

  it('has a ring colour for each tab, all different', () => {
    expect(new Set(Object.values(OPTION_RING)).size).toBe(Object.keys(OPTION_RING).length);
  });
});

describe('choiceSymbol', () => {
  it('shows the class’s symbol for any option of its feature, the generic class symbol for a class with none', () => {
    expect(choiceSymbol('warlock', 'Agonizing Blast').src).toBe(choiceSymbol('Warlock').src);
    expect(choiceSymbol('warlock').src).not.toBe(choiceSymbol('homebrew class').src);
    expect(choiceSymbol(undefined).src).toBe(choiceSymbol('homebrew class').src);
  });
});
