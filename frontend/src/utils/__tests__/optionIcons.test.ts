// Added for Mistwarden on 2026-12-12.
import { describe, it, expect } from 'vitest';
import { optionIconKey, OPTION_RING, SRD_CLASS_NAMES, SRD_SPECIES_NAMES } from '../optionIcons';

describe('optionIconKey', () => {
  it('finds each SRD class and species by name', () => {
    for (const name of SRD_CLASS_NAMES) expect(optionIconKey('class', name, 'srd')).toBe(`class:${name}`);
    for (const name of SRD_SPECIES_NAMES) expect(optionIconKey('species', name, 'srd')).toBe(`species:${name}`);
  });

  it('ignores case, spacing and a space for the hyphen', () => {
    expect(optionIconKey('class', ' WIZARD ', 'srd')).toBe('class:wizard');
    expect(optionIconKey('species', 'Half Elf', 'srd')).toBe('species:half-elf');
  });

  it('gives any other name the tab’s generic icon', () => {
    expect(optionIconKey('class', 'Brawler', 'srd')).toBe('class');
    expect(optionIconKey('species', '', 'srd')).toBe('species');
  });

  it('gives a row of an imported book or the campaign the generic icon, even under an SRD name', () => {
    expect(optionIconKey('class', 'Wizard', 'custom:tome')).toBe('class');
    expect(optionIconKey('species', 'Elf', 'custom')).toBe('species');
  });

  it('gives the other tabs their generic icon', () => {
    for (const kind of ['background', 'feat', 'condition'] as const) expect(optionIconKey(kind, 'Acolyte', 'srd')).toBe(kind);
  });

  it('has a ring colour for each tab, all different', () => {
    expect(new Set(Object.values(OPTION_RING)).size).toBe(Object.keys(OPTION_RING).length);
  });
});
