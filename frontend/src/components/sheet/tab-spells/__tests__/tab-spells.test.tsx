// Added for Mistwarden on 2026-12-23.
/** The new sheet's Spells tab: the old Spells part's behaviour, on the dev page's casters (pages/dev/sheet/spells). */

import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClientProvider } from '@tanstack/react-query';
import type { SheetLive } from '@/components/character-sheets/fifth-edition/sheetLive';
import type { SheetRollHandler } from '@/components/character-sheets/useSheetRolls';
import SheetRow from '@/components/sheet/SheetRow';
import DiceTerm from '@/components/ui/DiceTerm';
import { queryClient } from '@/lib/queryClient';
import part from '@/pages/dev/sheet/spells';
import type { Character } from '@/types';
import Sheet from '../../Sheet';

const live = (over: Partial<SheetLive> = {}): SheetLive => ({
  hitPoints: vi.fn(), setMaxHitPoints: vi.fn(), toggleDeathSave: vi.fn(), markSlot: vi.fn(), cast: vi.fn(), slotsOnCast: 'auto',
  concentrationMode: 'suggest', concentrate: vi.fn(), pendingHeal: null, applyHeal: vi.fn(), dismissHeal: vi.fn(), endConcentration: vi.fn(),
  concentrationCheck: null, dismissConcentrationCheck: vi.fn(), useItem: vi.fn(), pickEquipment: vi.fn(), followSheet: vi.fn(), setPrepared: vi.fn(),
  drinkItem: vi.fn(), changeCoins: vi.fn(), toggleCondition: vi.fn(), changeExhaustion: vi.fn(), recoverSlots: vi.fn(), setInnateUsed: vi.fn(), ...over,
} as SheetLive);

const caster = (id: string, data: Record<string, unknown> = {}): Character => {
  const found = part.cases!.find((c) => c.id === id)!.character!;
  return { ...found, data: { ...(found.data as object), ...data } } as Character;
};

async function open(character: Character, props: { live?: SheetLive; onRoll?: SheetRollHandler } = {}) {
  const shown = render(
    <QueryClientProvider client={queryClient}>
      <Sheet character={character} live={props.live} onRoll={props.onRoll} />
    </QueryClientProvider>,
  );
  await userEvent.click(screen.getByRole('tab', { name: /^Spells/ }));
  return shown;
}
const row = (name: string) => within(screen.getByRole('button', { name }).closest<HTMLElement>('[data-row-item]')!);
const button = (name: string | RegExp) => screen.getByRole('button', { name });

describe('the figures, groups and rows', () => {
  it('shows the DC, the attack, the prepared count and each level with its slots', async () => {
    await open(caster('sp-paladin'), { live: live() });
    const tab = document.querySelector<HTMLElement>('[data-spells-tab]')!;
    for (const text of ['14', '+6', '5/5', '1st level', '3 of 4', '2nd level', '2 of 2']) expect(within(tab).getByText(text)).toBeInTheDocument();
    expect(row('Cure Wounds').getByRole('img', { name: 'Healing' })).toBeInTheDocument();
    expect(row('Bless').getByText('Running')).toBeInTheDocument();
    expect(row('Sanctuary').getByRole('img', { name: 'Always' })).toBeInTheDocument();
  });

  it('keeps one action type with the filter', async () => {
    await open(caster('sp-paladin'), { live: live() });
    await userEvent.click(button('Bonus'));
    expect(screen.getByRole('button', { name: 'Shield of Faith' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Bless' })).toBeNull();
    expect(screen.queryByText('2nd level')).toBeNull();
  });

  it('marks and frees a slot by hand', async () => {
    const l = live();
    await open(caster('sp-paladin'), { live: l });
    await userEvent.click(button('1st level slot 1 of 4, left: mark it used'));
    expect(l.markSlot).toHaveBeenLastCalledWith(1, true);
    await userEvent.click(button('1st level slot 4 of 4, used: free it'));
    expect(l.markSlot).toHaveBeenLastCalledWith(1, false);
  });

  it('says when nothing is recorded', async () => {
    await open(caster('sp-empty'), { live: live() });
    expect(screen.getByText('No spells recorded.')).toBeInTheDocument();
  });
});

describe('casting and concentration', () => {
  it('casts from the row, at a level chosen in the menu', async () => {
    const l = live();
    await open(caster('sp-wizard'), { live: l });
    await userEvent.click(row('Magic Missile').getByRole('button', { name: /Cast/ }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('menuitem', { name: /^2nd/ }));
    expect(l.cast).toHaveBeenCalledWith(expect.objectContaining({ slotLevel: 2 }));
  });

  it('turns Cast off without a slot and says why in the opened row', async () => {
    const paladin = caster('sp-paladin');
    const casting = (paladin.data as { spellcasting: object }).spellcasting;
    await open(caster('sp-paladin', { spellcasting: { ...casting, slots: { '1': { total: 4, expended: 4 }, '2': { total: 2, expended: 2 } } } }), { live: live() });
    expect(row('Cure Wounds').getByRole('button', { name: /Cast/ })).toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(button('Cure Wounds'));
    expect(row('Cure Wounds').getByText('No spell slot left.')).toBeInTheDocument();
  });

  it('turns Cast off in armor the caster is not proficient with, where the campaign enforces it', async () => {
    await open(caster('sp-wizard', { inventory: [{ name: 'Chain Mail', quantity: 1, equipped: true }], proficiencies: { armor: 'None' } }), { live: live({ equipSlots: 'auto' } as Partial<SheetLive>) });
    expect(screen.getByText(/Not proficient with Chain Mail/)).toBeInTheDocument();
    expect(row('Fire Bolt').getByRole('button', { name: /Cast/ })).toBeDisabled();
  });

  it('ends a running spell from its row, and one that is no row of its own', async () => {
    const l = live();
    const { unmount } = await open(caster('sp-paladin'), { live: l });
    await userEvent.click(button('End concentration on Bless'));
    expect(l.endConcentration).toHaveBeenCalledTimes(1);
    unmount();
    await open(caster('sp-warlock'), { live: l });
    await userEvent.click(button('End concentration on Fly'));
    expect(l.endConcentration).toHaveBeenCalledTimes(2);
  });

  it('concentrates without casting', async () => {
    const l = live();
    await open(caster('sp-paladin'), { live: l });
    await userEvent.click(button('Shield of Faith'));
    await userEvent.click(row('Shield of Faith').getByRole('button', { name: /Concentrat/ }));
    expect(l.concentrate).toHaveBeenCalledWith(expect.objectContaining({ spell: 'Shield of Faith' }));
  });

  it('counts an innate use by hand', async () => {
    const l = live();
    await open(caster('sp-warlock'), { live: l });
    expect(row('Hellish Rebuke').getByText('1 of 1 left')).toBeInTheDocument();
    await userEvent.click(button('Hellish Rebuke'));
    await userEvent.click(row('Hellish Rebuke').getByRole('button', { name: /use 1 of 1/i }));
    expect(l.setInnateUsed).toHaveBeenCalledWith(expect.any(String), 1);
  });

  it('rolls the attack and the damage from the opened row', async () => {
    const onRoll = vi.fn();
    await open(caster('sp-wizard'), { live: live(), onRoll });
    await userEvent.click(button('Fireball'));
    await userEvent.click(button('Roll Damage 8d6 fire for Fireball'));
    expect(onRoll).toHaveBeenCalled();
    expect(row('Fireball').getByText('At Higher Levels')).toBeInTheDocument();
    expect(row('Fireball').getByText('SRD 5.1', { exact: false })).toBeInTheDocument();
  });

  it('only shows, with nothing to press, when view only', async () => {
    await open(caster('sp-paladin'));
    expect(screen.queryByRole('button', { name: /^Cast|^End|Prepared|slot 1 of/ })).toBeNull();
    expect(screen.getByText('5/5')).toBeInTheDocument();
  });
});

describe('preparing', () => {
  const prepare = () => userEvent.click(button(/Prepared/));
  const toggle = (name: string) => userEvent.click(screen.getByRole('switch', { name: `Prepare ${name}` }));

  it('saves nothing until Done, which stays off and counts until the choice is full', async () => {
    const l = live();
    await open(caster('sp-paladin'), { live: l });
    await prepare();
    expect(screen.queryByRole('switch', { name: 'Prepare Sanctuary' })).toBeNull();
    expect(screen.getAllByRole('img', { name: 'Always prepared' }).length).toBe(4);
    await toggle('Bless');
    expect(button('4 of 5 chosen')).toBeDisabled();
    await toggle('Find Steed');
    expect(l.setPrepared).not.toHaveBeenCalled();
    await userEvent.click(button('Done'));
    expect(l.setPrepared).toHaveBeenCalledTimes(2);
    expect(l.setPrepared).toHaveBeenCalledWith(expect.any(Number), 'Bless', false);
    expect(l.setPrepared).toHaveBeenCalledWith(expect.any(Number), 'Find Steed', true);
  });

  it('takes everything back with Cancel', async () => {
    const l = live();
    await open(caster('sp-paladin'), { live: l });
    await prepare();
    await toggle('Bless');
    await userEvent.click(button('Cancel'));
    expect(l.setPrepared).not.toHaveBeenCalled();
    expect(screen.queryByRole('switch')).toBeNull();
  });

  it('warns over the maximum, which stays possible', async () => {
    await open(caster('sp-paladin'), { live: live() });
    await prepare();
    await toggle('Find Steed');
    expect(screen.getByRole('status')).toHaveTextContent('Over your maximum. Fine if your DM allows it.');
  });
});

describe('Arcane Recovery', () => {
  it('gives the chosen slots back, within its levels', async () => {
    const l = live();
    await open(caster('sp-recover'), { live: l });
    await userEvent.click(button('Arcane Recovery'));
    await userEvent.click(button(/^Recover a level 2 slot/));
    expect(button(/^Recover a level 3 slot/)).toBeDisabled();
    await userEvent.click(button(/^Recover a level 1 slot/));
    await userEvent.click(button('Recover'));
    expect(l.recoverSlots).toHaveBeenCalledWith([2, 1]);
  });
});

describe('the dice line', () => {
  it('has a bold ink plus between two dice groups', () => {
    const { container } = render(<SheetRow symbol={<span />} title="Flame Strike" dice={<DiceTerm groups={[{ expression: '4d6', type: 'fire' }, { expression: '4d6', type: 'radiant' }]} />} />);
    expect(container.querySelector('[data-plus], [data-plus-in]')).not.toBeNull();
    expect(container.querySelector('[data-row-item]')!.className).toContain('[&_[data-plus-in]]:font-bold');
  });
});
