// Added for Mistwarden on 2026-12-14.
/**
 * The senses on the token details card (p09, sense mock card 5): a chip per
 * sense the token has, in feet on a 5 ft map; the accent chip where an effect
 * (a Darkvision spell) gives it farther than the token's own; none for a
 * viewer who is not sent the token's senses.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, within, cleanup } from '@testing-library/react';
import { TokenLayer, TokenType, type Token } from '@/types';
import type { EffectView } from '@/types/effects';
import { useGameStore } from '@/stores/gameStore';
import TokenDetailsCard from '../TokenDetailsCard';

const token = (extra: Partial<Token> = {}) => ({
  id: 'tok-odo', name: 'Odo', imageUrl: '', position: { x: 4, y: 19 }, size: { width: 1, height: 1 },
  layer: TokenLayer.TOKEN, visible: true, type: TokenType.PLAYER, conditions: [], rotation: 0, controlledBy: null, characterId: null, ...extra,
}) as unknown as Token;
const darkvisionSpell: EffectView = {
  id: 'e1', targetTokenId: 'tok-odo', remainingRounds: null, pending: false, concentration: false, canEnd: true, canAccept: false,
  effect: { name: 'Darkvision', source: { kind: 'spell', name: 'Darkvision' }, modifiers: [{ kind: 'sense', sense: 'darkvision', feet: 60 }] },
};
const chips = () => within(screen.getByRole('list', { name: 'Senses' })).getAllByRole('listitem').map((li) => li.textContent);

beforeEach(() => {
  cleanup();
  useGameStore.getState().clearGameState();
});

describe('the senses on the token card', () => {
  it('names each sense the token has in feet, and leaves out the ones it lacks', () => {
    render(<TokenDetailsCard token={token({ sightRadius: 12, blindsightRadius: 2, truesightRadius: 0 })} square={{ x: 4, y: 19 }} hp={null} mayMove gmView />);
    expect(chips()).toEqual(['Darkvision 60 ft', 'Blindsight 10 ft']);
  });

  it('takes the farther sight an effect gives, as the accent chip', () => {
    useGameStore.setState({ effects: [darkvisionSpell] });
    render(<TokenDetailsCard token={token({ sightRadius: 0 })} square={{ x: 4, y: 19 }} hp={null} mayMove gmView />);
    const chip = within(screen.getByRole('list', { name: 'Senses' })).getByText('Darkvision 60 ft').closest('span[class*="rounded-full"]')!;
    expect(chip.className).toContain('text-brand-ink');
    // A clockless effect: the round clock does not end it, so no Automation line.
    expect(screen.queryByText(/Durations and round clock/)).toBeNull();
  });

  it('marks the effect\'s sight for the controller too, who is sent it folded into the token\'s own', () => {
    useGameStore.setState({ effects: [darkvisionSpell] });
    render(<TokenDetailsCard token={token({ sightRadius: 12 })} square={{ x: 4, y: 19 }} hp={null} mayMove />);
    const chip = within(screen.getByRole('list', { name: 'Senses' })).getByText('Darkvision 60 ft').closest('span[class*="rounded-full"]')!;
    expect(chip.className).toContain('text-brand-ink');
  });

  it('names the Automation tile that ends a timed effect giving the sense', () => {
    useGameStore.setState({ effects: [{ ...darkvisionSpell, remainingRounds: 4800 }] });
    render(<TokenDetailsCard token={token({ sightRadius: 0 })} square={{ x: 4, y: 19 }} hp={null} mayMove gmView />);
    expect(screen.getByText(/Durations and round clock/)).toBeTruthy();
  });

  it('shows no senses for a token sent without them, not even from an effect the viewer sees', () => {
    useGameStore.setState({ effects: [darkvisionSpell] });
    render(<TokenDetailsCard token={token()} square={{ x: 4, y: 19 }} hp={null} mayMove />);
    expect(screen.queryByRole('list', { name: 'Senses' })).toBeNull();
  });
});
