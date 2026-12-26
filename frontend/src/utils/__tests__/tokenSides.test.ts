/** Whose side a page takes a token to be on (Mistwarden, 2026-12-26): what the DM's page knows, and what a player's does not. */
import { describe, expect, it } from 'vitest';
import type { Campaign, Token } from '@/types';
import { pageSides } from '../tokenSides';

const token = (id: string, over: object = {}) => ({ id, type: 'player', disposition: null, controlledBy: null, characterId: null, ...over }) as unknown as Token;
const tokens = [
  token('mine', { controlledBy: 'u1', characterId: 'pc' }), token('away', { characterId: 'pc' }), token('villain', { characterId: 'npc' }),
  token('unnamed'), token('orc', { type: 'npc' }), token('guard', { type: 'npc', disposition: 'friendly' }), token('shape', { type: 'npc', obscured: true }),
];
const campaign = (characters: object[]) => ({ characters }) as unknown as Campaign;

describe('pageSides', () => {
  it('the DM\'s page knows them all, each sheet by its mark', () => {
    expect(Object.fromEntries(pageSides(tokens, campaign([{ id: 'pc', npc: false }, { id: 'npc', npc: true }]), true)))
      .toEqual({ mine: 'party', away: 'party', villain: 'hostile', unnamed: 'party', orc: 'hostile', guard: 'party', shape: 'hostile' });
  });

  it('a player\'s page says nothing of a sheet it is not sent, nor of an obscured shape', () => {
    expect(Object.fromEntries(pageSides(tokens, campaign([{ id: 'pc' }]), false))).toEqual({ mine: 'party', away: 'party', orc: 'hostile', guard: 'party' });
  });
});
