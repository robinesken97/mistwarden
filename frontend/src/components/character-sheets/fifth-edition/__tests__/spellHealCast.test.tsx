// Added for Mistwarden on 2026-12-14.
/** A healing spell cast from the Spells tab hands the sheet its heal roll (dice at the slot, ability modifier, Disciple of Life, Supreme Healing). */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SpellcastingBlock } from '../components/SpellcastingBlock';
import { NO_DAMAGE_ON_CAST } from '@/utils/spellDice';
import type { SheetLive } from '../sheetLive';

/** The cast window's own Cast button, which finishes: the row's button is out of sight while the window is open. */
const footCast = () => within(document.querySelector('[data-cast-picker]') as HTMLElement).getByRole('button', { name: 'Cast' });

const HEAL = { id: 'h', name: 'Heal', level: 6, school: 'Evocation', classes: ['Cleric'], healing: '70', higherLevel: '10' };
const CURE = { id: 'c', name: 'Cure Wounds', level: 1, school: 'Evocation', classes: ['Cleric'], healing: '1d8+mod', higherLevel: '1d8' };
const DOOR = { id: 'd', name: 'Dimension Door', level: 4, school: 'Conjuration', classes: ['Cleric'], damage: '4d6 force' };
const HARM = { id: 'x', name: 'Harm', level: 6, school: 'Necromancy', classes: ['Cleric'], damage: '14d6 necrotic' };

vi.mock('@/hooks/queries', () => ({ useServerConfigQuery: () => ({ data: undefined }) }));
vi.mock('../components/LibraryLink', () => ({
  LibraryChangedNotice: () => null,
  useLibraryReadable: () => true,
  useLinkedSpells: (_campaign: unknown, rows: Array<{ librarySpellId?: string }>) => ({ linked: rows.map((row) => (row.librarySpellId === 'x' ? HARM : row.librarySpellId === 'h' ? HEAL : row.librarySpellId === 'd' ? DOOR : row.librarySpellId ? CURE : null)) }),
}));

const stat = (score: number) => ({ score, modifier: Math.floor((score - 10) / 2) });
const sheet = (features: string[], spells: object[] = [{ name: 'Cure Wounds', level: 1, prepared: true, librarySpellId: 'c' }], slots: object = { 1: { total: 4, expended: 0 }, 2: { total: 3, expended: 0 } }) => ({
  level: 17, proficiencyBonus: 6, class: 'Cleric', classes: [{ name: 'Cleric', level: 17 }],
  stats: { strength: stat(8), dexterity: stat(14), constitution: stat(14), intelligence: stat(10), wisdom: stat(16), charisma: stat(10) },
  featuresAndTraits: features.map((name) => ({ name })),
  spellcasting: { ability: 'Wisdom', slots, spells },
});

function open(features: string[], { mode = 'auto', spells, slots, name = 'Cure Wounds' }: { mode?: string; spells?: object[]; slots?: object; name?: string } = {}) {
  const cast = vi.fn();
  const roll = vi.fn();
  const live = { cast, slotsOnCast: mode, concentrationMode: 'manual' } as unknown as SheetLive;
  const data = sheet(features, spells, slots);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <SpellcastingBlock spellcasting={data.spellcasting as never} character={data} campaignId="c" live={live} onRollDamage={roll} />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: `Cast ${name}` }));
  return { cast, roll };
}

function castAt(features: string[], level: string, mode = 'auto') {
  const { cast } = open(features, { mode });
  fireEvent.click(screen.getByRole('radio', { name: level }));
  fireEvent.click(footCast());
  return cast;
}

describe('casting a healing spell', () => {
  it('rolls the dice of the slot, the Wisdom modifier and Disciple of Life', () => {
    const cast = castAt(['Disciple of Life'], '2nd');
    expect(cast).toHaveBeenCalledWith(expect.objectContaining({
      heal: expect.objectContaining({ expression: '2d8+3+4', purpose: 'Cure Wounds Healing (2nd level, WIS +3, Disciple of Life +4)', terms: [{ label: 'Disciple of Life', amount: 4, kind: 'feature', key: 'subclass' }] }),
    }));
  });
  it('puts the dice at their highest with Supreme Healing', () => {
    const cast = castAt(['Disciple of Life', 'Supreme Healing'], '2nd');
    expect(cast).toHaveBeenCalledWith(expect.objectContaining({ heal: expect.objectContaining({ expression: '16+3+4', maximizedBy: 'Supreme Healing' }) }));
  });
  it('rolls just the dice and the modifier at the spell\'s own level without a feature', () => {
    const cast = castAt([], '1st');
    expect(cast).toHaveBeenCalledWith(expect.objectContaining({ heal: expect.objectContaining({ expression: '1d8+3', purpose: 'Cure Wounds Healing (1st level, WIS +3)' }) }));
  });
  it('rolls no heal with the cast unless Spell slots on cast is auto: the die rolls it', () => {
    const { cast, roll } = open(['Disciple of Life'], { mode: 'manual' });
    fireEvent.click(screen.getByRole('radio', { name: '2nd' }));
    expect(screen.getByText('Healing. Tap the die to roll it.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Roll healing 2d8+3+4 for Cure Wounds' }));
    expect(roll).toHaveBeenCalledWith('2d8+3+4', 'Cure Wounds Healing (2nd level, WIS +3, Disciple of Life +4)');
    fireEvent.click(footCast());
    expect(cast.mock.calls[0][0].heal).toBeUndefined();
  });
  it('shows the roll at the chosen slot: the dice, the summed terms, the chips and what Disciple of Life adds', () => {
    open(['Disciple of Life', 'Supreme Healing']);
    fireEvent.click(screen.getByRole('radio', { name: '2nd' }));
    const picker = document.querySelector('[data-cast-picker]') as HTMLElement;
    expect(picker).toHaveTextContent('2d8 + 7at 2nd level');
    // The slots left stand in the level heads, never doubled in the note.
    expect(picker).toHaveTextContent('Upcast: +1d8 healing per level above 1st');
    expect(picker).not.toHaveTextContent('Left:');
    for (const chip of ['WIS +3', 'Disciple of Life +4', 'Supreme Healing, maximised']) expect(screen.getByText(chip)).toBeInTheDocument();
    expect(picker).toHaveTextContent('Disciple of Life adds 2 plus the slot level to each healing spell, here 2 + 2. Supreme Healing counts every die at its highest.');
  });
  it('Blessed Healer: the caster regains its terms only when the player says the spell heals another creature', () => {
    const { cast } = open(['Blessed Healer']);
    expect(screen.getByText('Blessed Healer: you regain 3 HP as well.')).toBeInTheDocument();
    fireEvent.click(footCast());
    expect(cast.mock.calls[0][0].heal.healsOther).toBeUndefined();
    fireEvent.click(screen.getByRole('button', { name: 'Cast Cure Wounds' }));
    fireEvent.click(screen.getByRole('switch', { name: 'Heals another creature' }));
    fireEvent.click(footCast());
    expect(cast.mock.calls[1][0].heal).toMatchObject({ healsOther: true, selfTerms: [{ label: 'Blessed Healer', amount: 3 }] });
  });
  it('a spell with no heal dice keeps the slot choice, with no die and no chips', () => {
    open([], { spells: [{ name: 'Aid', level: 2, prepared: true }], name: 'Aid' });
    const picker = document.querySelector('[data-cast-picker]') as HTMLElement;
    expect(picker.querySelectorAll('[role=radio]')).toHaveLength(1);
    expect(picker.querySelector('button[aria-label^="Roll"]')).toBeNull();
    // Nothing to add to the slot heads and the segments: no note.
    expect(picker).not.toHaveTextContent('Pick the spell slot');
    expect(picker).not.toHaveTextContent('Left:');
  });
  it('a flat heal (Heal, 70) shows its number with no die to tap', () => {
    open([], { spells: [{ name: 'Heal', level: 6, prepared: true, librarySpellId: 'h' }], slots: { 6: { total: 1, expended: 0 } }, name: 'Heal' });
    const picker = document.querySelector('[data-cast-picker]') as HTMLElement;
    expect(picker).toHaveTextContent('70at 6th levelHealing. It is added with the cast.');
    expect(picker.querySelector('button[aria-label^="Roll"]')).toBeNull();
  });
  it('a higher slot rolls no damage with the cast for a spell whose damage is no part of casting it (Dimension Door\'s mishap)', () => {
    const { cast } = open([], { spells: [{ name: 'Dimension Door', level: 4, prepared: true, librarySpellId: 'd' }], slots: { 5: { total: 1, expended: 0 } }, name: 'Dimension Door' });
    fireEvent.click(screen.getByRole('button', { name: 'Cast Dimension Door' }));
    fireEvent.click(footCast());
    expect(cast).toHaveBeenCalledWith(expect.objectContaining({ slotLevel: 5 }));
    expect(cast.mock.calls[0][0].damage).toBeUndefined();
  });
  it.each(['Phantasmal Killer', 'Flame Blade', 'Faithful Hound', 'Delayed Blast Fireball'])('%s deals its damage after the cast, never with it', (name) => {
    expect(NO_DAMAGE_ON_CAST.has(name)).toBe(true);
  });
  it('a higher slot rolls the base damage with the cast where the higher level text adds no dice (Harm)', () => {
    const { cast } = open([], { spells: [{ name: 'Harm', level: 6, prepared: true, librarySpellId: 'x' }], slots: { 7: { total: 1, expended: 0 } }, name: 'Harm' });
    fireEvent.click(screen.getByRole('button', { name: 'Cast Harm' }));
    fireEvent.click(footCast());
    expect(cast.mock.calls[0][0].damage).toMatchObject({ expression: '14d6' });
  });
  it('names nine levels by their number, so they fit one row', () => {
    const nine = Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8, 9].map((l) => [l, { total: 1, expended: 0 }]));
    open([], { slots: nine });
    expect(screen.getAllByRole('radio').map((r) => r.textContent)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9']);
  });
});
