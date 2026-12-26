// Added for Mistwarden on 2026-12-14.
/** A healing spell cast from the Spells tab hands the sheet its heal roll (dice at the slot, ability modifier, Disciple of Life, Supreme Healing). */
import { describe, it, expect, vi } from 'vitest';
import { act, render, screen, fireEvent, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SpellsSheet, openSpells } from './spellsSheet';
import { NO_DAMAGE_ON_CAST } from '@/utils/spellDice';
import type { SheetLive } from '../sheetLive';

/** The cast window's own Cast button, which finishes: the row's button is out of sight while the window is open. */
const footCast = () => within(document.querySelector('[data-cast-picker]') as HTMLElement).getByRole('button', { name: 'Cast' });
const row = (level: number) => document.querySelector(`[data-cast-row="${level}"]`) as HTMLElement;
const pick = (level: number) => fireEvent.click(row(level));

const HEAL = { id: 'h', source: 'srd', name: 'Heal', level: 6, school: 'Evocation', classes: ['Cleric'], healing: '70', higherLevel: '10' };
const CURE = { id: 'c', source: 'srd', name: 'Cure Wounds', level: 1, school: 'Evocation', classes: ['Cleric'], healing: '1d8+mod', higherLevel: '1d8' };
const DOOR = { id: 'd', source: 'srd', name: 'Dimension Door', level: 4, school: 'Conjuration', classes: ['Cleric'], damage: '4d6 force' };
// Entries that add up, alternatives, and one of five rays.
const STRIKE = { id: 'f', source: 'srd', name: 'Flame Strike', level: 5, school: 'Evocation', classes: ['Cleric'], damage: '4d6 fire; 4d6 radiant' };
const SPIRITS = { id: 's', source: 'srd', name: 'Spirit Guardians', level: 3, school: 'Conjuration', classes: ['Cleric'], damage: '3d8 radiant; 3d8 necrotic' };
const SPRAY = { id: 'p', source: 'srd', name: 'Prismatic Spray', level: 7, school: 'Evocation', classes: ['Cleric'], damage: '10d6 fire; 10d6 acid; 10d6 lightning; 10d6 poison; 10d6 cold' };
// Invented rows whose own noCastDamage flag says so (no SRD name the app knows).
const LATENT = { id: 'l', source: 'srd', name: 'Twin Blast', level: 1, school: 'Evocation', classes: ['Cleric'], damage: '4d6 force', higherLevel: '1d6', noCastDamage: true };
const MEND = { id: 'm', source: 'srd', name: 'Slow Mend', level: 1, school: 'Evocation', classes: ['Cleric'], healing: '1d8+mod', higherLevel: '1d8', noCastDamage: true };
const HARM = { id: 'x', source: 'srd', name: 'Harm', level: 6, school: 'Necromancy', classes: ['Cleric'], damage: '14d6 necrotic' };

vi.mock('@/hooks/queries', async (original) => ({
  ...await original<object>(), useServerConfigQuery: () => ({ data: undefined }) }));
vi.mock('../components/LibraryLink', async (original) => ({
  ...await original<object>(),
  LibraryChangedNotice: () => null,
  useLibraryReadable: () => true,
  useLinkedSpells: (_campaign: unknown, rows: Array<{ librarySpellId?: string }>) => ({ linked: rows.map((row) => (row.librarySpellId === 'l' ? LATENT : row.librarySpellId === 'm' ? MEND : row.librarySpellId === 'x' ? HARM : row.librarySpellId === 'f' ? STRIKE : row.librarySpellId === 's' ? SPIRITS : row.librarySpellId === 'p' ? SPRAY : row.librarySpellId === 'h' ? HEAL : row.librarySpellId === 'd' ? DOOR : row.librarySpellId ? CURE : null)) }),
}));

const stat = (score: number) => ({ score, modifier: Math.floor((score - 10) / 2) });
const sheet = (features: string[], spells: object[] = [{ name: 'Cure Wounds', level: 1, prepared: true, librarySpellId: 'c' }], slots: object = { 1: { total: 4, expended: 0 }, 2: { total: 3, expended: 0 } }) => ({
  level: 17, proficiencyBonus: 6, class: 'Cleric', classes: [{ name: 'Cleric', level: 17 }],
  stats: { strength: stat(8), dexterity: stat(14), constitution: stat(14), intelligence: stat(10), wisdom: stat(16), charisma: stat(10) },
  featuresAndTraits: features.map((name) => ({ name })),
  spellcasting: { ability: 'Wisdom', slots, spells },
});

function open(features: string[], { mode = 'auto', spells, slots, name = 'Cure Wounds', client = new QueryClient({ defaultOptions: { queries: { retry: false } } }) }: { mode?: string; spells?: object[]; slots?: object; name?: string; client?: QueryClient } = {}) {
  const cast = vi.fn();
  const roll = vi.fn();
  const live = { cast, slotsOnCast: mode, concentrationMode: 'manual' } as unknown as SheetLive;
  const data = sheet(features, spells, slots);
  render(
    <QueryClientProvider client={client}>
      <SpellsSheet spellcasting={data.spellcasting as never} character={data} campaignId="c" live={live} onRollDamage={roll} />
    </QueryClientProvider>,
  );
  openSpells();
  fireEvent.click(screen.getByRole('button', { name: `Cast ${name}` }));
  return { cast, roll };
}

function castAt(features: string[], level: number) {
  const { cast } = open(features);
  pick(level);
  return cast;
}

describe('casting a healing spell', () => {
  it('reads every level row under one name, with the ordinal in its own slot', () => {
    open([], { slots: Object.fromEntries([1, 2, 3, 4].map((level) => [level, { total: 2, expended: 0 }])) });
    for (const name of ['1st level', '2nd level', '3rd level', '4th level']) expect(screen.getByRole('menuitem', { name: new RegExp(`^${name}`) })).toBeInTheDocument();
  });
  it('rolls the dice of the slot, the Wisdom modifier and Disciple of Life', () => {
    const cast = castAt(['Disciple of Life'], 2);
    expect(cast).toHaveBeenCalledWith(expect.objectContaining({
      heal: expect.objectContaining({ expression: '2d8+3+4', purpose: 'Cure Wounds Healing (2nd level, WIS +3, Disciple of Life +4)', terms: [{ label: 'Disciple of Life', amount: 4, kind: 'feature', key: 'class:cleric' }] }),
    }));
  });
  it('puts the dice at their highest with Supreme Healing', () => {
    const cast = castAt(['Disciple of Life', 'Supreme Healing'], 2);
    expect(cast).toHaveBeenCalledWith(expect.objectContaining({ heal: expect.objectContaining({ expression: '16+3+4', maximizedBy: 'Supreme Healing' }) }));
  });
  it('rolls just the dice and the modifier at the spell\'s own level without a feature', () => {
    const cast = castAt([], 1);
    expect(cast).toHaveBeenCalledWith(expect.objectContaining({ heal: expect.objectContaining({ expression: '1d8+3', purpose: 'Cure Wounds Healing (1st level, WIS +3)' }) }));
  });
  it('rolls no heal with the cast unless Spell slots on cast is auto: the die rolls it', () => {
    const { cast, roll } = open(['Disciple of Life'], { mode: 'manual' });
    pick(2);
    expect(screen.getByText('Healing. Tap the die to roll it.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Roll healing 2d8+3+4 for Cure Wounds' }));
    expect(roll).toHaveBeenCalledWith('2d8+3+4', 'Cure Wounds Healing (2nd level, WIS +3, Disciple of Life +4)');
    fireEvent.click(footCast());
    expect(cast.mock.calls[0][0].heal).toBeUndefined();
  });
  it('shows the roll at the chosen slot: the dice, the summed terms, their parts and what Disciple of Life adds', () => {
    open(['Disciple of Life', 'Supreme Healing'], { mode: 'manual' });
    pick(2);
    const picker = document.querySelector('[data-cast-picker]') as HTMLElement;
    expect(picker).toHaveTextContent('2d8 + 7');
    // The level is said once, by the window's head.
    expect(screen.getByRole('dialog').textContent!.match(/2nd level/g)).toHaveLength(1);
    // The parts of the flat number are named in one line, not in chips.
    expect(picker.querySelector('.parts-line .sr-only')).toHaveTextContent('Wisdom +3 + Disciple of Life +4');
    expect(picker).toHaveTextContent('Disciple of Life adds 2 plus the slot level to each healing spell, here 2 + 2. Supreme Healing counts every die at its highest.');
  });
  it('Blessed Healer: the caster regains its terms only when the player says the spell heals another creature', async () => {
    const { cast } = open(['Blessed Healer']);
    pick(1);
    expect(screen.getByText('Blessed Healer: you regain 3 HP as well.')).toBeInTheDocument();
    fireEvent.click(footCast());
    expect(cast.mock.calls[0][0].heal.healsOther).toBeUndefined();
    // The button is off while the cast is on its way.
    await act(async () => {});
    fireEvent.click(screen.getByRole('button', { name: 'Cast Cure Wounds' }));
    pick(1);
    fireEvent.click(screen.getByRole('switch', { name: 'Heals another creature' }));
    fireEvent.click(footCast());
    expect(cast.mock.calls[1][0].heal).toMatchObject({ healsOther: true, selfTerms: [{ label: 'Blessed Healer', amount: 3 }] });
  });
  it('casts at once at the spell\'s own single level, with no menu and no window', () => {
    const { cast } = open([], { spells: [{ name: 'Aid', level: 2, prepared: true }], name: 'Aid' });
    expect(cast).toHaveBeenCalledWith({ name: 'Aid', spellLevel: 2, slotLevel: 2, ritual: false, spend: true });
    expect(document.querySelector('[data-cast-menu], [data-cast-picker]')).toBeNull();
  });
  it('a flat heal (Heal, 70) rolled by hand shows its number with no die to tap', () => {
    open([], { spells: [{ name: 'Heal', level: 6, prepared: true, librarySpellId: 'h' }], slots: { 6: { total: 1, expended: 0 } }, name: 'Heal', mode: 'manual' });
    const picker = document.querySelector('[data-cast-picker]') as HTMLElement;
    expect(picker).toHaveTextContent('70Healing');
    expect(picker.querySelector('button[aria-label^="Roll"]')).toBeNull();
  });
  it('names the pact slots in a level\'s count, and the question says a pact slot would be spent', () => {
    const client = new QueryClient();
    const data = sheet([], [{ name: 'Aid', level: 2, prepared: true }], { 2: { total: 2, expended: 0 } }) as { spellcasting: Record<string, unknown> };
    data.spellcasting.pactSlots = { level: 3, total: 2, expended: 1 };
    const live = { cast: vi.fn(), slotsOnCast: 'suggest', concentrationMode: 'manual' } as unknown as SheetLive;
    render(<QueryClientProvider client={client}><SpellsSheet spellcasting={data.spellcasting as never} character={data as never} campaignId="c" live={live} /></QueryClientProvider>);
    openSpells();
    fireEvent.click(screen.getByRole('button', { name: 'Cast Aid' }));
    expect(row(2)).toHaveTextContent('2 left');
    // With ordinary slots too, the pact slots are a row of their own; the 3rd level has no ordinary ones.
    expect(document.querySelector('[data-cast-row="3"]')).toBeNull();
    const pact = document.querySelector('[data-cast-row="pact"]') as HTMLElement;
    expect(pact).toHaveTextContent('Pact, 3rd level');
    expect(pact).toHaveTextContent('1 left');
    fireEvent.click(pact);
    expect(screen.getByText('Spend a 3rd-level pact slot?')).toBeInTheDocument();
  });
  describe('ordinary and pact slots at one level', () => {
    const both = (ordinary: number, pact: number, mode: 'auto' | 'suggest' | 'manual' = 'auto') => {
      const data = sheet([], [{ name: 'Aid', level: 2, prepared: true }], { 2: { total: 2, expended: 2 - ordinary } }) as { spellcasting: Record<string, unknown> };
      data.spellcasting.pactSlots = { level: 2, total: 2, expended: 2 - pact };
      const cast = vi.fn();
      const live = { cast, slotsOnCast: mode, concentrationMode: 'manual' } as unknown as SheetLive;
      render(<QueryClientProvider client={new QueryClient()}><SpellsSheet spellcasting={data.spellcasting as never} character={data as never} campaignId="c" live={live} /></QueryClientProvider>);
      openSpells();
      fireEvent.click(screen.getByRole('button', { name: 'Cast Aid' }));
      return cast;
    };
    const pactRow = () => document.querySelector('[data-cast-row="pact"]') as HTMLElement;
    it('are two rows, each spending its own kind', async () => {
      const cast = both(1, 2);
      expect(row(2)).toHaveTextContent(/^2nd level.*1 left$/);
      expect(pactRow()).toHaveTextContent(/^Pact, 2nd level.*2 left$/);
      expect(pactRow().querySelector('[data-symbol]')).not.toBeNull();
      expect(row(2).querySelector('[data-symbol]')).toBeNull();
      pick(2);
      expect(cast).toHaveBeenLastCalledWith(expect.objectContaining({ slotLevel: 2, slotPool: 2, spend: true }));
      await act(async () => {});
      fireEvent.click(screen.getByRole('button', { name: 'Cast Aid' }));
      fireEvent.click(pactRow());
      expect(cast).toHaveBeenLastCalledWith(expect.objectContaining({ slotLevel: 2, slotPool: 'pact', spend: true }));
    });
    it('casts at once with the kind that is left', () => {
      expect(both(0, 1)).toHaveBeenCalledWith(expect.objectContaining({ slotLevel: 2, slotPool: 'pact' }));
    });
    it('names the ordinary slot in the question once it is chosen', () => {
      both(1, 2, 'suggest');
      pick(2);
      expect(screen.getByText('Spend a 2nd-level slot?')).toBeInTheDocument();
    });
  });
  it('says "same effect" where a higher slot adds nothing, and leaves that row on', () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    client.setQueryData(['campaign-spell', 'c', 'd'], { description: 'You teleport yourself.' });
    const { cast } = open([], { spells: [{ name: 'Dimension Door', level: 4, prepared: true, librarySpellId: 'd' }], slots: { 4: { total: 1, expended: 0 }, 5: { total: 1, expended: 0 } }, name: 'Dimension Door', client });
    expect(row(4)).not.toHaveTextContent('same effect');
    expect(row(5)).toHaveTextContent('5th levelsame effect1 left');
    pick(5);
    expect(cast).toHaveBeenCalledWith(expect.objectContaining({ slotLevel: 5, spend: true }));
  });
  it('a higher slot rolls no damage with the cast for a spell whose damage is no part of casting it (Dimension Door\'s mishap)', () => {
    const { cast } = open([], { spells: [{ name: 'Dimension Door', level: 4, prepared: true, librarySpellId: 'd' }], slots: { 5: { total: 1, expended: 0 } }, name: 'Dimension Door' });
    // Only a higher slot is free: the menu opens with its one row, without the mishap's damage.
    expect(cast).not.toHaveBeenCalled();
    expect(row(5)).not.toHaveTextContent('4d6');
    pick(5);
    expect(cast).toHaveBeenCalledWith(expect.objectContaining({ slotLevel: 5 }));
    expect(cast.mock.calls[0][0].damage).toBeUndefined();
  });
  it('a row flagged noCastDamage shows no damage in a slot\'s row and rolls none with a higher slot', () => {
    const { cast } = open([], { spells: [{ name: 'Twin Blast', level: 1, prepared: true, librarySpellId: 'l' }], slots: { 2: { total: 1, expended: 0 } }, name: 'Twin Blast' });
    expect(row(2)).not.toHaveTextContent('5d6');
    pick(2);
    expect(cast.mock.calls[0][0].damage).toBeUndefined();
  });
  it('a row flagged noCastDamage rolls no heal with the cast, also where Spell slots on cast is auto', () => {
    const { cast } = open([], { spells: [{ name: 'Slow Mend', level: 1, prepared: true, librarySpellId: 'm' }], name: 'Slow Mend' });
    pick(2);
    expect(cast.mock.calls[0][0].heal).toBeUndefined();
  });
  it.each(['Phantasmal Killer', 'Flame Blade', 'Faithful Hound', 'Delayed Blast Fireball'])('%s deals its damage after the cast, never with it', (name) => {
    expect(NO_DAMAGE_ON_CAST.has(name)).toBe(true);
  });
  it('a higher slot rolls the base damage with the cast where the higher level text adds no dice (Harm)', () => {
    const { cast } = open([], { spells: [{ name: 'Harm', level: 6, prepared: true, librarySpellId: 'x' }], slots: { 7: { total: 1, expended: 0 } }, name: 'Harm' });
    pick(7);
    expect(cast.mock.calls[0][0].damage).toMatchObject({ expression: '14d6' });
  });
  it('offers a row for each of nine levels, with what a slot of it heals and what is left', () => {
    const nine = Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8, 9].map((l) => [l, { total: 1, expended: 0 }]));
    open([], { slots: nine });
    expect(screen.getAllByRole('menuitem').map((r) => r.getAttribute('data-cast-row'))).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9']);
    expect(row(1)).toHaveTextContent('1st level1d8 + 31 left');
    expect(row(9)).toHaveTextContent('9th level9d8 + 31 left');
  });
});

describe('a spell with several damage entries', () => {
  it.each([
    ['Flame Strike', 'f', 5, true], ['Spirit Guardians', 's', 3, false], ['Prismatic Spray', 'p', 7, false],
  ] as const)('%s joins them with a plus only where they add up', (name, id, level, sum) => {
    open([], { name, spells: [{ name, level, prepared: true, librarySpellId: id }], slots: { [level]: { total: 1, expended: 0 }, [level + 1]: { total: 1, expended: 0 } } });
    const facts = [...document.querySelectorAll('[data-spells-tab] [data-row-item] .library-row-parts > span')].filter((part) => part.querySelector('[data-dice-term]'));
    const count = name === 'Prismatic Spray' ? 5 : 2;
    expect(facts).toHaveLength(sum ? 1 : count);
    expect(facts.map((fact) => fact.textContent).join('').includes('+')).toBe(sum);
    // The cast menu says the same: one term, or a part each with a hairline between.
    expect(row(level).textContent!.includes('+')).toBe(sum);
    expect(row(level).querySelectorAll('.library-row-parts > span')).toHaveLength(sum ? 0 : count);
  });

  it('writes the healing heart behind its dice, in the row and in the cast menu', () => {
    open([], { mode: 'manual' });
    const before = (box: Element) => box.querySelector('[data-dice-term]')!.compareDocumentPosition(box.querySelector('[aria-label="Healing"]')!) & Node.DOCUMENT_POSITION_FOLLOWING;
    expect(before(document.querySelector('[data-spells-tab] [data-row-item] .library-row-parts')!)).toBeTruthy();
    expect(before(row(1))).toBeTruthy();
  });
});
