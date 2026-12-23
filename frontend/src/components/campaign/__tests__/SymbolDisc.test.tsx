// Added for Mistwarden on 2026-12-19.
import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { CopyPlus } from 'lucide-react';
import { SymbolDisc, TokenSymbolAvatar } from '../TokenSymbol';
import { optionSymbol } from '@/utils/optionIcons';
import { KIND_RING } from '@/utils/spellKinds';
import { hueColour, TOKEN_RING_HUES } from '@/utils/tokenColours';
import OptionIcon from '../OptionIcon';

describe('SymbolDisc', () => {
  it('paints a symbol file in the disc’s ink, as a mask', () => {
    const { container } = render(<SymbolDisc src="/x.svg" ring="#5b9be0" />);
    expect(container.querySelector('[data-symbol]')?.getAttribute('data-symbol')).toBe('/x.svg');
    expect(container.querySelector('img')).toBeNull();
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
    expect(disc).not.toHaveAttribute('data-flat');
  });
});

const disc = (node: ReactElement) => render(node).container.firstElementChild as HTMLElement;

describe('the sheet’s disc and a disc with a fill', () => {
  const ring = (el: HTMLElement) => el.style.getPropertyValue('--ring');

  it('draws a plain ring as a faint 1.5 px line with a secondary symbol of half its width', () => {
    const plain = disc(<SymbolDisc ring={KIND_RING.plain} src="/x.svg" />);
    expect(plain.style.background).toBe('none'); // jsdom's spelling of transparent
    expect(ring(plain)).toBe('rgb(var(--rgb-ink) / 0.22)');
    expect(plain.style.border).toBe('1.5px solid var(--disc-ring)');
    expect(plain.style.color).toBe('rgb(var(--rgb-ink-secondary))');
    expect(plain.querySelector('[data-symbol]')).toHaveClass('size-[calc(50%+1.5px)]');
  });

  it('rings what helps or harms in its colour, the symbol in the ink; concentration stays lilac throughout', () => {
    for (const does of [KIND_RING.helps, KIND_RING.harms]) {
      const el = disc(<SymbolDisc ring={does} />);
      expect(ring(el)).toBe(does);
      expect(el.style.color).toBe('rgb(var(--rgb-ink))');
    }
    expect(disc(<SymbolDisc ring={KIND_RING.concentration} />).style.color).toBe(KIND_RING.concentration);
  });

  it('keeps the letter of a creature 16 px in a 40 px ring and takes 0.4 of the token card\'s larger ones', () => {
    const letter = render(<TokenSymbolAvatar name="Mira" type="npc" disposition="hostile" />).container.querySelector('span')!;
    expect(letter).toHaveClass('text-sm', '@min-[2.25rem]:text-base', '@min-[2.5rem]:text-lg', '@min-[4.25rem]:text-[1.75rem]');
  });

  it('keeps a fill’s 2 px ring as given, the grey one too', () => {
    const el = disc(<SymbolDisc ring={KIND_RING.plain} src="/x.svg" fill="rgb(9, 9, 8)" glyph="#ebe8ec" />);
    expect(ring(el)).toBe(KIND_RING.plain);
    expect(el.style.border).toBe('2px solid var(--disc-ring)');
    expect(el.style.background).toContain('rgb(9, 9, 8)');
    expect(el.style.color).toBe('rgb(235, 232, 236)');
    expect(el).toHaveAttribute('data-flat');
    expect(el.querySelector('[data-symbol]')).toHaveClass('size-2/3');
  });

  it('draws an inset ring as a shadow, not a border, and a greater spell’s second ring inside either', () => {
    const inset = disc(<SymbolDisc ring={KIND_RING.harms} fill="transparent" inset />);
    expect(inset.style.border).toBe('');
    expect(inset.style.boxShadow).toContain('inset 0 0 0 2px var(--disc-ring)');
    expect(disc(<SymbolDisc ring={KIND_RING.harms} tier="greater" />).style.boxShadow).toContain('inset 0 0 0 3.5px var(--disc-ring)');
    expect(disc(<SymbolDisc ring={KIND_RING.harms} fill="transparent" tier="greater" inset />).style.boxShadow).toContain('inset 0 0 0 6px var(--disc-ring)');
  });

  it('gives a creature the near black fill, the ring of its kind and an ink letter', () => {
    const el = render(<TokenSymbolAvatar name="Mira" type="npc" disposition="hostile" />).container.firstElementChild as HTMLElement;
    expect(ring(el)).toBe(hueColour(TOKEN_RING_HUES.hostile));
    expect(el.style.background).toContain('var(--rgb-bg-base)');
    expect(el.style.color).toBe('rgb(var(--rgb-ink))');
  });
});

describe('a kind’s ring on a light theme', () => {
  // index.css leaves a ring undarkened only where the disc's inline style holds "-ring-": a token reference, never a colour worked out here.
  const UNDARKENED = "[data-scheme='light'] .symbol-disc[style*='-ring-']";

  it('keeps a coloured kind’s ring as its token, on a spell’s disc and an option’s; a plain ring is a line of the ink', () => {
    for (const ring of [KIND_RING.helps, KIND_RING.harms, KIND_RING.concentration]) {
      const { container, unmount } = render(<div data-scheme="light"><SymbolDisc ring={ring} /><OptionIcon kind="species" name="Elf" ring={ring} /></div>);
      expect(container.querySelectorAll(UNDARKENED), ring).toHaveLength(2);
      unmount();
    }
    const { container } = render(<div data-scheme="light"><SymbolDisc ring="#6f9a5a" /><SymbolDisc ring={KIND_RING.plain} /></div>);
    expect(container.querySelector(UNDARKENED)).toBeNull();
  });
});

describe('TokenSymbolAvatar', () => {
  const token = { icon: null, statBlock: null, characterId: null, name: 'Varnir' };
  const row = (over: object) => render(<TokenSymbolAvatar token={{ ...token, ...over }} type="npc" disposition="hostile" />).container;

  it('shows the letter of a token nothing gives a symbol, "?" for a masked one', () => {
    expect(row({}).textContent).toBe('V');
    expect(row({}).querySelector('[data-symbol]')).toBeNull();
    expect(row({ name: '', obscured: true, icon: 'dragon' }).textContent).toBe('?');
    expect(row({ icon: 'dragon' }).querySelector('[data-symbol]')).not.toBeNull();
  });

  it('takes the combatant\'s name when the token is on another map', () => {
    const { container } = render(<TokenSymbolAvatar name="Mira" type="npc" disposition="friendly" />);
    expect(container.textContent).toBe('M');
  });
});
