// Added for Mistwarden on 2026-12-25.
/** The Apply effect dialog with a DM's own spell of several effects: its options, each with its own duration and concentration, and the one sent. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TokenLayer, TokenType, type Token } from '@/types';
import type { SpellSummary } from '@/types/spells';
import { useGameStore } from '@/stores/gameStore';
import type { Effect } from '@/utils/rules/effects/model';
import type { SpellMappingRow } from '@/utils/rules/effects/srdSpells';
import ApplyEffectDialog from '../ApplyEffectDialog';

const io = vi.hoisted(() => ({ emitEffectApply: vi.fn() }));
vi.mock('@/services/socket', () => ({ default: io }));
const held = vi.hoisted(() => ({ rows: [] as unknown[] }));
vi.mock('@/hooks/useFeatureMappings', () => ({ useFeatureMappingsQuery: () => ({ data: held.rows }) }));
vi.mock('@/contexts/CampaignContext', () => ({ useOptionalCampaign: () => null }));

const token = (id: string) => ({ id, name: id, imageUrl: '', position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, layer: TokenLayer.TOKEN, visible: true, type: TokenType.NPC, disposition: 'hostile', conditions: [], rotation: 0, controlledBy: null, characterId: null }) as unknown as Token;
const effect = (name: string, more: Partial<Effect> = {}): Effect => ({ name, source: { kind: 'spell', name: 'Test Hex' }, modifiers: [], ...more });
const row = (...effects: Effect[]): SpellMappingRow => ({ kind: 'spell', owner: '*', name: 'test hex', mapping: { effects } });
const HEX = { id: 'hx', name: 'Test Hex', level: 2, school: 'Necromancy', duration: null, concentration: false } as unknown as SpellSummary;
const open = () => render(<ApplyEffectDialog source={token('mage')} onClose={vi.fn()} initialSpell={HEX} initialTargetIds={['orc']} />);

beforeEach(() => {
  io.emitEffectApply.mockReset().mockResolvedValue({ ok: true, applied: ['x'], pending: [] });
  useGameStore.getState().clearGameState();
  useGameStore.getState().setTokens([token('mage'), token('orc')]);
});

describe('a DM\'s own spell', () => {
  it('of several effects offers each by its name, and sends the one picked with its duration and concentration', async () => {
    held.rows = [row(effect('Slow Hex', { duration: { rounds: 2 } }), effect('Long Hex', { duration: { rounds: 600 }, concentration: true }))];
    open();
    const options = screen.getByRole('radiogroup', { name: 'Option' });
    expect(within(options).getAllByRole('radio').map((r) => r.textContent)).toEqual(['Slow Hex', 'Long Hex']);
    await userEvent.click(within(options).getByRole('radio', { name: 'Long Hex' }));
    await userEvent.click(screen.getByRole('button', { name: /^Apply Long Hex/ }));
    expect(io.emitEffectApply.mock.calls[0][0]).toMatchObject({ concentration: true, effect: { name: 'Long Hex', duration: { rounds: 600 }, spellLevel: 2 } });
  });

  it('of one effect offers no choice', async () => {
    held.rows = [row(effect('Slow Hex'))];
    open();
    expect(screen.queryByRole('radiogroup', { name: 'Option' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /^Apply Slow Hex/ }));
    expect(io.emitEffectApply.mock.calls[0][0].effect.name).toBe('Slow Hex');
  });
});
