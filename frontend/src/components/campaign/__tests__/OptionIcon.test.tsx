// Added for Mistwarden on 2026-12-12.
import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import OptionIcon, { optionIcon } from '../OptionIcon';
import { SRD_SPECIES_NAMES } from '@/utils/optionIcons';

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
    expect(container.querySelector('img')).toHaveAttribute('src', '/axe.svg');
    expect(container.querySelector('svg')).toBeNull();
  });
});
