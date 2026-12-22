// Added for Mistwarden on 2026-12-12.
/** Preparing spells on the Spells tab: the count against the maximum, prepare mode, and no pill on a row until it is open. */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FifthEditionCharacterView } from '../FifthEditionCharacterView';
import type { SheetLive } from '../sheetLive';
import { fifthEditionCharacter } from './fifthEditionFixture';

const live = (over: Partial<SheetLive> = {}): SheetLive => ({
  hitPoints: vi.fn(), setMaxHitPoints: vi.fn(), toggleDeathSave: vi.fn(), markSlot: vi.fn(), cast: vi.fn(), slotsOnCast: 'auto',
  concentrationMode: 'suggest', concentrate: vi.fn(), pendingHeal: null, applyHeal: vi.fn(), dismissHeal: vi.fn(), endConcentration: vi.fn(), concentrationCheck: null, dismissConcentrationCheck: vi.fn(), useItem: vi.fn(), setCharges: vi.fn(), addEffect: vi.fn(), endEffect: vi.fn(), recoverSlots: vi.fn(),
  pickEquipment: vi.fn(), followSheet: vi.fn(), setPrepared: vi.fn(), drinkItem: vi.fn(), changeCoins: vi.fn(), toggleCondition: vi.fn(), changeExhaustion: vi.fn(), ...over,
});
const spell = (name: string, level: number, over: Record<string, unknown> = {}) => ({ name, level, prepared: false, ritual: false, concentration: false, ...over });
const wizard = (spells: unknown[], over: Record<string, unknown> = {}) => fifthEditionCharacter({
  class: 'Wizard', level: 1, classes: [{ name: 'Wizard', level: 1 }],
  stats: { strength: { score: 8, modifier: -1 }, dexterity: { score: 14, modifier: 2 }, constitution: { score: 12, modifier: 1 }, intelligence: { score: 10, modifier: 0 }, wisdom: { score: 10, modifier: 0 }, charisma: { score: 10, modifier: 0 } },
  spellcasting: { ability: 'intelligence', slots: { '1': { total: 2, expended: 0 } }, spells },
  ...over,
});
const spellsTab = () => userEvent.click(screen.getByRole('tab', { name: /^Spells/ }));

describe('the prepared count', () => {
  it('shows the count against the maximum, with no pill on any row', async () => {
    // Wizard level 1 and Intelligence +0: one prepared spell at most.
    render(<FifthEditionCharacterView character={wizard([spell('Shield', 1, { prepared: true }), spell('Sleep', 1)])} live={live()} />);
    await spellsTab();
    expect(screen.getByRole('button', { name: /1 \/ 1 prepared/ })).toBeInTheDocument();
    expect(screen.queryByText(/Over your maximum/)).toBeNull();
    expect(screen.queryByRole('button', { name: /^Prepare / })).toBeNull();
  });

  it('says so, in a warning, when over the maximum, and the sheet still shows it', async () => {
    render(<FifthEditionCharacterView character={wizard([spell('Shield', 1, { prepared: true }), spell('Sleep', 1, { prepared: true })])} live={live()} />);
    await spellsTab();
    expect(screen.getByRole('button', { name: /2 \/ 1 prepared/ })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Over your maximum. Fine if your DM allows it.');
  });

  it('leaves out always-prepared spells and cantrips, which show as prepared', async () => {
    render(<FifthEditionCharacterView character={wizard([spell('Fire Bolt', 0, { prepared: true }), spell('Bless', 1, { alwaysPrepared: true }), spell('Shield', 1, { prepared: true })])} live={live()} />);
    await spellsTab();
    expect(screen.getByRole('button', { name: /1 \/ 1 prepared/ })).toBeInTheDocument();
    expect(screen.getByText(/always prepared/)).toBeInTheDocument();
  });

  it('uses the typed maximum in manual mode, and the 2024 edition has only that', async () => {
    const { unmount } = render(<FifthEditionCharacterView character={wizard([spell('Shield', 1, { prepared: true })], { preparedMaxMode: 'manual', preparedMax: 9 })} live={live()} />);
    await spellsTab();
    expect(screen.getByRole('button', { name: /1 \/ 9 prepared/ })).toBeInTheDocument();
    unmount();
    render(<FifthEditionCharacterView character={wizard([spell('Shield', 1, { prepared: true })])} live={live()} rollRules={{ edition: '2024' }} />);
    await spellsTab();
    expect(screen.getByRole('button', { name: /^1 prepared/ })).toBeInTheDocument();
  });

  it('gives a caster who knows its spells no count, no prepare mode and no "not prepared"', async () => {
    render(<FifthEditionCharacterView character={wizard([spell('Vicious Mockery', 1)], { class: 'Bard', classes: [{ name: 'Bard', level: 3 }] })} live={live()} />);
    await spellsTab();
    expect(screen.queryByRole('button', { name: /prepared/ })).toBeNull();
    expect(screen.queryByText(/not prepared/)).toBeNull();
  });

  it('is plain text for a reader, who has no prepare mode', async () => {
    render(<FifthEditionCharacterView character={wizard([spell('Shield', 1, { prepared: true })])} />);
    await spellsTab();
    expect(screen.queryByRole('button', { name: /prepared/ })).toBeNull();
    expect(document.querySelector('[data-prepared-count]')).toHaveTextContent('Prepared1 / 1');
  });
});

describe('prepare mode', () => {
  it('opens from the count, turns each levelled spell\'s cast slot into a pill, and Done closes it', async () => {
    const l = live();
    render(<FifthEditionCharacterView character={wizard([spell('Fire Bolt', 0), spell('Shield', 1), spell('Sleep', 1, { prepared: true }), spell('Bless', 1, { alwaysPrepared: true })])} live={l} />);
    await spellsTab();
    expect(screen.getByRole('button', { name: 'Cast Shield' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /prepared\. Prepare spells/ }));
    expect(screen.queryByRole('button', { name: 'Cast Shield' })).toBeNull();
    // A cantrip keeps its Cast button.
    expect(screen.getByRole('button', { name: 'Cast Fire Bolt' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Prepare Shield' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: 'Prepare Sleep' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Bless: always prepared' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Prepare Shield' }));
    expect(l.setPrepared).toHaveBeenCalledWith(1, 'Shield', true);
    await userEvent.click(screen.getByRole('button', { name: 'Prepare Sleep' }));
    expect(l.setPrepared).toHaveBeenLastCalledWith(2, 'Sleep', false);
    const bar = document.querySelector('[data-prepare-bar]') as HTMLElement;
    expect(bar).toHaveTextContent('Maximum 1: Wizard level 1 + Intelligence 0');
    // One Done only: the count's tile closes the mode.
    expect(within(bar).queryByRole('button')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /prepared\. Close prepare mode/ }));
    expect(screen.getByRole('button', { name: 'Cast Shield' })).toBeInTheDocument();
  });
});
