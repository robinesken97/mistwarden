/**
 * Whose name a roll from the picker is filed under.
 *
 * The picker holds the character, so it supplies the name a roll goes to the
 * dice log with. Opened from an obscured token, that name would put the
 * character's real name in front of the whole table, so the token's public
 * name is passed in and used instead.
 */

import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, render, screen, fireEvent } from '@testing-library/react';
import CharacterRollPicker from '../CharacterRollPicker';
import { anyMenuShown, menuOpened, whenMenuOpens } from '@/components/ui/openMenus';
import { useGameStore } from '@/stores/gameStore';
import type { EffectView } from '@/types/effects';
import type { Character, CharacterData, GameSystem } from '@/types';

// The campaign the picker reads its rules from; none set is the Rules tab's defaults (auto).
const campaign = vi.hoisted(() => ({ automation: undefined as unknown }));
// The parts of a roll are the hook's own test (sheetRollTerms.test.ts); here it would read the library.
vi.mock('@/components/sheet/useSheetRollTerms', () => ({ useSheetRollTerms: () => () => ({}) }));
vi.mock('@/contexts/CampaignContext', () => ({ useOptionalCampaign: () => ({ campaign }) }));

const maren: Character = {
  id: 'char-1',
  userId: 'alice',
  campaignId: 'camp-1',
  gameSystem: 'FANTASY_D20' as GameSystem,
  name: 'Maren',
  data: {
    characterName: 'Maren',
    class: 'Champion',
    level: 5,
    ancestry: 'Human',
    heritage: 'Versatile',
    attributes: {
      strength: { score: 18, modifier: 4 },
      dexterity: { score: 12, modifier: 1 },
      constitution: { score: 14, modifier: 2 },
      intelligence: { score: 10, modifier: 0 },
      wisdom: { score: 12, modifier: 1 },
      charisma: { score: 16, modifier: 3 },
    },
  } as unknown as CharacterData,
  tokenImageUrl: null,
  createdAt: '',
  updatedAt: '',
};

function rollStrength(publicName?: string) {
  const onRoll = vi.fn();
  render(
    <CharacterRollPicker
      character={maren}
      publicName={publicName}
      onRoll={onRoll}
      onClose={() => undefined}
      anchorX={0}
      anchorY={0}
    />
  );
  fireEvent.click(screen.getByRole('button', { name: /^STR / }));
  expect(onRoll).toHaveBeenCalledTimes(1);
  return onRoll.mock.calls[0] as [string, string, string | undefined];
}

describe('the name a roll is filed under', () => {
  it("is the character's, when the picker is opened for the character", () => {
    const [expression, , name] = rollStrength();
    expect(expression).toMatch(/^1d20/);
    expect(name).toBe('Maren');
  });

  it('is the public name when one is given, so an obscured token is not named in the dice log', () => {
    const [, , name] = rollStrength('Unknown creature');
    expect(name).toBe('Unknown creature');
  });
});

describe('the close button', () => {
  it('is named Close', () => {
    const onClose = vi.fn();
    render(<CharacterRollPicker character={maren} onRoll={vi.fn()} onClose={onClose} anchorX={0} anchorY={0} />);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  // It was 20 pixels square. jsdom cannot show the size, so the classes are what is checked.
  it('is big enough for a finger, with its cross in the middle', () => {
    render(<CharacterRollPicker character={maren} onRoll={vi.fn()} onClose={vi.fn()} anchorX={0} anchorY={0} />);
    expect(screen.getByRole('button', { name: 'Close' }).className.split(/\s+/))
      .toEqual(expect.arrayContaining(['size-11', 'grid', 'items-center']));
  });
});

describe('the roll mode', () => {
  // The picker's mode and a sheet's Roll mode apply one helper, so these pin
  // what the picker rolled before it used it.
  it('rolls a Fantasy d20 check twice with Fortune, keeping the higher, and the log says so', () => {
    const onRoll = vi.fn();
    render(<CharacterRollPicker character={maren} onRoll={onRoll} onClose={() => undefined} anchorX={0} anchorY={0} />);
    fireEvent.click(screen.getByRole('combobox'));
    fireEvent.click(screen.getByRole('option', { name: 'Fortune' }));
    fireEvent.click(screen.getByRole('button', { name: /^STR / }));
    expect(onRoll).toHaveBeenCalledWith('2d20kh1+4', 'Strength Check (Fortune)', 'Maren');
  });
});

describe('the initiative entry', () => {
  const wren = (extra: Record<string, unknown>): Character => ({
    ...maren,
    gameSystem: 'FIFTH_EDITION' as GameSystem,
    name: 'Wren',
    data: {
      characterName: 'Wren',
      stats: { dexterity: { score: 14, modifier: 2 } },
      ...extra,
    } as unknown as CharacterData,
  });

  function openFor(character: Character) {
    const onRollInitiative = vi.fn();
    render(
      <CharacterRollPicker
        character={character}
        onRoll={vi.fn()}
        onRollInitiative={onRollInitiative}
        onClose={() => undefined}
        anchorX={0}
        anchorY={0}
      />
    );
    return onRollInitiative;
  }

  it('shows the two d20s a 5E character with advantage on initiative rolls', () => {
    openFor(wren({ initiativeAdvantage: true }));
    expect(screen.getByRole('button', { name: /Roll Initiative/ })).toHaveTextContent('Roll Initiative2d20kh1+2');
  });

  it('shows one d20 when the box is off', () => {
    openFor(wren({ initiativeAdvantage: false }));
    expect(screen.getByRole('button', { name: /Roll Initiative/ })).toHaveTextContent('Roll Initiative1d20+2');
  });

  // The server works out the roll from the sheet; the picker's Roll mode
  // does not reach it.
  it('sends no roll of its own, whatever the roll mode', () => {
    const onRollInitiative = openFor(wren({ initiativeAdvantage: true }));
    fireEvent.click(screen.getByRole('combobox'));
    fireEvent.click(screen.getByRole('option', { name: 'Disadvantage' }));
    fireEvent.click(screen.getByRole('button', { name: /Roll Initiative/ }));
    expect(onRollInitiative).toHaveBeenCalledWith();
  });
});

describe('a 5E character\'s conditions (conditionsOnRolls on auto, outside a campaign\'s settings)', () => {
  const poisoned: Character = {
    ...maren, gameSystem: 'FIFTH_EDITION' as GameSystem, name: 'Wren',
    data: { characterName: 'Wren', stats: { strength: { score: 14, modifier: 2 } }, conditions: ['poisoned'] } as unknown as CharacterData,
  };

  it('rolls as the rules say by default, and as picked when the player picks Normal', () => {
    const onRoll = vi.fn();
    render(<CharacterRollPicker character={poisoned} onRoll={onRoll} onClose={() => undefined} anchorX={0} anchorY={0} />);
    fireEvent.click(screen.getByRole('button', { name: /^STR / }));
    expect(onRoll).toHaveBeenLastCalledWith('2d20kl1+2', 'Strength Check (Disadvantage: Poisoned)', 'Wren');
    fireEvent.click(screen.getByRole('combobox'));
    fireEvent.click(screen.getByRole('option', { name: 'Normal' }));
    fireEvent.click(screen.getByRole('button', { name: /^STR / }));
    expect(onRoll).toHaveBeenLastCalledWith('1d20+2', 'Strength Check', 'Wren');
  });
});

describe('a 5E character\'s worked-out attacks', () => {
  const brann: Character = {
    ...maren, gameSystem: 'FIFTH_EDITION' as GameSystem, name: 'Brann', campaignId: null,
    data: {
      characterName: 'Brann', level: 5, proficiencyBonus: 3,
      stats: { strength: { score: 16, modifier: 3 }, dexterity: { score: 10, modifier: 0 } },
      inventory: [{ name: 'Shortsword', equipped: true }, { name: 'Dagger', equipped: true }],
    } as unknown as CharacterData,
  };

  afterEach(() => localStorage.clear());

  it('offers the equipped weapons, the second light one also as its off-hand attack', () => {
    const onRoll = vi.fn();
    render(<CharacterRollPicker character={brann} onRoll={onRoll} onClose={() => undefined} anchorX={0} anchorY={0} />);
    expect(screen.getByRole('button', { name: /^Shortsword \(Attack \+6\)/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Dagger \(Off-hand\) \(Damage 1d4\)/ }));
    expect(onRoll).toHaveBeenLastCalledWith('1d4', 'Dagger (Off-hand) Damage (piercing)', 'Brann', [{ expression: '1d4', type: 'piercing' }]);
  });

  it('keeps the damage type of a total typed with real dice', async () => {
    localStorage.setItem('sheet-view:char-1', JSON.stringify({ realDice: true }));
    const onRoll = vi.fn();
    render(<CharacterRollPicker character={brann} onRoll={onRoll} onClose={() => undefined} anchorX={0} anchorY={0} />);
    fireEvent.click(screen.getByRole('button', { name: /^Dagger \(Off-hand\) \(Damage 1d4\)/ }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Total rolled' }), { target: { value: '3' } });
    await act(async () => { fireEvent.submit(screen.getByRole('textbox', { name: 'Total rolled' }).closest('form')!); });
    expect(onRoll).toHaveBeenLastCalledWith('3', 'Dagger (Off-hand) Damage (piercing) (typed)', 'Brann', [{ expression: '3', type: 'piercing' }]);
  });
});

describe('what only the table knows, a switch each, and automatic failures', () => {
  const wrenWith = (conditions: string[], automation?: unknown) => {
    const onRoll = vi.fn();
    const character: Character = {
      ...maren, gameSystem: 'FIFTH_EDITION' as GameSystem, name: 'Wren',
      data: {
        characterName: 'Wren', stats: { strength: { score: 14, modifier: 2 }, dexterity: { score: 12, modifier: 1 } }, conditions,
        savingThrows: { dexterity: { proficient: false, bonus: 1 } },
        attacks: [{ name: 'Sword', attackBonus: 5, damage: '1d8+2' }],
      } as unknown as CharacterData,
    };
    campaign.automation = automation;
    render(<CharacterRollPicker character={character} onRoll={onRoll} onClose={() => undefined} anchorX={0} anchorY={0} />);
    return onRoll;
  };
  afterEach(() => { campaign.automation = undefined; });

  it('Fear source in sight, offered to a Frightened roller, puts attacks at disadvantage', () => {
    const onRoll = wrenWith(['frightened']);
    fireEvent.click(screen.getByRole('button', { name: /^Sword/ }));
    expect(onRoll).toHaveBeenLastCalledWith('1d20+5', 'Sword Attack', 'Wren');
    fireEvent.click(screen.getByRole('switch', { name: 'Fear source in sight' }));
    fireEvent.click(screen.getByRole('button', { name: /^Sword/ }));
    expect(onRoll).toHaveBeenLastCalledWith('2d20kl1+5', 'Sword Attack (Disadvantage: Frightened)', 'Wren');
  });

  it('Prone target: within 5 feet is advantage, farther disadvantage; a prone roller is at disadvantage with no tap', () => {
    const onRoll = wrenWith([]);
    expect(screen.queryByRole('switch', { name: 'Fear source in sight' })).toBeNull();
    fireEvent.click(screen.getByRole('switch', { name: /^Prone target within 5/ }));
    fireEvent.click(screen.getByRole('button', { name: /^Sword/ }));
    expect(onRoll).toHaveBeenLastCalledWith('2d20kh1+5', 'Sword Attack (Advantage: Target prone)', 'Wren');
    fireEvent.click(screen.getByRole('switch', { name: 'Prone target farther' }));
    fireEvent.click(screen.getByRole('button', { name: /^Sword/ }));
    expect(onRoll).toHaveBeenLastCalledWith('2d20kl1+5', 'Sword Attack (Disadvantage: Target prone)', 'Wren');
  });

  it('suggest: a tap sets the mode rolled, as the player\'s own choice', () => {
    const onRoll = wrenWith(['frightened'], { conditionsOnRolls: 'suggest' });
    fireEvent.click(screen.getByRole('switch', { name: 'Fear source in sight' }));
    fireEvent.click(screen.getByRole('button', { name: /^Sword/ }));
    expect(onRoll).toHaveBeenLastCalledWith('2d20kl1+5', 'Sword Attack (Disadvantage)', 'Wren');
  });

  it('a prone roller attacks at disadvantage, with its reason, without a tap', () => {
    const onRoll = wrenWith(['prone']);
    fireEvent.click(screen.getByRole('button', { name: /^Sword/ }));
    expect(onRoll).toHaveBeenLastCalledWith('2d20kl1+5', 'Sword Attack (Disadvantage: Prone)', 'Wren');
  });

  it('auto: a Stunned roller\'s Dexterity save says it fails, and is logged as an automatic failure', () => {
    const onRoll = wrenWith(['stunned']);
    const row = screen.getByRole('button', { name: /^Dexterity Save/ });
    expect(row).toHaveTextContent('fails: Stunned');
    fireEvent.click(row);
    expect(onRoll).toHaveBeenLastCalledWith('0', 'Dexterity Saving Throw (Automatic failure: Stunned)', 'Wren');
  });

  it('suggest: the save rolls, and Fail beside it logs the automatic failure, as the player chooses', () => {
    const onRoll = wrenWith(['stunned'], { conditionsOnRolls: 'suggest' });
    fireEvent.click(screen.getByRole('button', { name: /^Dexterity Save/ }));
    expect(onRoll).toHaveBeenLastCalledWith('1d20+1', 'Dexterity Saving Throw (Normal, the rules say fails: Stunned)', 'Wren');
    fireEvent.click(screen.getByRole('button', { name: 'Fail' }));
    expect(onRoll).toHaveBeenLastCalledWith('0', 'Dexterity Saving Throw (Automatic failure: Stunned)', 'Wren');
  });

  it('manual: offers none of it', () => {
    wrenWith(['frightened', 'stunned'], { conditionsOnRolls: 'manual' });
    expect(screen.queryByRole('switch', { name: 'Fear source in sight' })).toBeNull();
    expect(screen.queryByRole('switch', { name: /^Prone target/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Fail' })).toBeNull();
  });
});

// The panel library takes a press in a divider's strip whenever the pressed
// element is inside its group ([data-group]); the picker is opened from the
// roster, the tracker and the map, all inside it.
describe('where it is drawn', () => {
  it('is on the body, outside the panel group it is opened from', () => {
    render(
      <div data-group>
        <CharacterRollPicker character={maren} onRoll={vi.fn()} onClose={vi.fn()} anchorX={0} anchorY={0} />
      </div>,
    );

    const picker = screen.getByText('Roll for Maren').closest('.fixed');
    expect(picker).not.toBeNull();
    expect(picker?.closest('[data-group]')).toBeNull();
    expect(picker?.parentElement).toBe(document.body);
  });
});

// The map asks, so a tap on it that closes the picker is not the first of a
// double tap to ping.
// Placed as the map's menus are (components/ui/menu.ts flipOntoScreen): the
// screen is jsdom's, 1,024 by 768, and the picker measures 300 by 400.
describe('near the edge of the screen', () => {
  const originalRect = HTMLDivElement.prototype.getBoundingClientRect;
  afterEach(() => { HTMLDivElement.prototype.getBoundingClientRect = originalRect; });

  it('flips to the left of and above the point', () => {
    HTMLDivElement.prototype.getBoundingClientRect = () =>
      ({ left: 0, top: 0, right: 300, bottom: 400, width: 300, height: 400, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
    render(<CharacterRollPicker character={maren} onRoll={vi.fn()} onClose={vi.fn()} anchorX={900} anchorY={600} />);

    const picker = screen.getByText(/^Roll for Maren/).closest<HTMLElement>('.fixed')!;
    expect([picker.style.left, picker.style.top]).toEqual(['600px', '200px']);
  });
});

describe('while it is open', () => {
  it('is a menu on the screen, until it closes', () => {
    const { unmount } = render(<CharacterRollPicker character={maren} onRoll={vi.fn()} onClose={vi.fn()} anchorX={0} anchorY={0} />);
    expect(anyMenuShown()).toBe(true);
    unmount();
    expect(anyMenuShown()).toBe(false);
  });
});

// A long-press that opens another menu, the map's or a list's, brings no
// mousedown here; and this one's opening closes theirs the same way.
describe('beside another menu', () => {
  it('says it has opened, and closes when another menu opens, not on its own opening', () => {
    const told = vi.fn();
    const stop = whenMenuOpens(told);
    const onClose = vi.fn();
    try {
      render(<CharacterRollPicker character={maren} onRoll={vi.fn()} onClose={onClose} anchorX={0} anchorY={0} />);
      expect(told).toHaveBeenCalledTimes(1);
      expect(onClose).not.toHaveBeenCalled();
    } finally {
      stop();
    }

    act(() => { menuOpened(); });

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

// The Horror d100 sheet calls STR, CON and the rest characteristics; the menu
// headed their rolls "Abilities", the d20 systems' word.
describe('the heading over a character\'s first group of rolls', () => {
  const picker = (character: Character) =>
    render(<CharacterRollPicker character={character} onRoll={vi.fn()} onClose={() => undefined} anchorX={0} anchorY={0} />);

  it('is Characteristics for a Horror d100 character, as its sheet names them', () => {
    picker({
      ...maren,
      gameSystem: 'HORROR_D100' as GameSystem,
      data: {
        characterName: 'Edda', profession: 'Clerk', era: 'Modern',
        characteristics: { STR: 12, CON: 12, SIZ: 13, INT: 16, POW: 11, DEX: 14, CHA: 13 },
      } as unknown as CharacterData,
    });
    expect(screen.getByText('Characteristics')).toBeInTheDocument();
    expect(screen.queryByText('Abilities')).toBeNull();
    expect(screen.getByRole('button', { name: /^Effort/ })).toBeInTheDocument();
  });

  it('stays Abilities for the other systems', () => {
    picker(maren);
    expect(screen.getByText('Abilities')).toBeInTheDocument();
    expect(screen.queryByText('Characteristics')).toBeNull();
  });
});

describe('the effects the table put on the character', () => {
  const initial = useGameStore.getState();
  afterEach(() => useGameStore.setState(initial, true));
  const kael = {
    ...maren, gameSystem: 'FIFTH_EDITION' as GameSystem,
    data: {
      class: 'Fighter', level: 1, proficiencyBonus: 2, stats: { strength: { score: 10, modifier: 0 }, wisdom: { score: 10, modifier: 0 } },
      savingThrows: { wisdom: { modifier: 0, proficient: false } }, skills: {},
      inventory: [{ name: 'Mace', equipped: true, quantity: 1 }],
    } as unknown as CharacterData,
  };
  /** What a Wisdom save and an attack of the picker roll with this effect on the character. */
  const rolls = (over: Partial<EffectView>) => {
    const modifiers = [{ kind: 'bonus', target: 'save.all', dice: { count: 1, sides: 4 } }, { kind: 'bonus', target: 'save.wis', amount: 3 }, { kind: 'bonus', target: 'attack.all', amount: 5 }, { kind: 'roll', on: { kind: 'save' }, mode: 'adv' }];
    useGameStore.setState({ effects: [{ id: 'e1', targetCharacterId: kael.id, pending: false, effect: { name: 'Boon', source: { kind: 'spell', name: 'Boon' }, modifiers }, ...over } as unknown as EffectView] });
    return [/^Wisdom Save/, /^Mace \(Attack/].map((name) => {
      const onRoll = vi.fn();
      const { unmount } = render(<CharacterRollPicker character={kael} onRoll={onRoll} onClose={() => undefined} anchorX={0} anchorY={0} />);
      fireEvent.click(screen.getByRole('button', { name }));
      unmount();
      return onRoll.mock.calls[0][0] as string;
    });
  };

  it('count in its rolls, dice, bonus and advantage, as on the sheet', () => {
    expect(rolls({})).toEqual(['2d20kh1+1d4+3', '1d20+7']);
  });

  it('do not count while they wait for the GM, are on someone else or are GM-only', () => {
    const plain = ['1d20+0', '1d20+2'];
    expect(rolls({ pending: true })).toEqual(plain);
    expect(rolls({ hidden: true })).toEqual(plain);
    expect(rolls({ targetCharacterId: 'other' })).toEqual(plain);
  });
});

describe('with the character\'s switch for real dice', () => {
  afterEach(() => localStorage.clear());
  const open = (props: Partial<React.ComponentProps<typeof CharacterRollPicker>> = {}) => {
    localStorage.setItem('sheet-view:char-1', JSON.stringify({ realDice: true }));
    const onRoll = vi.fn();
    const onClose = vi.fn();
    render(<CharacterRollPicker character={maren} onRoll={onRoll} onClose={onClose} anchorX={0} anchorY={0} {...props} />);
    return { onRoll, onClose };
  };
  const type = (value: string) => {
    fireEvent.change(screen.getByRole('textbox', { name: 'Total rolled' }), { target: { value } });
    return act(async () => { fireEvent.submit(screen.getByRole('textbox', { name: 'Total rolled' }).closest('form')!); });
  };

  it('asks what the die shows and logs the total as typed', async () => {
    const { onRoll, onClose } = open();
    fireEvent.click(screen.getByRole('button', { name: /^STR / }));
    expect(onRoll).not.toHaveBeenCalled();
    await type('12');
    expect(onRoll).toHaveBeenCalledExactlyOnceWith('16', expect.stringMatching(/ \(typed\)$/), 'Maren');
    expect(onClose).toHaveBeenCalled();
  });

  it('asks for initiative too and hands the typed total on', async () => {
    const onRollInitiative = vi.fn();
    const { onRoll } = open({ onRollInitiative });
    fireEvent.click(screen.getByRole('button', { name: /Roll Initiative/ }));
    expect(onRollInitiative).not.toHaveBeenCalled();
    await type('20');
    expect(onRollInitiative).toHaveBeenCalledTimes(1);
    expect(onRollInitiative.mock.calls[0]![0]).toMatchObject({ natural: 20 });
    expect(onRoll).not.toHaveBeenCalled();
  });
});

describe('the roll mode select', () => {
  it('has a name for a screen reader', () => {
    render(<CharacterRollPicker character={maren} onRoll={vi.fn()} onClose={() => undefined} anchorX={0} anchorY={0} />);
    expect(screen.getByRole('combobox', { name: 'Roll mode' })).toBeInTheDocument();
  });
});
