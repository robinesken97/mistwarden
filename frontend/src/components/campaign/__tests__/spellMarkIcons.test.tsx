// Added for Mistwarden on 2026-12-20.
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import SpellMarkIcon, { SPELL_MARK_LUCIDE, type SpellMarkLucide } from '../spellMarkIcons';

describe('SpellMarkIcon', () => {
  // Without a viewBox the 24-unit drawing is not scaled to its box: it sits 2 px off and is cut at the right and the bottom.
  it.each(Object.keys(SPELL_MARK_LUCIDE) as SpellMarkLucide[])('scales %s to its box', (name) => {
    const { container } = render(<SpellMarkIcon mark={`lucide:${name}`} />);
    expect(container.querySelector('svg')!.getAttribute('viewBox')).toMatch(/ 24 24$/);
  });
});
