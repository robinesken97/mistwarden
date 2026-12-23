// Added for Mistwarden on 2026-12-19.
import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { CopyPlus } from 'lucide-react';
import { SymbolDisc, TokenSymbolAvatar } from '../TokenSymbol';
import { optionSymbol } from '@/utils/optionIcons';
import { KIND_RING } from '@/utils/spellKinds';
import OptionIcon from '../OptionIcon';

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

describe('a disc with another look (the log)', () => {
  it('takes a flat fill and its own symbol colour, and keeps today’s look without them', () => {
    const plain = render(<SymbolDisc ring="#5b9be0" />).container.firstElementChild as HTMLElement;
    expect(plain.style.background).toContain('radial-gradient');
    expect(plain).not.toHaveAttribute('data-flat');
    const flat = render(<SymbolDisc ring="#5b9be0" fill="rgb(9, 9, 8)" glyph="#ebe8ec" />).container.firstElementChild as HTMLElement;
    expect(flat.style.background).toContain('rgb(9, 9, 8)');
    expect(flat.style.color).toBe('rgb(235, 232, 236)');
    expect(flat).toHaveAttribute('data-flat');
  });
});

describe('a kind’s ring on a light theme', () => {
  // index.css leaves a ring undarkened only where the disc's inline style holds "-ring-": a token reference, never a colour worked out here.
  const UNDARKENED = "[data-scheme='light'] .symbol-disc[style*='-ring-']";

  it('keeps every kind’s ring as its token, on a spell’s disc and an option’s', () => {
    for (const ring of Object.values(KIND_RING)) {
      const { container, unmount } = render(<div data-scheme="light"><SymbolDisc ring={ring} /><OptionIcon kind="species" name="Elf" ring={ring} /></div>);
      expect(container.querySelectorAll(UNDARKENED), ring).toHaveLength(2);
      unmount();
    }
    const { container } = render(<div data-scheme="light"><SymbolDisc ring="#6f9a5a" /></div>);
    expect(container.querySelector(UNDARKENED)).toBeNull();
  });
});

describe('TokenSymbolAvatar', () => {
  const token = { icon: null, statBlock: null, characterId: null, name: 'Varnir' };
  const row = (over: object) => render(<TokenSymbolAvatar token={{ ...token, ...over }} type="npc" disposition="hostile" />).container;

  it('shows the letter of a token nothing gives a symbol, "?" for a masked one', () => {
    expect(row({}).textContent).toBe('V');
    expect(row({}).querySelector('img')).toBeNull();
    expect(row({ name: '', obscured: true, icon: 'dragon' }).textContent).toBe('?');
    expect(row({ icon: 'dragon' }).querySelector('img')).not.toBeNull();
  });

  it('takes the combatant\'s name when the token is on another map', () => {
    const { container } = render(<TokenSymbolAvatar name="Mira" type="npc" disposition="friendly" />);
    expect(container.textContent).toBe('M');
  });
});
