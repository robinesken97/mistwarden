// Added for Mistwarden on 2026-12-12.
/** Preparing spells on the Spells tab: the count against the maximum. Prepare mode itself: sheet/tab-spells tests, "preparing". */
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import WideSheet from '@/test/wideSheet';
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

const figure = () => document.querySelector('[data-figure="Prepared"]');

describe('the prepared count', () => {
  it('shows the count against the maximum, with no switch on any row', () => {
    // Wizard level 1 and Intelligence +0: one prepared spell at most.
    render(<WideSheet character={wizard([spell('Shield', 1, { prepared: true }), spell('Sleep', 1)])} live={live()} />);
    expect(figure()).toHaveTextContent('1/1Prepared');
    expect(document.querySelector('[data-over-max]')).toBeNull();
    expect(screen.queryByRole('switch', { name: /^Prepare / })).toBeNull();
  });

  it('says so, in a warning, when over the maximum, and the sheet still shows it', () => {
    render(<WideSheet character={wizard([spell('Shield', 1, { prepared: true }), spell('Sleep', 1, { prepared: true })])} live={live()} />);
    expect(figure()).toHaveTextContent('2/1Prepared');
    expect(document.querySelector('[data-over-max]')).toHaveAttribute('role', 'status');
    expect(document.querySelector('[data-over-max]')).toHaveTextContent('Over your maximum. Fine if your DM allows it.');
  });

  it('leaves out always-prepared spells and cantrips, which show as prepared', () => {
    render(<WideSheet character={wizard([spell('Fire Bolt', 0, { prepared: true }), spell('Bless', 1, { alwaysPrepared: true }), spell('Shield', 1, { prepared: true })])} live={live()} />);
    expect(figure()).toHaveTextContent('1/1Prepared');
    expect(screen.getByText('Always')).toBeInTheDocument();
    expect(screen.queryByText(/Not prepared/)).toBeNull();
  });

  it('uses the typed maximum in manual mode, and the 2024 edition has only that', () => {
    const { unmount } = render(<WideSheet character={wizard([spell('Shield', 1, { prepared: true })], { preparedMaxMode: 'manual', preparedMax: 9 })} live={live()} />);
    expect(figure()).toHaveTextContent('1/9Prepared');
    unmount();
    render(<WideSheet character={wizard([spell('Shield', 1, { prepared: true })])} live={live()} rollRules={{ edition: '2024' }} />);
    expect(figure()).toHaveTextContent(/^1Prepared/);
  });

  it('gives a caster who knows its spells no count, no prepare mode and no "not prepared"', () => {
    render(<WideSheet character={wizard([spell('Vicious Mockery', 1)], { class: 'Bard', classes: [{ name: 'Bard', level: 3 }] })} live={live()} />);
    expect(figure()).toBeNull();
    expect(screen.queryByText(/not prepared/i)).toBeNull();
  });

  it('is plain text for a reader, who has no prepare mode', () => {
    render(<WideSheet character={wizard([spell('Shield', 1, { prepared: true })])} />);
    expect(figure()).toHaveTextContent('1/1Prepared');
    expect(figure()!.tagName).toBe('DIV');
  });
});

describe('prepare mode', () => {
  it('asks for one spell, not "1 spells"', async () => {
    render(<WideSheet character={wizard([spell('Shield', 1)])} live={live()} />);
    await userEvent.click(figure() as HTMLElement);
    expect(screen.getByText('Choose 1 spell.')).toBeInTheDocument();
  });
});
