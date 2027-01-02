/**
 * A sheet's roll menu: Normal, Advantage and Disadvantage for one d20 test,
 * Fortune and Misfortune on a Fantasy d20 sheet, opened over the stat. Since
 * the approved mock ctx (2026-12-14) the modes are segments and the die rolls
 * in the one selected.
 *
 * The 5E and Fantasy d20 sheets each drew a copy of it. It ran off the
 * right or the bottom of the screen when opened near either edge, Escape
 * closed the whole sheet under it, and it closed on a mousedown anywhere
 * else, which iOS sends as the finger of a long-press lifts.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import type { Character, CampaignMembership } from '@/types';
import WideSheet from '@/test/wideSheet';
import { FantasyD20CharacterView } from '../fantasy-d20/FantasyD20CharacterView';
import { fifthEditionCharacter } from '../fifth-edition/__tests__/fifthEditionFixture';
import { fantasyD20Character } from '../fantasy-d20/__tests__/fantasyD20Fixture';
import { placeRollPopup, SheetRollPopup } from '../SheetRollPopup';
import CharacterSheetViewerModal from '../../character/CharacterSheetViewerModal';
import { inQueryClient } from '../../character/__tests__/queryClient';
import { useGameStore } from '@/stores/gameStore';
import type { EffectView } from '@/types/effects';

const rollDice = vi.fn().mockResolvedValue({ ok: true, id: 'r' });

vi.mock('@/hooks/queries', async (actual) => ({
  ...(await actual<object>()),
  useServerConfigQuery: () => ({ data: undefined }),
  useCampaignItemsQuery: () => ({ data: undefined }),
  useCampaignSpellsQuery: () => ({ data: undefined }),
}));
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: () => undefined }), useOptionalToast: () => undefined }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'owner', platformRole: 'USER' } }) }));
vi.mock('@/contexts/WebSocketContext', () => ({
  useOptionalWebSocket: () => ({ socket: { rollDice, emitHitDiceSpend: vi.fn(), emitDeathSaveProposalsRequest: vi.fn(), on: vi.fn(), off: vi.fn() } }),
}));
vi.mock('@/services/api', () => ({ api: {} }));

const at = (clientX: number, clientY: number) => ({ clientX, clientY });
const popup = (name?: string) => (name ? screen.queryByRole('dialog', { name }) : document.querySelector<HTMLElement>('[role="dialog"].fixed'));
const segments = () => screen.getAllByRole('radio').map((item) => item.textContent);
const die = () => screen.getByRole('button', { name: /^Roll 1d20/ });

afterEach(() => { vi.restoreAllMocks(); });

describe('on a 5E sheet', () => {
  it('offers Disadvantage, Normal and Advantage for a save, named after it, and the die rolls the one selected', () => {
    const onRoll = vi.fn();
    render(<WideSheet character={fifthEditionCharacter()} onRoll={onRoll} />);

    fireEvent.contextMenu(screen.getByRole('button', { name: /^Dexterity saving throw/ }), at(40, 40));

    expect(popup('Dexterity Save')).toBeInTheDocument();
    expect(segments()).toEqual(['Disadvantage', 'Normal', 'Advantage']);
    expect(screen.getByRole('radio', { name: 'Normal' })).toBeChecked();
    fireEvent.click(screen.getByRole('radio', { name: 'Advantage' }));
    expect(onRoll).not.toHaveBeenCalled();
    // Two d20 at the head and the formula says so (mock ctx 8).
    expect(die()).toHaveAccessibleName('Roll 1d20 + 0 with advantage');
    expect(screen.getByText('higher counts')).toBeInTheDocument();
    fireEvent.click(die());
    expect(onRoll).toHaveBeenCalledWith('2d20kh1+0', 'Dexterity Save (Advantage)');
    expect(popup()).toBeNull();
  });

  it('shows how the bonus is made up under the formula, as the popup\'s description', () => {
    render(<WideSheet character={fifthEditionCharacter()} onRoll={vi.fn()} />);
    fireEvent.contextMenu(screen.getByText('Stealth'), at(40, 40));

    expect(popup('Stealth Check')).toHaveAccessibleDescription(/^Dexterity [+-]\d+.* = [+-]\d+$/);
  });

  it('heads the popup with the die of the roll left of its formula, and the die rolls Normal as the stat is and closes', () => {
    const onRoll = vi.fn();
    render(<WideSheet character={fifthEditionCharacter()} onRoll={onRoll} />);

    fireEvent.contextMenu(screen.getByText('Stealth'), at(40, 40));
    const button = screen.getByRole('button', { name: /^Roll 1d20 [+-] \d+$/ });
    expect(button.nextElementSibling).toHaveTextContent(/^1d20 [+-] \d+/);
    fireEvent.click(button);

    expect(onRoll).toHaveBeenCalledWith('1d20+0', 'Stealth Check');
    expect(popup()).toBeNull();
  });

  it('opens over an ability and an attack too', () => {
    const attack = { name: 'Spear', attackBonus: 4, damageRoll: '1d6+2', damageType: 'piercing', range: 20, properties: [], notes: '' };
    const onRoll = vi.fn();
    render(<WideSheet character={fifthEditionCharacter({ attacks: [attack] })} onRoll={onRoll} />);

    fireEvent.contextMenu(screen.getByRole('button', { name: /^Strength (check )?[+-]/ }), at(40, 40));
    expect(popup('Strength Check')).toBeInTheDocument();
    fireEvent.pointerDown(document.body);
    fireEvent.contextMenu(screen.getByRole('button', { name: 'Roll Spear: to hit +4' }), at(40, 40));
    fireEvent.click(screen.getByRole('radio', { name: 'Disadvantage' }));
    fireEvent.click(screen.getByRole('button', { name: /^Roll 1d20 \+ 4/ }));

    expect(onRoll).toHaveBeenCalledWith('2d20kl1+4', 'Spear Attack (Disadvantage)');
  });

  it('selects the mode the character\'s conditions give an attack, says why, and a tap on another overrules it', () => {
    const attack = { name: 'Spear', attackBonus: 4, damageRoll: '1d6+2', damageType: 'piercing', range: 20, properties: [], notes: '' };
    const onRoll = vi.fn();
    render(<WideSheet character={fifthEditionCharacter({ attacks: [attack], conditions: ['poisoned'] })} onRoll={onRoll} />);

    fireEvent.contextMenu(screen.getByRole('button', { name: 'Roll Spear: to hit +4' }), at(40, 40));
    expect(screen.getByRole('radio', { name: 'Disadvantage' })).toBeChecked();
    expect(screen.getByText(/^Disadvantage: Poisoned\./)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'Normal' }));
    expect(screen.getByText(/^The rules say Disadvantage: Poisoned\. Your choice counts\./)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Roll 1d20 \+ 4$/ }));

    expect(onRoll).toHaveBeenCalledWith('1d20+4', 'Spear Attack');
  });
});

describe('the menu\'s die rolls what a click rolls (Auto)', () => {
  afterEach(() => useGameStore.setState({ effects: [] }));

  it('a skill check with a skill-keyed advantage: selected in the menu, and the die rolls as the click does', () => {
    const character = fifthEditionCharacter();
    const effect = {
      id: 'e1', targetCharacterId: character.id, remainingRounds: null, pending: false, concentration: false, canEnd: true, canAccept: false,
      effect: { name: 'Sneaky', source: { kind: 'spell', name: 'Sneaky' }, modifiers: [{ kind: 'roll', on: { kind: 'check', ability: 'dex', skill: 'stealth' }, mode: 'adv' }] },
    } as unknown as EffectView;
    useGameStore.setState({ effects: [effect] });
    const onRoll = vi.fn();
    render(<WideSheet character={character} onRoll={onRoll} />);

    fireEvent.click(screen.getByText('Stealth'));
    const clicked = onRoll.mock.calls[0];
    expect(clicked[0]).toMatch(/^2d20kh1/);
    fireEvent.contextMenu(screen.getByText('Stealth'), at(40, 40));
    expect(screen.getByRole('radio', { name: 'Advantage' })).toBeChecked();
    fireEvent.click(die());
    expect(onRoll.mock.calls[1]).toEqual(clicked);
  });
});

describe('on a Fantasy d20 sheet', () => {
  it('offers Misfortune, Normal and Fortune, and rolls Misfortune twice keeping the lower', () => {
    const onRoll = vi.fn();
    render(<FantasyD20CharacterView character={fantasyD20Character()} onRoll={onRoll} />);

    fireEvent.contextMenu(screen.getByText('Perception', { selector: 'div' }), at(40, 40));

    expect(popup('Perception')).toBeInTheDocument();
    expect(segments()).toEqual(['Misfortune', 'Normal', 'Fortune']);
    fireEvent.click(screen.getByRole('radio', { name: 'Misfortune' }));
    fireEvent.click(die());
    expect(onRoll).toHaveBeenCalledTimes(1);
    expect(onRoll.mock.calls[0][0]).toMatch(/^2d20kl1/);
    expect(onRoll.mock.calls[0][1]).toBe('Perception (Misfortune)');
  });
});

describe('closing it', () => {
  it('closes on a press anywhere else, by finger, pen or mouse', () => {
    render(<WideSheet character={fifthEditionCharacter()} onRoll={vi.fn()} />);

    fireEvent.contextMenu(screen.getByRole('button', { name: /^Dexterity saving throw/ }), at(40, 40));
    expect(popup()).toBeInTheDocument();
    fireEvent.pointerDown(screen.getByText('Saves'), { pointerType: 'touch' });

    expect(popup()).toBeNull();
  });

  it('stays open on a mousedown with no press, as iOS sends when a long-press lifts', () => {
    render(<WideSheet character={fifthEditionCharacter()} onRoll={vi.fn()} />);

    fireEvent.contextMenu(screen.getByRole('button', { name: /^Dexterity saving throw/ }), at(40, 40));
    fireEvent.mouseDown(screen.getByText('Saves'));

    expect(popup()).toBeInTheDocument();
  });

  it('stays open on a press inside it, and in an open menu of its own drawn on the body', () => {
    render(<WideSheet character={fifthEditionCharacter()} onRoll={vi.fn()} />);

    fireEvent.contextMenu(screen.getByRole('button', { name: /^Dexterity saving throw/ }), at(40, 40));
    fireEvent.pointerDown(screen.getByRole('radio', { name: 'Normal' }));
    expect(popup()).toBeInTheDocument();

    const menu = document.createElement('div');
    menu.setAttribute('data-select-menu', '');
    document.body.appendChild(menu);
    fireEvent.pointerDown(menu);
    expect(popup()).toBeInTheDocument();
    menu.remove();
  });

  it('closes on Escape, and the sheet under it stays open', async () => {
    const character = { ...fifthEditionCharacter(), userId: 'owner' } as Character;
    const membership = { userId: 'owner', campaignId: 'camp-1', role: 'PLAYER', characterIds: [] } as unknown as CampaignMembership;
    const onClose = vi.fn();
    render(<CharacterSheetViewerModal character={character} campaignId="camp-1" membership={membership} onClose={onClose} />, inQueryClient);

    fireEvent.contextMenu(screen.getByRole('button', { name: /^Dexterity saving throw/ }), at(40, 40));
    await waitFor(() => expect(die()).toHaveFocus());
    expect(popup('Dexterity Save')).not.toBeNull();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });

    expect(popup('Dexterity Save')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
});

describe('from the keyboard', () => {
  it('takes the focus on the die, and the arrows move the selected mode', async () => {
    render(<WideSheet character={fifthEditionCharacter()} onRoll={vi.fn()} />);

    fireEvent.contextMenu(screen.getByRole('button', { name: /^Dexterity saving throw/ }), at(40, 40));
    await waitFor(() => expect(die()).toHaveFocus());
    const normal = screen.getByRole('radio', { name: 'Normal' });
    fireEvent.keyDown(normal, { key: 'ArrowRight' });
    expect(screen.getByRole('radio', { name: 'Advantage' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Advantage' })).toHaveFocus();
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
    render(<WideSheet character={fifthEditionCharacter()} onRoll={vi.fn()} />);

    fireEvent.contextMenu(screen.getByRole('button', { name: /^Dexterity saving throw/ }), at(300, 600));

    expect(popup()).toHaveStyle({ left: '120px', top: '450px' });
  });

  it('has controls a finger can hit on a touch screen', () => {
    render(<WideSheet character={fifthEditionCharacter()} onRoll={vi.fn()} />);

    fireEvent.contextMenu(screen.getByRole('button', { name: /^Dexterity saving throw/ }), at(40, 40));

    // The die button is 44 px square at every size, the segments 44 px high on a touch screen.
    expect(die().className.split(/\s+/)).toContain('size-11');
    for (const radio of screen.getAllByRole('radio')) expect(radio.className.split(/\s+/)).toContain('pointer-coarse:h-11');
  });
});

// The panel library takes a press in a divider's strip whenever the pressed
// element is inside its group ([data-group]), so this popup is drawn on the
// body, as the map's, the roster's and the tracker's menus are.
describe('where it is drawn', () => {
  it('is on the body, outside the panel group it is opened from', () => {
    render(
      <div data-group>
        <SheetRollPopup at={at(40, 40)} expression="1d20+2" purpose="Stealth Check" gameSystem="FIFTH_EDITION" onRoll={vi.fn()} onClose={vi.fn()} />
      </div>,
    );

    const shown = popup('Stealth Check')!;
    expect(shown.closest('[data-group]')).toBeNull();
    expect(shown.parentElement).toBe(document.body);
  });
});

describe('what a feature can add to the roll (Mistwarden, 2026-12-13)', () => {
  const luck = { name: "Dark One's Own Luck", description: '', uses: { max: 1, used: 0, recharge: 'short' }, die: { do: 'add', on: ['check', 'save'], die: 10, whose: 'own' } };
  const stroke = { name: 'Stroke of Luck', description: '', uses: { max: 1, used: 0, recharge: 'short' }, die: { do: 'set20', on: ['check'], whose: 'own' } };
  const spare = { name: 'Spare Roll', description: '', uses: { max: 2, used: 1, recharge: 'long' }, reroll: { type: 'extraD20', on: ['check', 'save'] } };
  const withFeatures = (rules: Record<string, unknown> = {}) => fifthEditionCharacter({ featuresAndTraits: [luck, stroke], grantedDice: [{ die: 4, from: 'Cleo', featureName: 'Guidance', on: ['check'] }], ...rules });
  const open = (character: Character, name: RegExp | string, rollRules?: Record<string, unknown>, onDropDie?: () => void) => {
    const rollWithDie = vi.fn();
    render(<WideSheet character={character} onRoll={vi.fn()} rollWithDie={rollWithDie} rollRules={rollRules} onDropDie={onDropDie} />);
    fireEvent.contextMenu(typeof name === 'string' ? screen.getByText(name) : screen.getByRole('button', { name }), at(40, 40));
    return rollWithDie;
  };
  const rows = () => [...document.querySelectorAll('[data-roll-dice] button')].map((b) => b.textContent);

  it('lists one row per feature, granted die and d20 that counts as 20 under Feature dice, each with its die', () => {
    open(withFeatures(), 'Athletics');
    expect(rows()).toEqual(["Add d10 (Dark One's Own Luck, 1 left)", 'The d20 counts as 20 (Stroke of Luck, 1 left)', 'Add d4 (Guidance from Cleo)']);
    const block = document.querySelector('[data-roll-dice]')!;
    expect(block).toHaveTextContent('Feature dice');
  });

  it('rolls a row at once for the roll the menu was opened on, and closes', () => {
    const rollWithDie = open(withFeatures(), 'Athletics');
    fireEvent.click(screen.getByRole('button', { name: /^Add d10/ }));
    expect(rollWithDie).toHaveBeenCalledWith({ type: 'die', index: 0, name: "Dark One's Own Luck", do: 'add', sides: 10 }, expect.stringMatching(/^1d20/), 'Athletics Check');
    expect(popup()).toBeNull();
  });

  it('offers a save only what fits a save: the d10, not the d20 that counts as 20 or the check\'s granted die', () => {
    open(withFeatures(), /^Dexterity saving throw/);
    expect(rows()).toEqual(["Add d10 (Dark One's Own Luck, 1 left)"]);
  });

  it('lists none for a use spent, and none where the sheet gives no way to roll one', () => {
    open(withFeatures({ featuresAndTraits: [{ ...luck, uses: { max: 1, used: 1, recharge: 'short' } }], grantedDice: undefined }), 'Athletics');
    expect(rows()).toEqual([]);
    cleanup();
    render(<WideSheet character={withFeatures()} onRoll={vi.fn()} />);
    fireEvent.contextMenu(screen.getByText('Athletics'), at(40, 40));
    expect(rows()).toEqual([]);
  });

  it('keeps the rows where the campaign suggests, and is only a note where it keeps conditions on rolls by hand: a hint for each kind of row, no row', () => {
    open(withFeatures(), 'Athletics', { automation: { conditionsOnRolls: 'suggest' } });
    expect(rows()).toHaveLength(3);
    cleanup();
    open(withFeatures({ featuresAndTraits: [luck, stroke, spare] }), 'Athletics', { automation: { conditionsOnRolls: 'manual' } });
    expect(rows()).toEqual([]);
    const hints = [
      "Dark One's Own Luck: Add d10 to the roll \\(1 left\\)",
      'Stroke of Luck: The d20 counts as 20 \\(1 left\\)',
      'Guidance from Cleo: Add d4 to the roll',
      'Spare Roll: Roll an extra d20 \\(1 left\\)',
    ];
    for (const hint of hints) expect(popup()).toHaveAccessibleDescription(new RegExp(hint));
  });

  it('still gives up a held die where conditions on rolls are kept by hand, and rolls none', () => {
    const onDropDie = vi.fn();
    open(withFeatures(), 'Athletics', { automation: { conditionsOnRolls: 'manual' } }, onDropDie);
    expect(rows()).toEqual(['']); // the X alone: the die's row is no button
    expect(document.querySelector('[data-roll-dice]')).toHaveTextContent('Roll it at the table. The X removes it.Add d4 (Guidance from Cleo)');
    fireEvent.click(screen.getByRole('button', { name: 'Remove the d4 (Guidance from Cleo)' }));
    expect(onDropDie).toHaveBeenCalledWith(expect.objectContaining({ die: 4, from: 'Cleo', index: 0 }));
  });

  it('takes the second click of a double click on the X for no second die', () => {
    const onDropDie = vi.fn();
    open(withFeatures(), 'Athletics', undefined, onDropDie);
    const x = screen.getByRole('button', { name: 'Remove the d4 (Guidance from Cleo)' });
    fireEvent.click(x, { detail: 1 });
    fireEvent.click(x, { detail: 2 });
    expect(onDropDie).toHaveBeenCalledTimes(1);
  });

  it('leaves the popup as it was for a sheet with nothing to add', () => {
    open(fifthEditionCharacter(), 'Athletics');
    expect(document.querySelector('[data-roll-dice]')).toBeNull();
  });

  it('draws the rows from the popup alone, each a button that closes it', () => {
    const onDie = vi.fn();
    const onClose = vi.fn();
    render(<SheetRollPopup at={at(40, 40)} expression="1d20+2" purpose="Stealth Check" gameSystem="FIFTH_EDITION" onRoll={vi.fn()} dice={[{ key: 'a', label: 'Add d8 (Pool, 3 left)' }]} onDie={onDie} onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add d8 (Pool, 3 left)' }));
    expect(onDie).toHaveBeenCalledWith('a');
    expect(onClose).toHaveBeenCalled();
  });

  it('draws a die rolled already as the die it is, and says what a press does', () => {
    const faces = (rolled?: { sides: number; value: number; group: string }) => {
      const { unmount } = render(<SheetRollPopup at={at(40, 40)} expression="1d20+2" purpose="Dexterity Save" gameSystem="FIFTH_EDITION" onRoll={vi.fn()}
        dice={[{ key: 'a', label: 'Add 4', rolled }]} onDie={vi.fn()} onClose={vi.fn()} />);
      expect(screen.getByText('Press a die to roll this save with it.')).toBeInTheDocument();
      const drawn = screen.getByRole('button', { name: /^Add 4/ }).closest('.row')!.querySelector('svg')!.outerHTML;
      unmount();
      return drawn;
    };
    expect(faces({ sides: 6, value: 4, group: 'Test Gift, rolled ahead' })).toContain('d6-4');
    expect(faces()).not.toContain('d6-4');
  });

  it('gives up a held die without a roll, on its row alone', () => {
    const onDropDie = vi.fn();
    const onClose = vi.fn();
    render(<SheetRollPopup at={at(40, 40)} expression="1d20+2" purpose="Stealth Check" gameSystem="FIFTH_EDITION" onRoll={vi.fn()}
      dice={[{ key: 'a', label: 'Add d8 (Pool, 3 left)' }, { key: 'granted-0', label: 'Add d4 (Guidance from Cleo)', drop: 'Remove the d4 (Guidance from Cleo)' }]} onDie={vi.fn()} onDropDie={onDropDie} onClose={onClose} />);
    expect(screen.getAllByRole('button', { name: /^Remove/ })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Remove the d4 (Guidance from Cleo)' }));
    expect(onDropDie).toHaveBeenCalledWith('granted-0');
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('the head', () => {
  it('leaves out a note that has its own switch under Situation, and keeps the others', () => {
    const note = (label: string, text: string) => ({ term: { kind: 'feature' as const, label, amount: 0 }, text });
    render(<SheetRollPopup at={at(40, 40)} expression="1d20+2" purpose="Survival Check" gameSystem="FIFTH_EDITION" onRoll={vi.fn()} onClose={vi.fn()} breakdown="Survival"
      workings={{ terms: [], hints: [], notes: [note('Favored Enemy', 'Advantage to track'), note('Keen Smell', 'Advantage by smell')] }}
      rules={{ kind: 'check', automation: 'auto', frightened: false, offers: [{ key: 'k', name: 'Favored Enemy', text: 'to track', does: 'adv', plus: 0 }], roll: () => ({ expression: '1d20+2', mode: 'normal', reasons: [] } as never) }} />);
    expect(screen.queryByText('Advantage to track')).toBeNull();
    expect(screen.getByText('Advantage by smell')).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Favored Enemy' })).not.toBeChecked();
  });

  it.each(['Dexterity Save', 'Stealth Check', 'Shortsword Attack', 'Initiative'])('shows the symbol of %s in a dialog head', (purpose) => {
    render(<SheetRollPopup at={at(40, 40)} expression="1d20+2" purpose={purpose} gameSystem="FIFTH_EDITION" onRoll={vi.fn()} onClose={vi.fn()} />);
    const head = popup(purpose)!.querySelector('[data-modal-head]')!;
    expect(head.querySelector('[data-title-tile] > svg, [data-title-tile] > [data-symbol]')).not.toBeNull();
    expect(head).toHaveTextContent(purpose);
  });
});
