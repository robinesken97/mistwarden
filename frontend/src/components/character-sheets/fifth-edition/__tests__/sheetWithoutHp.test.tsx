// Added for Mistwarden on 2026-12-18.
/**
 * An NPC sheet a player opens arrives without its hit points, death saves and
 * hit dice when the server keeps them back (backend services/sheetHp.ts). The
 * sheet still shows, with no hit points, no hit die to spend and no NaN.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import WideSheet from '@/test/wideSheet';
import { fifthEditionCharacter } from './fifthEditionFixture';

vi.mock('@/hooks/queries', () => ({
  useServerConfigQuery: () => ({ data: undefined }),
  useCampaignItemsQuery: () => ({ data: undefined }),
  useCampaignSpellsQuery: () => ({ data: undefined }),
}));

describe('a 5E sheet sent without its hit points', () => {
  it('renders with no hit points and no NaN', () => {
    const character = fifthEditionCharacter({ hitDice: [{ class: 'Fighter', die: 'd10', total: '1d10', remaining: 1 }] });
    // The same sheet whole shows them, so their absence below is the stripping.
    const whole = render(<WideSheet character={character} onRoll={() => {}} onSpendHitDie={() => {}} />);
    expect(screen.getByLabelText(/^Hit points/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Spend one hit die/ })).toBeTruthy();
    whole.unmount();
    const { hp: _hp, deathSaves: _deathSaves, hitDice: _hitDice, ...rest } = character.data as Record<string, unknown>;
    const { container } = render(<WideSheet character={{ ...character, data: rest } as typeof character} onRoll={() => {}} onSpendHitDie={() => {}} />);
    expect(screen.getByLabelText(/^Speed/)).toBeTruthy();
    expect(screen.queryByLabelText(/^Hit points/)).toBeNull();
    expect(screen.queryByRole('button', { name: /^Spend one hit die/ })).toBeNull();
    expect(container.textContent).not.toMatch(/NaN/);
  });
});
