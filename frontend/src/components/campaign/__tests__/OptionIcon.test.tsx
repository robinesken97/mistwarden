// Added for Mistwarden on 2026-12-12.
import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import OptionIcon, { choiceDisc, optionIcon } from '../OptionIcon';
import { CHOICE_RING, SRD_SPECIES_NAMES, choiceSymbol } from '@/utils/optionIcons';

describe('optionIcon', () => {
  it('gives each SRD species an icon of its own, none the generic one', () => {
    const icons = SRD_SPECIES_NAMES.map((n) => optionIcon('species', n));
    expect(new Set(icons).size).toBe(SRD_SPECIES_NAMES.length);
    expect(icons).not.toContain(optionIcon('species', 'Moss Folk'));
  });

  it('finds an SRD name whatever its case, as an imported row has it', () => {
    expect(optionIcon('species', 'ELF')).toBe(optionIcon('species', 'elf'));
    expect(optionIcon('species', 'Tiefling')).not.toBe(optionIcon('species', 'Unknown'));
  });

  it('has a generic icon for every tab, none shared', () => {
    const generic = (['species', 'class', 'background', 'feat', 'condition'] as const).map((k) => optionIcon(k, 'Unknown'));
    expect(new Set(generic).size).toBe(5);
  });
});

describe('OptionIcon', () => {
  it('draws a 20 px line icon in the ring, hidden from a screen reader', () => {
    const { container } = render(<OptionIcon kind="species" name="Elf" />);
    expect(container.firstElementChild).toHaveAttribute('aria-hidden', 'true');
    const svg = container.querySelector('svg')!;
    expect(svg).toHaveClass('size-5');
    expect(svg.getAttribute('stroke-width')).toBe('1.8');
  });

  it('shows a picture instead of the icon where the row has one', () => {
    const { container } = render(<OptionIcon kind="class" name="Wizard" picture="/axe.svg" />);
    expect(container.querySelector('[data-symbol]')).toHaveAttribute('data-symbol', '/axe.svg');
    expect(container.querySelector('svg')).toBeNull();
  });
});

describe('choiceDisc', () => {
  it("a species' choice has the species' icon in the grey ring, an unknown species the generic one; its dragons stay dragons", () => {
    const key = 'species:dragonborn:draconic ancestry';
    expect(choiceDisc(undefined, key)).toMatchObject({ icon: optionIcon('species', 'Dragonborn'), ring: CHOICE_RING });
    expect(choiceDisc(undefined, 'species:moss folk:testing bloom').icon).toBe(optionIcon('species', 'Unknown'));
    expect(choiceDisc(undefined, key, 'Red')).toEqual(choiceSymbol(undefined, key, 'Red'));
  });

  it("a class's choice keeps its class's symbol", () => {
    expect(choiceDisc('warlock', 'class:warlock:pact boon')).toEqual(choiceSymbol('warlock', 'class:warlock:pact boon'));
  });
});
