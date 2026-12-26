// Added for Mistwarden on 2026-12-25.
/** The DM's cards for the concentration saves creatures owe (CreatureConcentrationNotices.tsx). */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Token } from '@/types';
import { useGameStore } from '@/stores/gameStore';
import { TableNoticeHost } from '../DeathSaveTurnNotice';
import CreatureConcentrationNotices from '../CreatureConcentrationNotices';

const said: Array<(event: object) => void> = [];
const socket = { on: (_: string, hear: (event: object) => void) => { said.push(hear); }, off: vi.fn(), updateCreature: vi.fn(async (_change: { concentration: unknown }) => ({ ok: true })) };
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ socket }) }));
let mode = 'suggest';
vi.mock('@/contexts/CampaignContext', () => ({ useOptionalCampaign: () => ({ campaign: { automation: { concentration: mode } } }) }));

const mage = (concentration?: object) => ({ id: 'mage', name: 'Hedge Mage', characterId: null, creatureState: { concentration } }) as unknown as Token;
const put = (concentration?: object) => act(() => useGameStore.setState({ tokensMapId: 'm1', tokens: { mage: mage(concentration) } }));
const card = () => document.querySelector('[data-concentration-notice]');
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const sent = () => socket.updateCreature.mock.calls.map(([change]) => change.concentration);
const result = (over: object = {}) => act(() => said.forEach((hear) => hear({ tokenId: 'mage', mapId: 'm1', spell: 'Bless', total: 7, passed: false, ended: false, dc: 13, damage: 26, ...over })));

beforeEach(() => {
  mode = 'suggest';
  said.length = 0;
  vi.clearAllMocks();
  put();
  render(<><TableNoticeHost /><CreatureConcentrationNotices /></>);
});

describe('a creature that owes a save', () => {
  it('has a card with its name, the damage and the DC, rolled by the server or dismissed', () => {
    expect(card()).toBeNull();
    put({ spell: 'Bless', pendingSaves: [{ dc: 13, damage: 26 }] });
    expect(card()).toHaveTextContent('Hedge Mage');
    expect(card()).toHaveTextContent('26 damage while concentrating on Bless');
    expect(card()).toHaveTextContent('13');
    press('Roll CON save');
    press('Dismiss');
    expect(sent()).toEqual([{ save: 'roll' }, { save: 'dismiss' }]);
  });

  it('shows the failure the token offers, after a reload too, and ends it or keeps it on the DM\'s word', () => {
    put({ spell: 'Bless', pendingSaves: [{ dc: 13, damage: 26, total: 7 }] });
    result();
    expect(card()).toHaveTextContent('Broken');
    expect(screen.queryByRole('button', { name: 'Roll CON save' })).toBeNull();
    press('Keep concentration');
    press('End concentration');
    expect(sent()).toEqual([{ save: 'dismiss', offer: true }, { end: true }]);
    put();
    expect(card()).toBeNull();
  });

  it('keeps a stored failure an offer with the saves on auto', () => {
    mode = 'auto';
    put({ spell: 'Bless', pendingSaves: [{ dc: 13, damage: 26, total: 7 }] });
    expect(card()).not.toHaveTextContent('concentration ended');
    press('Keep concentration');
    expect(sent()).toEqual([{ save: 'dismiss', offer: true }]);
  });

  it('closes a success without asking the server anything', () => {
    put({ spell: 'Bless' });
    result({ passed: true, total: 19 });
    expect(card()).toHaveTextContent('Held');
    expect(screen.queryByRole('button', { name: 'End concentration' })).toBeNull();
    press('Dismiss');
    expect(card()).toBeNull();
    expect(sent()).toEqual([]);
  });

  it('drops the card of an old concentration once the same spell is cast anew', () => {
    put({ spell: 'Bless', startedAt: 'a' });
    result({ passed: true });
    expect(card()).toHaveTextContent('Held');
    put({ spell: 'Bless', startedAt: 'b' });
    expect(card()).toBeNull();
    put();
    expect(card()).toBeNull();
  });

  it('takes no notice of a character\'s result', () => {
    result({ tokenId: undefined, characterId: 'c1' });
    expect(card()).toBeNull();
  });
});

it('in Auto a failure has ended it already', () => {
  mode = 'auto';
  put();
  result({ ended: true });
  expect(card()).toHaveTextContent('concentration ended');
  expect(screen.queryByRole('button', { name: 'End concentration' })).toBeNull();
});
