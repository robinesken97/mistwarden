/**
 * A token's conditions are the campaign's game system's, and any the GM types.
 *
 * The token editor offered the fifteen 5E conditions in every system, so a
 * Horror d100 GM was offered Grappled and Exhausted and not Major
 * Wound, and nothing else could be added at all: not "Frightened 2" in
 * Fantasy d20, nor "Blessed" anywhere. It now offers the 5E list in 5E,
 * Horror d100's four in Horror d100, and in every system a box for a
 * condition of the GM's own, which stops where the server's limit is.
 */

import { it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { waitForDialogFocus } from '@/test/dialogFocus';
import userEvent from '@testing-library/user-event';
import type { Token } from '@/types';
import { TokenLayer, TokenType } from '@/types';
import { useGameStore } from '@/stores/gameStore';
import { TOKEN_LIMITS } from '@/constants/tokenLimits';
import { FIFTH_EDITION_CONDITIONS, FIFTH_EDITION_EFFECTS } from '@/utils/conditions';

const updateToken = vi.fn();
const campaign = vi.hoisted(() => ({ gameSystem: 'FIFTH_EDITION' as string | null }));

vi.mock('framer-motion', () => {
  const MotionDiv = (props: Record<string, unknown>) => {
    const { children, ...rest } = props as { children?: unknown } & Record<string, unknown>;
    const plain = Object.fromEntries(Object.entries(rest).filter(([k]) => !/^(initial|animate|exit|transition|layout|whileHover|whileTap)$/.test(k)));
    return <div {...(plain as Record<string, unknown>)}>{children as never}</div>;
  };
  return {
    useDragControls: () => ({ start: () => {} }),
    useReducedMotionConfig: () => false,
    useIsPresent: () => true,
    motion: new Proxy({}, { get: () => MotionDiv }),
    AnimatePresence: ({ children }: { children?: unknown }) => <>{children as never}</>,
  };
});
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ socket: null }) }));
vi.mock('@/contexts/CampaignContext', () => ({
  useCampaign: () => ({ campaign: { id: 'campaign-1', memberships: [], gameSystem: campaign.gameSystem }, currentMap: { id: 'map-1', feetPerSquare: 5 }, viewedMap: { id: 'map-1', feetPerSquare: 5 } }),
}));
vi.mock('@/services/api', () => {
  const client = { updateToken: (...args: unknown[]) => updateToken(...args), listAssets: vi.fn().mockResolvedValue({ assets: [], pagination: {} }) };
  return { api: client, default: client };
});
vi.mock('@/components/assets/AssetGrid', () => ({ default: () => null }));

import NpcQuickEditor from '../NpcQuickEditor';

const cultist: Token = {
  id: 'cultist', name: 'Cultist', characterId: null, imageUrl: '', position: { x: 0, y: 0 }, size: { width: 1, height: 1 },
  layer: TokenLayer.TOKEN, visible: true, controlledBy: null, rotation: 0, conditions: [], metadata: {},
  type: TokenType.NPC, disposition: null, hp: { current: 7, max: 7, temp: 0 }, showHpBar: false, notes: '', initiative: null, obscured: false,
};

function open(token: Token = cultist) {
  useGameStore.getState().setTokens([token]);
  render(<NpcQuickEditor token={token} campaignId="campaign-1" mapId="map-1" onClose={() => {}} onTokenUpdate={(t) => useGameStore.getState().replaceToken(t)} />);
}

/** What the last save sent as the token's conditions. */
const sentConditions = () => updateToken.mock.calls[updateToken.mock.calls.length - 1]?.[3]?.conditions;

beforeEach(() => {
  updateToken.mockReset();
  updateToken.mockImplementation((_c: string, _m: string, _id: string, changes: Partial<Token>) => Promise.resolve({ token: { ...cultist, ...changes } }));
  useGameStore.getState().clearGameState();
});

const button = (name: string | RegExp) => screen.getByRole('button', { name });
/** Opens the condition window from the token's list. */
async function openWindow() {
  await userEvent.click(button('Add condition'));
  await waitForDialogFocus(screen.getByRole('dialog', { name: 'Add condition' }));
}
const box = () => screen.getByRole('textbox', { name: 'Add a condition' }) as HTMLInputElement;
const done = () => userEvent.click(button('Done'));
const group = (name: string) => screen.getByRole('group', { name });

it('offers the 5E conditions in a 5E campaign', async () => {
  campaign.gameSystem = 'FIFTH_EDITION';
  open();
  await openWindow();
  expect(button('Grappled')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Major Wound' })).not.toBeInTheDocument();
});

it('offers Horror d100\'s four in a Horror d100 campaign', async () => {
  campaign.gameSystem = 'HORROR_D100';
  open();
  await openWindow();
  for (const name of ['Major Wound', 'Dying', 'Unconscious', 'Temporary Insanity']) expect(button(name)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Grappled' })).not.toBeInTheDocument();
});

it.each(['FANTASY_D20', null])('offers no list, and a box for any condition, in %s', async (system) => {
  campaign.gameSystem = system;
  open();
  await openWindow();
  expect(screen.queryByRole('button', { name: 'Grappled' })).not.toBeInTheDocument();
  expect(box().maxLength).toBe(TOKEN_LIMITS.maxConditionLength);

  await userEvent.type(box(), '  Frightened 2  {Enter}');
  expect(button('Frightened 2')).toHaveAttribute('aria-pressed', 'true');
  expect(box().value).toBe('');
  expect(updateToken).not.toHaveBeenCalled();
  await done();
  await waitFor(() => expect(sentConditions()).toEqual(['Frightened 2']));
  expect(await screen.findByRole('button', { name: 'Remove Frightened 2' })).toBeInTheDocument();
});

it('adds a typed condition with its own row too, in any system', async () => {
  campaign.gameSystem = 'FIFTH_EDITION';
  open();
  await openWindow();
  await userEvent.type(box(), 'Sanctuary');
  await userEvent.click(button('Add “Sanctuary”'));
  await done();
  await waitFor(() => expect(sentConditions()).toEqual(['Sanctuary']));
});

it('changes nothing on Cancel', async () => {
  campaign.gameSystem = 'FIFTH_EDITION';
  open({ ...cultist, conditions: ['Prone'] });
  await openWindow();
  await userEvent.click(button('Prone'));
  await userEvent.click(button('Grappled'));
  await userEvent.click(button('Cancel'));
  expect(updateToken).not.toHaveBeenCalled();
});

it('adds and takes off only what was picked, keeping what arrived while the window was open', async () => {
  campaign.gameSystem = 'FIFTH_EDITION';
  open({ ...cultist, conditions: ['Prone'] });
  await openWindow();
  await userEvent.click(button('Prone'));
  await userEvent.click(button('Grappled'));
  act(() => useGameStore.getState().replaceToken({ ...cultist, conditions: ['Prone', 'Blinded'] }));
  await done();
  await waitFor(() => expect(sentConditions()).toEqual(['Blinded', 'Grappled']));
});

it('takes the listed spelling of a listed condition, and adds nothing twice', async () => {
  campaign.gameSystem = 'FIFTH_EDITION';
  open({ ...cultist, conditions: ['Prone'] });
  await openWindow();
  await userEvent.type(box(), 'grappled{Enter}PRONE{Enter}');
  await done();
  await waitFor(() => expect(sentConditions()).toEqual(['Prone', 'Grappled']));
});

it('sends nothing when nothing was picked', async () => {
  campaign.gameSystem = 'FIFTH_EDITION';
  open({ ...cultist, conditions: ['HASTED'] });
  await openWindow();
  expect(within(group('Effects')).getByRole('button', { name: 'Hasted' })).toHaveAttribute('aria-pressed', 'true');
  await userEvent.type(box(), 'hasted{Enter}');
  await done();
  expect(updateToken).not.toHaveBeenCalled();
});

const fullNote = `A token carries at most ${TOKEN_LIMITS.maxConditions} conditions and effects. Take one off to add another.`;

it('stops adding at the most conditions a token may carry, and says why', async () => {
  campaign.gameSystem = null;
  open({ ...cultist, conditions: Array.from({ length: TOKEN_LIMITS.maxConditions }, (_, i) => `Mark ${i}`) });
  expect(screen.getByText(fullNote)).toBeVisible();
  await openWindow();
  fireEvent.change(box(), { target: { value: 'One more' } });
  const add = button('Add “One more”');
  expect(add).toBeDisabled();
  expect(add).toHaveAccessibleDescription(fullNote);
});

it('says the token is full in a live region that is there before it fills', async () => {
  // A screen reader may not read out a live region that arrives with its
  // words already in it.
  campaign.gameSystem = 'FIFTH_EDITION';
  open({ ...cultist, conditions: Array.from({ length: TOKEN_LIMITS.maxConditions - 1 }, (_, i) => `Mark ${i}`) });
  await openWindow();
  const live = screen.getByRole('status');
  expect(live).toBeEmptyDOMElement();

  await userEvent.click(within(group('Conditions')).getByRole('button', { name: 'Grappled' }));
  await waitFor(() => expect(live).toHaveTextContent(fullNote));
  expect(screen.getByRole('status')).toBe(live);
});

it('turns off the listed conditions and effects a full token does not carry, and keeps the ones it does', async () => {
  campaign.gameSystem = 'FIFTH_EDITION';
  const full = ['Prone', 'Hasted', ...Array.from({ length: TOKEN_LIMITS.maxConditions - 2 }, (_, i) => `Mark ${i}`)];
  open({ ...cultist, conditions: full });
  await openWindow();
  const grappled = within(group('Conditions')).getByRole('button', { name: 'Grappled' });
  const blessed = within(group('Effects')).getByRole('button', { name: 'Blessed' });
  for (const unlit of [grappled, blessed]) {
    expect(unlit).toBeDisabled();
    expect(unlit).toHaveAccessibleDescription(fullNote);
  }

  // One it carries still comes off, and then the rest come back.
  expect(within(group('Effects')).getByRole('button', { name: 'Hasted' })).toBeEnabled();
  await userEvent.click(within(group('Conditions')).getByRole('button', { name: 'Prone' }));
  expect(grappled).toBeEnabled();
  expect(screen.getByRole('status')).toBeEmptyDOMElement();
  await done();
  await waitFor(() => expect(sentConditions()).toEqual(full.slice(1)));
});

it('offers the 5E effects in a group of their own under the conditions', async () => {
  campaign.gameSystem = 'FIFTH_EDITION';
  open();
  await openWindow();
  expect(within(group('Conditions')).getAllByRole('button').map((b) => b.textContent)).toEqual([...FIFTH_EDITION_CONDITIONS]);
  expect(within(group('Effects')).getAllByRole('button').map((b) => b.textContent)).toEqual([...FIFTH_EDITION_EFFECTS]);
  expect(group('Conditions').compareDocumentPosition(group('Effects')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

  await userEvent.click(within(group('Effects')).getByRole('button', { name: 'Hasted' }));
  await done();
  await waitFor(() => expect(sentConditions()).toEqual(['Hasted']));
});

it("takes an effect's listed spelling when it is typed, and a typed effect of the DM's own still works", async () => {
  campaign.gameSystem = 'FIFTH_EDITION';
  open();
  await openWindow();
  await userEvent.type(box(), "hunter's mark{Enter}Sanctuary{Enter}");
  await done();
  await waitFor(() => expect(sentConditions()).toEqual(["Hunter's Mark", 'Sanctuary']));
});

it.each(['HORROR_D100', 'FANTASY_D20', null])('offers no effects in %s', async (system) => {
  campaign.gameSystem = system;
  open();
  await openWindow();
  expect(screen.queryByRole('group', { name: 'Effects' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Hasted' })).not.toBeInTheDocument();
});

it('lights a listed effect the token carries in another spelling, and takes every spelling of it off', async () => {
  campaign.gameSystem = 'FIFTH_EDITION';
  open({ ...cultist, conditions: ['hunter\u2019s mark', 'Prone'] });
  await openWindow();
  const mark = within(group('Effects')).getByRole('button', { name: "Hunter's Mark" });
  expect(mark).toHaveAttribute('aria-pressed', 'true');
  expect(within(group('Effects')).getByRole('button', { name: 'Hasted' })).toHaveAttribute('aria-pressed', 'false');

  await userEvent.click(mark);
  await done();
  await waitFor(() => expect(sentConditions()).toEqual(['Prone']));
});

// Hexed was offered until 1.7.0.
it('shows an effect the list no longer offers on a token that carries it, and takes it off', async () => {
  campaign.gameSystem = 'FIFTH_EDITION';
  open({ ...cultist, conditions: ['Hexed', 'Prone'] });
  await userEvent.click(button('Remove Hexed'));
  await waitFor(() => expect(sentConditions()).toEqual(['Prone']));
});

it('marks a condition for the DM only and back, and offers no eye on a bound character', async () => {
  campaign.gameSystem = 'FIFTH_EDITION';
  open({ ...cultist, conditions: ['Prone'] });
  await userEvent.click(button('DM only: Prone'));
  await waitFor(() => expect(updateToken.mock.calls[0]?.[3]).toEqual({ hiddenConditions: ['Prone'] }));
});
