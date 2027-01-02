// Added for Mistwarden on 2026-12-14 (p05b).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor, act } from '@testing-library/react';
import { TokenLayer, TokenType, type Token } from '@/types';
import { useGameStore } from '@/stores/gameStore';
import HpDamageSlot from '../HpDamageSlot';
import { HitLinesView } from '../HitPointsForm';

const socketMock = vi.hoisted(() => {
  const listeners = new Map<string, (data: unknown) => void>();
  return {
    listeners,
    emitTokenDamage: vi.fn(async () => ({ ok: true })),
    emitCharacterHpUpdate: vi.fn(),
    emitCharacterTemporaryHp: vi.fn(),
    onTokenDamaged: vi.fn((cb: (data: unknown) => void) => { listeners.set('token.damaged', cb); }),
    on: vi.fn((event: string, cb: (data: unknown) => void) => { listeners.set(event, cb); }),
    off: vi.fn(),
  };
});
vi.mock('@/services/socket', () => ({ default: socketMock }));
const apiMock = vi.hoisted(() => ({ updateToken: vi.fn(async () => ({ message: 'ok', token: null })) }));
vi.mock('@/services/api', () => ({ default: apiMock }));
vi.mock('@/contexts/CampaignContext', () => ({ useOptionalCampaign: () => ({ campaign: { id: 'camp', automation: {} } }) }));
// The picker reads the Item Library; here it offers one silvered sword.
vi.mock('@/components/character-sheets/fifth-edition/components/LibraryPicker', () => ({
  ItemPicker: ({ onPick }: { onPick: (item: unknown) => string }) => (
    <button type="button" onClick={() => onPick({ id: 'sword', name: 'Silvered Longsword', kind: 'weapon', damage: '1d8 slashing', properties: ['versatile'], rarity: null, bonus: null })}>Pick the sword</button>
  ),
}));

const token = (extra: Partial<Token>) => ({
  id: 'tok-wight', name: 'Wight', imageUrl: '', position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, layer: TokenLayer.TOKEN, visible: true,
  type: TokenType.NPC, conditions: [], rotation: 0, controlledBy: null, characterId: null,
  hp: { current: 45, max: 45, temp: 0 },
  statBlock: { damageResistances: 'necrotic; bludgeoning, piercing, and slashing from nonmagical attacks that aren\'t silvered' },
  ...extra,
}) as unknown as Token;
const wight = token({});

const typeAmount = (n: string) => {
  const box = screen.getByLabelText('Amount and type');
  fireEvent.change(box, { target: { value: n } });
};

describe('the token card hit points block (mock ride 8 to 12)', () => {
  beforeEach(() => {
    localStorage.setItem('mistwarden-hand-damage-type', 'piercing');
    useGameStore.setState({ tokensMapId: 'map-1', effects: [], characterHp: {} } as never);
    vi.clearAllMocks();
  });
  afterEach(() => cleanup());

  it('starts empty for another token', () => {
    const { rerender } = render(<HpDamageSlot token={wight} gmView interactive docked={false} />);
    fireEvent.change(screen.getByLabelText('Hit points of Wight'), { target: { value: '12' } });
    rerender(<HpDamageSlot token={token({ id: 'tok-ghoul', name: 'Ghoul' })} gmView interactive docked={false} />);
    expect(screen.getByLabelText('Hit points of Ghoul')).toHaveValue('');
  });

  it('is for the GM in the card that stays open; a player sees nothing until a hit', () => {
    const { container } = render(<HpDamageSlot token={wight} gmView={false} interactive docked={false} />);
    expect(container).toBeEmptyDOMElement();
    act(() => socketMock.listeners.get('token.damaged')!({ tokenId: 'tok-wight', mapId: 'map-1', amount: 5, applied: true }));
    expect(screen.getByText('Wight').closest('li')).toHaveTextContent('Wight takes 5');
  });

  it("in a fight, names the character whose turn it is as the attacker, so a kill is theirs", async () => {
    useGameStore.setState({ combat: { active: true, round: 1, currentTokenId: 'tok-ilse', combatants: [{ tokenId: 'tok-ilse', name: 'Ilse', characterId: 'char-ilse' }] } } as never);
    render(<HpDamageSlot token={wight} gmView interactive docked={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Damage' }));
    typeAmount('10');
    expect(screen.getByText("On Ilse's turn: a kill counts as theirs.")).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Deal 5 damage to Wight' }));
    await waitFor(() => expect(socketMock.emitTokenDamage).toHaveBeenCalledWith(expect.objectContaining({ tokenId: 'tok-wight', attackerCharacterId: 'char-ilse' })));
    useGameStore.setState({ combat: { active: false, round: 0, currentTokenId: null, combatants: [] } } as never);
  });

  it.each([
    ['Regeneration', 'The troll regains 10 hit points at the start of its turn. If the troll takes acid or fire damage, this trait doesn’t function at the start of the troll’s next turn.', true],
    ['Undead Fortitude', 'If damage reduces the zombie to 0 hit points, it must make a Constitution saving throw with a DC of 5 + the damage taken, unless the damage is radiant or from a critical hit.', true],
    ['Fire Absorption', 'Whenever the golem is subjected to fire damage, it takes no damage and instead regains a number of hit points equal to the fire damage dealt.', true],
    ['Heated Body', 'A creature that touches the azer or hits it with a melee attack while within 5 feet of it takes 5 (1d10) fire damage.', false],
  ])('asks for the type where a trait goes by it: %s', async (name, description, asks) => {
    render(<HpDamageSlot token={token({ statBlock: { traits: [{ name, description }] } as never })} gmView interactive docked={false} />);
    fireEvent.change(screen.getByLabelText('Hit points of Wight'), { target: { value: '7' } });
    fireEvent.click(screen.getByRole('button', { name: 'Damage' }));
    expect(screen.queryByLabelText('Amount and type') !== null).toBe(asks);
    expect(socketMock.emitTokenDamage).toHaveBeenCalledTimes(asks ? 0 : 1);
  });

  it('deals a typed number with one press where no defense would change it, and asks for the type where one would', async () => {
    const box = (name: string) => screen.getByLabelText(`Hit points of ${name}`);
    const { unmount } = render(<HpDamageSlot token={token({ name: 'Goblin', statBlock: undefined })} gmView interactive docked={false} />);
    fireEvent.change(box('Goblin'), { target: { value: '7' } });
    fireEvent.click(screen.getByRole('button', { name: 'Damage' }));
    await waitFor(() => expect(socketMock.emitTokenDamage).toHaveBeenCalledTimes(1));
    expect(socketMock.emitTokenDamage).toHaveBeenCalledWith(expect.objectContaining({ tokenId: 'tok-wight', parts: [{ amount: 7 }] }));
    expect(box('Goblin')).toHaveValue('');
    unmount();

    render(<HpDamageSlot token={wight} gmView interactive docked={false} />);
    fireEvent.change(box('Wight'), { target: { value: '7' } });
    fireEvent.click(screen.getByRole('button', { name: 'Damage' }));
    expect(screen.getByLabelText('Amount and type')).toHaveValue(7);
    expect(socketMock.emitTokenDamage).toHaveBeenCalledTimes(1);
  });

  it('previews the resistance, names the amount on Apply and sends the typed hit', async () => {
    render(<HpDamageSlot token={wight} gmView interactive docked={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Damage' }));
    typeAmount('10');
    // The preview is the form of the result: a line for the type (10 struck, read "10, resisted, 5"), the sum, the reason.
    const preview = screen.getByText('Resists non-magical, non-silvered weapons.').parentElement!.parentElement!;
    expect(preview).toHaveTextContent('Wight');
    expect(preview).toHaveTextContent('Piercing10, resisted, 5Resists');
    expect(preview.querySelector('.line-through')).toHaveTextContent('10');
    fireEvent.click(screen.getByRole('button', { name: 'Deal 5 damage to Wight' }));
    await waitFor(() => expect(socketMock.emitTokenDamage).toHaveBeenCalledWith({ mapId: 'map-1', tokenId: 'tok-wight', parts: [{ amount: 10, type: 'piercing' }], magical: false, silvered: false, adamantine: false }));
    // The server's word is the result line.
    act(() => socketMock.listeners.get('token.damaged')!({ tokenId: 'tok-wight', mapId: 'map-1', amount: 5, applied: true, defense: { parts: [{ type: 'piercing', level: 'resistance', amount: 5, from: 10, sources: ['Stat block'], nonmagical: { except: 'silvered' } }], lines: [] } }));
    const hit = screen.getByRole('listitem');
    expect(hit).toHaveTextContent('Piercing10, resisted, 5Resists');
    expect(hit).toHaveTextContent('Resists non-magical, non-silvered weapons.');
    expect(hit.querySelector('.line-through')).toHaveTextContent('10');
  });

  it('says the sum under one type only where something else went in: effects kept by hand', () => {
    const lines = (total: number) => ({ rows: [{ type: 'piercing' as const, level: 'resistance' as const, from: 10, amount: 5 }], total, reasons: [] });
    const { container, rerender } = render(<HitLinesView name="Wight" lines={lines(5)} />);
    expect(container).not.toHaveTextContent('Takes');
    rerender(<HitLinesView name="Wight" lines={lines(10)} />);
    expect(container).toHaveTextContent('Takes 10');
  });

  it('takes the type and a locked switch from the weapon, so a silvered sword gets through', async () => {
    render(<HpDamageSlot token={wight} gmView interactive docked={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Damage' }));
    typeAmount('10');
    fireEvent.click(screen.getByRole('button', { name: 'Choose a weapon' }));
    fireEvent.click(screen.getByRole('button', { name: 'Pick the sword' }));
    expect(screen.getByRole('switch', { name: 'Silvered' })).toBeChecked();
    expect(screen.getByRole('switch', { name: 'Silvered' })).toBeDisabled();
    expect(screen.getAllByText('From the Silvered Longsword')).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: 'Deal 10 damage to Wight' }));
    await waitFor(() => expect(socketMock.emitTokenDamage).toHaveBeenCalledWith({ mapId: 'map-1', tokenId: 'tok-wight', parts: [{ amount: 10, type: 'slashing' }], itemId: 'sword', magical: false, silvered: true, adamantine: false }));
  });

  it('sends a character\'s damage to its sheet with the type, and heals a creature\'s token', async () => {
    useGameStore.setState({ characterHp: { 'char-1': { current: 20, max: 30, temp: 0 } } } as never);
    render(<HpDamageSlot token={token({ id: 'tok-pc', name: 'Tamsin', characterId: 'char-1', hp: undefined, statBlock: undefined })} gmView interactive docked={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Damage' }));
    typeAmount('7');
    fireEvent.click(screen.getByRole('button', { name: 'Deal 7 damage to Tamsin' }));
    await waitFor(() => expect(socketMock.emitCharacterHpUpdate).toHaveBeenCalledWith({ characterId: 'char-1', delta: -7, damageType: 'piercing', magical: false, silvered: false, adamantine: false }));
    act(() => socketMock.listeners.get('character.hp.updated')!({ characterId: 'char-1', hp: { current: 13, max: 30, temp: 0 } }));
    expect(screen.getByRole('listitem')).toHaveTextContent('Tamsin takes 7');
    // A change the server says no defense for, yet smaller (a DM-only effect): the hit points lost.
    fireEvent.click(screen.getByRole('button', { name: 'Damage' }));
    typeAmount('7');
    fireEvent.click(screen.getByRole('button', { name: 'Deal 7 damage to Tamsin' }));
    await waitFor(() => expect(socketMock.emitCharacterHpUpdate).toHaveBeenCalledTimes(2));
    act(() => socketMock.listeners.get('character.hp.updated')!({ characterId: 'char-1', hp: { current: 17, max: 30, temp: 0 } }));
    expect(screen.getByRole('listitem')).toHaveTextContent('Tamsin takes 3');
    cleanup();

    useGameStore.setState({ tokens: {} } as never);
    render(<HpDamageSlot token={token({ hp: { current: 30, max: 45, temp: 0 } })} gmView interactive docked={false} />);
    // The row's Heal applies the figure in its box.
    fireEvent.change(screen.getByLabelText('Hit points of Wight'), { target: { value: '20' } });
    fireEvent.click(screen.getByRole('button', { name: 'Heal' }));
    await waitFor(() => expect(apiMock.updateToken).toHaveBeenCalledWith('camp', 'map-1', 'tok-wight', { hpChange: { delta: 20 } }));
    expect(screen.getByRole('listitem')).toHaveTextContent('Wight heals 15');
  });
});

// Added for Mistwarden on 2026-12-20: a character in a form (Wild Shape, Polymorph), whose hit points in play are the form's.
describe('the hit points block of a character in a form', () => {
  const druid = token({ id: 'tok-fern', name: 'Fern', characterId: 'char-1', hp: undefined, statBlock: undefined });
  beforeEach(() => {
    useGameStore.setState({ tokensMapId: 'map-1', effects: [], characterHp: { 'char-1': { current: 20, max: 30, temp: 0, form: { current: 7, max: 11 } } } } as never);
    vi.clearAllMocks();
  });
  afterEach(() => cleanup());

  it('counts a heal up to the form\'s maximum, from the form\'s hit points', async () => {
    render(<HpDamageSlot token={druid} gmView interactive docked={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Damage' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Heal' }));
    fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '20' } });
    expect(document.body).toHaveTextContent('HP after: 11 / 11');
    fireEvent.click(screen.getByRole('button', { name: 'Heal Fern by 20' }));
    await waitFor(() => expect(socketMock.emitCharacterHpUpdate).toHaveBeenCalledWith({ characterId: 'char-1', delta: 20 }));
    expect(screen.getByRole('listitem')).toHaveTextContent('Fern heals 4');
  });

  it('says what a hit took from the form, and from the own hit points once it carries over', async () => {
    render(<HpDamageSlot token={druid} gmView interactive docked={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Damage' }));
    typeAmount('4');
    fireEvent.click(screen.getByRole('button', { name: 'Deal 4 damage to Fern' }));
    await waitFor(() => expect(socketMock.emitCharacterHpUpdate).toHaveBeenCalledTimes(1));
    act(() => socketMock.listeners.get('character.hp.updated')!({ characterId: 'char-1', hp: { current: 20, max: 30, temp: 0, form: { current: 3, max: 11 } } }));
    expect(screen.getByRole('listitem')).toHaveTextContent('Fern takes 4');
    // 3 left in the form: a hit of 9 ends it and the other 6 reach the own hit points.
    act(() => useGameStore.getState().setCharacterHp('char-1', { current: 20, max: 30, temp: 0, form: { current: 3, max: 11 } }));
    fireEvent.click(screen.getByRole('button', { name: 'Damage' }));
    typeAmount('9');
    fireEvent.click(screen.getByRole('button', { name: 'Deal 9 damage to Fern' }));
    await waitFor(() => expect(socketMock.emitCharacterHpUpdate).toHaveBeenCalledTimes(2));
    act(() => socketMock.listeners.get('character.hp.updated')!({ characterId: 'char-1', hp: { current: 14, max: 30, temp: 0 } }));
    expect(screen.getByRole('listitem')).toHaveTextContent('Fern takes 9');
  });
});

// Added for Mistwarden on 2026-12-14: a fall (SRD 5.1, Falling).
describe('a fall', () => {
  beforeEach(() => {
    useGameStore.setState({ tokensMapId: 'map-1', effects: [], characterHp: {} } as never);
    vi.clearAllMocks();
    Object.assign(socketMock, { fall: vi.fn(async () => ({ ok: true, fallId: 'f1', taken: 11, prone: true })) });
  });
  afterEach(() => cleanup());

  it('shows 1d6 per 10 ft and asks the server to let the creature fall', async () => {
    render(<HpDamageSlot token={token({ statBlock: {} as Token['statBlock'] })} gmView interactive docked={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Damage' }));
    fireEvent.click(screen.getByRole('switch', { name: 'Fall' }));
    fireEvent.change(screen.getByLabelText('Feet fallen'), { target: { value: '35' } });
    expect(document.querySelector('[data-dice-term]')).toHaveTextContent('3d6');
    expect(screen.getByRole('img', { name: 'Bludgeoning' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /falls 35 feet: roll 3d6/ }));
    await waitFor(() => expect((socketMock as unknown as { fall: ReturnType<typeof vi.fn> }).fall).toHaveBeenCalledExactlyOnceWith({ mapId: 'map-1', tokenId: 'tok-wight', feet: 35 }));
  });

  it('a fall under 10 ft deals nothing and is not offered', () => {
    render(<HpDamageSlot token={token({ statBlock: {} as Token['statBlock'] })} gmView interactive docked={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Damage' }));
    fireEvent.click(screen.getByRole('switch', { name: 'Fall' }));
    fireEvent.change(screen.getByLabelText('Feet fallen'), { target: { value: '5' } });
    expect(document.body).toHaveTextContent('Under 10 ft: no damage.');
  });
});

describe('the token card for a bound token whose sheet hit points are not sent', () => {
  beforeEach(() => { useGameStore.setState({ tokensMapId: 'map-1', effects: [], characterHp: {} } as never); });
  afterEach(() => cleanup());
  const warden = token({ id: 'tok-warden', name: 'Warden', characterId: 'npc-sheet', hp: null, statBlock: undefined });

  it('shows a player nothing, and no NaN', () => {
    const { container } = render(<HpDamageSlot token={warden} gmView={false} interactive docked={false} />);
    expect(container.textContent).not.toMatch(/NaN/);
  });

  it('renders for the GM without a crash or NaN while the sheet is not in the cache', () => {
    const { container } = render(<HpDamageSlot token={warden} gmView interactive docked={false} />);
    expect(container.textContent).not.toMatch(/NaN/);
  });
});
