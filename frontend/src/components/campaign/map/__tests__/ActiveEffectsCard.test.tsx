// Added for Mistwarden on 2026-12-14.
/** The GM's Active effects card (approved token mock, card 6): a row per token with states, its symbols, the map's badge, a tap picks. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TokenLayer, TokenType, type Token } from '@/types';
import type { EffectView } from '@/types/effects';
import { useGameStore } from '@/stores/gameStore';
import ActiveEffectsCard from '../ActiveEffectsCard';

const token = (id: string, name: string, extra: Partial<Token> = {}) => ({
  id, name, imageUrl: '', position: { x: 1, y: 1 }, size: { width: 1, height: 1 },
  layer: TokenLayer.TOKEN, visible: true, type: TokenType.NPC, conditions: [], rotation: 0, controlledBy: null, characterId: null, ...extra,
}) as unknown as Token;
const effect = (id: string, name: string, target: string): EffectView => ({
  id, targetTokenId: target, remainingRounds: 4, pending: false, concentration: false, canEnd: true, canAccept: false,
  effect: { name, source: { kind: 'spell', name }, modifiers: [] },
});

beforeEach(() => {
  cleanup();
  useGameStore.getState().clearGameState();
});

describe('Active effects', () => {
  it('lists only the tokens with a state, each state named, a hidden token marked', () => {
    useGameStore.setState({ effects: [effect('e1', 'Bless', 'tok-a')] });
    render(<ActiveEffectsCard onPick={vi.fn()} tokens={[
      token('tok-a', 'Aria'),
      token('tok-o', 'Ogre', { conditions: ['Poisoned', 'Prone'] }),
      token('tok-r', 'Rogue', { conditions: ['Invisible'], visible: false }),
      token('tok-x', 'Crate'),
    ]} />);
    const rows = within(screen.getByRole('list')).getAllByRole('button');
    expect(rows.map((r) => r.getAttribute('aria-label'))).toEqual([
      'Aria: Bless. Show its details',
      'Ogre: Poisoned, Prone. Show its details',
      'Rogue: Invisible. Show its details',
    ]);
    expect(within(rows[2]).getByText('Hidden')).toBeTruthy();
    expect(within(rows[0]).queryByText('Hidden')).toBeNull();
  });

  it('shows the badge the map draws first: two harmful states as the minus with their count', () => {
    render(<ActiveEffectsCard onPick={vi.fn()} tokens={[token('tok-o', 'Ogre', { conditions: ['Poisoned', 'Prone'] })]} />);
    expect(within(screen.getByRole('button')).getByText('2')).toBeTruthy();
  });

  it('colours each symbol by what its state does, and the badge red if one harms', () => {
    render(<ActiveEffectsCard onPick={vi.fn()} tokens={[token('tok-r', 'Rogue', { conditions: ['Poisoned', 'Blessed', 'Invisible'] })]} />);
    // The three symbols as the row lists them, then the badge of the harmful state.
    const tones = [...screen.getByRole('button').querySelectorAll('.rounded-full.text-white.ring-1, .rounded-full.text-white.ring-\\[1\\.5px\\]')]
      .map((el) => ['bg-danger', 'bg-success', 'bg-fill'].find((c) => el.classList.contains(c)));
    expect(tones).toEqual(['bg-danger', 'bg-success', 'bg-fill', 'bg-danger']);
  });

  it('shows at most eight symbols and counts the rest, so a row keeps one line', () => {
    const many = ['Blinded', 'Charmed', 'Deafened', 'Frightened', 'Grappled', 'Incapacitated', 'Paralyzed', 'Petrified', 'Poisoned', 'Prone', 'Restrained'];
    render(<ActiveEffectsCard onPick={vi.fn()} tokens={[token('tok-g', 'Guard', { conditions: many })]} />);
    expect(within(screen.getByRole('button')).getByText('+3')).toBeTruthy();
  });

  it('picks a token by a tap or Enter', async () => {
    const onPick = vi.fn();
    const ogre = token('tok-o', 'Ogre', { conditions: ['Stunned'] });
    render(<ActiveEffectsCard onPick={onPick} tokens={[ogre]} />);
    await userEvent.click(screen.getByText('Ogre'));
    screen.getByRole('button').focus();
    await userEvent.keyboard('{Enter}');
    expect(onPick).toHaveBeenCalledTimes(2);
    expect(onPick).toHaveBeenCalledWith(ogre);
  });

  it('says so when nobody has a state', () => {
    render(<ActiveEffectsCard onPick={vi.fn()} tokens={[token('tok-x', 'Crate')]} />);
    expect(screen.getByText('No token on this scene has a condition or an effect.')).toBeTruthy();
  });
});
