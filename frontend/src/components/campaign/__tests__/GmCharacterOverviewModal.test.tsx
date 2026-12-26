// Added for Mistwarden on 2026-12-06.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CampaignRole, GameSystem, type GmOverviewCharacter } from '@/types';
import { useGameStore } from '@/stores/gameStore';
import { tokenRing } from '@/utils/tokenColours';

const getCampaignCharacterOverview = vi.fn();
const updateCharacter = vi.fn();
const setCharacterLevelUpApproval = vi.fn();
const showToast = vi.fn();

const socketHandlers: Record<string, (data?: unknown) => void> = {};
const socket = {
  on: (event: string, fn: (data?: unknown) => void) => {
    socketHandlers[event] = fn;
  },
  off: vi.fn((event: string) => {
    delete socketHandlers[event];
  }),
};

vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ socket }) }));
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }) }));
vi.mock('@/services/api', () => {
  const client = {
    getCampaignCharacterOverview: (...args: unknown[]) => getCampaignCharacterOverview(...args),
    updateCharacter: (...args: unknown[]) => updateCharacter(...args),
    setCharacterLevelUpApproval: (...args: unknown[]) => setCharacterLevelUpApproval(...args),
  };
  return { api: client, default: client };
});

import GmCharacterOverviewModal from '../GmCharacterOverviewModal';

function makeCharacter(overrides: Partial<GmOverviewCharacter> = {}): GmOverviewCharacter {
  return {
    id: 'char-1',
    userId: 'player-1',
    campaignId: 'camp-1',
    gameSystem: GameSystem.FIFTH_EDITION,
    name: 'Bram',
    tokenImageUrl: null,
    levelUpApproved: false,
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-06T12:00:00.000Z',
    owner: {
      id: 'player-1',
      displayName: 'Alex',
      avatarUrl: null,
      role: CampaignRole.PLAYER,
    },
    data: {
      characterName: 'Bram',
      class: 'Fighter',
      level: 5,
      race: 'Human',
      proficiencyBonus: 3,
      armorClass: 18,
      inspiration: false,
      hp: { current: 36, maximum: 44, temporary: 5 },
      stats: {
        strength: { score: 18, modifier: 4 },
        dexterity: { score: 12, modifier: 1 },
        constitution: { score: 14, modifier: 2 },
        intelligence: { score: 10, modifier: 0 },
        wisdom: { score: 14, modifier: 2 },
        charisma: { score: 10, modifier: 0 },
      },
      skills: {
        acrobatics: { proficient: false, expertise: false, bonus: 1 },
        animalHandling: { proficient: false, expertise: false, bonus: 2 },
        arcana: { proficient: false, expertise: false, bonus: 0 },
        athletics: { proficient: true, expertise: false, bonus: 7 },
        deception: { proficient: false, expertise: false, bonus: 0 },
        history: { proficient: false, expertise: false, bonus: 0 },
        insight: { proficient: false, expertise: false, bonus: 2 },
        intimidation: { proficient: false, expertise: false, bonus: 0 },
        investigation: { proficient: false, expertise: false, bonus: 0 },
        medicine: { proficient: false, expertise: false, bonus: 2 },
        nature: { proficient: false, expertise: false, bonus: 0 },
        perception: { proficient: true, expertise: false, bonus: 5 },
        performance: { proficient: false, expertise: false, bonus: 0 },
        persuasion: { proficient: false, expertise: false, bonus: 0 },
        religion: { proficient: false, expertise: false, bonus: 0 },
        sleightOfHand: { proficient: false, expertise: false, bonus: 1 },
        stealth: { proficient: false, expertise: false, bonus: 1 },
        survival: { proficient: false, expertise: false, bonus: 2 },
      },
      hitDice: [{ class: 'Fighter', die: 'd10', maximum: 5, remaining: 3 }],
      conditions: ['Poisoned'],
      exhaustionLevel: 2,
      spellcasting: {
        slots: {
          '1': { total: 0, expended: 0 },
          '2': { total: 0, expended: 0 },
          '3': { total: 0, expended: 0 },
          '4': { total: 0, expended: 0 },
          '5': { total: 0, expended: 0 },
          '6': { total: 0, expended: 0 },
          '7': { total: 0, expended: 0 },
          '8': { total: 0, expended: 0 },
          '9': { total: 0, expended: 0 },
        },
      },
    },
    ...overrides,
  };
}

function makeWizard(): GmOverviewCharacter {
  const base = makeCharacter({
    id: 'char-2',
    userId: 'player-2',
    name: 'Mira',
    owner: { id: 'player-2', displayName: 'Sam', avatarUrl: null, role: CampaignRole.PLAYER },
  });
  return {
    ...base,
    data: {
      ...(base.data as Record<string, unknown>),
      characterName: 'Mira',
      class: 'Wizard',
      level: 5,
      armorClass: 13,
      inspiration: true,
      hp: { current: 26, maximum: 26, temporary: 0 },
      hitDice: [{ class: 'Wizard', die: 'd6', maximum: 5, remaining: 5 }],
      conditions: [],
      exhaustionLevel: 0,
      spellcasting: {
        ability: 'Intelligence',
        slots: {
          '1': { total: 4, expended: 1 },
          '2': { total: 3, expended: 2 },
          '3': { total: 2, expended: 0 },
          '4': { total: 0, expended: 0 },
          '5': { total: 0, expended: 0 },
          '6': { total: 0, expended: 0 },
          '7': { total: 0, expended: 0 },
          '8': { total: 0, expended: 0 },
          '9': { total: 0, expended: 0 },
        },
        pactSlots: { total: 2, expended: 1, level: 3 },
      },
    },
  };
}

beforeEach(() => {
  getCampaignCharacterOverview.mockReset();
  updateCharacter.mockReset();
  setCharacterLevelUpApproval.mockReset();
  showToast.mockReset();
  useGameStore.getState().clearGameState();
});

describe('GmCharacterOverviewModal', () => {
  it('renders character stats, derived passive perception, conditions, exhaustion, hit dice, and only existing spell slot levels', async () => {
    getCampaignCharacterOverview.mockResolvedValue({
      characters: [makeCharacter(), makeWizard()],
    });

    render(
      <GmCharacterOverviewModal
        open
        campaignId="camp-1"
        requireLevelUpApproval={false}
        onClose={() => undefined}
      />,
    );

    const fighterCard = await screen.findByTestId('overview-card-char-1');
    expect(within(fighterCard).getByText('Bram')).toBeInTheDocument();
    // Class and player: two parts of the row's second line, a hairline between them, no middle dot.
    expect(fighterCard).toHaveTextContent('Fighter 5');
    expect(within(fighterCard).getByText('Alex')).toBeInTheDocument();
    expect(fighterCard).not.toHaveTextContent('·');
    // Four figures over their words: HP its temporary points before the maximum on the same line, AC as short as HP (the full name in the tooltip); each says itself in full.
    const tile = (card: HTMLElement, name: string) => within(card).getByRole('group', { name });
    expect(tile(fighterCard, 'Hit points 36 of 44, 5 temporary')).toHaveTextContent('36 +5 / 44Hit points');
    expect(tile(fighterCard, 'Armor class 18')).toHaveTextContent(/^18AC$/);
    // Passive Perception = 10 + (WIS +2 + PB +3), less 5 for the disadvantage Poisoned gives = 10
    expect(tile(fighterCard, 'Passive Perception 10')).toHaveTextContent(/^10Passive$/);
    // The class's die as its symbol beside the count, not written out.
    expect(tile(fighterCard, 'Hit dice 3 of 5, d10')).toHaveTextContent(/^3 \/ 5d10 dice$/);
    expect(within(fighterCard).getByText('Poisoned')).toBeInTheDocument();
    expect(within(fighterCard).getByText('Exhaustion 2')).toBeInTheDocument();
    expect(within(fighterCard).getByText('No spell slots')).toBeInTheDocument();
    // The approval switch is hidden when the campaign setting is off
    expect(within(fighterCard).queryByRole('switch', { name: /level-up approval/i })).toBeNull();

    const wizardCard = screen.getByTestId('overview-card-char-2');
    expect(within(wizardCard).getByText('Mira')).toBeInTheDocument();
    expect(wizardCard).toHaveTextContent('Wizard 5');
    expect(within(wizardCard).getByText('None')).toBeInTheDocument();
    // The sheet's slot strip, read-only: a chip per level that has slots, and no buttons in it.
    expect(within(wizardCard).getByRole('img', { name: 'Level 1 slots: 3 of 4 left' })).toBeInTheDocument();
    const dots = within(wizardCard).getByRole('img', { name: 'Level 2 slots: 1 of 3 left' }).querySelectorAll('[aria-hidden="true"]');
    expect([...dots].map((dot) => dot.classList.contains('bg-(--sheet-accent)'))).toEqual([true, false, false]);
    expect(within(wizardCard).getByRole('img', { name: 'Level 3 slots: 2 of 2 left' })).toBeInTheDocument();
    expect(within(wizardCard).queryByRole('img', { name: /Level 4 slots/ })).toBeNull();
    // Pact slots kept apart: their own chip, with their level.
    expect(within(wizardCard).getByRole('img', { name: 'Pact level 3 slots: 1 of 2 left' })).toBeInTheDocument();
    const strip = within(wizardCard).getByRole('group', { name: 'Spell slots' });
    expect(within(strip).queryAllByRole('button')).toHaveLength(0);
  });

  it('shows a character in a form with the form\'s hit points, from the sheet and live, and its own again after', async () => {
    const base = makeCharacter();
    const druid: GmOverviewCharacter = {
      ...base,
      data: { ...(base.data as Record<string, unknown>), hp: { current: 36, maximum: 44, temporary: 5, form: { creatureId: 'c-1', name: 'Wolf', current: 9, maximum: 11, looks: [] } } },
    };
    getCampaignCharacterOverview.mockResolvedValue({ characters: [druid] });
    render(<GmCharacterOverviewModal open campaignId="camp-1" requireLevelUpApproval={false} onClose={() => undefined} />);

    const card = await screen.findByTestId('overview-card-char-1');
    const tile = (name: string) => within(card).getByRole('group', { name });
    // From the sheet: the form's, the character's temporary hit points as they are.
    expect(tile('Hit points 9 of 11, 5 temporary')).toHaveTextContent('9 +5 / 11Hit points');
    // Live, as `character.hp.updated` fills the cache.
    act(() => useGameStore.getState().setCharacterHp('char-1', { current: 36, max: 44, temp: 5, form: { current: 4, max: 11 } }));
    expect(tile('Hit points 4 of 11, 5 temporary')).toHaveTextContent('4 +5 / 11Hit points');
    act(() => useGameStore.getState().setCharacterHp('char-1', { current: 36, max: 44, temp: 5 }));
    expect(tile('Hit points 36 of 44, 5 temporary')).toHaveTextContent('36 +5 / 44Hit points');
  });

  it('shows a condition listed twice, and a class line the same as the player name, without a duplicate React key', async () => {
    const base = makeCharacter({ id: 'char-4', name: 'Twin' });
    const twin: GmOverviewCharacter = {
      ...base,
      owner: { ...base.owner!, displayName: 'Fighter 5' },
      data: { ...(base.data as Record<string, unknown>), conditions: ['Poisoned', 'Poisoned'] },
    };
    getCampaignCharacterOverview.mockResolvedValue({ characters: [twin] });
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      render(<GmCharacterOverviewModal open campaignId="camp-1" onClose={() => undefined} />);
      const card = await screen.findByTestId('overview-card-char-4');
      expect(within(card).getAllByText('Poisoned')).toHaveLength(2);
      expect(card.textContent!.replace(/\u00a0/g, ' ').split('Fighter 5')).toHaveLength(3);
      expect(errors.mock.calls.flat().join(' ')).not.toMatch(/same key/);
    } finally {
      errors.mockRestore();
    }
  });

  it('shows the pact chip, not "No spell slots", for a pure warlock', async () => {
    const base = makeCharacter({ id: 'char-3', name: 'Vex' });
    const warlock: GmOverviewCharacter = {
      ...base,
      data: { ...(base.data as Record<string, unknown>), class: 'Warlock', spellcasting: { ability: 'Charisma', slots: {}, pactSlots: { total: 2, expended: 0, level: 1 } } },
    };
    getCampaignCharacterOverview.mockResolvedValue({ characters: [warlock] });
    render(<GmCharacterOverviewModal open campaignId="camp-1" onClose={() => undefined} />);
    const card = await screen.findByTestId('overview-card-char-3');
    expect(within(card).queryByText('No spell slots')).toBeNull();
    expect(within(card).getByRole('img', { name: 'Pact level 1 slots: 2 of 2 left' })).toBeInTheDocument();
  });

  it('says "Down" beside the name at 0 hit points, and nowhere else', async () => {
    const base = makeCharacter();
    const fallen = { ...base, data: { ...(base.data as Record<string, unknown>), hp: { current: 0, maximum: 44, temporary: 0 } } };
    getCampaignCharacterOverview.mockResolvedValue({ characters: [fallen, makeWizard()] });
    render(<GmCharacterOverviewModal open campaignId="camp-1" onClose={() => undefined} />);

    expect(within(await screen.findByTestId('overview-card-char-1')).getByText('Down')).toBeInTheDocument();
    expect(within(screen.getByTestId('overview-card-char-2')).queryByText('Down')).toBeNull();
  });

  it('says "Dead" instead for a character whose death saves failed', async () => {
    const base = makeCharacter();
    const data = { ...(base.data as Record<string, unknown>), hp: { current: 0, maximum: 44, temporary: 0 }, deathSaves: { successes: 0, failures: 3 } };
    getCampaignCharacterOverview.mockResolvedValue({ characters: [{ ...base, data }] });
    render(<GmCharacterOverviewModal open campaignId="camp-1" onClose={() => undefined} />);

    const card = await screen.findByTestId('overview-card-char-1');
    expect(within(card).getByText('Dead')).toBeInTheDocument();
    expect(within(card).queryByText('Down')).toBeNull();
  });

  it('gives every card the same rows, with "No spell slots" and "None" where there is nothing', async () => {
    getCampaignCharacterOverview.mockResolvedValue({ characters: [makeCharacter(), makeWizard()] });
    render(<GmCharacterOverviewModal open campaignId="camp-1" onClose={() => undefined} />);

    const cards = [await screen.findByTestId('overview-card-char-1'), screen.getByTestId('overview-card-char-2')];
    for (const card of cards) {
      // who, the four figures, conditions, spell slots, DM controls (items of the card's own subgrid).
      expect(card.children).toHaveLength(5);
      for (const label of ['Hit points', 'AC', 'Passive', 'Conditions', 'Spell slots', 'DM controls']) {
        expect(within(card).getByText(label)).toBeInTheDocument();
      }
    }
  });

  it('shows the count and "Approval on" on the line under the title, and no ellipsis while loading', async () => {
    let resolve: (value: { characters: GmOverviewCharacter[] }) => void = () => undefined;
    getCampaignCharacterOverview.mockReturnValue(new Promise((r) => { resolve = r; }));
    const { rerender } = render(<GmCharacterOverviewModal open campaignId="camp-1" requireLevelUpApproval onClose={() => undefined} />);

    expect(screen.getByText('Loading party overview.')).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('…');

    await act(async () => resolve({ characters: [makeCharacter(), makeWizard()] }));
    expect(screen.getByText('2 PCs')).toBeInTheDocument();
    expect(screen.getByText('Approval on')).toBeInTheDocument();

    rerender(<GmCharacterOverviewModal open campaignId="camp-1" requireLevelUpApproval={false} onClose={() => undefined} />);
    expect(screen.queryByText('Approval on')).toBeNull();
  });

  it('rings a character without a picture like a player token', async () => {
    getCampaignCharacterOverview.mockResolvedValue({ characters: [makeCharacter()] });
    render(<GmCharacterOverviewModal open campaignId="camp-1" onClose={() => undefined} />);

    const disc = (await screen.findByTestId('overview-card-char-1')).querySelector<HTMLElement>('.row-ring .symbol-disc');
    expect(disc?.style.getPropertyValue('--ring')).toBe(tokenRing('player'));
    expect(disc).toHaveTextContent('B');
  });

  it('opens the sheet from the whole name row', async () => {
    const user = userEvent.setup();
    const onOpenCharacter = vi.fn();
    getCampaignCharacterOverview.mockResolvedValue({ characters: [makeCharacter()] });
    render(<GmCharacterOverviewModal open campaignId="camp-1" onClose={() => undefined} onOpenCharacter={onOpenCharacter} />);

    await user.click(await screen.findByRole('button', { name: 'Open the sheet of Bram' }));
    expect(onOpenCharacter).toHaveBeenCalledWith('char-1');
  });

  it('keeps a press on the short class line to itself, the sheet staying closed', async () => {
    const user = userEvent.setup();
    const onOpenCharacter = vi.fn();
    const base = makeCharacter();
    getCampaignCharacterOverview.mockResolvedValue({ characters: [makeCharacter({ data: { ...base.data, classes: [{ name: 'Fighter', level: 3 }, { name: 'Rogue', level: 2 }, { name: 'Wizard', level: 1 }] } as never })] });
    render(<GmCharacterOverviewModal open campaignId="camp-1" onClose={() => undefined} onOpenCharacter={onOpenCharacter} />);

    await user.click(await screen.findByText('Fighter 3, Rogue 2, Wizard 1'));
    expect(screen.getByRole('tooltip')).toHaveTextContent('Wizard 1');
    expect(onOpenCharacter).not.toHaveBeenCalled();
  });

  it('toggles inspiration through the existing character update path', async () => {
    const user = userEvent.setup();
    const bram = makeCharacter();
    getCampaignCharacterOverview.mockResolvedValue({ characters: [bram] });
    updateCharacter.mockResolvedValue({
      character: {
        ...bram,
        updatedAt: '2026-12-06T12:01:00.000Z',
        data: { ...(bram.data as Record<string, unknown>), inspiration: 1 },
      },
    });

    render(
      <GmCharacterOverviewModal
        open
        campaignId="camp-1"
        requireLevelUpApproval={false}
        onClose={() => undefined}
      />,
    );

    const card = await screen.findByTestId('overview-card-char-1');
    // Without "Inspiration as points": a switch, no count.
    expect(within(card).queryByTestId('inspiration-count')).toBeNull();
    const toggle = within(card).getByRole('switch', { name: 'Inspiration for Bram' });
    expect(toggle).toHaveAttribute('aria-checked', 'false');

    await user.click(toggle);

    await waitFor(() => expect(updateCharacter).toHaveBeenCalledTimes(1));
    expect(updateCharacter).toHaveBeenCalledWith('char-1', {
      data: expect.objectContaining({ inspiration: 1 }),
      updatedAt: bram.updatedAt,
    });

    await waitFor(() => expect(within(card).getByRole('switch', { name: 'Inspiration for Bram' })).toHaveAttribute('aria-checked', 'true'));
  });

  it('with inspiration as points: shows the count with − and +, gives one and takes one back', async () => {
    const user = userEvent.setup();
    const bram = makeCharacter();
    const mira = makeWizard(); // legacy `inspiration: true` reads as 1
    getCampaignCharacterOverview.mockResolvedValue({ characters: [bram, mira] });
    const withCount = (count: number, updatedAt: string) => ({
      character: { ...bram, updatedAt, data: { ...(bram.data as Record<string, unknown>), inspiration: count } },
    });
    updateCharacter.mockResolvedValueOnce(withCount(1, '2026-12-06T12:01:00.000Z'));
    updateCharacter.mockResolvedValueOnce(withCount(0, '2026-12-06T12:02:00.000Z'));

    render(<GmCharacterOverviewModal open campaignId="camp-1" inspirationAsPoints onClose={() => undefined} />);

    const card = await screen.findByTestId('overview-card-char-1');
    const count = (c: HTMLElement) => within(c).getByTestId('inspiration-count');
    expect(count(screen.getByTestId('overview-card-char-2'))).toHaveTextContent('Inspiration: 1');
    expect(count(card)).toHaveTextContent('Inspiration: 0');
    // No on/off switch in this mode.
    expect(within(card).queryByRole('switch', { name: /inspiration/i })).toBeNull();
    const take = within(card).getByRole('button', { name: /take one inspiration from bram/i });
    expect(take).toBeDisabled();

    await user.click(within(card).getByRole('button', { name: /give inspiration to bram/i }));
    await waitFor(() => expect(updateCharacter).toHaveBeenCalledWith('char-1', {
      data: expect.objectContaining({ inspiration: 1 }),
      updatedAt: bram.updatedAt,
    }));
    await waitFor(() => expect(count(card)).toHaveTextContent('Inspiration: 1'));
    expect(take).toBeEnabled();

    await user.click(take);
    await waitFor(() => expect(updateCharacter).toHaveBeenLastCalledWith('char-1', {
      data: expect.objectContaining({ inspiration: 0 }),
      updatedAt: '2026-12-06T12:01:00.000Z',
    }));
    await waitFor(() => expect(take).toBeDisabled());
  });

  it('approves level-up when requireLevelUpApproval is on and reflects live socket updates', async () => {
    const user = userEvent.setup();
    const bram = makeCharacter();
    getCampaignCharacterOverview.mockResolvedValue({ characters: [bram] });
    setCharacterLevelUpApproval.mockResolvedValue({
      character: { ...bram, levelUpApproved: true },
    });

    render(
      <GmCharacterOverviewModal
        open
        campaignId="camp-1"
        requireLevelUpApproval={true}
        onClose={() => undefined}
      />,
    );

    const card = await screen.findByTestId('overview-card-char-1');
    const approval = () => within(card).getByRole('switch', { name: 'Level-up approval for Bram' });
    expect(approval()).toHaveAttribute('aria-checked', 'false');
    expect(within(card).getByText('Allow level 6')).toBeInTheDocument();
    await user.click(approval());

    await waitFor(() =>
      expect(setCharacterLevelUpApproval).toHaveBeenCalledWith('camp-1', 'char-1', true),
    );
    await waitFor(() => expect(approval()).toHaveAttribute('aria-checked', 'true'));

    // Live update from socket clears approval after level-up and updates level
    act(() => {
      socketHandlers['character.updated']?.({
        characterId: 'char-1',
        character: {
          ...bram,
          levelUpApproved: false,
          data: { ...(bram.data as Record<string, unknown>), level: 6 },
        },
      });
    });

    await waitFor(() => expect(card).toHaveTextContent('Fighter 6'));
    expect(within(card).getByText('Allow level 7')).toBeInTheDocument();
    expect(approval()).toHaveAttribute('aria-checked', 'false');
  });
});
