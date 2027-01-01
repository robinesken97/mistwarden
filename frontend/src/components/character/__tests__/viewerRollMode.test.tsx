/**
 * Roll mode, in the header of a sheet that rolls at the table: Normal,
 * Advantage or Disadvantage (Fortune and Misfortune in Fantasy d20) for
 * every d20 test a click or a tap rolls on that sheet, until changed.
 *
 * Only a right-click opened the menu that rolls with advantage, and Safari on
 * an iPhone or an iPad makes no right-click, so there was no way to it there.
 * A mode set for a run of rolls also suits a lasting advantage with a mouse.
 * It is held while the sheet is open and starts at Normal each time, so a
 * mode left on is not carried into the next evening unnoticed.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import type { Character, CampaignMembership } from '@/types';
import CharacterSheetViewerModal from '../CharacterSheetViewerModal';
import { fifthEditionCharacter } from '../../character-sheets/fifth-edition/__tests__/fifthEditionFixture';
import { fantasyD20Character } from '../../character-sheets/fantasy-d20/__tests__/fantasyD20Fixture';
import { horrorD100Character } from '../../character-sheets/horror-d100/__tests__/sheetFixture';

const rollDice = vi.fn().mockResolvedValue({ ok: true, id: 'r' });
const emitHitDiceSpend = vi.fn();
let atTheTable = true;

// The new sheet's Attacks group asks the Item Library for its items: these renders have no query client.
vi.mock('@/components/character-sheets/fifth-edition/components/LibraryLink', async (original) => ({ ...(await original<object>()), useLinkedItems: () => ({ linked: [] }) }));
vi.mock('@/hooks/queries', () => ({ useServerConfigQuery: () => ({ data: undefined }), useCampaignItemsQuery: () => ({ data: undefined }), useCampaignSpellsQuery: () => ({ data: undefined }) }));
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: () => undefined }), useOptionalToast: () => undefined }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'owner', platformRole: 'USER' } }) }));
vi.mock('@/contexts/WebSocketContext', () => ({
  useOptionalWebSocket: () => (atTheTable
    ? { socket: { rollDice, emitHitDiceSpend, emitDeathSaveProposalsRequest: vi.fn(), on: vi.fn(), off: vi.fn() } }
    : undefined),
}));
vi.mock('@/services/api', () => ({ api: {} }));

const player = { userId: 'owner', campaignId: 'camp-1', role: 'PLAYER', characterIds: [] } as unknown as CampaignMembership;
const mine = (character: Character): Character => ({ ...character, userId: 'owner', campaignId: 'camp-1' }) as Character;

const spear = { name: 'Spear', attackBonus: 4, damageRoll: '1d6+2', damageType: 'piercing', range: 20, properties: [], notes: '' };
const longsword = { name: 'Longsword', type: 'melee', attackBonus: 7, damageRoll: '1d8+4', damageType: 'slashing' };

function open(character: Character) {
  return render(<CharacterSheetViewerModal character={character} campaignId="camp-1" membership={player} onClose={() => {}} />);
}

const rollMode = () => screen.queryByRole('group', { name: 'Roll mode' });
// The 5E sheet keeps Roll mode in its "..." menu, in a window of its own; the other systems show it in the dialog.
const openSheetMenu = () => fireEvent.click(screen.getByRole('button', { name: 'Sheet menu' }));
function openModes() {
  openSheetMenu();
  fireEvent.click(screen.getByRole('menuitem', { name: /Roll mode/ }));
}
const choose = (label: string) => {
  const inMenu = !rollMode();
  if (inMenu) openModes();
  fireEvent.click(within(rollMode()!).getByRole('button', { name: label }));
  if (inMenu) fireEvent.click(screen.getByRole('button', { name: 'Done' }));
};
/** The head's pill, which says a mode left on and ends it on a press. */
const pill = () => screen.queryByRole('button', { name: /back to Normal/ });
const dexSave = () => screen.getByRole('button', { name: /^Dexterity saving throw/ });
/** Whether the 5E sheet's menu offers Roll mode. */
function menuOffersModes() {
  openSheetMenu();
  return !!screen.queryByRole('menuitem', { name: /Roll mode/ });
}

const rolled = () => rollDice.mock.calls.map((call) => {
  const roll = call[0] as { expression: string; purpose: string };
  return [roll.expression, roll.purpose];
});

beforeEach(() => {
  rollDice.mockClear();
  atTheTable = true;
});

describe('Roll mode on a 5E sheet', () => {
  it('starts at Normal, offering Normal, Advantage and Disadvantage', () => {
    open(mine(fifthEditionCharacter()));
    openModes();

    const modes = within(rollMode()!).getAllByRole('button');
    expect(modes.map((mode) => mode.textContent)).toEqual(['Normal', 'Advantage', 'Disadvantage']);
    expect(within(rollMode()!).getByRole('button', { name: 'Normal' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('rolls every check, save, skill and attack a click makes with advantage, and the log says so', () => {
    open(mine(fifthEditionCharacter({ attacks: [spear] })));

    choose('Advantage');
    fireEvent.click(dexSave());
    fireEvent.click(screen.getByText('Stealth'));
    fireEvent.click(screen.getByRole('button', { name: /^Strength check/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Roll Spear: to hit +4' }));

    expect(rolled()).toEqual([
      ['2d20kh1+0', 'Dexterity Save (Advantage)'],
      ['2d20kh1+0', 'Stealth Check (Advantage)'],
      ['2d20kh1+0', 'Strength Check (Advantage)'],
      ['2d20kh1+4', 'Spear Attack (Advantage)'],
    ]);
  });

  it('stays set for a run of rolls until it is changed', () => {
    open(mine(fifthEditionCharacter()));

    choose('Disadvantage');
    fireEvent.click(dexSave());
    fireEvent.click(dexSave());
    choose('Normal');
    fireEvent.click(dexSave());

    expect(rolled()).toEqual([
      ['2d20kl1+0', 'Dexterity Save (Disadvantage)'],
      ['2d20kl1+0', 'Dexterity Save (Disadvantage)'],
      ['1d20+0', 'Dexterity Save'],
    ]);
  });

  it('leaves damage and a hit die as written', () => {
    open(mine(fifthEditionCharacter({ attacks: [spear] })));

    choose('Advantage');
    fireEvent.click(screen.getByTitle('Click to roll damage: 1d6+2'));
    fireEvent.click(screen.getByRole('button', { name: /Spend one hit die/ }));

    // The hit die is rolled by the server, as its pool writes it: no roll mode, and no roll of the sheet's own.
    expect(rolled()).toEqual([['1d6+2', 'Spear Damage (piercing)']]);
    expect(emitHitDiceSpend).toHaveBeenLastCalledWith(expect.objectContaining({ index: 0, heal: true }));
  });

  it('is said in the head while it is set to anything but Normal, and a press there ends it', () => {
    open(mine(fifthEditionCharacter()));

    expect(pill()).toBeNull();
    choose('Advantage');
    fireEvent.click(pill()!);
    expect(pill()).toBeNull();
    fireEvent.click(dexSave());
    expect(rolled()).toEqual([['1d20+0', 'Dexterity Save']]);
  });

  it("gives way to the roll menu's choice, so the menu's Normal rolls one d20", () => {
    open(mine(fifthEditionCharacter()));

    choose('Advantage');
    fireEvent.contextMenu(dexSave(), { clientX: 40, clientY: 40 });
    // The popup opens on Normal whatever the sheet's Roll mode; its die rolls the mode selected there.
    expect(screen.getByRole('radio', { name: 'Normal' })).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: /^Roll 1d20/ }));

    expect(rolled()).toEqual([['1d20+0', 'Dexterity Save']]);
  });

  it('is Normal again each time a sheet opens', () => {
    const first = open(mine(fifthEditionCharacter()));
    choose('Advantage');
    first.unmount();

    open(mine(fifthEditionCharacter()));
    expect(pill()).toBeNull();
  });
});

describe('where Roll mode sits in the header', () => {
  // jsdom lays nothing out, so the order is read from the document and the
  // placement from the classes. On a phone the control is drawn on a line of
  // its own under the name and the close button; from sm up, in the right
  // column under the close button. Either way it is drawn after the close
  // button, so Tab reaches it after the close button too.
  it('comes after the close button, as it is drawn', () => {
    open(mine(fantasyD20Character()));

    const close = screen.getByRole('button', { name: 'Close dialog' });
    const group = rollMode()!;
    expect(close.compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const header = close.closest('[data-sheet-shell="header"]')!;
    expect(header.className.split(/\s+/)).toEqual(expect.arrayContaining(['grid', 'grid-cols-[minmax(0,1fr)_auto]']));
    expect(group.className.split(/\s+/)).toEqual(expect.arrayContaining(['col-span-2', 'sm:col-span-1', 'sm:col-start-2']));
    // The right column is as wide as Roll mode, so the close button keeps to
    // its end, in the header's corner, and not at its start.
    expect(close.parentElement!.className.split(/\s+/)).toContain('justify-self-end');
  });

});

describe('Roll mode on a Fantasy d20 sheet', () => {
  it('reads Normal, Fortune and Misfortune, and Fortune rolls a strike twice keeping the higher, its damage once', () => {
    open(mine(fantasyD20Character({ strikes: [longsword] })));

    expect(within(rollMode()!).getAllByRole('button').map((mode) => mode.textContent)).toEqual(['Normal', 'Fortune', 'Misfortune']);
    choose('Fortune');
    fireEvent.click(screen.getByText('Longsword'));
    fireEvent.click(screen.getByTitle('Click to roll damage: 1d8+4'));

    expect(rolled()).toEqual([
      ['2d20kh1+7', 'Longsword Strike (Fortune)'],
      ['1d8+4', 'Longsword Damage'],
    ]);
  });

  it('rolls a save and Perception with Misfortune', () => {
    open(mine(fantasyD20Character()));

    choose('Misfortune');
    fireEvent.click(screen.getByText('will'));
    fireEvent.click(screen.getByText('Perception', { selector: 'div' }));

    expect(rolled().map(([expression, purpose]) => [expression.slice(0, 7), purpose])).toEqual([
      ['2d20kl1', 'Will Save (Misfortune)'],
      ['2d20kl1', 'Perception (Misfortune)'],
    ]);
  });
});

describe('where Roll mode is not offered', () => {
  it('on a Horror d100 sheet, whose rolls stay one d100', () => {
    open(mine(horrorD100Character()));

    expect(rollMode()).toBeNull();
    fireEvent.click(screen.getByText('STR'));
    expect(rolled()[0][0]).toBe('1d100');
  });

  it('where the sheet cannot roll: the Characters page has no table', () => {
    atTheTable = false;
    render(<CharacterSheetViewerModal character={fifthEditionCharacter()} onClose={() => {}} />);

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(menuOffersModes()).toBe(false);
  });

  it("on another player's character, which a player may read but not roll for", () => {
    open({ ...fifthEditionCharacter(), userId: 'someone-else', campaignId: 'camp-1' } as Character);

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(menuOffersModes()).toBe(false);
  });
});

describe('the dialog around a sheet', () => {
  // The 5E sheet's window is as wide as its panel; every other system keeps the frame's max-w-6xl.
  it('is a panel\'s width for the 5E sheet alone', () => {
    const fifth = open(mine(fifthEditionCharacter()));
    expect(screen.getByRole('dialog').className).toContain('max-w-[30rem]');
    expect(screen.getByRole('dialog').className).not.toContain('max-w-6xl');
    fifth.unmount();
    for (const other of [fantasyD20Character(), horrorD100Character()]) {
      const view = open(mine(other));
      expect(screen.getByRole('dialog').className).toContain('max-w-6xl');
      expect(screen.getByRole('dialog').className).not.toContain('30rem');
      view.unmount();
    }
  });

  // The 5E dialog has no title bar; its screen-reader title still names it.
  it('names itself for a screen reader through a visually hidden title for the 5E sheet', () => {
    open(mine(fifthEditionCharacter()));
    const dialog = screen.getByRole('dialog');
    const title = document.getElementById(dialog.getAttribute('aria-labelledby')!)!;
    expect(title.closest('.sr-only')).not.toBeNull();
    expect(dialog).toHaveAccessibleName(title.textContent!);
  });
});
