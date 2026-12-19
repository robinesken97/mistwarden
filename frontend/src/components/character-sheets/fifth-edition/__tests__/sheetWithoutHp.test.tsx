// Added for Mistwarden on 2026-12-18.
/**
 * An NPC sheet a player opens arrives without its hit points, death saves and
 * hit dice when the server keeps them back (backend services/sheetHp.ts). The
 * sheet still shows, with no hit point tile and no NaN.
 */
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { FifthEditionCharacterView } from '../FifthEditionCharacterView';
import { fifthEditionCharacter } from './fifthEditionFixture';

describe('a 5E sheet sent without its hit points', () => {
  it('renders with no hit point tile and no NaN', () => {
    const character = fifthEditionCharacter();
    // The same sheet whole shows the tile, so its absence below is the stripping.
    const whole = render(<FifthEditionCharacterView character={character} />);
    expect(screen.getByText('Hit Points', { selector: '[data-tile-label] span' })).toBeTruthy();
    whole.unmount();
    const { hp: _hp, deathSaves: _deathSaves, hitDice: _hitDice, ...rest } = character.data as Record<string, unknown>;
    const { container } = render(<FifthEditionCharacterView character={{ ...character, data: rest } as typeof character} />);
    expect(screen.getByText('Speed', { selector: '[data-tile-label] span' })).toBeTruthy();
    expect(screen.queryByText('Hit Points', { selector: '[data-tile-label] span' })).toBeNull();
    expect(container.textContent).not.toMatch(/NaN/);
  });
});
