/** What a finger presses on the 5E sheet is 44 px: jsdom evaluates no media query, so the classes are asserted. */
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import WideSheet from '@/test/wideSheet';
import { fifthEditionCharacter } from './fifthEditionFixture';

vi.mock('@/hooks/queries', () => ({
  useServerConfigQuery: () => ({ data: undefined }),
  useCampaignItemsQuery: () => ({ data: undefined }),
  useCampaignSpellsQuery: () => ({ data: undefined }),
}));

const attack = { name: 'Spear', attackBonus: 4, damageRoll: '1d6+2', damageType: 'piercing', range: 20, properties: [], notes: '' };

describe('the 5E sheet under a finger', () => {
  it('gives a check, a save, an attack die and a skill row a 44 px press', () => {
    render(<WideSheet character={fifthEditionCharacter({ attacks: [attack] })} onRoll={vi.fn()} />);
    expect(screen.getByRole('button', { name: /^Strength check/ })).toHaveClass('hit-44');
    // 46 by 40 drawn, 2 px more on every side taking the press.
    expect(screen.getByRole('button', { name: /^Strength saving throw/ })).toHaveClass('w-[2.875rem]', 'h-10', 'after:-inset-0.5');
    expect(screen.getByRole('button', { name: /^Roll Spear: to hit/ })).toHaveClass('touch-hit');
    expect(document.querySelector('[data-skill-row]')!.parentElement).toHaveClass('min-h-11');
  });
});
