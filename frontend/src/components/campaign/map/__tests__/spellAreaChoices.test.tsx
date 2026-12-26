// Added for Mistwarden on 2026-12-14.
/**
 * What the Spell area card adds to `area:add` (p04): the clock, the token it
 * follows, what it does to the tokens inside, the dice, type, save and DC,
 * and a DM's wall flags on a line; Damage with no dice places nothing.
 */
import { describe, it, expect } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { spellAoE } from '@/utils/spells';
import { itemAreaAoE } from '@/utils/itemAreas';
import type { SpellSummary } from '@/types/spells';
import { useAreaChoices } from '../SpellAreaCard';

const spiritGuardians = spellAoE({
  id: 'sg', name: 'Spirit Guardians', level: 3, school: 'Conjuration', area: { shape: 'sphere', sizeFt: 15 }, element: 'radiant',
  duration: 'Concentration, up to 10 minutes', damage: '3d8 radiant', saveAbility: 'wisdom',
})!;

describe('the Spell area card\'s choices for a placed area', () => {
  it('places nothing for Damage without dice, and says why', () => {
    const { result } = renderHook(() => useAreaChoices());
    act(() => result.current.setEffect('damage'));
    expect(result.current.zone('sphere', true)).toBe('Type the damage dice first, as 3d8');
    act(() => result.current.setDice('2d10+2'));
    expect(result.current.zone('sphere', true)).toMatchObject({ effect: 'damage', damage: '2d10+2', damageType: 'fire' });
  });

  it('keeps a spell\'s clock, dice and save, the token it follows and a typed DC', () => {
    const { result } = renderHook(() => useAreaChoices());
    act(() => result.current.applySpell(spiritGuardians));
    act(() => result.current.setFollowTokenId('ilse'));
    expect(result.current.unit).toBe('minutes');
    expect(result.current.count).toBe(10);
    expect(result.current.zone('sphere', false)).toEqual({
      followTokenId: 'ilse', remainingRounds: 100, effect: 'slowed', damage: '3d8', damageType: 'radiant', saveAbility: 'wis', saveDc: null, difficultTerrain: false,
      movementCost: null, damageWhen: 'enter', concentrationOf: null,
    });
    act(() => result.current.setSaveDc(15));
    expect(result.current.zone('sphere', false)).toMatchObject({ saveDc: 15 });
    // Nothing: no dice, save or DC go with it, whatever was typed.
    act(() => result.current.setEffect('none'));
    expect(result.current.zone('sphere', false)).toMatchObject({ effect: 'none', damage: null, damageType: null, saveAbility: null, saveDc: null });
  });

  it('sends a typed DC, or a wand\'s, for an area that gives a condition and deals no dice', () => {
    const web = { id: 'web', name: 'Web', level: 2, area: { shape: 'cube' as const, sizeFt: 20 }, element: 'none' as const, duration: 'Concentration, up to 1 hour', saveAbility: 'dexterity' as const, concentration: true };
    const { result } = renderHook(() => useAreaChoices());
    act(() => result.current.applySpell(spellAoE(web)!));
    expect(result.current.conditionSave).toBe('dex');
    expect(result.current.zone('cube', true)).toMatchObject({ damage: null, saveAbility: null, saveDc: null });
    act(() => result.current.setSaveDc(13));
    expect(result.current.zone('cube', true)).toMatchObject({ damage: null, saveAbility: 'dex', saveDc: 13 });
    act(() => result.current.applySpell(itemAreaAoE('Wand of Web', [web as unknown as SpellSummary], { src: '', ring: '' })!.aoe));
    expect(result.current.zone('cube', true)).toMatchObject({ damage: null, saveAbility: 'dex', saveDc: 15 });
  });

  it('keeps a condition spell\'s own save ability, and drops the DC with "None"', () => {
    const web = spellAoE({ id: 'web', name: 'Web', level: 2, area: { shape: 'cube', sizeFt: 20 }, element: 'none', duration: 'Concentration, up to 1 hour', saveAbility: 'constitution' })!;
    const { result } = renderHook(() => useAreaChoices());
    act(() => result.current.applySpell(web));
    expect(result.current.saveAbility).toBe('dex');
    act(() => result.current.setSaveDc(13));
    act(() => result.current.setSaveAbility(null));
    expect(result.current.zone('cube', true)).toMatchObject({ saveAbility: null, saveDc: null });
  });

  it('sends an instantaneous spell\'s area with no dice, save or clock, and a lasting one\'s with them', () => {
    const { result } = renderHook(() => useAreaChoices());
    act(() => result.current.applySpell(spellAoE({ id: 'fb', name: 'Fireball', level: 3, area: { shape: 'sphere', sizeFt: 20 }, element: 'fire', duration: 'Instantaneous', damage: '8d6 fire', saveAbility: 'dexterity' })!));
    expect(result.current.zone('sphere', true)).toMatchObject({ remainingRounds: null, effect: 'none', damage: null, damageType: null, saveAbility: null, saveDc: null, damageWhen: 'enter' });
    act(() => result.current.applySpell(spellAoE({ id: 'mb', name: 'Moonbeam', level: 2, area: { shape: 'cylinder', sizeFt: 5 }, element: 'radiant', duration: 'Concentration, up to 1 minute', damage: '2d10 radiant', saveAbility: 'constitution' })!));
    expect(result.current.zone('cylinder', true)).toMatchObject({ remainingRounds: 10, effect: 'dimLight', damage: '2d10', damageType: 'radiant', saveAbility: 'con' });
  });

  it('sends the wall flags for a DM\'s line only', () => {
    const { result } = renderHook(() => useAreaChoices());
    act(() => result.current.setBlocksSight(true));
    expect(result.current.zone('line', true)).toMatchObject({ blocksSight: true, blocksMovement: false });
    expect(result.current.zone('line', false)).not.toHaveProperty('blocksSight');
    expect(result.current.zone('sphere', true)).not.toHaveProperty('blocksSight');
  });

  it('sends a DM\'s trigger with its own fields: one kind, hidden, once only, the dice and a typed DC (p10)', () => {
    const { result } = renderHook(() => useAreaChoices());
    act(() => result.current.setKind('trigger'));
    act(() => result.current.setFollowTokenId('ilse'));
    act(() => result.current.setEffect('slowed'));
    // Hidden and once only by default; no dice: the trigger only tells the DM.
    expect(result.current.zone('cube', true)).toEqual({
      kind: 'trigger', audience: 'ALL', element: 'none', followTokenId: null, effect: 'none', remainingRounds: null,
      damage: null, damageType: null, saveAbility: null, saveDc: null,
      triggerFiresOn: 'any', triggerCreatureType: null, onceOnly: true, hiddenFromPlayers: true,
    });
    // A save without dice is not sent: nothing would roll it.
    act(() => result.current.setSaveAbility('dex'));
    expect(result.current.zone('cube', true)).toMatchObject({ saveAbility: null, saveDc: null });
    act(() => { result.current.setDice('5d8'); result.current.setFiresOn('kind'); result.current.setOnceOnly(false); });
    expect(result.current.zone('cube', true)).toBe('Type the save DC first.');
    act(() => result.current.setSaveDc(14));
    expect(result.current.zone('cube', true)).toMatchObject({ damage: '5d8', damageType: 'fire', saveAbility: 'dex', saveDc: 14, triggerFiresOn: 'kind', triggerCreatureType: 'undead', onceOnly: false });
    // A player places areas only, whatever the card held.
    expect(result.current.zone('cube', false)).not.toHaveProperty('kind');
  });

  it('sends what makes a trap hard to find and disarm only where it is set, and a DC to dispel only for a magical one', () => {
    const { result } = renderHook(() => useAreaChoices());
    act(() => result.current.setKind('trigger'));
    act(() => { result.current.setDetectDc(15); result.current.setDisableDc(12); result.current.setFallFt(20); result.current.setDispelDc(13); result.current.setMagical(false); });
    const mechanical = result.current.zone('cube', true);
    expect(mechanical).toMatchObject({ detectDc: 15, disableDc: 12, fallFt: 20, magical: false });
    expect(mechanical).not.toHaveProperty('dispelDc');
    act(() => result.current.setMagical(true));
    expect(result.current.zone('cube', true)).toMatchObject({ magical: true, dispelDc: 13 });
    // A player's area is none of it.
    for (const field of ['detectDc', 'disableDc', 'dispelDc', 'magical', 'fallFt']) expect(result.current.zone('cube', false)).not.toHaveProperty(field);
  });

  // Mistwarden, 2026-12-14 (terrain mock 11): Difficult terrain is a switch of its own, on for the spells that make it.
  // D2: Spike Growth's preset names its 2d4 piercing, dealt per 5 ft moved.
  it.each([['Spike Growth', 'damage'], ['Web', 'none'], ['Entangle', 'none'], ['Grease', 'none'], ['Plant Growth', 'none']])('turns Difficult terrain on for %s, and off again for the next spell', (name, effect) => {
    const { result } = renderHook(() => useAreaChoices());
    act(() => result.current.applySpell(spellAoE({ id: name, name, area: { shape: 'sphere', sizeFt: 20 }, element: 'none' })!));
    expect(result.current.difficult).toBe(true);
    expect(result.current.zone('sphere', false)).toMatchObject({ difficultTerrain: true, effect });
    act(() => result.current.applySpell(spiritGuardians));
    expect(result.current.difficult).toBe(false);
  });

  it('keeps Difficult terrain apart from what the area does to tokens inside: Spike Growth is both', () => {
    const { result } = renderHook(() => useAreaChoices());
    act(() => result.current.applySpell(spellAoE({ id: 'spg', name: 'Spike Growth', area: { shape: 'sphere', sizeFt: 20 }, element: 'none', damage: '2d4 piercing', duration: 'Concentration, up to 10 minutes' })!));
    expect(result.current.zone('sphere', false)).toMatchObject({ difficultTerrain: true, effect: 'damage', damage: '2d4', damageType: 'piercing', remainingRounds: 100 });
    act(() => result.current.setDifficult(false));
    expect(result.current.zone('sphere', false)).toMatchObject({ difficultTerrain: false, effect: 'damage' });
  });

  it("fills the card from an item: Wand of Web's spell with terrain on, Caltrops' own square with it off (terrain mock 13 to 15)", () => {
    const symbol = { src: 'wand.svg', ring: 'r' };
    const spells = [{ id: 'web', name: 'Web', source: 'srd', campaignId: null, level: 2, school: 'Conjuration', area: { shape: 'cube', sizeFt: 20 }, element: 'none', duration: 'Concentration, up to 1 hour' }] as unknown as SpellSummary[];
    const wand = itemAreaAoE('Wand of Web', spells, symbol)!;
    expect(wand.aoe.fromItem).toEqual(expect.objectContaining({ name: 'Wand of Web', parts: ['1 charge', 'Web', 'DC 15'] }));
    expect(itemAreaAoE('Caltrops (bag of 20)', spells, symbol)!.aoe.fromItem?.hint).toMatch(/Dexterity save\.$/);
    const { result } = renderHook(() => useAreaChoices());
    act(() => result.current.applySpell(wand.aoe));
    expect(result.current.fromItem?.name).toBe('Wand of Web');
    expect(result.current.zone('cube', false)).toMatchObject({ difficultTerrain: true, remainingRounds: 600 });
    const caltrops = itemAreaAoE('Caltrops (bag of 20)', spells, symbol)!;
    expect(caltrops.aoe.config).toEqual({ shape: 'cube', sizeFt: 5 });
    act(() => result.current.applySpell(caltrops.aoe));
    expect(result.current.zone('cube', false)).toMatchObject({ difficultTerrain: false, effect: 'none' });
    expect(result.current.spellId).toBeNull();
    // A changed shape lets go of the item.
    act(() => result.current.setSpellId(null));
    expect(result.current.fromItem).toBeNull();
    expect(itemAreaAoE('Bag of Holding', spells, symbol)).toBeNull();
    expect(itemAreaAoE('Wand of Fireballs', spells, symbol)).toBeNull(); // no Fireball in this library
  });
});

/** An SRD spell as the library lists it, stored without an area where the seed's reading found none. */
const srd = (name: string, over: Partial<SpellSummary> = {}) => spellAoE({
  id: name, name, level: 2, school: 'Evocation', area: null, element: 'none', duration: 'Concentration, up to 1 minute', ...over,
})!;

describe('the card filled from a spell\'s preset (utils/spellAreaPresets.ts)', () => {
  it('keeps Fog Cloud heavily obscured, with Nothing for the tokens inside', () => {
    const { result } = renderHook(() => useAreaChoices());
    act(() => result.current.applySpell(srd('Fog Cloud', { area: { shape: 'sphere', sizeFt: 20 }, duration: 'Concentration, up to 1 hour' })));
    expect(result.current.effect).toBe('none');
    expect(result.current.sight).toBe('heavilyObscured');
    expect(result.current.zone('sphere', false)).toMatchObject({ effect: 'heavilyObscured', damage: null, remainingRounds: 600 });
  });

  it('places Darkness as magical darkness, and Light as a light a player may place', () => {
    const { result } = renderHook(() => useAreaChoices());
    act(() => result.current.applySpell(srd('Darkness', { area: { shape: 'sphere', sizeFt: 15 }, duration: 'Concentration, up to 10 minutes' })));
    expect(result.current.zone('sphere', false)).toMatchObject({ effect: 'magicalDarkness' });
    act(() => result.current.applySpell(srd('Light', { duration: '1 hour' })));
    expect(result.current.zone('sphere', false)).toMatchObject({ effect: 'light', remainingRounds: 600 });
  });

  it('deals a sight area\'s dice as Damage: Cloudkill', () => {
    const { result } = renderHook(() => useAreaChoices());
    act(() => result.current.applySpell(srd('Cloudkill', { area: { shape: 'sphere', sizeFt: 20 }, damage: '5d8 poison', saveAbility: 'constitution', duration: 'Concentration, up to 10 minutes' })));
    expect(result.current.effect).toBe('damage');
    expect(result.current.zone('sphere', false)).toMatchObject({ effect: 'heavilyObscured', damage: '5d8', damageType: 'poison', saveAbility: 'con' });
  });

  it('lets go of what its spell does to sight when the shape changes', () => {
    const { result } = renderHook(() => useAreaChoices());
    act(() => result.current.applySpell(srd('Darkness', { area: { shape: 'sphere', sizeFt: 15 } })));
    act(() => result.current.setSpellId(null));
    expect(result.current.sight).toBeNull();
    expect(result.current.zone('sphere', false)).toMatchObject({ effect: 'none' });
  });

  it('starts a wall spell\'s switches as its wall blocks, sent for the DM\'s line only', () => {
    const { result } = renderHook(() => useAreaChoices());
    act(() => result.current.applySpell(srd('Wall of Stone', { duration: 'Concentration, up to 10 minutes' })));
    expect(result.current.zone('line', true)).toMatchObject({ blocksSight: true, blocksMovement: true, remainingRounds: 100 });
    expect(result.current.zone('line', false)).not.toHaveProperty('blocksSight');
    act(() => result.current.applySpell(srd('Wall of Force', { duration: 'Concentration, up to 10 minutes' })));
    expect(result.current.zone('line', true)).toMatchObject({ blocksSight: false, blocksMovement: true });
    expect(result.current.burningSide).toBeNull();
  });

  it('keeps Wall of Fire\'s burning side, its dice on the wall itself, and drops it with the spell', () => {
    const { result } = renderHook(() => useAreaChoices());
    act(() => result.current.applySpell(srd('Wall of Fire', { level: 4, damage: '5d8 fire', saveAbility: 'dexterity' })));
    expect(result.current.burningSide).toMatchObject({ depthFt: 10, damage: '5d8' });
    expect(result.current.zone('line', true)).toMatchObject({ blocksSight: true, blocksMovement: false, effect: 'damage', damage: '5d8', damageType: 'fire', remainingRounds: 10 });
    act(() => result.current.setSpellId(null));
    expect(result.current.burningSide).toBeNull();
  });

  // D2: an area's movement cost, when its dice are dealt, and the concentration that holds it.
  it('sends Plant Growth and Wall of Thorns with a foot costing 4, and drops it with Difficult terrain off', () => {
    const { result } = renderHook(() => useAreaChoices());
    act(() => result.current.applySpell(spellAoE({ id: 'pg', name: 'Plant Growth', area: null, element: 'none', duration: 'Instantaneous' })!));
    expect(result.current.zone('sphere', false)).toMatchObject({ difficultTerrain: true, movementCost: 4, remainingRounds: null, damage: null });
    act(() => result.current.setDifficult(false));
    expect(result.current.zone('sphere', false)).toMatchObject({ difficultTerrain: false, movementCost: null });
    act(() => result.current.applySpell(spellAoE({ id: 'wt', name: 'Wall of Thorns', area: null, element: 'none', duration: 'Concentration, up to 10 minutes', concentration: true })!));
    expect(result.current.zone('line', true)).toMatchObject({ difficultTerrain: true, movementCost: 4 });
  });

  it('sends Spike Growth as dealt per 5 ft moved, Flaming Sphere at a turn\'s end, and a changed shape lets go of both', () => {
    const { result } = renderHook(() => useAreaChoices());
    act(() => result.current.applySpell(spellAoE({ id: 'spg', name: 'Spike Growth', area: { shape: 'sphere', sizeFt: 20 }, element: 'none', duration: 'Concentration, up to 10 minutes' })!));
    expect(result.current.zone('sphere', false)).toMatchObject({ effect: 'damage', damage: '2d4', damageType: 'piercing', saveAbility: null, damageWhen: 'moved' });
    act(() => result.current.applySpell(spellAoE({ id: 'fs', name: 'Flaming Sphere', area: null, element: 'none', duration: 'Concentration, up to 1 minute', damage: '2d6 fire', saveAbility: 'dexterity' })!));
    expect(result.current.zone('sphere', false)).toMatchObject({ effect: 'damage', damage: '2d6', damageType: 'fire', saveAbility: 'dex', damageWhen: 'turnEnd', remainingRounds: 10 });
    act(() => result.current.setEffect('none'));
    expect(result.current.zone('sphere', false)).toMatchObject({ damage: null, damageWhen: 'enter' });
    act(() => result.current.setEffect('damage'));
    act(() => result.current.setSpellId(null));
    expect(result.current.zone('sphere', false)).toMatchObject({ damageWhen: 'enter' });
  });

  it('asks whose concentration holds a concentration spell\'s area, and sends it', () => {
    const { result } = renderHook(() => useAreaChoices());
    act(() => result.current.applySpell(spellAoE({ id: 'wf', name: 'Wall of Fire', area: null, element: 'fire', duration: 'Concentration, up to 1 minute', concentration: true })!));
    expect(result.current.concentration).toBe(true);
    expect(result.current.zone('line', true)).toMatchObject({ concentrationOf: null, remainingRounds: 10 });
    act(() => result.current.setConcentrationOf('c-ilse'));
    expect(result.current.zone('line', true)).toMatchObject({ concentrationOf: 'c-ilse' });
    // A spell without concentration lets go of the caster.
    act(() => result.current.applySpell(spellAoE({ id: 'pw', name: 'Prismatic Wall', area: null, element: 'none', duration: '10 minutes', concentration: false })!));
    expect(result.current.concentration).toBe(false);
    expect(result.current.zone('line', true)).toMatchObject({ concentrationOf: null, remainingRounds: 100 });
  });
});
