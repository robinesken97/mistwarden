/**
 * The token editor saves a stat block once typing stops, not on every
 * keystroke.
 *
 * Each keystroke in the stat block was a token save, and each save resends
 * the whole map to every player at the table, so a sixty-letter trait was
 * sixty saves and sixty map resends. The saves could
 * also finish out of order and leave an earlier keystroke stored.
 *
 * Now the edit is saved once typing pauses, or at once when focus leaves the
 * stat block or the editor closes.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import type { Token, NpcStatBlock } from '@/types';
import { TokenLayer, TokenType } from '@/types';

const showToast = vi.fn();
const updateToken = vi.fn();
const emitMapChange = vi.fn();
const getCreature = vi.fn();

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
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }) }));
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ socket: { emitMapChange } }) }));
vi.mock('@/contexts/CampaignContext', () => ({
  useCampaign: () => ({ campaign: { id: 'campaign-1', memberships: [], gameSystem: 'FIFTH_EDITION' }, currentMap: { id: 'map-1', feetPerSquare: 5 }, viewedMap: { id: 'map-1', feetPerSquare: 5 } }),
}));
vi.mock('@/services/api', () => {
  const client = { updateToken: (...args: unknown[]) => updateToken(...args), getCreature: (...args: unknown[]) => getCreature(...args), listAssets: vi.fn().mockResolvedValue({ assets: [], pagination: {} }) };
  return { api: client, default: client };
});
vi.mock('@/components/assets/AssetGrid', () => ({ default: () => null }));

import NpcQuickEditor from '../NpcQuickEditor';

const statBlock: NpcStatBlock = {
  ac: 15,
  speed: '30 ft.',
  abilities: { str: 10, dex: 14, con: 10, int: 10, wis: 8, cha: 8 },
};
const goblin: Token = {
  id: 'goblin', name: 'Goblin', characterId: null, imageUrl: '', position: { x: 0, y: 0 }, size: { width: 1, height: 1 },
  layer: TokenLayer.TOKEN, visible: true, controlledBy: null, rotation: 0, conditions: [], metadata: {},
  type: TokenType.NPC, disposition: null, hp: null, showHpBar: false, notes: '', initiative: null, obscured: false,
  statBlock,
};

const openEditor = () => {
  fireEvent.click(screen.getByRole('button', { name: 'More for the stat block' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Edit' }));
};

/** Open the stat block for editing and type `text` into its Speed box, a keystroke at a time. */
function typeSpeed(text: string) {
  openEditor();
  const speed = screen.getByPlaceholderText('30 ft., fly 60 ft.');
  for (let i = 1; i <= text.length; i += 1) fireEvent.change(speed, { target: { value: text.slice(0, i) } });
  return speed;
}

/** The stat blocks saved, in order. */
const savedStatBlocks = () => updateToken.mock.calls.map((call) => (call[3] as { statBlock?: NpcStatBlock }).statBlock);

beforeEach(() => {
  showToast.mockClear();
  emitMapChange.mockClear();
  updateToken.mockReset();
  getCreature.mockReset();
  getCreature.mockResolvedValue({ id: 'creature-1', statBlock: { ...statBlock, description: 'From the library.' } });
  updateToken.mockImplementation((_c: string, _m: string, _t: string, changes: { statBlock?: NpcStatBlock }) =>
    Promise.resolve({ token: { ...goblin, statBlock: changes.statBlock } }));
});

describe('editing a stat block in the token editor', () => {
  it('saves once typing stops, with what was typed last, and leaves telling the table to the server', async () => {
    render(<NpcQuickEditor token={goblin} campaignId="campaign-1" mapId="map-1" onClose={() => {}} onTokenUpdate={() => {}} />);
    typeSpeed('40 ft., climb 20 ft.');
    expect(screen.queryByText(/printed numbers/)).toBeNull();

    expect(updateToken).not.toHaveBeenCalled();
    await waitFor(() => expect(updateToken).toHaveBeenCalledTimes(1), { timeout: 3000 });
    expect(savedStatBlocks()[0]?.speed).toBe('40 ft., climb 20 ft.');
    expect(emitMapChange).not.toHaveBeenCalled();
  });

  it('saves at once when focus leaves the stat block', async () => {
    render(<NpcQuickEditor token={goblin} campaignId="campaign-1" mapId="map-1" onClose={() => {}} onTokenUpdate={() => {}} />);
    const speed = typeSpeed('25 ft.');

    fireEvent.blur(speed);
    await waitFor(() => expect(updateToken).toHaveBeenCalledTimes(1), { timeout: 300 });
    expect(savedStatBlocks()[0]?.speed).toBe('25 ft.');
  });

  it('saves what is still waiting when the editor closes', async () => {
    const { unmount } = render(<NpcQuickEditor token={goblin} campaignId="campaign-1" mapId="map-1" onClose={() => {}} onTokenUpdate={() => {}} />);
    typeSpeed('35 ft.');

    act(() => unmount());
    await waitFor(() => expect(updateToken).toHaveBeenCalledTimes(1), { timeout: 300 });
    expect(savedStatBlocks()[0]?.speed).toBe('35 ft.');
    expect(updateToken.mock.calls[0][2]).toBe('goblin');
  });

  it('drops what is still waiting when a spell\'s form ends under it, which would write the form over the creature', async () => {
    const was = { statBlock, hp: null, size: goblin.size, imageUrl: '', creatureTemplateId: null, creatureState: null };
    const wolf = { ...goblin, statBlock: { ...statBlock, ac: 13 }, creatureTemplateId: 'wolf', turned: { effectId: 'e', name: 'Wolf', source: { kind: 'spell' as const, name: 'Polymorph' }, was } };
    const editor = (token: Token) => <NpcQuickEditor token={token} campaignId="campaign-1" mapId="map-1" onClose={() => {}} onTokenUpdate={() => {}} />;
    const { rerender, unmount } = render(editor(wolf));
    typeSpeed('50 ft.');
    // The row that times a lasting form is another; the creature is the same.
    rerender(editor({ ...wolf, turned: { effectId: 'lasting', name: 'Wolf', source: { kind: 'spell' as const, name: 'True Polymorph' }, was } }));
    expect(screen.getByDisplayValue('50 ft.')).toBeInTheDocument();
    rerender(editor(goblin));
    expect(screen.getByDisplayValue('30 ft.')).toBeInTheDocument();
    act(() => unmount());
    await act(() => Promise.resolve());
    expect(updateToken).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledWith(expect.stringContaining('not saved'), 'warning');
  });
});

describe('a companion whose numbers have grown', () => {
  it('is edited and saved as printed, also after the table sent it grown again', async () => {
    const grown = (speed: string, actions = [{ name: 'Bite', description: '+6 to hit.', printed: '+4 to hit.' }]) =>
      ({ ...statBlock, speed, ac: 15, actions, growth: { ac: { add: { proficiency: true } }, attack: { add: { proficiency: true } }, printed: { ac: 13 } } }) as unknown as NpcStatBlock;
    const printed = { ...statBlock, gameSystem: 'FIFTH_EDITION', ac: 13, actions: [{ name: 'Bite', description: '+4 to hit.' }], growth: { ac: { add: { proficiency: true } }, attack: { add: { proficiency: true } } } };
    updateToken.mockImplementation((_c: string, _m: string, _t: string, changes: { statBlock: NpcStatBlock }) => Promise.resolve({ token: { ...goblin, statBlock: grown(changes.statBlock.speed!) } }));
    render(<NpcQuickEditor token={{ ...goblin, statBlock: grown('30 ft.') }} campaignId="campaign-1" mapId="map-1" onClose={() => {}} onTokenUpdate={() => {}} />);
    const speed = typeSpeed('25 ft.');
    // The editor says why its numbers are not the view's.
    expect(screen.getByText('These are the printed numbers. The table shows them grown with the owner.')).toBeInTheDocument();
    fireEvent.blur(speed);
    await waitFor(() => expect(updateToken).toHaveBeenCalledTimes(1), { timeout: 300 });
    fireEvent.change(speed, { target: { value: '35 ft.' } });
    fireEvent.blur(speed);
    await waitFor(() => expect(updateToken).toHaveBeenCalledTimes(2), { timeout: 300 });
    expect(savedStatBlocks()).toEqual([{ ...printed, speed: '25 ft.' }, { ...printed, speed: '35 ft.' }]);
  });
});

describe('what a creature has from its summoner', () => {
  const summon = { spell: 'Animate Dead', slotLevel: 3, concentration: false, casterCharacterId: 'c1' };
  const show = (over: Partial<Token>) => render(<NpcQuickEditor token={{ ...goblin, ...over }} campaignId="campaign-1" mapId="map-1" onClose={() => {}} onTokenUpdate={() => {}} />);
  const named = { name: 'Features of its summoner' };

  it('is named with what it gives, and switched off and on by hand', async () => {
    show({ summon, boons: 'on', statBlock: { ...statBlock, growth: { boons: [{ name: 'Lantern Warden', hp: 8, toHit: 1 }] } } });
    expect(screen.getByText('Lantern Warden: +8 hit points, +1 to hit.')).toBeInTheDocument();
    expect(screen.getByRole('switch', named)).toBeChecked();
    fireEvent.click(screen.getByRole('switch', named));
    await waitFor(() => expect(updateToken).toHaveBeenCalledWith('campaign-1', 'map-1', 'goblin', { boons: 'off' }));
  });

  it('is offered for a growing creature that only its controller ties to a character', () => {
    show({ controlledBy: 'alice', statBlock: { ...statBlock, growth: { ac: { add: { proficiency: true } } } } });
    expect(screen.getByRole('switch', named)).toBeInTheDocument();
  });

  it('is not offered for one that is only handed to a player', () => {
    show({ controlledBy: 'alice' });
    expect(screen.queryByRole('switch', named)).toBeNull();
  });

  it('is not offered for a creature that is nobody\'s', () => {
    show({});
    expect(screen.queryByRole('switch', named)).toBeNull();
  });
});

describe('a creature\'s description on the token', () => {
  /** Open the editor's stat block and its Details section, where the description is. */
  function openDescription(token: Token) {
    render(<NpcQuickEditor token={token} campaignId="campaign-1" mapId="map-1" onClose={() => {}} onTokenUpdate={() => {}} />);
    openEditor();
    fireEvent.click(screen.getByRole('radio', { name: 'Details' }));
    return screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Description' });
  }
  const linked: Token = { ...goblin, creatureTemplateId: 'creature-1' };

  it('is the linked library creature\'s while the token has none, and is not copied by another edit', async () => {
    const field = openDescription(linked);
    await waitFor(() => expect(field.value).toBe('From the library.'));
    expect(getCreature).toHaveBeenCalledWith('campaign-1', 'creature-1');

    fireEvent.click(screen.getByRole('radio', { name: 'Stats' }));
    fireEvent.change(screen.getByPlaceholderText('30 ft., fly 60 ft.'), { target: { value: '25 ft.' } });
    await waitFor(() => expect(updateToken).toHaveBeenCalledTimes(1), { timeout: 3000 });
    expect(savedStatBlocks()[0]?.description).toBeUndefined();
  });

  it('stays empty on the token once cleared there', async () => {
    const field = openDescription(linked);
    await waitFor(() => expect(field.value).toBe('From the library.'));

    fireEvent.change(field, { target: { value: '' } });
    expect(field.value).toBe('');
    fireEvent.blur(field);
    await waitFor(() => expect(updateToken).toHaveBeenCalledTimes(1), { timeout: 3000 });
    expect(savedStatBlocks()[0]?.description).toBe('');
  });

  it('is the token\'s own where it has one', async () => {
    const field = openDescription({ ...linked, statBlock: { ...statBlock, description: 'Edited on the token.' } });
    // The creature is still read, for its name in the row.
    await waitFor(() => expect(getCreature).toHaveBeenCalled());
    await act(async () => {});
    expect(field.value).toBe('Edited on the token.');
  });
});

describe('the stat block row', () => {
  it('asks before it takes the stat block off the token', async () => {
    render(<NpcQuickEditor token={goblin} campaignId="campaign-1" mapId="map-1" onClose={() => {}} onTokenUpdate={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'More for the stat block' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Remove stat block' }));
    expect(updateToken).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(updateToken.mock.calls[0]?.[3]).toEqual({ statBlock: null }));
  });

  it('names the linked creature and the challenge rating', async () => {
    getCreature.mockResolvedValue({ id: 'creature-1', name: 'Hobgoblin', statBlock });
    render(<NpcQuickEditor token={{ ...goblin, creatureTemplateId: 'creature-1', statBlock: { ...statBlock, challengeRating: '1' } }} campaignId="campaign-1" mapId="map-1" onClose={() => {}} onTokenUpdate={() => {}} />);
    expect(await screen.findByText('Hobgoblin')).toBeInTheDocument();
    expect(screen.getByText('Hobgoblin').closest('.library-row-parts')).toHaveTextContent('CR 1');
  });
});
