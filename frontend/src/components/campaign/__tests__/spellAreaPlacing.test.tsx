/**
 * Placing a spell's area from the Spell Library: the AoE panel's From
 * spell fills the template from a spell with an area and lists one without
 * greyed; a sheet's Place area shows only on the campaign page with a map,
 * for a spell whose name the library knows with an area, and opens the map's
 * AoE tool with it.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import SpellAreaPicker from '../map/SpellAreaPicker';
import { PlaceItemArea, PlaceSpellArea } from '@/components/character-sheets/fifth-edition/components/PlaceSpellArea';
import { durationInBrief, durationRounds, PLACE_SPELL_AREA_EVENT, roundsInWords, SpellAreaCampaign, spellAoE, type SpellAoE } from '@/utils/spells';
import type { SpellSummary } from '@/types/spells';
import { chooseOption } from '@/test/select';

const api = vi.hoisted(() => ({ listCampaignSpells: vi.fn() }));
vi.mock('@/services/api', () => ({ api, default: api }));

function spell(over: Partial<SpellSummary>): SpellSummary {
  return {
    id: 'x', name: 'X', source: 'srd', gameSystem: null, campaignId: null, level: 3, school: 'Evocation', castingTime: null,
    range: null, components: null, duration: null, concentration: false, ritual: false, area: null, element: 'none', updatedAt: '2026-12-01T00:00:00.000Z', ...over,
  };
}

const SPELLS = [
  spell({ id: 'cone', name: 'Cone of Cold', level: 5, area: { shape: 'cone', sizeFt: 60 }, element: 'cold' }),
  spell({ id: 'srd-ball', name: 'Fireball', area: { shape: 'sphere', sizeFt: 20 }, element: 'fire' }),
  spell({ id: 'our-ball', name: 'Fireball', source: 'custom', campaignId: 'c1', area: { shape: 'sphere', sizeFt: 30 }, element: 'fire' }),
  spell({ id: 'missile', name: 'Magic Missile', level: 1 }),
];

function wrap(children: ReactNode, campaignId: string | null = 'c1') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <SpellAreaCampaign.Provider value={campaignId}>{children}</SpellAreaCampaign.Provider>
    </QueryClientProvider>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  api.listCampaignSpells.mockResolvedValue(SPELLS);
});

describe('From spell in the AoE panel', () => {
  it('gives an imported spell with no area the area and look of the SRD spell of its name', async () => {
    api.listCampaignSpells.mockResolvedValue([
      spell({ id: 'imp-gale', name: 'Glass Gale', source: 'custom:homebrew' }),
      spell({ id: 'srd-gale', name: 'Glass Gale', area: { shape: 'cone', sizeFt: 30 }, element: 'cold' }),
    ]);
    const onPick = vi.fn<(aoe: SpellAoE) => void>();
    wrap(<SpellAreaPicker campaignId="c1" chosen={null} onPick={onPick} />);
    await userEvent.click(screen.getByRole('button', { name: 'From spell' }));
    const [imported] = await screen.findAllByRole('button', { name: 'Use Glass Gale' });
    await userEvent.click(imported);
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ config: { shape: 'cone', sizeFt: 30 }, element: 'cold', label: 'Glass Gale', spellId: 'imp-gale' }));
  });

  it('fills the template, look and label from a cone spell, and lists a spell with no area only under Any spell', async () => {
    const onPick = vi.fn<(aoe: SpellAoE) => void>();
    wrap(<SpellAreaPicker campaignId="c1" chosen={null} onPick={onPick} />);
    await userEvent.click(screen.getByRole('button', { name: 'From spell' }));
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search spells' }), 'cone');
    await userEvent.click(await screen.findByRole('button', { name: 'Use Cone of Cold' }));
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ config: { shape: 'cone', sizeFt: 60 }, element: 'cold', label: 'Cone of Cold', spellId: 'cone' }));
    // A pick closes the dialog.
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'From spell' }));
    await userEvent.clear(screen.getByRole('searchbox', { name: 'Search spells' }));
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search spells' }), 'missile');
    expect(screen.queryByRole('button', { name: 'Use Magic Missile' })).not.toBeInTheDocument();
    chooseOption(screen.getByRole('combobox', { name: 'Area' }), 'Any spell');
    await userEvent.click(screen.getByRole('button', { name: 'Use Magic Missile' }));
    expect(screen.getByRole('status')).toHaveTextContent('Magic Missile has no area');
    expect(onPick).toHaveBeenCalledTimes(1);
  });

  it('narrows the list by level', async () => {
    wrap(<SpellAreaPicker campaignId="c1" chosen={null} onPick={() => {}} />);
    await userEvent.click(screen.getByRole('button', { name: 'From spell' }));
    await screen.findByRole('button', { name: 'Use Cone of Cold' });
    chooseOption(screen.getByRole('combobox', { name: 'Spell level' }), '5');
    expect(screen.getByRole('button', { name: 'Use Cone of Cold' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Use Fireball' })).not.toBeInTheDocument();
  });

  it('names the spell the area came from in the field, with its level, size and duration', async () => {
    const aoe = spellAoE(spell({ id: 'sg', name: 'Spirit Guardians', school: 'Conjuration', area: { shape: 'sphere', sizeFt: 15 }, duration: 'Concentration, up to 10 minutes' }));
    wrap(<SpellAreaPicker campaignId="c1" chosen={aoe} onPick={() => {}} />);
    const field = screen.getByRole('button', { name: 'From spell: Spirit Guardians' });
    expect(field).toHaveTextContent('Spirit GuardiansLevel 315 ft10 min');
  });
});

describe('what an area keeps of its spell', () => {
  it('reads the clock, the first dice and their type, and the save from the library', () => {
    expect(spellAoE(spell({ id: 'sg', name: 'Spirit Guardians', area: { shape: 'sphere', sizeFt: 15 }, element: 'radiant', duration: 'Concentration, up to 10 minutes', damage: '3d8 radiant', saveAbility: 'wisdom' }))?.zone)
      .toEqual({ rounds: 100, damage: '3d8', damageType: 'radiant', saveAbility: 'wis', effect: 'slowed' });
    expect(spellAoE(spell({ id: 'f', name: 'Fog Cloud', area: { shape: 'sphere', sizeFt: 20 }, duration: 'Concentration, up to 1 hour' }))?.zone)
      .toEqual({ rounds: 600, damage: null, damageType: null, saveAbility: null, effect: 'heavilyObscured' });
    // Lasting: Moonbeam keeps its dice and save for the turns spent inside.
    expect(spellAoE(spell({ id: 'mb', name: 'Moonbeam', area: { shape: 'cylinder', sizeFt: 5 }, duration: 'Concentration, up to 1 minute', damage: '2d10 radiant', saveAbility: 'constitution' }))?.zone)
      .toMatchObject({ rounds: 10, damage: '2d10', damageType: 'radiant', saveAbility: 'con' });
    expect(durationRounds('Instantaneous')).toBeNull();
    expect(durationInBrief('Until dispelled or triggered')).toBe('Until used');
    expect(durationInBrief('8 hours')).toBe('8 hours');
    expect(roundsInWords(90)).toBe('9 min');
    expect(roundsInWords(8)).toBe('8 rounds');
    expect(roundsInWords(1200)).toBe('2 hours');
  });
});

describe('an instantaneous spell\'s area', () => {
  it('keeps no dice or save: the cast dealt them, a creature walking in later takes nothing', () => {
    const aoe = spellAoE(spell({ id: 'fb', name: 'Fireball', area: { shape: 'sphere', sizeFt: 20 }, element: 'fire', duration: 'Instantaneous', damage: '8d6 fire', saveAbility: 'dexterity' }));
    expect(aoe?.zone).toEqual({ rounds: null, damage: null, damageType: null, saveAbility: null });
    expect(aoe?.config).toEqual({ shape: 'sphere', sizeFt: 20 });
  });
});

describe('Place area on a sheet', () => {
  it('shows for a spell the library knows with an area, and places the campaign\'s own of that name', async () => {
    const placed = vi.fn();
    window.addEventListener(PLACE_SPELL_AREA_EVENT, placed);
    wrap(<PlaceSpellArea name="fireball" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Place area of fireball' }));
    window.removeEventListener(PLACE_SPELL_AREA_EVENT, placed);
    expect((placed.mock.calls[0][0] as CustomEvent<SpellAoE>).detail).toMatchObject({ spellId: 'our-ball', config: { shape: 'sphere', sizeFt: 30 } });
  });

  it('places the spell a row is linked to, whatever the row is named', async () => {
    const placed = vi.fn();
    window.addEventListener(PLACE_SPELL_AREA_EVENT, placed);
    wrap(<PlaceSpellArea name="My big ball" spellId="srd-ball" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Place area of My big ball' }));
    window.removeEventListener(PLACE_SPELL_AREA_EVENT, placed);
    expect((placed.mock.calls[0][0] as CustomEvent<SpellAoE>).detail).toMatchObject({ spellId: 'srd-ball', config: { shape: 'sphere', sizeFt: 20 } });
  });

  it('places a linked spell the list leaves out, from the spell the sheet read by its id', async () => {
    const placed = vi.fn();
    window.addEventListener(PLACE_SPELL_AREA_EVENT, placed);
    const outOfBook = spell({ id: 'filtered', name: 'Hail Ring', area: { shape: 'sphere', sizeFt: 15 }, element: 'cold' });
    wrap(<PlaceSpellArea name="Hail Ring" spellId="filtered" resolved={outOfBook} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Place area of Hail Ring' }));
    window.removeEventListener(PLACE_SPELL_AREA_EVENT, placed);
    expect((placed.mock.calls[0][0] as CustomEvent<SpellAoE>).detail).toMatchObject({ spellId: 'filtered', config: { shape: 'sphere', sizeFt: 15 } });
  });

  it('is not shown for a spell without an area, nor one the library does not know', async () => {
    // Fireball's button says the list has arrived.
    wrap(<><PlaceSpellArea name="Magic Missile" /><PlaceSpellArea name="Eldritch Whisper" /><PlaceSpellArea name="Fireball" /></>);
    await screen.findByRole('button', { name: 'Place area of Fireball' });
    expect(screen.getAllByRole('button', { name: /Place area/ })).toHaveLength(1);
  });

  it('is not shown away from a campaign\'s map, and asks for no spells there', async () => {
    wrap(<PlaceSpellArea name="Fireball" />, null);
    expect(screen.queryByRole('button', { name: /Place area/ })).not.toBeInTheDocument();
    expect(api.listCampaignSpells).not.toHaveBeenCalled();
  });
});

// Mistwarden, 2026-12-14 (terrain mock 13): an inventory item that makes an area opens the same card, filled from it.
describe('Place area on an item', () => {
  const symbol = { src: 'wand.svg', ring: 'r' };
  it("places Wand of Web's spell, From item, with difficult terrain on", async () => {
    api.listCampaignSpells.mockResolvedValue([...SPELLS, spell({ id: 'web', name: 'Web', level: 2, area: { shape: 'cube', sizeFt: 20 }, duration: 'Concentration, up to 1 hour' })]);
    const placed = vi.fn();
    window.addEventListener(PLACE_SPELL_AREA_EVENT, placed);
    wrap(<PlaceItemArea name="Wand of Web" symbol={symbol} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Place area of Wand of Web' }));
    window.removeEventListener(PLACE_SPELL_AREA_EVENT, placed);
    expect(screen.getByText('1 charge casts Web, save DC 15. Opens Spell area with Web filled in.')).toBeTruthy();
    expect((placed.mock.calls[0][0] as CustomEvent<SpellAoE>).detail).toMatchObject({
      spellId: 'web', difficult: true, config: { shape: 'cube', sizeFt: 20 }, fromItem: { name: 'Wand of Web', parts: ['1 charge', 'Web', 'DC 15'] },
    });
  });

  it('places Ball bearings as their own 10 ft square with difficult terrain off, and nothing for an item that makes no area', async () => {
    const placed = vi.fn();
    window.addEventListener(PLACE_SPELL_AREA_EVENT, placed);
    wrap(<><PlaceItemArea name="Ball bearings (bag of 1000)" symbol={symbol} /><PlaceItemArea name="Rope, hempen" symbol={symbol} /></>);
    await userEvent.click(await screen.findByRole('button', { name: 'Place area of Ball bearings (bag of 1000)' }));
    window.removeEventListener(PLACE_SPELL_AREA_EVENT, placed);
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect((placed.mock.calls[0][0] as CustomEvent<SpellAoE>).detail).toMatchObject({ spellId: null, difficult: false, label: 'Ball bearings', config: { shape: 'cube', sizeFt: 10 } });
  });
});
