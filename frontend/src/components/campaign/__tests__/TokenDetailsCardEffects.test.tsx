// Added for Mistwarden on 2026-12-12.
/**
 * The effects on the token details card: listed with the rounds left, an End
 * where the viewer may end one (in the card that stays open, not the hover
 * card), Accept for the GM's proposals, a cap with a count of the rest.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TokenLayer, TokenType, type Token } from '@/types';
import type { EffectView } from '@/types/effects';
import { useGameStore } from '@/stores/gameStore';
import TokenDetailsCard from '../TokenDetailsCard';
import { useAreasOnScreen } from '../map/areasOnScreen';
import type { MapArea } from '@/types/areas';

const socket = { emitEffectEnd: vi.fn(), emitEffectAccept: vi.fn(), emitEffectHide: vi.fn() };

const token = (extra: Partial<Token> = {}) => ({
  id: 'tok-wolf', name: 'Dire Wolf', imageUrl: '', position: { x: 4, y: 19 }, size: { width: 1, height: 1 },
  layer: TokenLayer.TOKEN, visible: true, type: TokenType.NPC, conditions: [], rotation: 0, controlledBy: null, characterId: null, ...extra,
}) as unknown as Token;
const effect = (id: string, name: string, extra: Partial<EffectView> = {}): EffectView => ({
  id, targetTokenId: 'tok-wolf', remainingRounds: 4, pending: false, concentration: false, canEnd: true, canAccept: false,
  effect: { name, source: { kind: 'spell', name }, modifiers: [] }, ...extra,
});
const show = (t: Token, props: { onClose?: () => void; docked?: boolean } = {}) =>
  render(<TokenDetailsCard token={t} hp={null} mayMove onEndEffect={socket.emitEffectEnd} onAcceptEffect={socket.emitEffectAccept} {...props} />);

beforeEach(() => {
  cleanup();
  socket.emitEffectEnd.mockClear();
  socket.emitEffectAccept.mockClear();
  socket.emitEffectHide.mockClear();
  useGameStore.getState().clearGameState();
});

describe.each([['the corner card', false], ['the docked card', true]])('%s', (_name, docked) => {
  it('lists the effects on the token with the rounds they have left, and ends one', async () => {
    useGameStore.setState({ effects: [effect('e1', 'Bane')] });
    show(token(), { onClose: vi.fn(), docked });
    const row = within(screen.getByRole('list', { name: 'Effects' })).getByText('Bane').closest('li')!;
    expect(row.textContent).toContain('4 rounds');
    await userEvent.click(within(row).getByRole('button', { name: 'End Bane' }));
    expect(socket.emitEffectEnd).toHaveBeenCalledWith('e1');
  });

  it('lists them without a button on the hover card, which closes with the pointer', () => {
    useGameStore.setState({ effects: [effect('e1', 'Bane')] });
    show(token(), { docked });
    expect(screen.getByText('Bane')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Bane/ })).toBeNull();
  });

  // The hover card came up over a token in the map's corner and took the press meant for the token.
  it('lets a press on the hover card through to the map', () => {
    useGameStore.setState({ effects: [effect('e1', 'Bane')] });
    const { container } = show(token(), { docked });
    expect(container.querySelector('.pointer-events-none')).toBeTruthy();
    expect(container.querySelector('.pointer-events-auto')).toBeNull();
  });
});

describe('what the card lists', () => {
  it('the effects on the token\'s character where it has one, and none for another token', () => {
    useGameStore.setState({ effects: [effect('e1', 'Bless', { targetTokenId: undefined, targetCharacterId: 'char-9' }), effect('e2', 'Bane', { targetTokenId: 'tok-other' })] });
    show(token({ characterId: 'char-9' }), { onClose: vi.fn() });
    expect(screen.getByText('Bless')).toBeTruthy();
    expect(screen.queryByText('Bane')).toBeNull();
  });

  it('shows nothing, not even the list, for a token with none', () => {
    show(token(), { onClose: vi.fn() });
    expect(screen.queryByRole('list', { name: 'Effects' })).toBeNull();
  });

  it('lets the DM accept a proposal, in a slot of its own, and says it waits', async () => {
    useGameStore.setState({ effects: [effect('e1', 'Bane', { pending: true, canAccept: true })] });
    show(token(), { onClose: vi.fn() });
    const row = screen.getByText('Bane').closest('li')!;
    expect(row.textContent).toContain('Waiting for the DM');
    await userEvent.click(within(row).getByRole('button', { name: 'Accept Bane' }));
    expect(socket.emitEffectAccept).toHaveBeenCalledWith('e1');
    expect(within(row).getByRole('button', { name: 'Decline Bane' })).toBeTruthy();
  });

  it('says a condition an area\'s save proposes waits for the DM, as any other proposal', () => {
    useGameStore.setState({ effects: [effect('e1', 'Web', { pending: true, canAccept: true, effect: { name: 'Web', source: { kind: 'area', name: 'Web', id: 'cond:inside:a1' }, modifiers: [{ kind: 'condition', condition: 'restrained' }] } })] });
    show(token(), { onClose: vi.fn() });
    const row = screen.getByText('Web').closest('li')!;
    expect(row.textContent).toContain('Waiting for the DM');
    expect(within(row).getByRole('button', { name: 'Accept Web' })).toBeTruthy();
  });

  it('caps the list and counts the rest', () => {
    useGameStore.setState({ effects: Array.from({ length: 9 }, (_, i) => effect(`e${i}`, `Effect ${i}`)) });
    show(token(), { onClose: vi.fn() });
    expect(within(screen.getByRole('list', { name: 'Effects' })).getAllByRole('button')).toHaveLength(6);
    expect(screen.getByText('and 3 more')).toBeTruthy();
  });

  it('puts a long name on lines of its own, never cutting it off', () => {
    const name = 'Aid of the Wandering Lantern Bearers of the Northern Marches';
    useGameStore.setState({ effects: [effect('e1', name)] });
    show(token(), { onClose: vi.fn() });
    // .library-row-name wraps at any point (index.css), as every library row's name.
    expect(screen.getByText(name).className).toContain('library-row-name');
    expect(screen.getByText(name).className).not.toContain('truncate');
  });
});

describe('the rows (approved token mock, cards 7 and 8)', () => {
  it('counts the effects in the header and names who put one there and with what', () => {
    useGameStore.setState({
      tokens: { 'tok-ranger': token({ id: 'tok-ranger', name: 'Borin' }) },
      effects: [effect('e1', "Hunter's Mark", { sourceTokenId: 'tok-ranger', remainingRounds: null, effect: { name: 'Marked', source: { kind: 'spell', name: "Hunter's Mark" }, modifiers: [] } })],
    });
    show(token(), { onClose: vi.fn() });
    const row = screen.getByText('Marked').closest('li')!;
    expect(row.textContent).toContain('Borin');
    expect(row.textContent).toContain("Hunter's Mark");
    expect(screen.getByText('Effects').parentElement!.textContent).toBe('Effects1');
  });

  it('gives the GM a Hide switch beside End, pressed and chipped Hidden on a DM-only effect', async () => {
    useGameStore.setState({ effects: [effect('e1', 'Bane', { hidden: true }), effect('e2', 'Bless')] });
    render(<TokenDetailsCard token={token()} hp={null} mayMove gmView onClose={vi.fn()} onEndEffect={socket.emitEffectEnd} onHideEffect={socket.emitEffectHide} />);
    const bane = screen.getByText('Bane').closest('li')!;
    expect(within(bane).getByRole('button', { name: 'Hide Bane' }).getAttribute('aria-pressed')).toBe('true');
    expect(within(bane).getByText('Hidden')).toBeTruthy();
    await userEvent.click(within(screen.getByText('Bless').closest('li')!).getByRole('button', { name: 'Hide Bless' }));
    expect(socket.emitEffectHide).toHaveBeenCalledWith('e2', true);
  });

  it('lists each condition as a row with its few words, a DM-only one chipped Hidden', () => {
    show(token({ conditions: ['Poisoned', 'marked by the hag'], hiddenConditions: ['poisoned'] } as Partial<Token>), { onClose: vi.fn() });
    const list = screen.getByRole('list', { name: 'Conditions' });
    const poisoned = within(list).getByText('Poisoned').closest('li')!;
    expect(poisoned.textContent).toContain('Disadvantage on attacks and checks');
    expect(within(poisoned).getByText('Hidden')).toBeTruthy();
    expect(within(list).getByText('marked by the hag').closest('li')!.textContent).not.toContain('Hidden');
  });
});

describe('a zone or aura the token stands in (p04)', () => {
  it('says whom the area follows and what it does, and has no End: it ends when the token leaves', () => {
    useGameStore.setState({
      tokens: { 'tok-tamsin': token({ id: 'tok-tamsin', name: 'Tamsin', type: TokenType.PLAYER }), 'tok-ilse': token({ id: 'tok-ilse', name: 'Ilse', type: TokenType.PLAYER }) },
      effects: [
        effect('z1', 'Aura of Protection', { remainingRounds: null, canEnd: false, sourceTokenId: 'tok-tamsin', effect: { name: 'Aura of Protection', source: { kind: 'area', name: 'Aura of Protection', id: 'a1' }, modifiers: [{ kind: 'bonus', target: 'save.all', amount: 3 }] } }),
        effect('z2', 'Spirit Guardians', { remainingRounds: null, canEnd: false, sourceTokenId: 'tok-ilse', effect: { name: 'Spirit Guardians', source: { kind: 'area', name: 'Spirit Guardians', id: 'a2' }, modifiers: [] } }),
        effect('e1', 'Bless'),
      ],
    });
    useAreasOnScreen.setState({ areas: [{ id: 'a2', effect: 'slowed', damage: '3d8', damageType: 'radiant' } as MapArea] });
    show(token(), { onClose: vi.fn() });
    const rowOf = (name: string) => within(screen.getByRole('list', { name: 'Effects' })).getByText(name).closest('li')!;
    expect(rowOf('Aura of Protection').querySelector('.library-row-parts')?.textContent).toBe('Tamsin+3 saves');
    expect(rowOf('Spirit Guardians').querySelector('.library-row-parts')?.textContent).toBe('IlseSpeed halved');
    expect(within(rowOf('Spirit Guardians')).queryByRole('button')).toBeNull();
    expect(within(rowOf('Bless')).getByRole('button', { name: 'End Bless' })).toBeTruthy();
    useAreasOnScreen.setState({ areas: [] });
  });

  it('says what the zone does on the condition it gave, the one row the creature has for it', () => {
    useGameStore.setState({
      tokens: {},
      effects: [effect('c1', 'Restrained', { remainingRounds: null, canEnd: false, effect: { name: 'Restrained', source: { kind: 'area', name: 'Entangle', id: 'cond:inside:a3' }, modifiers: [{ kind: 'condition', condition: 'restrained' }] } })],
    });
    useAreasOnScreen.setState({ areas: [{ id: 'a3', effect: 'slowed', damage: null, damageType: null } as MapArea] });
    show(token(), { onClose: vi.fn() });
    const row = within(screen.getByRole('list', { name: 'Effects' })).getByText('Restrained').closest('li')!;
    expect(row.querySelector('.library-row-parts')?.textContent).toBe('Speed halved');
    useAreasOnScreen.setState({ areas: [] });
  });
});
