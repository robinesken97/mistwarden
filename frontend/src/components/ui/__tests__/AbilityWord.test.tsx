// Added for Mistwarden on 2026-12-18.
import { it, expect } from 'vitest';
import { render } from '@testing-library/react';
import AbilityWord from '../AbilityWord';

it('writes the short name after the symbol, inline on the line (no flex box), the full name in its title', () => {
  const { container } = render(<p>8 +3 <AbilityWord ability="dexterity" /> against 15</p>);
  const word = container.querySelector('[data-ability-word]') as HTMLElement;
  expect(word).toHaveTextContent('DEX');
  expect(word).toHaveAttribute('title', 'Dexterity');
  // Inline, so "DEX" stands on the line's baseline; the symbol is lifted onto the capitals by vertical-align.
  expect(word.className).not.toMatch(/\b(inline-)?flex\b/);
  expect(word.querySelector('svg')!.getAttribute('class')).toMatch(/vertical-align/);
});
