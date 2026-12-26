// Added for Mistwarden on 2026-12-19 (P8).
/**
 * The push cards (PushPrompts.tsx) and the Push dialog fixed to a granted push
 * (map/PushDialog.tsx `grant`): who is offered which push, that a card shows
 * only where the server grants it, and the payload each sends.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { TokenLayer, TokenType, type Token } from '@/types';
import type { ForcedMoveAck, ForcedMoveRequest } from '@/types/movement';
import type { CombatEventSent } from '@/utils/rules/effects/combatEvent';
import { useGameStore } from '@/stores/gameStore';
import { PushCard, pushCandidates, TablePushPrompts, type PushCandidate } from '../PushPrompts';
import { TableNoticeHost } from '../DeathSaveTurnNotice';
import { useCombatEvents } from '@/stores/combatEventsStore';
import { useTableChrome } from '@/stores/tableChromeStore';
import PushDialog from '../map/PushDialog';

/** A sentence whose elements carry symbols stands in several spans: the whole of it. */
const said = (text: string) => (_: string, el: Element | null) => {
  const whole = (e: Element) => (e.textContent ?? '').replace(/\u00a0/g, ' ') === text;
  return !!el && whole(el) && ![...el.children].some(whole);
};

const token = (id: string, name: string, extra: Partial<Token> = {}): Token => ({
  id, name, imageUrl: '', characterId: null, position: { x: 2, y: 3 }, size: { width: 1, height: 1 },
  layer: TokenLayer.TOKEN, visible: true, type: TokenType.NPC, conditions: [], rotation: 0, controlledBy: null,
  metadata: {}, disposition: null, hp: null, showHpBar: false, initiative: null, ...extra,
});
const ILSE = token('ilse', 'Ilse', { controlledBy: 'u-ilse', type: TokenType.PLAYER });
const GOBLIN = token('gob', 'Goblin');
const ORC = token('orc', 'Orc');
const TOKENS = { ilse: ILSE, gob: GOBLIN, orc: ORC };

const thunderwave = (over: Partial<CombatEventSent> = {}): CombatEventSent => ({
  id: 'ev1', kind: 'save', stage: 'resolved', groupId: null,
  actor: { tokenId: 'ilse', mapId: 'm', name: 'Ilse' },
  targets: [
    { creature: { tokenId: 'gob', mapId: 'm', name: 'Goblin' }, outcome: 'fail' },
    { creature: { tokenId: 'orc', mapId: 'm', name: 'Orc' }, outcome: 'success' },
    { creature: { masked: true, name: 'A creature' }, outcome: 'fail' },
  ],
  against: { kind: 'dc', ability: 'con' }, spell: { id: null, name: 'Thunderwave', slotLevel: 1 },
  round: 2, turn: null, secret: false, createdAt: new Date().toISOString(),
  ...over,
});

const GRANT: PushCandidate = { key: 'ev1:gob', eventId: 'ev1', mapId: 'm', tokenId: 'gob', fromTokenId: 'ilse', feet: 10, direction: 'away', source: 'Thunderwave', on: 'fail' };
const walked = (feet: number): ForcedMoveAck => ({ ok: true, moved: false, result: { to: { x: 4, y: 3 }, path: [], movedFt: feet, stoppedBy: null } });

/** Round 2, Ilse the caster's turn; the orc acts before her, the goblin after. */
const FIGHT = { round: 2, currentTokenId: 'ilse' as string | null, combatants: ['orc', 'ilse', 'gob'].map((tokenId) => ({ tokenId })) };

describe('pushCandidates', () => {
  it('offers the DM and the caster\'s player the creature that failed its save, and nobody else', () => {
    const asGm = pushCandidates([thunderwave()], TOKENS, { userId: 'u-dm', isGm: true, fight: FIGHT });
    expect(asGm).toEqual([GRANT]);
    expect(pushCandidates([thunderwave()], TOKENS, { userId: 'u-ilse', isGm: false, fight: FIGHT })).toEqual([GRANT]);
    expect(pushCandidates([thunderwave()], TOKENS, { userId: 'u-other', isGm: false, fight: FIGHT })).toEqual([]);
  });

  it('offers nothing for an event still rolling, of another round, cancelled, or of a spell that pushes nothing', () => {
    const viewer = { userId: 'u-dm', isGm: true, fight: FIGHT };
    expect(pushCandidates([thunderwave({ stage: 'rolled' })], TOKENS, viewer)).toEqual([]);
    expect(pushCandidates([thunderwave({ round: 1 })], TOKENS, viewer)).toEqual([]);
    // A fight's event once the fight is over, and one from before the fight.
    expect(pushCandidates([thunderwave()], TOKENS, { ...viewer, fight: null })).toEqual([]);
    expect(pushCandidates([thunderwave({ round: null })], TOKENS, viewer)).toEqual([]);
    expect(pushCandidates([thunderwave({ reactions: [{ name: 'Counterspell', by: { tokenId: 'x', mapId: 'm', name: 'X' }, cancels: true }] })], TOKENS, viewer)).toEqual([]);
    expect(pushCandidates([thunderwave({ spell: { id: null, name: 'Fireball', slotLevel: 3 } })], TOKENS, viewer)).toEqual([]);
  });

  it('offers a feature\'s move, its direction chosen in the dialog', async () => {
    const [offered] = pushCandidates([thunderwave({ spell: undefined, feature: { name: 'Test Shove', move: 5 } })], TOKENS, { userId: 'u-ilse', isGm: false, fight: FIGHT });
    expect(offered).toMatchObject({ source: 'Test Shove', feet: 5, direction: 'either', tokenId: 'gob' });
    const push = vi.fn(async (_: ForcedMoveRequest) => walked(5));
    render(<PushDialog token={GOBLIN} mapId="m" origins={[ILSE]} push={push} grant={offered} onClose={vi.fn()} />);
    fireEvent.click(screen.getByText('Pull toward'));
    await waitFor(() => expect(push).toHaveBeenLastCalledWith(expect.objectContaining({ direction: 'toward', eventId: 'ev1', preview: true })));
    fireEvent.click(await screen.findByRole('button', { name: 'Pull' }));
    await waitFor(() => expect(push).toHaveBeenLastCalledWith({ mapId: 'm', tokenId: 'gob', fromTokenId: 'ilse', feet: 5, direction: 'toward', source: 'Test Shove', eventId: 'ev1' }));
  });

  it('offers it until the caster\'s own next turn begins, also in the next round', () => {
    const event = thunderwave({ turn: { tokenId: 'ilse', mapId: 'm', name: 'Ilse' } });
    const at = (round: number, currentTokenId: string | null) => pushCandidates([event], TOKENS, { userId: 'u-ilse', isGm: false, fight: { ...FIGHT, round, currentTokenId } });
    expect(at(2, 'gob')).toEqual([GRANT]);
    expect(at(3, 'orc')).toEqual([GRANT]);
    // A creature the viewer is not sent acts: the server's preview decides.
    expect(at(3, null)).toEqual([GRANT]);
    expect(at(3, 'ilse')).toEqual([]);
    expect(at(3, 'gob')).toEqual([]);
    expect(at(4, 'orc')).toEqual([]);
  });

  it('offers Repelling Blast on an eldritch blast hit, Gust of Wind 15 ft', () => {
    const viewer = { userId: 'u-dm', isGm: true, fight: null };
    const blast = thunderwave({ round: null, kind: 'attack', against: { kind: 'ac' }, spell: { id: null, name: 'Eldritch Blast', slotLevel: null }, targets: [{ creature: { tokenId: 'gob', mapId: 'm', name: 'Goblin' }, outcome: 'hit' }] });
    expect(pushCandidates([blast], TOKENS, viewer)).toEqual([{ ...GRANT, source: 'Repelling Blast', on: 'hit' }]);
    expect(pushCandidates([thunderwave({ round: null, spell: { id: null, name: 'Gust of Wind', slotLevel: 2 } })], TOKENS, viewer)[0]).toMatchObject({ source: 'Gust of Wind', feet: 15 });
  });
});

describe('PushCard', () => {
  beforeEach(() => { useGameStore.setState({ tokens: TOKENS }); });

  it('asks the server first, then shows the push and opens the dialog fixed to it', async () => {
    const push = vi.fn(async (data: ForcedMoveRequest) => walked(data.feet));
    const onDone = vi.fn();
    render(<PushCard candidate={GRANT} push={push} onDone={onDone} />);
    expect(push).toHaveBeenCalledWith({ mapId: 'm', tokenId: 'gob', fromTokenId: 'ilse', feet: 10, direction: 'away', source: 'Thunderwave', eventId: 'ev1', preview: true });
    expect(await screen.findByText(said('Push it up to 10 ft away from Ilse.'))).toBeTruthy();
    expect(screen.getByText(said('It moves 10 ft.'))).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Push' }));
    const dialog = await screen.findByRole('dialog', { name: 'Push Goblin' });
    expect(dialog).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Feet'), { target: { value: '5' } });
    await screen.findByText(said('It moves 5 ft.'));
    const pushButtons = screen.getAllByRole('button', { name: 'Push' });
    await act(async () => { fireEvent.click(pushButtons[pushButtons.length - 1]); });
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(push).toHaveBeenLastCalledWith({ mapId: 'm', tokenId: 'gob', fromTokenId: 'ilse', feet: 5, direction: 'away', source: 'Thunderwave', eventId: 'ev1' });
  });

  it('shows nothing where the server refuses the push', async () => {
    const push = vi.fn(async (): Promise<ForcedMoveAck> => ({ ok: false, error: 'That push is already made.' }));
    const { container } = render(<PushCard candidate={GRANT} push={push} onDone={vi.fn()} />);
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(container.textContent).toBe('');
  });

  it('Skip puts the card away', async () => {
    const onDone = vi.fn();
    render(<PushCard candidate={GRANT} push={vi.fn(async () => walked(10))} onDone={onDone} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Skip' }));
    expect(onDone).toHaveBeenCalled();
  });
});

describe('TablePushPrompts', () => {
  it('counts no waiting card until the server has granted it', async () => {
    useGameStore.setState({ tokens: TOKENS });
    useCombatEvents.setState({ events: { ev1: thunderwave({ round: null }) } });
    let grant = (_: ForcedMoveAck) => {};
    const socket = { pushToken: vi.fn(() => new Promise<ForcedMoveAck>((done) => { grant = done; })) };
    render(<><TableNoticeHost /><TablePushPrompts userId="u-dm" isGm socket={socket} /></>);
    expect(socket.pushToken).toHaveBeenCalled();
    expect(useTableChrome.getState().waiting).toBe(0);
    await act(async () => { grant(walked(10)); });
    expect(useTableChrome.getState().waiting).toBe(1);
    expect(document.querySelector('[data-push-card]')?.textContent?.replace(/\u00a0/g, ' ')).toContain('Push it up to 10 ft');
    useCombatEvents.setState({ events: {} });
  });
});

describe('PushDialog with a grant', () => {
  it('keeps more feet than the grant from being sent, and says so', async () => {
    const push = vi.fn(async (data: ForcedMoveRequest) => walked(data.feet));
    render(<PushDialog token={GOBLIN} mapId="m" origins={[ILSE]} push={push} grant={GRANT} onClose={vi.fn()} />);
    await screen.findByText(said('It moves 10 ft.'));
    fireEvent.change(screen.getByLabelText('Feet'), { target: { value: '15' } });
    expect(await screen.findByText(said('Thunderwave pushes at most 10 ft.'))).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Push' }) as HTMLButtonElement).disabled).toBe(true);
    expect(push.mock.calls.every(([data]) => data.feet <= 10 && data.eventId === 'ev1' && data.fromTokenId === 'ilse' && data.direction === 'away')).toBe(true);
  });
});
