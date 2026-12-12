// Added for Mistwarden on 2026-12-12.
import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import OptionIcon, { optionIcon } from '../OptionIcon';
import { SRD_CLASS_NAMES, SRD_SPECIES_NAMES } from '@/utils/optionIcons';

describe('optionIcon', () => {
  it('gives each SRD class and species an icon of its own', () => {
    const icons = [
      ...SRD_CLASS_NAMES.map((n) => optionIcon('class', n, 'srd')),
      ...SRD_SPECIES_NAMES.map((n) => optionIcon('species', n, 'srd')),
    ];
    expect(new Set(icons).size).toBe(SRD_CLASS_NAMES.length + SRD_SPECIES_NAMES.length);
    for (const generic of [optionIcon('class', 'Brawler', 'srd'), optionIcon('species', 'Brawler', 'srd')]) expect(icons).not.toContain(generic);
  });

  it('gives an unknown name, or an imported one, its tab’s generic icon', () => {
    expect(optionIcon('class', 'Brawler', 'srd')).toBe(optionIcon('class', 'Wizard', 'custom:tome'));
    expect(optionIcon('species', 'Wizard', 'srd')).toBe(optionIcon('species', '', 'custom'));
  });

  it('has a generic icon for every tab, none shared', () => {
    const generic = (['species', 'class', 'background', 'feat', 'condition'] as const).map((k) => optionIcon(k, 'Unknown', 'custom'));
    expect(new Set(generic).size).toBe(5);
  });
});

describe('OptionIcon', () => {
  it('draws a 20 px line icon in the ring, hidden from a screen reader', () => {
    const { container } = render(<OptionIcon kind="class" name="Wizard" source="srd" />);
    expect(container.firstElementChild).toHaveAttribute('aria-hidden', 'true');
    const svg = container.querySelector('svg')!;
    expect(svg).toHaveClass('size-5');
    expect(svg.getAttribute('stroke-width')).toBe('1.8');
  });

  it('shows a picture instead of the icon where the row has one', () => {
    const { container } = render(<OptionIcon kind="class" name="Wizard" source="srd" picture="/axe.svg" />);
    expect(container.querySelector('img')).toHaveAttribute('src', '/axe.svg');
    expect(container.querySelector('svg')).toBeNull();
  });
});
