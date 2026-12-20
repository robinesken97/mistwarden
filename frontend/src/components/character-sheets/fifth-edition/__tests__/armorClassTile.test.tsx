// Added for Mistwarden on 2026-12-12.
/** The Armor Class and Speed tiles: computed or manual, the breakdown on tap, and Use computed. */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FifthEditionCharacterView } from '../FifthEditionCharacterView';
import type { SheetLive } from '../sheetLive';
import { fifthEditionCharacter } from './fifthEditionFixture';

const armor = [
  { name: 'Leather armor', equipped: true, armor: { kind: 'light', base: 11 } },
  { name: 'Shield', equipped: true, armor: { kind: 'shield', base: 2 } },
];
const dex2 = { dexterity: { score: 14, modifier: 2 } };
const withDex = (over: Record<string, unknown>) => {
  const c = fifthEditionCharacter(over);
  const data = c.data as Record<string, unknown>;
  data.stats = { ...(data.stats as object), ...dex2 };
  return c;
};
// AC and HP are the words on the tiles (rules §5); the full names are in the tooltip and the accessible name.
const SHOWN: Record<string, string> = { 'Armor Class': 'AC', 'Hit Points': 'HP' };
const tile = (label: string) => screen.getByText(SHOWN[label] ?? label, { selector: '[data-tile-label] span' }).closest('[data-tile-label]')!.parentElement as HTMLElement;
const live = (): SheetLive => ({ followSheet: vi.fn() } as unknown as SheetLive);

describe('Armor Class tile', () => {
  it('says computed and opens the breakdown on tap', async () => {
    render(<FifthEditionCharacterView character={withDex({ inventory: armor, armorClass: 15, acMode: 'computed' })} />);
    expect(within(tile('Armor Class')).getByText('15')).toBeTruthy();
    // Worked out and complete is the normal case: no flag, no words.
    expect(tile('Armor Class').querySelector('[data-tile-flag]')).toBeNull();
    await userEvent.click(tile('Armor Class'));
    expect(screen.getByRole('group', { name: 'How Armor Class is worked out' }).textContent).toContain('Armor Class 15');
    // In the app's own box (with Done): the stat's symbol and figure first, the armor as the base without a plus, its library symbol, then what is added.
    const panel = screen.getByRole('group', { name: 'How Armor Class is worked out' });
    expect(within(panel).getByRole('button', { name: 'Done' })).toBeTruthy();
    const amounts = [...panel.querySelectorAll('[data-term-amount]')].map((el) => el.textContent);
    expect(amounts).toEqual(['11', '+2', '+2']);
    expect(panel.querySelector('[data-term="item"] [style*="mask-image"]')).not.toBeNull();
  });

  it('shows a typed number that differs as manual with the computed one, and offers Use computed only to an editor', async () => {
    const character = withDex({ inventory: armor, armorClass: 18 });
    const { unmount } = render(<FifthEditionCharacterView character={character} />);
    expect(within(tile('Armor Class')).getByText('18')).toBeTruthy();
    expect(tile('Armor Class').getAttribute('aria-label')).toContain('Typed by hand. Worked out: 15.');
    expect(tile('Armor Class').querySelector('[data-tile-flag="manual"]')).not.toBeNull();
    await userEvent.click(tile('Armor Class'));
    expect(screen.queryByRole('button', { name: /Use computed/ })).toBeNull();
    unmount();

    const l = live();
    render(<FifthEditionCharacterView character={character} live={l} />);
    await userEvent.click(tile('Armor Class'));
    await userEvent.click(screen.getByRole('button', { name: 'Use computed 15' }));
    expect(l.followSheet).toHaveBeenCalledWith('armorClass');
  });
});

describe('armor in use without armor data', () => {
  const chain = [{ name: 'Mithral Armor', equipped: true, notes: 'AC 16, Heavy Armor' }];

  it('keeps a typed number, offers no Use computed, and says why', async () => {
    render(<FifthEditionCharacterView character={withDex({ inventory: chain, armorClass: 16 })} live={live()} />);
    expect(tile('Armor Class').getAttribute('aria-label')).toContain('Typed by hand. Armor data is missing, so it cannot be worked out.');
    await userEvent.click(tile('Armor Class'));
    expect(screen.queryByRole('button', { name: /Use computed/ })).toBeNull();
    expect(screen.getByRole('group', { name: 'How Armor Class is worked out' }).textContent).toContain('has no armor data');
  });

  it('does not call a sheet that follows the sheet computed while the data is missing', () => {
    render(<FifthEditionCharacterView character={withDex({ inventory: chain, armorClass: 12, acMode: 'computed' })} />);
    expect(tile('Armor Class').getAttribute('aria-label')).toContain('Armor data is missing, so the typed number stands.');
    expect(tile('Armor Class').querySelector('[data-tile-flag="warning"]')).not.toBeNull();
  });
});

describe('Speed tile', () => {
  it('stays as it was without a base speed', () => {
    render(<FifthEditionCharacterView character={fifthEditionCharacter()} />);
    expect(within(tile('Speed')).getByText('30')).toBeTruthy();
    expect(within(tile('Speed')).queryByText(/computed/)).toBeNull();
    expect(tile('Speed').tagName).toBe('DIV');
  });

  it('works out the speed from the base speed and armor', async () => {
    const plate = [{ name: 'Plate', equipped: true, armor: { kind: 'heavy', base: 18, strengthReq: 15 } }];
    render(<FifthEditionCharacterView character={fifthEditionCharacter({ inventory: plate, baseSpeed: 30, speedMode: 'computed', speed: 20 })} />);
    expect(within(tile('Speed')).getByText('20')).toBeTruthy();
    await userEvent.click(tile('Speed'));
    expect(screen.getByRole('group', { name: 'How Speed is worked out' }).textContent).toContain('Speed 20');
  });
});
