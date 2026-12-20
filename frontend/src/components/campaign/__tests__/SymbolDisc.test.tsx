// Added for Mistwarden on 2026-12-19.
import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { CopyPlus } from 'lucide-react';
import { SymbolDisc } from '../TokenSymbol';
import { optionSymbol } from '@/utils/optionIcons';

describe('SymbolDisc', () => {
  it('draws a picture on the dark disc, as before', () => {
    const { container } = render(<SymbolDisc src="/x.svg" ring="#5b9be0" />);
    expect(container.querySelector('img')?.getAttribute('src')).toBe('/x.svg');
  });

  it('draws a line icon or a damage symbol in the disc’s ink, no picture', () => {
    const icon = render(<SymbolDisc icon={CopyPlus} ring="#5b9be0" />).container;
    expect(icon.querySelector('svg')).not.toBeNull();
    expect(icon.querySelector('img')).toBeNull();
    const damage = render(<SymbolDisc damage="fire" ring="#e0604f" />).container;
    expect(damage.querySelector('svg path')).not.toBeNull();
    expect(damage.querySelector('img')).toBeNull();
  });

  it('fills a dragon’s disc with its colour and sets the symbol dark on a light one', () => {
    const white = optionSymbol('species:dragonborn:draconic ancestry', 'White')!;
    const { container } = render(<SymbolDisc {...white} />);
    const disc = container.firstElementChild as HTMLElement;
    expect(disc.style.color).toBe('rgb(21, 20, 28)');
    expect(disc.style.background).toContain('radial-gradient');
    expect(disc.style.background).not.toContain('#3b3752');
  });
});
