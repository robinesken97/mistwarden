// Added for Mistwarden on 2026-12-25.
/** Place creatures under the log's line of a summoning cast: whose, for whom, and when it goes. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { CampaignRole, GameSystem, type Token } from '@/types';
import { useGameStore } from '@/stores/gameStore';
import { markSummonPlaced, usePlacedSummons } from '@/stores/summonStore';
import { PLACE_CREATURES_EVENT, type SummonCast } from '@/utils/summoning';
import LogStream from '../LogStream';
import type { LogBlock } from '../model';
import { sheetBlocks } from '../sheetLines';
import { openSummons, useLogSummon } from '../useLogSummon';

const campaign = {
  gameSystem: GameSystem.FIFTH_EDITION,
  characters: [{ id: 'maren', name: 'Maren', userId: 'p1' }, { id: 'ilse', name: 'Ilse', userId: 'p2' }, { id: 'lich', name: 'Lich', userId: 'dm' }],
  memberships: [{ userId: 'dm', role: 'GM' }, { userId: 'p1', role: 'PLAYER' }, { userId: 'p2', role: 'PLAYER' }],
} as never;
const line = (key: string, text: string, userId = 'p1', extra: object = {}): LogBlock => ({
  kind: 'message', key, at: '2026-12-25T18:00:00.000Z', name: 'x', dm: false, own: false, text, whisper: null, state: { kind: 'sent' }, message: { id: key, userId } as never, ...extra,
}) as LogBlock;
const CAST = 'Maren casts Conjure Animals (3rd level)';
const wolf = { id: 'w', summon: { casterCharacterId: 'maren', spell: 'Conjure Animals', slotLevel: 3, concentration: true } } as unknown as Token;

const asked = vi.fn();
const listen = (e: Event) => asked((e as CustomEvent<SummonCast>).detail);
beforeEach(() => {
  asked.mockReset();
  window.addEventListener(PLACE_CREATURES_EVENT, listen);
  useGameStore.getState().clearGameState();
  usePlacedSummons.setState({ placed: [] });
});
afterEach(() => window.removeEventListener(PLACE_CREATURES_EVENT, listen));

function Log({ blocks, role = CampaignRole.GM, of = campaign }: { blocks: LogBlock[]; role?: CampaignRole; of?: typeof campaign }) {
  const under = useLogSummon({ blocks, campaign: of, role });
  return <LogStream blocks={blocks} under={under} />;
}
const buttons = () => screen.queryAllByRole('button', { name: 'Place creatures' });

describe('Place creatures in the log', () => {
  it('asks the map for the cast', () => {
    render(<Log blocks={[line('a', CAST)]} />);
    fireEvent.click(buttons()[0]);
    expect(asked).toHaveBeenCalledWith({ casterCharacterId: 'maren', spell: 'Conjure Animals', slotLevel: 3, logKey: 'a' });
  });

  it('asks under a cast\'s row too, where the line is drawn as one (sheetLines.ts)', () => {
    const blocks = sheetBlocks([{ kind: 'line', key: 'a', who: 'Maren', text: CAST, at: '2026-12-25T18:00:00.000Z', userId: 'p1' }], { isGm: true, lookup: () => null, controls: () => true });
    expect(blocks.map((b) => b.kind)).toEqual(['group']);
    render(<Log blocks={blocks} />);
    fireEvent.click(buttons()[0]);
    expect(asked).toHaveBeenCalledWith({ casterCharacterId: 'maren', spell: 'Conjure Animals', slotLevel: 3, logKey: 'a' });
  });

  it('hangs on the event of a cast told to the server, not on a countered one', () => {
    const block = (status: object | null) => ({ kind: 'group', key: 'g', head: null, entries: [{ key: 'e', at: '2026-12-25T18:00:00.000Z', who: null, dmOnly: false, joined: false, status, head: null, rows: [], cast: { characterId: 'maren', spell: 'Conjure Animals', slotLevel: 3 } }] }) as unknown as LogBlock;
    render(<Log blocks={[block(null)]} />);
    fireEvent.click(buttons()[0]);
    expect(asked).toHaveBeenCalledWith({ casterCharacterId: 'maren', spell: 'Conjure Animals', slotLevel: 3, logKey: 'e' });
    expect(openSummons([block({ kind: 'cancelled' })], campaign, [], []).size).toBe(0);
  });

  it('lets the newest cast of a caster win, a row out of a line or an event, in block order', () => {
    const event = { kind: 'group', key: 'g', head: null, entries: [{ key: 'e', at: '2026-12-25T18:05:00.000Z', who: null, dmOnly: false, joined: false, status: null, head: null, rows: [], cast: { characterId: 'maren', spell: 'Conjure Animals', slotLevel: 5 } }] } as unknown as LogBlock;
    const line = sheetBlocks([{ kind: 'line', key: 'a', who: 'Maren', text: CAST, at: '2026-12-25T18:00:00.000Z', userId: 'p1' }], { isGm: true, lookup: () => null, controls: () => true });
    expect([...openSummons([...line, event], campaign, [], []).keys()]).toEqual(['e']);
    expect([...openSummons([event, ...line], campaign, [], []).keys()]).toEqual(['a']);
  });

  it('is the DM\'s alone, in a 5E campaign', () => {
    const { rerender } = render(<Log blocks={[line('a', CAST)]} role={CampaignRole.PLAYER} />);
    expect(buttons()).toHaveLength(0);
    rerender(<Log blocks={[line('a', CAST)]} role={CampaignRole.SPECTATOR} />);
    expect(buttons()).toHaveLength(0);
    rerender(<Log blocks={[line('a', CAST)]} of={{ ...(campaign as object), gameSystem: 'OTHER' } as never} />);
    expect(buttons()).toHaveLength(0);
  });

  it('goes once placed here, and once conjured creatures stand that were placed elsewhere', () => {
    render(<Log blocks={[line('a', CAST), line('b', 'Ilse casts Animate Dead (3rd level)', 'p2')]} />);
    expect(buttons()).toHaveLength(2);
    act(() => useGameStore.getState().setTokens([wolf], 'm'));
    expect(buttons()).toHaveLength(1);
    act(() => markSummonPlaced('b'));
    expect(buttons()).toHaveLength(0);
  });

  it('stands under each caster\'s newest cast, of a character the sender plays', () => {
    const open = (blocks: LogBlock[], tokens: Token[] = []) => [...openSummons(blocks, campaign, tokens, []).keys()];
    expect(open([line('a', CAST), line('b', CAST)])).toEqual(['b']);
    expect(open([line('a', CAST, 'p2')])).toEqual([]);
    expect(open([line('a', 'Lich casts Create Undead (8th level)', 'dm'), line('b', CAST, 'dm')])).toEqual(['a', 'b']);
    expect(open([line('a', CAST, 'p1', { whisper: { mine: false, peer: 'x', canReply: true } })])).toEqual([]);
    // Named by the token where the table knows the caster by that name.
    expect(open([line('a', 'A stranger casts Conjure Animals (3rd level)')], [{ id: 't', name: 'A stranger', characterId: 'maren' } as unknown as Token])).toEqual(['a']);
  });
});
