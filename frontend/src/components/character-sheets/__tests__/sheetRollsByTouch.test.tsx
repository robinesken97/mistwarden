/**
 * Advantage and disadvantage from a sheet by touch: press and hold an
 * ability, a save, a skill or an attack for half a second and its roll menu
 * opens there, as a right-click opens it with a mouse.
 *
 * Only a right-click opened the menu, and Safari on an iPhone or an iPad
 * makes none. The press is the map's (hooks/useLongPress.ts, the map's
 * recogniser and numbers), told apart at the sheet's root for every row
 * marked as a d20 test, so the rows carry no handler of their own for it.
 * The hard cases: a press that moves, as a scroll begins, opens nothing and
 * rolls nothing; a long-press never also rolls as the finger lifts; a mouse
 * keeps its click and its right-click as they were.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import WideSheet from '@/test/wideSheet';
import { FantasyD20CharacterView } from '../fantasy-d20/FantasyD20CharacterView';
import { fifthEditionCharacter } from '../fifth-edition/__tests__/fifthEditionFixture';
import { fantasyD20Character } from '../fantasy-d20/__tests__/fantasyD20Fixture';
import { contact, mouse } from '@/test/pointer';

vi.mock('@/hooks/queries', async (actual) => ({
  ...(await actual<typeof import('@/hooks/queries')>()),
  useServerConfigQuery: () => ({ data: undefined }),
  useCampaignItemsQuery: () => ({ data: [] }),
  useCampaignSpellsQuery: () => ({ data: [] }),
}));

const spear = { name: 'Spear', attackBonus: 4, damageRoll: '1d6+2', damageType: 'piercing', range: 20, properties: [], notes: '' };
const longsword = { name: 'Longsword', type: 'melee', attackBonus: 7, damageRoll: '1d8+4', damageType: 'slashing' };

const at = (clientX: number, clientY: number) => ({ clientX, clientY });
const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
// The roll popup (a dialog since the approved mock ctx, 2026-12-14).
const menu = () => screen.queryByRole('dialog');

function fifthEdition(onRoll = vi.fn(), overrides: Record<string, unknown> = {}) {
  render(<WideSheet character={fifthEditionCharacter(overrides)} onRoll={onRoll} />);
  return onRoll;
}

beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }); });
afterEach(() => { vi.useRealTimers(); });

describe('press and hold a stat', () => {
  it('opens its roll menu at half a second, where the finger is', () => {
    fifthEdition();
    const finger = contact('touch', 1);

    finger.down(screen.getByRole('button', { name: /^Dexterity saving throw/ }), at(40, 20));
    wait(499);
    expect(menu()).toBeNull();
    wait(1);

    expect(screen.getByRole('dialog', { name: 'Dexterity Save' })).toHaveStyle({ left: '40px', top: '20px' });
  });

  it('never also rolls the stat as the finger lifts, and the menu stays open for a tap', () => {
    const onRoll = fifthEdition();
    const finger = contact('touch', 1);

    finger.down(screen.getByRole('button', { name: /^Dexterity saving throw/ }), at(40, 20));
    wait(500);
    finger.up(screen.getByRole('button', { name: /^Dexterity saving throw/ }), at(40, 20));
    fireEvent.mouseDown(screen.getByRole('button', { name: /^Dexterity saving throw/ }));
    fireEvent.click(screen.getByRole('button', { name: /^Dexterity saving throw/ }), { detail: 1 });

    expect(onRoll).not.toHaveBeenCalled();
    expect(menu()).toBeInTheDocument();

    const advantage = screen.getByRole('radio', { name: 'Advantage' });
    contact('touch', 2).down(advantage, at(60, 50));
    contact('touch', 2).up(advantage, at(60, 50));
    fireEvent.click(advantage, { detail: 1 });
    expect(onRoll).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /^Roll 1d20/ }), { detail: 1 });

    expect(onRoll).toHaveBeenCalledTimes(1);
    expect(onRoll).toHaveBeenCalledWith('2d20kh1+0', 'Dexterity Save (Advantage)');
  });

  it('opens nothing and rolls nothing when the finger moves 8 pixels, as a scroll begins', () => {
    const onRoll = fifthEdition();
    const finger = contact('touch', 1);

    finger.down(screen.getByText('Stealth'), at(40, 100));
    finger.move(screen.getByText('Stealth'), at(40, 108));
    wait(1000);
    finger.up(screen.getByText('Stealth'), at(40, 140));

    expect(menu()).toBeNull();
    expect(onRoll).not.toHaveBeenCalled();
  });

  it('opens nothing when the browser takes the finger to scroll', () => {
    const onRoll = fifthEdition();
    const finger = contact('touch', 1);

    finger.down(screen.getByText('Stealth'), at(40, 100));
    wait(200);
    finger.cancel(screen.getByText('Stealth'));
    wait(1000);

    expect(menu()).toBeNull();
    expect(onRoll).not.toHaveBeenCalled();
  });

  it('opens the menu of a skill, an ability and an attack too', () => {
    fifthEdition(vi.fn(), { attacks: [spear] });

    // The attack's roll is its die button (ride mock: the die left of the bonus), found by its name. The stored spear comes first; the sheet's own unarmed strike row has a To hit button too.
    const target = (text: string | RegExp) => (text instanceof RegExp ? screen.getAllByRole('button', { name: text })[0] : screen.getAllByText(text)[0]);
    const hold = (text: string | RegExp, pointerId: number) => {
      const finger = contact('touch', pointerId);
      finger.down(target(text), at(40, 20));
      wait(500);
      finger.up(target(text), at(40, 20));
      const name = screen.getByRole('dialog').getAttribute('aria-label');
      fireEvent.pointerDown(document.body);
      return name;
    };

    expect(hold('Stealth', 1)).toBe('Stealth Check');
    expect(hold(/^Strength check/, 2)).toBe('Strength Check');
    expect(hold(/^Roll Spear: to hit/, 3)).toBe('Spear Attack');
  });

  it('opens once when Android sends its own long-press first, and the timer adds nothing', () => {
    fifthEdition();
    const finger = contact('touch', 1);

    finger.down(screen.getByRole('button', { name: /^Dexterity saving throw/ }), at(40, 20));
    wait(300);
    const unhandled = fireEvent.contextMenu(screen.getByRole('button', { name: /^Dexterity saving throw/ }), at(41, 21));
    wait(700);

    expect(unhandled).toBe(false);
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(screen.getByRole('dialog')).toHaveStyle({ left: '41px', top: '21px' });
  });

  it('opens Fortune and Misfortune on a Fantasy d20 strike', () => {
    render(<FantasyD20CharacterView character={fantasyD20Character({ strikes: [longsword] })} onRoll={vi.fn()} />);
    const finger = contact('touch', 1);

    finger.down(screen.getByText('Longsword'), at(40, 20));
    wait(500);

    expect(screen.getByRole('dialog', { name: 'Longsword Strike' })).toBeInTheDocument();
    expect(screen.getAllByRole('radio').map((item) => item.textContent)).toEqual(['Misfortune', 'Normal', 'Fortune']);
  });
});

describe('away from the stats', () => {
  it('a press held on a heading opens nothing, and the next tap on a stat rolls it', () => {
    const onRoll = fifthEdition();
    const finger = contact('touch', 1);

    finger.down(screen.getByRole('heading', { name: /^Skills/ }), at(40, 5));
    wait(1000);
    finger.up(screen.getByRole('heading', { name: /^Skills/ }), at(40, 5));
    fireEvent.click(screen.getByRole('button', { name: /^Dexterity saving throw/ }), { detail: 1 });

    expect(menu()).toBeNull();
    expect(onRoll).toHaveBeenCalledWith('1d20+0', 'Dexterity Save');
  });

  it("leaves Android's own long-press there to the browser", () => {
    fifthEdition();
    contact('touch', 1).down(screen.getByRole('heading', { name: /^Skills/ }), at(40, 5));

    expect(fireEvent.contextMenu(screen.getByRole('heading', { name: /^Skills/ }), at(40, 5))).toBe(true);
    expect(menu()).toBeNull();
  });

  it('a sheet that cannot roll opens nothing', () => {
    render(<WideSheet character={fifthEditionCharacter()} />);

    contact('touch', 1).down(screen.getByRole('group', { name: /^Dexterity saving throw/ }), at(40, 20));
    wait(1000);

    expect(menu()).toBeNull();
  });
});

describe('with a mouse, as before', () => {
  it('a click rolls, holding the button opens nothing, and a right-click opens the menu', () => {
    const onRoll = fifthEdition();

    mouse.down(screen.getByRole('button', { name: /^Dexterity saving throw/ }), at(40, 20));
    wait(1000);
    mouse.up(screen.getByRole('button', { name: /^Dexterity saving throw/ }), at(40, 20));
    fireEvent.click(screen.getByRole('button', { name: /^Dexterity saving throw/ }), { detail: 1 });
    expect(menu()).toBeNull();
    expect(onRoll).toHaveBeenCalledWith('1d20+0', 'Dexterity Save');

    expect(fireEvent.contextMenu(screen.getByRole('button', { name: /^Dexterity saving throw/ }), at(40, 20))).toBe(false);
    expect(screen.getByRole('dialog', { name: 'Dexterity Save' })).toBeInTheDocument();
  });
});

describe('the rows', () => {
  it('say how they roll, and take no text selection or iOS callout under a held finger', () => {
    fifthEdition();

    const save = screen.getByRole('button', { name: /^Dexterity saving throw/ }).closest('[data-roll]');
    // The parts of the bonus show in the styled hover tip (RollPartsTip), so there is no native title on it.
    expect(save?.getAttribute('title')).toBeNull();
    expect(save?.getAttribute('data-roll-parts')).toContain('Dexterity');
    expect(save?.className.split(/\s+/)).toEqual(expect.arrayContaining(['select-none', '[-webkit-touch-callout:none]']));
    for (const row of document.querySelectorAll('[data-roll]')) {
      expect(row.className.split(/\s+/), row.getAttribute('aria-label') ?? row.textContent!).toEqual(expect.arrayContaining(['select-none', '[-webkit-touch-callout:none]']));
      if (row.hasAttribute('data-roll-parts')) continue;
      expect(row.getAttribute('title')).toMatch(/(^|\n)Click: roll {2}\| {2}Right-click or press and hold: /);
    }
    expect(document.querySelectorAll('[data-roll]').length).toBeGreaterThanOrEqual(6 + 6 + 18);
  });
});

describe('the Situation switches of the roll popup (5E)', () => {
  it('a frightened character\'s attack: fear source in sight, prone target near or far, each a switch the die rolls with', () => {
    const onRoll = fifthEdition(vi.fn(), { conditions: ['frightened'], attacks: [spear] });
    fireEvent.contextMenu(screen.getAllByRole('button', { name: 'Roll Spear: to hit +4' })[0], at(40, 20));
    expect(screen.getAllByRole('switch').map((item) => item.getAttribute('aria-label'))).toEqual(
      ['Fear source in sight', 'Prone target within 5 ft', 'Prone target farther'],
    );
    fireEvent.click(screen.getByRole('switch', { name: 'Fear source in sight' }));
    expect(onRoll).not.toHaveBeenCalled();
    expect(screen.getByRole('radio', { name: 'Disadvantage' })).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: /^Roll 1d20/ }));
    expect(onRoll).toHaveBeenLastCalledWith('2d20kl1+4', 'Spear Attack (Disadvantage: Frightened)');
    expect(menu()).toBeNull();
  });

  it('a prone target within 5 ft is advantage, the two prone rows are one choice, and a save offers none', () => {
    const onRoll = fifthEdition(vi.fn(), { attacks: [spear] });
    fireEvent.contextMenu(screen.getAllByRole('button', { name: 'Roll Spear: to hit +4' })[0], at(40, 20));
    fireEvent.click(screen.getByRole('switch', { name: 'Prone target farther' }));
    fireEvent.click(screen.getByRole('switch', { name: /^Prone target within 5/ }));
    expect(screen.getByRole('switch', { name: 'Prone target farther' })).not.toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: /^Roll 1d20/ }));
    expect(onRoll).toHaveBeenLastCalledWith('2d20kh1+4', 'Spear Attack (Advantage: Target prone)');
    fireEvent.contextMenu(screen.getByRole('button', { name: /^Dexterity saving throw/ }), at(40, 20));
    expect(screen.queryByRole('switch', { name: /Prone|Fear/ })).toBeNull();
  });
});
