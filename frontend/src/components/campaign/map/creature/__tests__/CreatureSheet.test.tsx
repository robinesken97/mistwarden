// Added for Mistwarden on 2026-12-25.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { GameSystem, TokenLayer, TokenType, type Token } from '@/types';
import { ToastProvider } from '@/contexts/ToastContext';
import { WebSocketContext } from '@/contexts/WebSocketContext';
import { useGameStore } from '@/stores/gameStore';
import { useTableChrome } from '@/stores/tableChromeStore';
import FifthEditionStatBlock from '@/components/campaign/npc-stat-blocks/FifthEditionStatBlock';
import GenericStatBlock from '@/components/campaign/npc-stat-blocks/GenericStatBlock';
import StatBlockCards from '../../StatBlockCards';
import { useStatBlockCards } from '../../statCardSlots';
import BlockTab from '../BlockTab';
import type { CreatureParts } from '../../creatureParts';
import { settle } from '@/components/character-sheets/fifth-edition/components/justShown';
import { CampaignContext } from '@/contexts/CampaignContext';
import { api } from '@/services/api';
import { PLACE_SPELL_AREA_EVENT, SpellAreaCampaign } from '@/utils/spells';

const block = {
  creatureType: 'Large humanoid (any race)', alignment: 'any alignment', challengeRating: '14', xp: 11500,
  ac: 17, speed: '40 ft., fly 80 ft.', hpMax: 99, hitDice: '18d8+18', armorDescription: 'natural armor', languages: 'Common, Draconic',
  abilities: { str: 12, dex: 15, con: 12, int: 16, wis: 12, cha: 6 }, skills: { perception: 3 }, savingThrows: { dex: 5 },
  actions: [{ name: 'Bite', description: 'Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 7 (2d4 + 2) piercing damage.' }],
  lairActions: [{ name: 'Magma Burst', description: 'Magma erupts.' }],
  regionalEffects: [{ name: 'Warm Water', description: 'Water sources turn warm.' }],
};
const token = (over: Partial<Token> = {}): Token => ({
  id: 'mage', name: 'Mage', characterId: null, imageUrl: '', position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, layer: TokenLayer.TOKEN,
  visible: true, controlledBy: null, rotation: 0, conditions: [], metadata: {}, type: TokenType.NPC, disposition: null,
  hp: null, showHpBar: false, initiative: null, statBlock: block, ...over,
} as Token);

const onRoll = vi.fn();
const setEconomy = vi.fn(async () => ({ ok: true }));
const updateCreature = vi.fn(async () => ({ ok: true }));
function open(over: Partial<Token> = {}) {
  useGameStore.getState().setTokens([token(over)]);
  useStatBlockCards.setState({ cards: [], slots: 2 });
  render(
    <QueryClientProvider client={new QueryClient()}><ToastProvider>
      <WebSocketContext.Provider value={{ socket: { on: vi.fn(), off: vi.fn(), emit: vi.fn(), setEconomy, updateCreature, onCreatureState: vi.fn(), getCreature: vi.fn(async () => ({ ok: false })) }, joinedEpoch: 0 } as never}>
        <CampaignContext.Provider value={{ campaign: { id: 'c1' } } as never}>
          <StatBlockCards phone={false} place={{ top: 8, right: 8, bottom: 8 }} gameSystem={GameSystem.FIFTH_EDITION} onRoll={onRoll} />
        </CampaignContext.Provider>
      </WebSocketContext.Provider>
    </ToastProvider></QueryClientProvider>,
  );
  act(() => { useStatBlockCards.getState().open('mage'); });
  return screen.getByRole('region', { name: 'Mage stat block' });
}
const tab = (name: RegExp) => act(() => { fireEvent.click(screen.getByRole('tab', { name })); });
const fight = (initiative: number) => useGameStore.setState({ combat: { active: true, combatants: [{ tokenId: 'mage', initiative }] } as never });
const tipText = () => document.querySelector('[role="tooltip"]')?.textContent;

beforeEach(() => {
  vi.clearAllMocks();
  useGameStore.setState({ combat: { active: false, combatants: [] } as never });
});

describe('the picture in the creature block\'s head (TokenPortrait)', () => {
  const picture = (card: HTMLElement) => within(card).queryByRole('button', { name: 'Show the picture of Mage' });
  const src = (card: HTMLElement) => picture(card)?.querySelector('img')?.getAttribute('src');
  const library = (imageUrl: string | null) => vi.spyOn(api, 'getCreature').mockResolvedValue({ id: 'lib', statBlock: {}, imageUrl } as never);

  it('is the token\'s own, without asking the library', () => {
    const asked = library('/library.webp');
    expect(src(open({ imageUrl: '/own.webp', creatureTemplateId: 'lib' } as never))).toContain('/own.webp');
    expect(asked).not.toHaveBeenCalled();
  });

  it('gives way to the symbol when it does not load', () => {
    const card = open({ imageUrl: 'blob:gone' });
    fireEvent.error(picture(card)!.querySelector('.portrait-picture')!);
    fireEvent.error(picture(card)!.querySelector('.portrait-picture')!);
    expect(picture(card)).toBeNull();
    expect(card).toHaveTextContent('Mage');
  });

  it('is the library creature\'s where the token has none, else the symbol stays', async () => {
    library('/library.webp');
    const card = open({ creatureTemplateId: 'lib' } as never);
    expect(picture(card)).toBeNull();
    await act(async () => {});
    expect(src(card)).toContain('/library.webp');
  });
});

describe('the creature block', () => {
  it('names what its summoner\'s features give it', () => {
    const card = open({ statBlock: { ...block, growth: { boons: [{ name: 'Lantern Warden', hp: 8, magical: true }] } } });
    expect(within(card).getByText('From its summoner')).toBeInTheDocument();
    expect(within(card).getByText('Lantern Warden')).toBeInTheDocument();
    expect(within(card).getByText('+8 hit points, attacks count as magical')).toBeInTheDocument();
  });

  it('heads with "size type | CR", no bracket and no alignment, and rolls Initiative from its bonus', () => {
    const card = open();
    expect(card).toHaveTextContent('Large humanoid');
    expect(card).toHaveTextContent('CR 14');
    expect(card).not.toHaveTextContent(/any race|any alignment/i);
    fireEvent.click(within(card).getByRole('button', { name: /Init/ }));
    expect(onRoll).toHaveBeenCalledWith(expect.objectContaining({ id: 'mage' }), '1d20+2', 'Initiative');
  });

  it('in a fight shows the rolled Initiative and the turn row over every tab', () => {
    fight(17);
    const card = open();
    expect(within(card).getByRole('button', { name: /Init/ })).toHaveTextContent('17');
    for (const name of [/Block/, /Effects/, /Info/]) {
      tab(name);
      expect(card.querySelector('[data-head-turn]')).not.toBeNull();
    }
  });

  it('offers the standard actions under Actions, as buttons only in a fight', () => {
    fight(17);
    const card = open();
    expect(within(card).getByRole('button', { name: /Dodge/ })).toBeInTheDocument();
    expect(card).not.toHaveTextContent('Add it under Initiative');
  });

  it('says outside a fight where the standard actions come to life', () => {
    const card = open();
    expect(within(card).queryByRole('button', { name: /Dodge/ })).toBeNull();
    expect(card).toHaveTextContent('Add it under Initiative to use Dash, Dodge and so on.');
  });

  it('rolls dice joined by "plus" with one die, and "or" with two', () => {
    const card = open({ statBlock: { ...block, actions: [
      { name: 'Bite', description: 'Melee Weapon Attack: +4 to hit. Hit: 17 (2d10 + 6) piercing damage plus 4 (1d8) acid damage.' },
      { name: 'Spear', description: 'Melee Weapon Attack: +3 to hit. Hit: 4 (1d6 + 1) piercing damage, or 5 (1d8 + 1) piercing damage if used with two hands.' },
    ] } });
    fireEvent.click(within(card).getByRole('button', { name: /^Damage 2d10/ }));
    expect(onRoll).toHaveBeenLastCalledWith(expect.anything(), '2d10+6+1d8', 'Bite Damage');
    expect(within(card).getAllByRole('button', { name: /^Damage 1d[68]/ })).toHaveLength(2);
  });

  it('shows a creature with neither an Armor Class nor hit points as such, never as one at 0', () => {
    const card = open({ statBlock: { ...block, ac: undefined, hpMax: undefined, hitDice: undefined } });
    expect(card).toHaveTextContent('Large humanoid');
    expect(card).not.toHaveTextContent(/undefined|NaN|\bAC\b|0 \/ 0/);
  });

  it('has no turn row outside a fight', () => {
    expect(open().querySelector('[data-head-turn]')).toBeNull();
  });

  it('keeps Languages and the rest in Info, grouped, with the DM\'s notes, and leaves an empty Description out', () => {
    const card = open({ notes: 'secretly a mimic' } as Partial<Token>);
    expect(card).not.toHaveTextContent('Draconic');
    tab(/Info/);
    for (const text of ['Details', 'Any Alignment', 'natural armor', 'Common, Draconic', '11.500', 'Notes', 'secretly a mimic']) expect(card).toHaveTextContent(text);
    expect(card).not.toHaveTextContent('Description');
  });

  it('shows the description when the creature has one', () => {
    const card = open({ statBlock: { ...block, description: 'A scholar of the arcane.' } });
    tab(/Info/);
    expect(card).toHaveTextContent('Description');
    expect(card).toHaveTextContent('A scholar of the arcane.');
  });

  it('lists lair actions and regional effects in Block, and so does the library block', () => {
    const card = open();
    for (const text of ['Lair actions', 'Magma Burst', 'Regional effects', 'Warm Water']) expect(card).toHaveTextContent(text);
    const library = render(<FifthEditionStatBlock statBlock={block as never} tokenName="Mage" />).container;
    for (const text of ['Lair Actions', 'Magma Burst', 'Regional Effects', 'Warm Water']) expect(library).toHaveTextContent(text);
  });

  it('breaks a skill and a save down, their attribute first', () => {
    vi.useFakeTimers();
    const card = open();
    for (const [button, ability] of [['Perception +3', 'WIS'], ['DEX save +5', 'DEX']] as const) {
      fireEvent.pointerOver(within(card).getByRole('button', { name: button }), { pointerType: 'mouse' });
      act(() => { vi.advanceTimersByTime(500); });
      expect(tipText()).toContain(ability);
      fireEvent.pointerDown(document.body);
      fireEvent.pointerDown(card);
    }
    vi.useRealTimers();
  });

  it('writes XP with its point from five digits, in the library blocks too', () => {
    for (const Block of [FifthEditionStatBlock, GenericStatBlock]) {
      const { container, unmount } = render(<Block statBlock={block as never} tokenName="Mage" />);
      expect(container).toHaveTextContent('11.500 XP');
      unmount();
    }
  });

  it('adds the stat block\'s own notes to the DM\'s', () => {
    const card = open({ statBlock: { ...block, notes: 'Flees below half.' }, notes: 'secretly a mimic' } as Partial<Token>);
    tab(/Info/);
    expect(card).toHaveTextContent('Flees below half.');
    expect(card).toHaveTextContent('secretly a mimic');
  });

  it('shows the speed as written in Info only when it carries a bracket', () => {
    const card = open({ statBlock: { ...block, speed: '30 ft. (40 ft. in wolf form), fly 40 ft. (hover)' } });
    tab(/Info/);
    expect(card).toHaveTextContent('30 ft. (40 ft. in wolf form), fly 40 ft. (hover)');
  });

  it('offers the ways to move behind the feet: Climb and Swim always, Fly and Burrow by its speed', () => {
    const card = open();
    act(() => useGameStore.setState({ combat: { active: true, combatants: [{ tokenId: 'mage', initiative: 3, economy: { action: false, bonus: false, reaction: false, movementFt: 0, budgetFt: 40, moving: 'climb' } }] } as never }));
    const feet = () => fireEvent.click(card.querySelectorAll('[data-head-turn] button')[3]);
    feet();
    expect(within(document.querySelector('.fixed.z-50.flex') as HTMLElement).getAllByRole('button').map((b) => b.textContent)).toEqual(['Use 5 ft', 'Stop climbing', 'Swim', 'Fly']);
    fireEvent.click(screen.getByRole('button', { name: 'Fly' }));
    expect(setEconomy).toHaveBeenLastCalledWith({ tokenId: 'mage', patch: { moving: 'fly' } });
    feet();
    fireEvent.click(screen.getByRole('button', { name: 'Stop climbing' }));
    expect(setEconomy).toHaveBeenLastCalledWith({ tokenId: 'mage', patch: { moving: null } });
  });

  it('has no Speed row for a plain speed', () => {
    const card = open();
    tab(/Info/);
    expect(card).not.toHaveTextContent('40 ft., fly 80 ft.');
  });

  it('takes no second tap on "Use" or "Undo" after a use moved them', () => {
    const step = vi.fn();
    const tree = (used: number) => {
      const creature = { entry: () => ({ steps: [], spent: false, otherForm: false, count: { left: 3 - used, used, max: 3 }, buttons: [
        { label: 'Use', name: 'Use Howl', onClick: () => step('use') },
        ...(used ? [{ label: 'Give back', name: 'Give back: Howl', onClick: () => step('back') }] : []),
      ] }), casting: [] } as unknown as CreatureParts;
      return <BlockTab statBlock={{ ...block, actions: [{ name: 'Howl (3/Day)', description: 'Howls.' }], lairActions: [], regionalEffects: [] } as never} creature={creature} onRoll={onRoll} />;
    };
    const view = render(tree(0));
    fireEvent.click(screen.getByRole('button', { name: 'Use Howl' }));
    settle.ms = 10_000;
    // The server answers a minute after that press: the change itself holds the next ones.
    const later = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 60_000);
    view.rerender(tree(1));
    fireEvent.click(screen.getByRole('button', { name: 'Undo: Howl' }));
    fireEvent.click(screen.getByRole('button', { name: 'Use Howl' }));
    later.mockRestore();
    expect(step.mock.calls).toEqual([['use']]);
    settle.ms = 0;
    fireEvent.click(screen.getByRole('button', { name: 'Undo: Howl' }));
    expect(step).toHaveBeenLastCalledWith('back');
  });

  it('takes a bracket off a name only for a fact the row shows', () => {
    const card = open({ statBlock: { ...block, actions: [
      { name: 'Bite (Bat or Vampire Form Only)', description: 'Bites.' },
      { name: 'Fire Breath (Recharge 5-6)', description: 'Breathes fire.' },
      { name: 'Howl (1/Day)', description: 'Howls.' },
    ] } });
    for (const text of ['Bite (Bat or Vampire Form Only)', 'Howl (1/Day)', 'Recharge 5\u20136']) expect(card).toHaveTextContent(text);
    expect(card).not.toHaveTextContent('Fire Breath (Recharge');
  });

  it('places an action\'s area from a button of its opened row, beside a map only', () => {
    const actions = [{ name: 'Fire Breath (Recharge 5-6)', description: 'Exhales fire in a 30-foot cone, 7 fire damage.' }, { name: 'Howl', description: 'Howls.' }];
    const tree = (campaign: string | null) => (
      <SpellAreaCampaign.Provider value={campaign}>
        <BlockTab statBlock={{ ...block, actions, lairActions: [], regionalEffects: [] } as never} onRoll={onRoll} />
      </SpellAreaCampaign.Provider>
    );
    const view = render(tree(null));
    fireEvent.click(screen.getByRole('button', { name: /Fire Breath/ }));
    expect(screen.queryByRole('button', { name: 'Place area' })).toBeNull();
    view.rerender(tree('c'));
    const placed = vi.fn();
    window.addEventListener(PLACE_SPELL_AREA_EVENT, placed);
    fireEvent.click(screen.getByRole('button', { name: 'Place area' }));
    window.removeEventListener(PLACE_SPELL_AREA_EVENT, placed);
    expect(placed.mock.calls[0]![0].detail).toMatchObject({ config: { shape: 'cone', sizeFt: 30 }, element: 'fire' });
    fireEvent.click(screen.getByRole('button', { name: 'Howl' }));
    expect(screen.queryByRole('button', { name: 'Place area' })).toBeNull();
  });

  it('rolls a stored save and skill total, not the one the recorded proficiency derives', () => {
    const card = open({ statBlock: { ...block, savingThrows: { dex: 9 }, skills: { perception: 8 }, proficiencies: { saves: { dex: 'proficient' }, skills: { perception: 'proficient' } } } });
    fireEvent.click(within(card).getByRole('button', { name: 'DEX save +9' }));
    fireEvent.click(within(card).getByRole('button', { name: 'Perception +8' }));
    expect(onRoll.mock.calls.map((call) => call[1])).toEqual(['1d20+9', '1d20+8']);
  });

  it('keeps "Apply effect" open while a prompt folds the block', () => {
    open();
    tab(/Effects/);
    fireEvent.click(screen.getByRole('button', { name: 'Apply effect' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    act(() => { useTableChrome.setState({ waiting: 1 }); });
    expect(screen.queryByRole('tab', { name: /Block/ })).toBeNull();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    act(() => { useTableChrome.setState({ waiting: 0 }); });
  });

  it('shows the token\'s conditions and effects, with Apply effect, in the Effects tab', () => {
    const card = open({ conditions: ['prone'] });
    tab(/Effects/);
    expect(card).toHaveTextContent(/prone/i);
    expect(within(card).getByRole('button', { name: 'Apply effect' })).toBeInTheDocument();
  });
});

describe('its concentration, in the Effects tab', () => {
  const list = () => screen.queryByRole('list', { name: 'Effects' });
  it('is listed with End concentration, with no effect on the creature itself', async () => {
    open({ creatureState: { concentration: { spell: 'Bless', round: 3 } } });
    act(() => useGameStore.setState({ tokensMapId: 'm1' }));
    tab(/Effects/);
    expect(list()).toHaveTextContent('Concentrating on Bless');
    expect(list()).toHaveTextContent('Since round 3');
    expect(screen.queryByText('No effects or conditions.')).toBeNull();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'End concentration' })); });
    expect(updateCreature).toHaveBeenCalledExactlyOnceWith({ mapId: 'm1', tokenId: 'mage', concentration: { end: true } });
  });

  it('is not there for one that concentrates on nothing', () => {
    open();
    act(() => useGameStore.setState({ tokensMapId: 'm1' }));
    tab(/Effects/);
    expect(list()).toBeNull();
    expect(screen.getByText('No effects or conditions.')).toBeInTheDocument();
  });
});

describe('breaking free, in the Effects tab', () => {
  const net = { id: 'net', targetTokenId: 'mage', remainingRounds: null, pending: false, concentration: false, canEnd: true, canAccept: false, effect: { name: 'Net', source: { kind: 'item', name: 'Net' }, modifiers: [{ kind: 'condition', condition: 'restrained' }], tone: 'harmful', escape: { dc: 10, ability: 'str' } } };

  it('offers Escape under the effect that holds the creature, and not under another', () => {
    useGameStore.setState({ effects: [net, { ...net, id: 'bane', effect: { ...net.effect, name: 'Bane', escape: undefined } }] as never });
    open();
    tab(/Effects/);
    expect(screen.getAllByRole('button', { name: /^Escape, / }).map((b) => b.getAttribute('aria-label'))).toEqual(['Escape, Net']);
    expect(screen.getByRole('list', { name: 'Effects' })).toHaveTextContent('DC 10');
    useGameStore.setState({ effects: [] });
  });
});

describe('a creature a spell has turned', () => {
  const snake = { creatureType: 'Tiny beast', challengeRating: '1/8', ac: 13, speed: '30 ft.', hpMax: 2, abilities: block.abilities,
    actions: [{ name: 'Bite', description: 'Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 1 piercing damage, and the target must make a DC 10 Constitution saving throw, taking 5 (2d4) poison damage on a failed save.' }] };
  const turned = { effectId: 'fx', name: 'Poisonous Snake', source: { kind: 'spell' as const, name: 'Polymorph' },
    was: { statBlock: block, hp: { current: 99, max: 99, temp: 0 }, size: { width: 1, height: 1 }, imageUrl: '', creatureTemplateId: null, creatureState: null } };

  it('has the switch and the state line, and shows its own block to read', () => {
    useGameStore.setState({ effects: [{ id: 'fx', targetTokenId: 'mage', remainingRounds: 180, pending: false, concentration: true,
      effect: { name: 'Polymorph', source: { kind: 'spell', name: 'Polymorph' }, modifiers: [], duration: { rounds: 600 }, form: true } }] as never });
    fight(17);
    const card = open({ statBlock: snake as never, hp: { current: 2, max: 2, temp: 4 }, turned });
    expect(card).toHaveTextContent('Polymorph18 min leftEnds when the beast has 0 hit points, after 1 hour or with the caster\'s concentration.');
    const pages = within(within(card).getByRole('group', { name: 'Which sheet' }));
    expect(pages.getByRole('button', { name: /Poisonous Snake/ })).toHaveAttribute('aria-pressed', 'true');
    expect(card).not.toHaveTextContent('CR 14');
    // The fixed piercing damage has its own button beside the poison die.
    expect(within(card).getByRole('button', { name: 'Damage 1' }).querySelector('svg')).not.toBeNull();
    const rolls = () => within(card).queryAllByRole('button', { name: /Init|^Strength|save|Dash/ }).length;
    expect(rolls()).toBeGreaterThan(8);
    fireEvent.click(pages.getByRole('button', { name: /Mage/ }));
    expect(card).toHaveTextContent('CR 14');
    // To read: nothing is rolled or spent from a block it does not have now, and its temporary hit points are today's.
    expect(rolls()).toBe(0);
    expect(card).toHaveTextContent(/99\s*\+4\s*\/\s*99/);
    useGameStore.setState({ effects: [] });
  });
});
