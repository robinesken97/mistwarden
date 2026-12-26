// Added for Mistwarden on 2026-12-20.
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import SpellMarkIcon, { smiteDiscIcon, SPELL_MARK_LUCIDE, type SpellMarkLucide } from '../spellMarkIcons';

describe('SpellMarkIcon', () => {
  // Without a viewBox the 24-unit drawing is not scaled to its box: it sits 2 px off and is cut at the right and the bottom.
  it.each(Object.keys(SPELL_MARK_LUCIDE) as SpellMarkLucide[])('scales %s to its box', (name) => {
    const { container } = render(<SpellMarkIcon mark={`lucide:${name}`} />);
    expect(container.querySelector('svg')!.getAttribute('viewBox')).toMatch(/ 24 24$/);
  });
});

describe('smiteDiscIcon', () => {
  // A disc sizes its svg (`[&>svg]:size-5`), the sword is a span: without a size of its own it covered the spell list, 512 px wide.
  it('has a size where its disc names none, and takes the one it is given', () => {
    const Sword = smiteDiscIcon('fire');
    const sizeIn = (node: React.ReactElement) => render(node).container.querySelector('[data-smite]')!.className;
    expect(sizeIn(<Sword />)).toContain('size-5');
    expect(sizeIn(<Sword className="size-4" />)).toMatch(/size-4(?!.*size-5)/);
  });
});
