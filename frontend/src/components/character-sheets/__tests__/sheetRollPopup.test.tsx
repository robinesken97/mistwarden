/**
 * A sheet's roll menu: Normal, Advantage and Disadvantage for one d20 test,
 * Fortune and Misfortune on a Fantasy d20 sheet, opened over the stat.
 *
 * The 5E and Fantasy d20 sheets each drew a copy of it. It ran off the
 * right or the bottom of the screen when opened near either edge, Escape
 * closed the whole sheet under it, and it closed on a mousedown anywhere
 * else, which iOS sends as the finger of a long-press lifts.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import type { Character, CampaignMembership } from '@/types';
import { FifthEditionCharacterView } from '../fifth-edition/FifthEditionCharacterView';
import { FantasyD20CharacterView } from '../fantasy-d20/FantasyD20CharacterView';
import { fifthEditionCharacter } from '../fifth-edition/__tests__/fifthEditionFixture';
import { fantasyD20Character } from '../fantasy-d20/__tests__/fantasyD20Fixture';
import { placeRollPopup, SheetRollPopup } from '../SheetRollPopup';
import CharacterSheetViewerModal from '../../character/CharacterSheetViewerModal';

const rollDice = vi.fn().mockResolvedValue({ ok: true, id: 'r' });

vi.mock('@/hooks/queries', () => ({ useServerConfigQuery: () => ({ data: undefined }) }));
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: () => undefined }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'owner', platformRole: 'USER' } }) }));
vi.mock('@/contexts/WebSocketContext', () => ({
  useOptionalWebSocket: () => ({ socket: { rollDice, emitHitDiceSpend: vi.fn(), emitDeathSaveProposalsRequest: vi.fn(), on: vi.fn(), off: vi.fn() } }),
}));
vi.mock('@/services/api', () => ({ api: {} }));

const at = (clientX: number, clientY: number) => ({ clientX, clientY });
const menu = () => screen.queryByRole('menu');
// The die button heading the menu has no text, only its name: these are the text items under it.
const items = () => screen.getAllByRole('menuitem').map((item) => item.textContent).filter(Boolean);

afterEach(() => { vi.restoreAllMocks(); });

describe('on a 5E sheet', () => {
  it('offers Normal, Advantage and Disadvantage for a save, named after it, and rolls the one chosen', () => {
    const onRoll = vi.fn();
    render(<FifthEditionCharacterView character={fifthEditionCharacter()} onRoll={onRoll} />);

    fireEvent.contextMenu(screen.getByRole('button', { name: /^Dexterity Save/ }), at(40, 40));

    expect(screen.getByRole('menu', { name: 'Dexterity Save' })).toBeInTheDocument();
    expect(items()).toEqual(['Normal', 'Advantage', 'Disadvantage']);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Advantage' }));
    expect(onRoll).toHaveBeenCalledWith('2d20kh1+0', 'Dexterity Save (Advantage)');
    expect(menu()).toBeNull();
  });

  it('shows how the bonus is made up under the heading, as the menu\'s description', () => {
    render(<FifthEditionCharacterView character={fifthEditionCharacter()} onRoll={vi.fn()} />);
    fireEvent.contextMenu(screen.getByText('Stealth'), at(40, 40));

    const roll = screen.getByRole('menu', { name: 'Stealth Check' });
    expect(roll).toHaveAccessibleDescription(/^Dexterity [+-]\d+.* = [+-]\d+$/);
  });

  it('heads the menu with the die of the roll left of its formula, and the die rolls Normal and closes', () => {
    const onRoll = vi.fn();
    render(<FifthEditionCharacterView character={fifthEditionCharacter()} onRoll={onRoll} />);

    fireEvent.contextMenu(screen.getByText('Stealth'), at(40, 40));
    const die = screen.getByRole('menuitem', { name: /^Roll 1d20 [+-]\d+$/ });
    expect(die.nextElementSibling).toHaveTextContent(/^1d20 [+-]\d+/);
    fireEvent.click(die);

    expect(onRoll).toHaveBeenCalledWith('1d20+0', 'Stealth Check');
    expect(menu()).toBeNull();
  });

  it('rolls Normal as the stat is, with nothing added to its purpose', () => {
    const onRoll = vi.fn();
    render(<FifthEditionCharacterView character={fifthEditionCharacter()} onRoll={onRoll} />);

    fireEvent.contextMenu(screen.getByText('Stealth'), at(40, 40));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Normal' }));

    expect(onRoll).toHaveBeenCalledWith('1d20+0', 'Stealth Check');
  });

  it('opens over an ability and an attack too', () => {
    const attack = { name: 'Spear', attackBonus: 4, damageRoll: '1d6+2', damageType: 'piercing', range: 20, properties: [], notes: '' };
    const onRoll = vi.fn();
    render(<FifthEditionCharacterView character={fifthEditionCharacter({ attacks: [attack] })} onRoll={onRoll} />);

    fireEvent.contextMenu(screen.getByText('STR'), at(40, 40));
    expect(screen.getByRole('menu', { name: 'Strength Check' })).toBeInTheDocument();
    fireEvent.pointerDown(document.body);
    fireEvent.contextMenu(screen.getByRole('button', { name: 'To hit +4' }), at(40, 40));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Disadvantage' }));

    expect(onRoll).toHaveBeenCalledWith('2d20kl1+4', 'Spear Attack (Disadvantage)');
  });
});

describe('on a Fantasy d20 sheet', () => {
  it('offers Normal, Fortune and Misfortune, and rolls Misfortune twice keeping the lower', () => {
    const onRoll = vi.fn();
    render(<FantasyD20CharacterView character={fantasyD20Character()} onRoll={onRoll} />);

    fireEvent.contextMenu(screen.getByText('Perception', { selector: 'div' }), at(40, 40));

    expect(screen.getByRole('menu', { name: 'Perception' })).toBeInTheDocument();
    expect(items()).toEqual(['Normal', 'Fortune', 'Misfortune']);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Misfortune' }));
    expect(onRoll).toHaveBeenCalledTimes(1);
    expect(onRoll.mock.calls[0][0]).toMatch(/^2d20kl1/);
    expect(onRoll.mock.calls[0][1]).toBe('Perception (Misfortune)');
  });
});

describe('closing it', () => {
  it('closes on a press anywhere else, by finger, pen or mouse', () => {
    render(<FifthEditionCharacterView character={fifthEditionCharacter()} onRoll={vi.fn()} />);

    fireEvent.contextMenu(screen.getByRole('button', { name: /^Dexterity Save/ }), at(40, 40));
    expect(menu()).toBeInTheDocument();
    fireEvent.pointerDown(screen.getByText('All Skills'), { pointerType: 'touch' });

    expect(menu()).toBeNull();
  });

  it('stays open on a mousedown with no press, as iOS sends when a long-press lifts', () => {
    render(<FifthEditionCharacterView character={fifthEditionCharacter()} onRoll={vi.fn()} />);

    fireEvent.contextMenu(screen.getByRole('button', { name: /^Dexterity Save/ }), at(40, 40));
    fireEvent.mouseDown(screen.getByText('All Skills'));

    expect(menu()).toBeInTheDocument();
  });

  it('stays open on a press inside it', () => {
    render(<FifthEditionCharacterView character={fifthEditionCharacter()} onRoll={vi.fn()} />);

    fireEvent.contextMenu(screen.getByRole('button', { name: /^Dexterity Save/ }), at(40, 40));
    fireEvent.pointerDown(screen.getByRole('menuitem', { name: 'Normal' }));

    expect(menu()).toBeInTheDocument();
  });

  it('closes on Escape, and the sheet under it stays open', async () => {
    const character = { ...fifthEditionCharacter(), userId: 'owner' } as Character;
    const membership = { userId: 'owner', campaignId: 'camp-1', role: 'PLAYER', characterIds: [] } as unknown as CampaignMembership;
    const onClose = vi.fn();
    render(<CharacterSheetViewerModal character={character} campaignId="camp-1" membership={membership} onClose={onClose} />);

    fireEvent.contextMenu(screen.getByRole('button', { name: /^Dexterity Save/ }), at(40, 40));
    await waitFor(() => expect(screen.getByRole('menuitem', { name: /^Roll 1d20/ })).toHaveFocus());
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });

    expect(menu()).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
});

describe('from the keyboard', () => {
  it('takes the focus on its first item, the die, and the arrows, Home and End move through the items', async () => {
    render(<FifthEditionCharacterView character={fifthEditionCharacter()} onRoll={vi.fn()} />);

    fireEvent.contextMenu(screen.getByRole('button', { name: /^Dexterity Save/ }), at(40, 40));
    const [die, normal, advantage, disadvantage] = screen.getAllByRole('menuitem');
    await waitFor(() => expect(die).toHaveFocus());
    const press = (key: string) => fireEvent.keyDown(document.activeElement ?? document.body, { key });

    press('ArrowDown');
    expect(normal).toHaveFocus();
    press('ArrowDown');
    expect(advantage).toHaveFocus();
    press('End');
    expect(disadvantage).toHaveFocus();
    press('ArrowDown');
    expect(die).toHaveFocus();
    press('ArrowUp');
    expect(disadvantage).toHaveFocus();
    press('Home');
    expect(die).toHaveFocus();
  });
});

describe('where it opens', () => {
  it('opens at the point, and on the other side of it where it would run off the screen', () => {
    const size = { width: 180, height: 150 };
    const screenSize = { width: 360, height: 640 };
    expect(placeRollPopup(at(40, 60), size, screenSize)).toEqual({ left: 40, top: 60 });
    expect(placeRollPopup(at(300, 600), size, screenSize)).toEqual({ left: 120, top: 450 });
  });

  it('stays 8 pixels inside the screen however near the edge the point is', () => {
    const screenSize = { width: 360, height: 640 };
    // Too wide for either side of the point: turned, then held inside.
    expect(placeRollPopup(at(100, 100), { width: 300, height: 150 }, screenSize)).toEqual({ left: 8, top: 100 });
    expect(placeRollPopup(at(2, 3), { width: 180, height: 150 }, screenSize)).toEqual({ left: 8, top: 8 });
    expect(placeRollPopup(at(200, 100), { width: 400, height: 150 }, screenSize)).toEqual({ left: 8, top: 100 });
  });

  it('is placed inside the screen on a phone', () => {
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(360);
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(640);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
      { x: 0, y: 0, left: 0, top: 0, right: 180, bottom: 150, width: 180, height: 150, toJSON: () => ({}) } as DOMRect
    );
    render(<FifthEditionCharacterView character={fifthEditionCharacter()} onRoll={vi.fn()} />);

    fireEvent.contextMenu(screen.getByRole('button', { name: /^Dexterity Save/ }), at(300, 600));

    expect(screen.getByRole('menu')).toHaveStyle({ left: '120px', top: '450px' });
  });

  it('has items a finger can hit on a touch screen', () => {
    render(<FifthEditionCharacterView character={fifthEditionCharacter()} onRoll={vi.fn()} />);

    fireEvent.contextMenu(screen.getByRole('button', { name: /^Dexterity Save/ }), at(40, 40));

    // The die button is 44 px square at every size.
    for (const item of screen.getAllByRole('menuitem')) expect(item.className.split(/\s+/)).toContain(item.textContent ? 'pointer-coarse:min-h-11' : 'size-11');
  });
});

// The panel library takes a press in a divider's strip whenever the pressed
// element is inside its group ([data-group]), so this menu is drawn on the
// body, as the map's, the roster's and the tracker's are.
describe('where it is drawn', () => {
  it('is on the body, outside the panel group it is opened from', () => {
    render(
      <div data-group>
        <SheetRollPopup at={at(40, 40)} expression="1d20+2" purpose="Stealth Check" gameSystem="FIFTH_EDITION" onRoll={vi.fn()} onClose={vi.fn()} />
      </div>,
    );

    const popup = screen.getByRole('menu', { name: 'Stealth Check' });
    expect(popup.closest('[data-group]')).toBeNull();
    expect(popup.parentElement).toBe(document.body);
  });
});

describe('what a feature can add to the roll (Mistwarden, 2026-12-13)', () => {
  const luck = { name: "Dark One's Own Luck", description: '', uses: { max: 1, used: 0, recharge: 'short' }, die: { do: 'add', on: ['check', 'save'], die: 10, whose: 'own' } };
  const stroke = { name: 'Stroke of Luck', description: '', uses: { max: 1, used: 0, recharge: 'short' }, die: { do: 'set20', on: ['check'], whose: 'own' } };
  const spare = { name: 'Spare Roll', description: '', uses: { max: 2, used: 1, recharge: 'long' }, reroll: { type: 'extraD20', on: ['check', 'save'] } };
  const withFeatures = (rules: Record<string, unknown> = {}) => fifthEditionCharacter({ featuresAndTraits: [luck, stroke], grantedDice: [{ die: 4, from: 'Cleo', featureName: 'Guidance', on: ['check'] }], ...rules });
  const open = (character: Character, name: RegExp | string, rollRules?: Record<string, unknown>) => {
    const rollWithDie = vi.fn();
    render(<FifthEditionCharacterView character={character} onRoll={vi.fn()} rollWithDie={rollWithDie} rollRules={rollRules} />);
    fireEvent.contextMenu(typeof name === 'string' ? screen.getByText(name) : screen.getByRole('button', { name }), at(40, 40));
    return rollWithDie;
  };

  it('lists the modes first and one row per feature, granted die and d20 that counts as 20 under them, in the menu\'s own style', () => {
    open(withFeatures(), 'Athletics');
    expect(items()).toEqual(['Normal', 'Advantage', 'Disadvantage', "Add d10 (Dark One's Own Luck, 1 left)", 'The d20 counts as 20 (Stroke of Luck, 1 left)', 'Add d4 (Guidance from Cleo)']);
    const rows = document.querySelector('[data-roll-dice]')!;
    expect(rows.querySelectorAll('[role="menuitem"]')).toHaveLength(3);
    expect(rows.className).toContain('border-t');
    expect(rows.querySelector('button')!.className).toBe(screen.getByRole('menuitem', { name: 'Normal' }).className);
  });

  it('rolls a row at once for the roll the menu was opened on, and closes', () => {
    const rollWithDie = open(withFeatures(), 'Athletics');
    fireEvent.click(screen.getByRole('menuitem', { name: /^Add d10/ }));
    expect(rollWithDie).toHaveBeenCalledWith({ type: 'die', index: 0, name: "Dark One's Own Luck", do: 'add', sides: 10 }, expect.stringMatching(/^1d20/), 'Athletics Check');
    expect(menu()).toBeNull();
  });

  it('offers a save only what fits a save: the d10, not the d20 that counts as 20 or the check\'s granted die', () => {
    open(withFeatures(), /^Dexterity Save/);
    expect(items()).toEqual(['Normal', 'Advantage', 'Disadvantage', "Add d10 (Dark One's Own Luck, 1 left)"]);
  });

  it('lists none for a use spent, and none where the sheet gives no way to roll one', () => {
    open(withFeatures({ featuresAndTraits: [{ ...luck, uses: { max: 1, used: 1, recharge: 'short' } }], grantedDice: undefined }), 'Athletics');
    expect(items()).toEqual(['Normal', 'Advantage', 'Disadvantage']);
    cleanup();
    render(<FifthEditionCharacterView character={withFeatures()} onRoll={vi.fn()} />);
    fireEvent.contextMenu(screen.getByText('Athletics'), at(40, 40));
    expect(items()).toEqual(['Normal', 'Advantage', 'Disadvantage']);
  });

  it('keeps the rows where the campaign suggests, and is only a note where it keeps conditions on rolls by hand: a hint for each kind of row, no row', () => {
    open(withFeatures(), 'Athletics', { automation: { conditionsOnRolls: 'suggest' } });
    expect(items()).toHaveLength(6);
    cleanup();
    open(withFeatures({ featuresAndTraits: [luck, stroke, spare] }), 'Athletics', { automation: { conditionsOnRolls: 'manual' } });
    expect(items()).toEqual(['Normal', 'Advantage', 'Disadvantage']);
    const hints = [
      "Dark One's Own Luck: Add d10 to the roll \\(1 left\\)",
      'Stroke of Luck: The d20 counts as 20 \\(1 left\\)',
      'Guidance from Cleo: Add d4 to the roll',
      'Spare Roll: Roll an extra d20 \\(1 left\\)',
    ];
    for (const hint of hints) expect(screen.getByRole('menu')).toHaveAccessibleDescription(new RegExp(hint));
  });

  it('leaves the menu as it was for a sheet with nothing to add', () => {
    open(fifthEditionCharacter(), 'Athletics');
    expect(items()).toEqual(['Normal', 'Advantage', 'Disadvantage']);
    expect(document.querySelector('[data-roll-dice]')).toBeNull();
  });

  it('draws the rows from the popup alone, each a menu item that closes it', () => {
    const onDie = vi.fn();
    const onClose = vi.fn();
    render(<SheetRollPopup at={at(40, 40)} expression="1d20+2" purpose="Stealth Check" gameSystem="FIFTH_EDITION" onRoll={vi.fn()} dice={[{ key: 'a', label: 'Add d8 (Pool, 3 left)' }]} onDie={onDie} onClose={onClose} />);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Add d8 (Pool, 3 left)' }));
    expect(onDie).toHaveBeenCalledWith('a');
    expect(onClose).toHaveBeenCalled();
  });
});
