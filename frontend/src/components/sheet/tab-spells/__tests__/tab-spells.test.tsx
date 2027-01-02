// Added for Mistwarden on 2026-12-23.
/** The new sheet's Spells tab: the old Spells part's behaviour, on the dev page's casters (pages/dev/sheet/spells). */

import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { SheetLive } from '@/components/character-sheets/fifth-edition/sheetLive';
import type { SheetRollHandler } from '@/components/character-sheets/useSheetRolls';
import SheetRow from '@/components/sheet/SheetRow';
import DiceTerm from '@/components/ui/DiceTerm';
import { queryKeys } from '@/hooks/queries';
import { queryClient } from '@/lib/queryClient';
import part from '@/pages/dev/sheet/spells';
import { settle } from '@/components/character-sheets/fifth-edition/components/justShown';
import api from '@/services/api';
import type { Character } from '@/types';
import type { FifthEditionCharacterData } from '@/types/game-systems';
import type { SpellSummary } from '@/types/spells';
import { PLACE_SPELL_AREA_EVENT, SpellAreaCampaign, type SpellAoE } from '@/utils/spells';
import { addLibrarySpells, removeSpell } from '@/utils/sheetSpells';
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
const update = (shown: ReturnType<typeof render>, character: Character, l: SheetLive) => shown.rerender(
  <QueryClientProvider client={queryClient}><Sheet character={character} live={l} /></QueryClientProvider>,
);
const spellsOf = (id: string) => (caster(id).data as { spellcasting: { spells: Record<string, unknown>[] } & Record<string, unknown> }).spellcasting;
const row = (name: string) => within(screen.getByRole('button', { name }).closest<HTMLElement>('[data-row-item]')!);
const button = (name: string | RegExp) => screen.getByRole('button', { name });

describe('the figures, groups and rows', () => {
  it('shows the DC, the attack, the prepared count and each level with its slots', async () => {
    await open(caster('sp-paladin'), { live: live() });
    const tab = document.querySelector<HTMLElement>('[data-spells-tab]')!;
    for (const text of ['14', '+6', '5/5', '1st level', '3 of 4', '2nd level', '2 of 2']) expect(within(tab).getByText(text)).toBeInTheDocument();
    expect(row('Cure Wounds').getByRole('img', { name: 'Healing' })).toBeInTheDocument();
    expect(row('Bless').getByText('Running')).toBeInTheDocument();
    expect(row('Sanctuary').getByText('Always')).toBeInTheDocument();
  });

  it('keeps one action type with the filter', async () => {
    await open(caster('sp-paladin'), { live: live() });
    await userEvent.click(button('Bonus'));
    expect(screen.getByRole('button', { name: 'Shield of Faith' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cure Wounds' })).toBeNull();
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

describe('the second line and the figures', () => {
  it('says what a spell takes off with one sign', async () => {
    const own = spellsOf('sp-paladin');
    await open(caster('sp-paladin', { spellcasting: { ...own, spells: [...own.spells, { name: 'Slow', level: 1, prepared: true }] } }), { live: live() });
    expect(row('Slow').getByText('−2 AC')).toBeInTheDocument();
  });

  it('says the flat number an effect\u2019s data has, and drops what the opened row\u2019s facts repeat', async () => {
    await open(caster('sp-paladin'), { live: live() });
    expect(row('Aid').getByText('+5 hit points')).toBeInTheDocument();
    expect(row('Shield of Faith').getByText(/\+2 AC/)).toBeInTheDocument();
    // The number is the key fact: how long stands beside it, the distance does not.
    expect(row('Aid').getByText('8 hours')).toBeInTheDocument();
    expect(row('Aid').queryByText('30 ft')).toBeNull();
    expect(row('Sanctuary').getByText('30 ft')).toBeInTheDocument();
    await userEvent.click(button('Sanctuary'));
    expect(row('Sanctuary').queryByText('30 ft')).toBeNull();
  });

  it('spells out the save DC and the attack on a press', async () => {
    await open(caster('sp-paladin'), { live: live() });
    await userEvent.click(screen.getByText('Save DC'));
    expect(await screen.findByRole('tooltip')).toHaveTextContent('8 + Proficiency +3 + Charisma +3 = 14');
  });

  it('filters rituals and concentration from the "..." and clears them there', async () => {
    await open(caster('sp-wizard'), { live: live() });
    const more = () => screen.getByRole('combobox', { name: /More spell filters/ });
    await userEvent.click(more());
    await userEvent.click(screen.getByRole('option', { name: 'Ritual' }));
    expect(screen.getByRole('button', { name: 'Find Familiar' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Fireball' })).toBeNull();
    await userEvent.click(more());
    await userEvent.click(screen.getByRole('option', { name: 'Ritual' }));
    expect(screen.getByRole('button', { name: 'Fireball' })).toBeInTheDocument();
  });

  it('gives the damage button of an opened spell its purpose', async () => {
    await open(caster('sp-wizard'), { live: live(), onRoll: vi.fn() });
    await userEvent.click(button('Fire Bolt'));
    expect(row('Fire Bolt').getByText('Fire damage')).toBeInTheDocument();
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
  const toggle = (name: string) => userEvent.click(screen.getByRole('checkbox', { name: `Prepare ${name}` }));

  it('saves nothing until the closing button, which says the count below the maximum and Done at it', async () => {
    const l = live();
    await open(caster('sp-paladin'), { live: l });
    await prepare();
    expect(screen.queryByRole('checkbox', { name: 'Prepare Sanctuary' })).toBeNull();
    expect(screen.getAllByRole('img', { name: 'Always prepared' }).length).toBe(4);
    await toggle('Bless');
    expect(button('Save 4 of 5')).toBeEnabled();
    await toggle('Find Steed');
    expect(l.setPrepared).not.toHaveBeenCalled();
    await userEvent.click(button('Done'));
    expect(l.setPrepared).toHaveBeenCalledTimes(2);
    expect(l.setPrepared).toHaveBeenCalledWith(expect.any(Number), 'Bless', false);
    expect(l.setPrepared).toHaveBeenCalledWith(expect.any(Number), 'Find Steed', true);
  });

  it('saves fewer than the maximum', async () => {
    const l = live();
    await open(caster('sp-paladin'), { live: l });
    await prepare();
    await toggle('Bless');
    await userEvent.click(button('Save 4 of 5'));
    expect(l.setPrepared).toHaveBeenCalledWith(expect.any(Number), 'Bless', false);
    expect(screen.queryByRole('checkbox', { name: 'Prepare Bless' })).toBeNull();
  });

  it('takes everything back with Cancel', async () => {
    const l = live();
    await open(caster('sp-paladin'), { live: l });
    await prepare();
    await toggle('Bless');
    await userEvent.click(button('Cancel'));
    expect(l.setPrepared).not.toHaveBeenCalled();
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('warns over the maximum, which stays possible', async () => {
    await open(caster('sp-paladin'), { live: live() });
    await prepare();
    await toggle('Find Steed');
    expect(screen.getByRole('status')).toHaveTextContent(/^6 of 5 prepared\. .*Take one away, or keep it if your DM allows it\.$/);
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

describe('a list that changes under the tab', () => {
  const prepare = () => userEvent.click(button(/Prepared/));
  const toggle = (name: string) => userEvent.click(screen.getByRole('checkbox', { name: `Prepare ${name}` }));

  it('keeps Cancel and Done to the Spells tab, and the choice for when it returns', async () => {
    await open(caster('sp-paladin'), { live: live() });
    await prepare();
    await toggle('Bless');
    await userEvent.click(screen.getByRole('tab', { name: /^Inventory/ }));
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
    await userEvent.click(screen.getByRole('tab', { name: /^Spells/ }));
    expect(screen.getByRole('checkbox', { name: 'Prepare Bless' })).not.toBeChecked();
    expect(button('Cancel')).toBeInTheDocument();
  });

  it('opens one of two spells of the same name', async () => {
    const casting = spellsOf('sp-paladin');
    const cure = casting.spells.find((s) => s.name === 'Cure Wounds')!;
    await open(caster('sp-paladin', { spellcasting: { ...casting, spells: [...casting.spells, { ...cure, class: 'Bard' }] } }), { live: live() });
    const [first, second] = screen.getAllByRole('button', { name: 'Cure Wounds' });
    await userEvent.click(first!);
    expect(first).toHaveAttribute('aria-expanded', 'true');
    expect(second).toHaveAttribute('aria-expanded', 'false');
  });

  it('keeps the choice on its spell when the list shifts, and drops a spell that is gone', async () => {
    const l = live();
    const casting = spellsOf('sp-paladin');
    const shown = await open(caster('sp-paladin'), { live: l });
    await prepare();
    await toggle('Bless');
    await toggle('Find Steed');
    // Bless is removed and Cure Wounds moves to the first place; Find Steed stands one earlier.
    const spells = casting.spells.filter((s) => s.name !== 'Bless');
    update(shown, caster('sp-paladin', { spellcasting: { ...casting, spells } }), l);
    expect(screen.getByRole('checkbox', { name: 'Prepare Cure Wounds' })).toBeChecked();
    await userEvent.click(button('Done'));
    expect(l.setPrepared).toHaveBeenCalledTimes(1);
    expect(l.setPrepared).toHaveBeenCalledWith(spells.findIndex((s) => s.name === 'Find Steed'), 'Find Steed', true);
  });

  it('shows a stepper in place of the dots for more slots than a level holds', async () => {
    const casting = spellsOf('sp-paladin');
    const l = live();
    await open(caster('sp-paladin', { spellcasting: { ...casting, slots: { '1': { total: 25, expended: 0 }, '2': { total: 2, expended: 0 } } } }), { live: l });
    expect(screen.getByText('25/25')).toBeInTheDocument();
    await userEvent.click(button('Spend a slot of 1st level'));
    expect(l.markSlot).toHaveBeenCalledWith(1, true);
    expect(screen.queryByRole('button', { name: /^1st level slot/ })).toBeNull();
    expect(button('2nd level slot 1 of 2, left: mark it used')).toBeInTheDocument();
  });

  it('keeps the sheet\u2019s own notes under the library text', async () => {
    const casting = spellsOf('sp-paladin');
    const spells = casting.spells.map((s) => (s.name === 'Aid' ? { ...s, description: 'Mine: cast before the descent.' } : s));
    await open(caster('sp-paladin', { spellcasting: { ...casting, spells } }), { live: live() });
    await userEvent.click(button('Aid'));
    expect(row('Aid').getByText('A sample text of the spell.')).toBeInTheDocument();
    expect(row('Aid').getByText('Mine: cast before the descent.')).toBeInTheDocument();
  });

  it('says the growth from the library\u2019s dice where the text has no paragraph of its own', async () => {
    const aldric = caster('sp-paladin');
    const key = queryKeys.campaignSpells(aldric.campaignId!);
    const stored = queryClient.getQueryData<SpellSummary[]>(key)!;
    const aid = (aldric.data as { spellcasting: { spells: Array<{ name: string; librarySpellId?: string }> } }).spellcasting.spells.find((x) => x.name === 'Aid')!;
    queryClient.setQueryData(key, stored.map((x) => (x.id === aid.librarySpellId ? { ...x, higherLevel: '5' } : x)));
    await open(aldric, { live: live() });
    await userEvent.click(button('Aid'));
    expect(row('Aid').getByText('+5 per slot level above 2nd')).toBeInTheDocument();
    queryClient.setQueryData(key, stored);
  });

  it('keeps the concentrated spell under any filter', async () => {
    await open(caster('sp-paladin'), { live: live() });
    await userEvent.click(button('Reaction'));
    expect(button('End concentration on Bless')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cure Wounds' })).toBeNull();
  });

  it('marks a ritual with no school, and puts a spell with no level under its own head', async () => {
    const casting = spellsOf('sp-paladin');
    const odd = { name: 'Old Rite', prepared: true, ritual: true, concentration: false };
    await open(caster('sp-paladin', { spellcasting: { ...casting, spells: [...casting.spells, odd] } }), { live: live() });
    expect(screen.getByText('Other spells')).toBeInTheDocument();
    await userEvent.click(button('Old Rite'));
    expect(row('Old Rite').getByText('Ritual')).toBeInTheDocument();
    expect(document.querySelector('[data-spells-tab]')!.textContent).not.toContain('undefined');
  });

  it('casts a running spell again from the opened row, without ending it, and keeps the focus on the button', async () => {
    const l = live();
    const idle = caster('sp-paladin', { concentration: undefined });
    const shown = await open(idle, { live: l });
    button('Cast Bless').focus();
    await userEvent.keyboard('{Enter}');
    await userEvent.click(await screen.findByRole('menuitem', { name: /^1st/ }));
    update(shown, caster('sp-paladin'), l);
    expect(button('End concentration on Bless')).toHaveFocus();

    await userEvent.click(button('Bless'));
    await userEvent.click(button('Cast Bless again'));
    await userEvent.click(await screen.findByRole('menuitem', { name: /^2nd/ }));
    expect(l.cast).toHaveBeenCalledTimes(2);
    expect(l.endConcentration).not.toHaveBeenCalled();
  });
});

describe('the last round', () => {
  it('heads a concentration that is not on the list with its mark, and does not say the word again', async () => {
    await open(caster('sp-paladin', { concentration: { spell: 'Fly', duration: 'Concentration, up to 10 minutes' } }), { live: live() });
    const head = screen.getByRole('heading', { name: 'Concentration' });
    expect(head.querySelector('svg')).not.toBeNull();
    const held = within(screen.getByText('Fly').closest<HTMLElement>('[data-row-item]')!);
    expect(held.getByText('Up to 10 minutes')).toBeInTheDocument();
    expect(held.queryByText('Concentration')).toBeNull();
  });

  it('draws an unprepared spell as pressable', async () => {
    await open(caster('sp-paladin'), { live: live() });
    const trail = button('Cast Find Steed').closest('.row-trail')!;
    expect(trail.closest('[data-row-item]')!.innerHTML).not.toContain('opacity-[.42]');
  });
});

/** The sheet a `changeSpells` call makes of the character's own. */
const changed = (l: SheetLive, character: Character) => vi.mocked(l.changeSpells!).mock.lastCall![0](character.data as FifthEditionCharacterData);
const names = (sheet: FifthEditionCharacterData) => sheet.spellcasting!.spells!.map((s) => s.name);

describe('a class that prepares from its whole list', () => {
  const key = queryKeys.campaignSpells(caster('sp-paladin').campaignId!);
  const ring = (name: string) => screen.getByRole('checkbox', { name: `Prepare ${name}` });
  /** The dev page's library, its spells on the Paladin's list, with one the sheet has no row of. */
  const withPaladinList = () => {
    const stored = queryClient.getQueryData<SpellSummary[]>(key)!;
    const command = { id: 'lib-command', name: 'Command', level: 1, school: 'Enchantment', castingTime: '1 action', range: '60 feet', source: 'srd' } as SpellSummary;
    queryClient.setQueryData(key, [...stored, command].map((s) => ({ ...s, classes: ['Paladin'] })));
    onTestFinished(() => { queryClient.setQueryData(key, stored); });
  };
  const all = () => userEvent.click(button('All Paladin spells'));

  it('shows what is ready first, the whole list one press away', async () => {
    withPaladinList();
    await open(caster('sp-paladin'), { live: live({ changeSpells: vi.fn() }) });
    expect(button('Prepared')).toHaveAttribute('aria-pressed', 'true');
    expect(button('Cure Wounds')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Find Steed' })).toBeNull();
    await all();
    expect(ring('Find Steed')).not.toBeChecked();
    expect(ring('Cure Wounds')).toBeChecked();
    expect(ring('Command')).not.toBeChecked();
    expect(row('Command').getByText('Paladin')).toBeInTheDocument();
    await userEvent.click(button('Command'));
    expect(screen.queryByText(/^Library changed/)).toBeNull();
    expect(screen.queryByRole('button', { name: /^(Remove|Cast|Concentrate)/ })).toBeNull();
    await userEvent.click(button('Cure Wounds')); // on the sheet: the ring takes it back
    expect(screen.queryByRole('button', { name: /^Remove/ })).toBeNull();
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search spells' }), 'steed');
    expect(screen.queryByRole('checkbox', { name: 'Prepare Command' })).toBeNull();
    expect(ring('Find Steed')).toBeInTheDocument();
  });

  it('saves everything as one change, takes a spell back with a second press, and writes nothing by opening', async () => {
    withPaladinList();
    const l = live({ changeSpells: vi.fn() });
    const aldric = caster('sp-paladin');
    await open(aldric, { live: l });
    await all();
    await userEvent.click(ring('Command'));
    expect(screen.getByRole('status')).toHaveTextContent(/^6 of 5 prepared\./);
    await userEvent.click(ring('Command'));
    expect(screen.queryByRole('status')).toBeNull();
    await userEvent.click(button('Done'));
    expect(l.changeSpells).not.toHaveBeenCalled();

    await all();
    await userEvent.click(ring('Cure Wounds'));
    await userEvent.click(ring('Command'));
    await userEvent.click(button('Done'));
    expect(l.setPrepared).not.toHaveBeenCalled();
    expect(l.changeSpells).toHaveBeenCalledTimes(1);
    const after = changed(l, aldric);
    const made = (name: string) => after.spellcasting!.spells!.find((s) => s.name === name);
    expect(made('Command')).toMatchObject({ prepared: true, librarySpellId: 'lib-command', level: 1 });
    expect(made('Cure Wounds')?.prepared ?? false).toBe(false);
  });

  it.each(['who only looks', 'whose library names no spell for the class'])('keeps every row for someone %s', async (who) => {
    withPaladinList();
    if (who !== 'who only looks') queryClient.setQueryData<SpellSummary[]>(key, (all) => all!.map((s) => ({ ...s, classes: [] })));
    await open(caster('sp-paladin'), { live: who === 'who only looks' ? undefined : live({ changeSpells: vi.fn() }) });
    expect(button('All')).toBeInTheDocument();
    expect(button('Find Steed')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'All Paladin spells' })).toBeNull();
  });
});

describe('adding and removing spells', () => {
  it('removes after a second press, and only the row that was tapped', async () => {
    const l = live({ changeSpells: vi.fn() });
    const aldric = caster('sp-paladin');
    await open(aldric, { live: l });
    await userEvent.click(button('Cure Wounds'));
    await userEvent.click(button('Remove Cure Wounds'));
    expect(l.changeSpells).not.toHaveBeenCalled();
    await userEvent.click(button('Confirm removing Cure Wounds'));
    const before = names(aldric.data as FifthEditionCharacterData);
    expect(names(changed(l, aldric))).toEqual(before.filter((n) => n !== 'Cure Wounds'));
  });

  it('takes a double tap on Remove as one press, and the tap after removing casts nothing', async () => {
    settle.ms = 350;
    vi.useFakeTimers({ toFake: ['Date'] });
    // Past whatever an earlier test's press still holds.
    vi.setSystemTime(Date.now() + 60_000);
    try {
      const l = live({ changeSpells: vi.fn() });
      await open(caster('sp-paladin'), { live: l });
      await userEvent.click(button('Cure Wounds'));
      await userEvent.dblClick(button('Remove Cure Wounds'));
      expect(l.changeSpells).not.toHaveBeenCalled();
      vi.setSystemTime(Date.now() + 400);
      await userEvent.click(button('Confirm removing Cure Wounds'));
      expect(l.changeSpells).toHaveBeenCalledTimes(1);
      // The list moves up under the finger: the same double tap's second half lands on another row's Cast.
      await userEvent.click(button('Cast Shield of Faith'));
      expect(l.cast).not.toHaveBeenCalled();
    } finally {
      settle.ms = 0;
      vi.useRealTimers();
    }
  });

  it('tells two rows of one name apart by their library spell', () => {
    const sheet = caster('sp-paladin').data as FifthEditionCharacterData;
    const twins = { ...sheet, spellcasting: { spells: [{ name: 'Mend', level: 0, librarySpellId: 'a' }, { name: 'Mend', level: 0, librarySpellId: 'b' }] } } as FifthEditionCharacterData;
    expect(removeSpell(twins, 1, 'Mend', 'b').spellcasting!.spells!.map((x) => x.librarySpellId)).toEqual(['a']);
    expect(() => removeSpell(twins, 0, 'Mend', 'b')).toThrow('changed meanwhile');
  });

  it('refuses a row that moved, keeps what someone else added, and leaves a running concentration', () => {
    const sheet = caster('sp-paladin').data as FifthEditionCharacterData;
    const at = names(sheet).indexOf('Bless');
    expect(() => removeSpell(sheet, at + 1, 'Bless')).toThrow('changed meanwhile');
    // Someone else added a spell while the player removed one: applied to what is stored now, both count.
    const stored = addLibrarySpells(sheet, [{ id: 'new', name: 'Guidance', level: 0, school: 'Divination' } as SpellSummary]);
    const id = (name: string) => sheet.spellcasting!.spells!.find((x) => x.name === name)!.librarySpellId;
    const after = removeSpell(stored, at, 'Bless', id('Bless'));
    expect(names(after)).toContain('Guidance');
    expect(names(after)).not.toContain('Bless');
    expect(after.concentration).toEqual(sheet.concentration);
    // An always-prepared row goes the same way; a typed cantrip goes by its name.
    expect(names(removeSpell(sheet, names(sheet).indexOf('Sanctuary'), 'Sanctuary', id('Sanctuary')))).not.toContain('Sanctuary');
    const typed = { ...sheet, spellcasting: { ...sheet.spellcasting, cantrips: ['Light', 'Mend'] } };
    expect(removeSpell(typed, -1, 'Light').spellcasting!.cantrips).toEqual(['Mend']);
    expect(() => removeSpell(typed, -1, 'Spark')).toThrow('changed meanwhile');
  });

  it('adds from the library at Done, nothing at Cancel, and no spell twice', async () => {
    const guidance = { id: 'lib-guidance', name: 'Guidance', level: 0, school: 'Divination', castingTime: '1 action', range: 'Touch' } as SpellSummary;
    const l = live({ changeSpells: vi.fn() });
    const aldric = caster('sp-paladin');
    // The dev page's library plus one spell, put back afterwards: the other tests link their rows to it.
    const key = queryKeys.campaignSpells(aldric.campaignId!);
    const stored = queryClient.getQueryData<SpellSummary[]>(key)!;
    const list = vi.spyOn(api, 'listCampaignSpells').mockResolvedValue([...stored, guidance]);
    queryClient.setQueryData(key, [...stored, guidance]);
    await open(aldric, { live: l });
    await userEvent.click(button('Add spell'));
    await userEvent.click(await screen.findByRole('button', { name: 'Add Guidance' }));
    await userEvent.click(button('Cancel'));
    expect(l.changeSpells).not.toHaveBeenCalled();

    await userEvent.click(button('Add spell'));
    await userEvent.click(await screen.findByRole('button', { name: 'Add Guidance' }));
    // A second press takes it back; what the sheet has already rests.
    await userEvent.click(button('Take back Guidance'));
    expect(screen.queryByText('Added Guidance.')).toBeNull();
    await userEvent.click(button('Add Guidance'));
    expect(button('On sheet Bless')).toBeDisabled();
    await userEvent.click(button('Done'));
    expect(l.changeSpells).toHaveBeenCalledTimes(1);
    expect(names(changed(l, aldric)).filter((n) => n === 'Guidance')).toHaveLength(1);
    list.mockRestore();
    queryClient.setQueryData(key, stored);
  });

  it('adds by hand where there is no campaign', async () => {
    const l = live({ changeSpells: vi.fn() });
    const own = caster('sp-own');
    await open(own, { live: l });
    await userEvent.click(button('Add spell'));
    expect(button('Add')).toBeDisabled();
    await userEvent.type(screen.getByLabelText('Name'), '  Mage Armor ');
    await userEvent.click(button('Add'));
    expect(changed(l, own).spellcasting!.spells).toEqual([{ name: 'Mage Armor', level: 1, prepared: false, ritual: false, concentration: false }]);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('offers neither to someone who only looks', async () => {
    await open(caster('sp-view'));
    expect(screen.queryByRole('button', { name: 'Add spell' })).toBeNull();
    await userEvent.click(button('Cure Wounds'));
    expect(screen.queryByRole('button', { name: /^Remove / })).toBeNull();
  });
});

describe('Metamagic in the cast menu', () => {
  it('offers what the sorcerer knows, and casts the picked option at the chosen level', async () => {
    const l = live();
    await open(caster('sp-sorcerer'), { live: l });
    await userEvent.click(button('Cast Burning Hands'));
    await userEvent.click(screen.getByRole('radio', { name: /^Quickened/ }));
    expect(screen.getByRole('menu').parentElement).toHaveTextContent('Quickened: cast as a bonus action. Costs 2 of 5 sorcery points.');
    await userEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: /2nd level/ }));
    expect(l.cast).toHaveBeenCalledWith(expect.objectContaining({ slotLevel: 2, metamagic: ['Quickened Spell'], cost: 'bonus' }));
  });
});

describe('Place area on the map', () => {
  it('is a button of an opened spell that has an area, casts nothing, and is missing for one without', async () => {
    const listed = vi.spyOn(api, 'listCampaignSpells').mockResolvedValue([
      { id: 'ball', name: 'Fireball', source: 'srd', level: 3, area: { shape: 'sphere', sizeFt: 20 }, element: 'fire' },
    ] as SpellSummary[]);
    const placed = vi.fn(), l = live();
    window.addEventListener(PLACE_SPELL_AREA_EVENT, placed);
    render(
      <QueryClientProvider client={new QueryClient()}>
        <SpellAreaCampaign.Provider value="c1"><Sheet character={caster('sp-wizard')} live={l} /></SpellAreaCampaign.Provider>
      </QueryClientProvider>,
    );
    await userEvent.click(screen.getByRole('tab', { name: /^Spells/ }));
    await userEvent.click(button('Fireball'));
    await userEvent.click(await screen.findByRole('button', { name: 'Place area' }));
    expect((placed.mock.calls[0][0] as CustomEvent<SpellAoE>).detail).toMatchObject({ spellId: 'ball', config: { shape: 'sphere', sizeFt: 20 } });
    expect(l.cast).not.toHaveBeenCalled();
    await userEvent.click(button('Counterspell'));
    // Its own row: the one closing beside it keeps its button for the length of the motion.
    expect(within(button('Counterspell').closest<HTMLElement>('[data-row-item]')!).queryByRole('button', { name: 'Place area' })).toBeNull();
    window.removeEventListener(PLACE_SPELL_AREA_EVENT, placed);
    listed.mockRestore();
  });
});

describe('spells held until they go off', () => {
  const casts = (l: SheetLive) => (l.cast as ReturnType<typeof vi.fn>).mock.calls.map(([request]) => request);

  it('casts a readied spell that was let go at once, with no slot, also with none left', async () => {
    const slots = Object.fromEntries(Object.entries(spellsOf('sp-paladin').slots as Record<string, { total: number }>).map(([level, slot]) => [level, { total: slot.total, expended: slot.total }]));
    const l = live({ letGo: { name: 'Cure Wounds', slotLevel: 2 } });
    await open(caster('sp-paladin', { spellcasting: { ...spellsOf('sp-paladin'), slots } }), { live: l });
    await userEvent.click(button('Cast Cure Wounds'));
    expect(casts(l)).toEqual([expect.objectContaining({ name: 'Cure Wounds', slotLevel: 2, spend: false })]);
  });

  it('casts a spell readied from a free use as no ritual, from the listed row too', async () => {
    const l = live({ letGo: { name: 'Cure Wounds', slotLevel: null } });
    await open(caster('sp-paladin'), { live: l });
    await userEvent.click(button('Cast Cure Wounds'));
    expect(casts(l)).toEqual([expect.objectContaining({ name: 'Cure Wounds', slotLevel: null, ritual: false, spend: false, cost: 'action' })]);
  });

  it('asks in Suggest whether a released spell starts its effect, also where the window is the only way', async () => {
    const l = live({ letGo: { name: 'Cure Wounds', slotLevel: 2 }, effectAsks: () => true });
    await open(caster('sp-paladin'), { live: l });
    await userEvent.click(button('Cast Cure Wounds'));
    expect(l.cast).not.toHaveBeenCalled();
    await userEvent.click(button('No effect'));
    expect(casts(l)).toEqual([expect.objectContaining({ name: 'Cure Wounds', slotLevel: 2, spend: false, noEffect: true })]);
  });

  it('begins a casting time of a minute in a fight instead of casting, and casts it once it is done', async () => {
    const spells = [...spellsOf('sp-paladin').spells, { name: 'Slow Rite', level: 2, castingTime: '1 minute', prepared: true, ritual: false, concentration: false }];
    const sheet = caster('sp-paladin', { concentration: null, spellcasting: { ...spellsOf('sp-paladin'), spells } });
    const castLong = vi.fn(async () => true);
    const l = live({ castLong });
    const shown = await open(sheet, { live: l });
    await userEvent.click(button('Cast Slow Rite'));
    expect(castLong).toHaveBeenCalledWith({ name: 'Slow Rite', slotLevel: 2, ritual: false });
    expect(l.cast).not.toHaveBeenCalled();
    const done = live({ castLong, castingDone: { name: 'Slow Rite', slotLevel: 2 } });
    update(shown, sheet, done);
    await userEvent.click(button('Cast Slow Rite'));
    expect(casts(done)).toEqual([expect.objectContaining({ name: 'Slow Rite', slotLevel: 2, spend: true })]);
    expect(castLong).toHaveBeenCalledTimes(1);
  });

  it('casts a finished long casting that owes a concentration save only on the DM\'s word', async () => {
    const spells = [...spellsOf('sp-paladin').spells, { name: 'Slow Rite', level: 2, castingTime: '1 minute', prepared: true, ritual: false, concentration: false }];
    const concentration = { spell: 'Slow Rite', holding: 'casting', pendingSaves: [{ dc: 10, damage: 4 }] };
    const sheet = caster('sp-paladin', { concentration, spellcasting: { ...spellsOf('sp-paladin'), spells } });
    const mine = live({ castingDone: { name: 'Slow Rite', slotLevel: 2 } });
    const shown = await open(sheet, { live: mine });
    await userEvent.click(button('Cast Slow Rite'));
    expect(screen.getByText('Roll the concentration save first.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cast' })).toBeNull();
    await userEvent.click(button('Cancel'));
    const dm = live({ castingDone: { name: 'Slow Rite', slotLevel: 2, dm: true } });
    update(shown, sheet, dm);
    await userEvent.click(button('Cast Slow Rite'));
    expect(screen.getByText('Roll the concentration save first. Cast anyway?')).toBeInTheDocument();
    await userEvent.click(button('Cast'));
    expect(casts(dm)).toHaveLength(1);
  });

  const withRite = (more: Record<string, unknown> = {}) => {
    const spells = [...spellsOf('sp-paladin').spells, { name: 'Slow Rite', level: 2, castingTime: '1 minute', prepared: true, ritual: false, concentration: false, ...more }];
    return caster('sp-paladin', { concentration: null, spellcasting: { ...spellsOf('sp-paladin'), spells } });
  };

  it('knows a linked spell the sheet names otherwise by its id, let go and with its long casting done', async () => {
    const key = queryKeys.campaignSpells(withRite().campaignId!);
    const stored = queryClient.getQueryData<SpellSummary[]>(key)!;
    const rite = { id: 'lib-rite', name: 'Slow Rite', level: 2, castingTime: '1 minute', school: 'evocation', source: 'srd', concentration: false, ritual: false, classes: [] } as unknown as SpellSummary;
    queryClient.setQueryData(key, [...stored, rite]);
    onTestFinished(() => { queryClient.setQueryData(key, stored); });
    const castLong = vi.fn(async () => true);
    const released = live({ castLong, letGo: { id: 'lib-rite', name: 'Slow Rite', slotLevel: 2 } });
    const shown = await open(withRite({ name: 'My Rite', librarySpellId: 'lib-rite' }), { live: released });
    await userEvent.click(button('Cast My Rite'));
    // Nothing of a slot of its own: it was spent as the spell was readied.
    expect(casts(released)).toEqual([expect.objectContaining({ id: 'lib-rite', name: 'My Rite', slotLevel: 2, spend: false })]);
    const done = live({ castLong, castingDone: { id: 'lib-rite', name: 'Slow Rite', slotLevel: 2 } });
    update(shown, withRite({ name: 'My Rite', librarySpellId: 'lib-rite' }), done);
    await userEvent.click(button('Cast My Rite'));
    expect(casts(done)).toEqual([expect.objectContaining({ name: 'My Rite', spend: true })]);
    expect(castLong).not.toHaveBeenCalled();
  });

  it('ends a running spell the sheet names otherwise in its own row, and lists it nowhere else', async () => {
    const sheet = withRite({ name: 'My Rite', librarySpellId: 'lib-rite', concentration: true });
    const running = { ...sheet, data: { ...(sheet.data as object), concentration: { spell: 'Slow Rite', librarySpellId: 'lib-rite' } } } as Character;
    const l = live();
    await open(running, { live: l });
    expect(screen.queryByRole('button', { name: 'End concentration on Slow Rite' })).toBeNull();
    await userEvent.click(button('Reaction'));
    await userEvent.click(button('End concentration on My Rite'));
    expect(l.endConcentration).toHaveBeenCalledTimes(1);
  });

  it('casts a long casting that is done by its row\'s button, and ends one under way', async () => {
    const sheet = withRite({ concentration: true });
    const holding = { ...sheet, data: { ...(sheet.data as object), concentration: { spell: 'Slow Rite', holding: 'casting' } } } as Character;
    const castLong = vi.fn(async () => true);
    const shown = await open(holding, { live: live({ castLong }) });
    expect(button('End concentration on Slow Rite')).toBeInTheDocument();
    const done = live({ castLong, castingDone: { name: 'Slow Rite', slotLevel: 2 } });
    update(shown, holding, done);
    await userEvent.click(button('Cast Slow Rite'));
    expect(casts(done)).toHaveLength(1);
  });

  it('knows a spell without a link by its name in any case', async () => {
    const castLong = vi.fn(async () => true);
    const done = live({ castLong, castingDone: { id: 'lib-rite', name: 'slow rite', slotLevel: 2 } });
    await open(withRite(), { live: done });
    await userEvent.click(button('Cast Slow Rite'));
    expect(casts(done)).toHaveLength(1);
  });

  it('does not take a casting begun as the ritual for the spell with its slot', async () => {
    const castLong = vi.fn(async () => true);
    const l = live({ castLong, castingDone: { name: 'Slow Rite', slotLevel: null, ritual: true } });
    await open(withRite(), { live: l });
    await userEvent.click(button('Cast Slow Rite'));
    expect(castLong).toHaveBeenCalledTimes(1);
    expect(l.cast).not.toHaveBeenCalled();
  });

  it('asks where a long casting may be passed over, and casts at once or begins it', async () => {
    const castLong = vi.fn(async () => true);
    const l = live({ castLong, castAnyway: { ownTurn: true } });
    await open(withRite(), { live: l });
    await userEvent.click(button('Cast Slow Rite'));
    expect(screen.getByText('Slow Rite takes the action of 10 turns in a row.')).toBeTruthy();
    await userEvent.click(button('Begin casting'));
    expect(castLong).toHaveBeenCalledTimes(1);
    expect(l.cast).not.toHaveBeenCalled();
    await userEvent.click(button('Cast Slow Rite'));
    await userEvent.click(button('Cast anyway'));
    expect(casts(l)).toEqual([expect.objectContaining({ name: 'Slow Rite', slotLevel: 2, spend: true })]);
    expect(castLong).toHaveBeenCalledTimes(1);
  });

  it('offers on another creature\'s turn only to cast it anyway', async () => {
    const l = live({ castLong: vi.fn(async () => true), castAnyway: { ownTurn: false } });
    await open(withRite(), { live: l });
    await userEvent.click(button('Cast Slow Rite'));
    expect(screen.getByText(/can only begin on the caster's own turn/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Begin casting' })).toBeNull();
    await userEvent.click(button('Cast anyway'));
    expect(casts(l)).toHaveLength(1);
  });
});
