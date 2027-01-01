// Added for Mistwarden on 2026-12-25.
/** utils/rules/gearRules.ts against SRD 5.1, Adventuring Gear and the net; and its byte-for-byte copy in the frontend. */
import { readFileSync } from 'fs';
import path from 'path';
import { lanternLight } from '../itemUse';
import {
  anchoredFallFt, ANTITOXIN, carriedGearLight, crowbar, GEAR_BONDS, GEAR_LIGHTS, GEAR_VIALS, gearKey, HEALERS_KIT_USES, HUNTING_TRAP, lightHoursLeft, lightSquares,
  NET, portableRam, SPREAD_GEAR, spreadGearSave,
} from '../gearRules';

it('is the same file in the browser and on the server', () => {
  const read = (file: string) => readFileSync(path.resolve(__dirname, file), 'utf8');
  expect(read('../../../../../frontend/src/utils/rules/gearRules.ts')).toBe(read('../gearRules.ts'));
});

it('finds gear by its name, whatever its count, case and apostrophe', () => {
  expect(gearKey('Caltrops (bag of 20)')).toBe('caltrops');
  expect(gearKey(' Healer\u2019s  Kit ')).toBe("healer's kit");
  expect(gearKey('Antitoxin (Vial)')).toBe('antitoxin');
});

describe('lights', () => {
  it.each([
    ['candle', 5, 5, 1], ['torch', 20, 20, 1], ['lamp', 15, 30, 6], ['hoodedLantern', 30, 30, 6], ['bullseyeLantern', 60, 60, 6],
  ] as const)('%s: %i feet bright, %i more dim, %i hours', (key, brightFt, dimFt, hours) => {
    expect(GEAR_LIGHTS[key]).toMatchObject({ brightFt, dimFt, hours });
  });

  it('has a cone for the bullseye lantern alone, a hood for the hooded one and 1 fire damage for a torch', () => {
    expect(Object.entries(GEAR_LIGHTS).filter(([, l]) => l.shape === 'cone').map(([k]) => k)).toEqual(['bullseyeLantern']);
    expect(GEAR_LIGHTS.hoodedLantern.hoodDown).toEqual({ brightFt: 0, dimFt: 5 });
    expect(GEAR_LIGHTS.torch.hitFire).toBe(1);
  });

  it('counts the dim radius from the middle, in squares', () => {
    expect(lightSquares(GEAR_LIGHTS.lamp)).toEqual({ bright: 3, dim: 9 });
    expect(lightSquares(GEAR_LIGHTS.torch, 10)).toEqual({ bright: 2, dim: 4 });
  });

  it('says the hours left after the hours lit, by candle, torch or flask', () => {
    expect(lightHoursLeft(GEAR_LIGHTS.torch, 0.25)).toBe(0.75);
    expect(lightHoursLeft(GEAR_LIGHTS.lamp, 7, 2)).toBe(5);
    expect(lightHoursLeft(GEAR_LIGHTS.candle, 3)).toBe(0);
    expect(lightHoursLeft(GEAR_LIGHTS.lamp, 0, 0)).toBe(0);
  });
});

it('has the save of caltrops and ball bearings, and none at half speed', () => {
  expect(SPREAD_GEAR.caltrops).toMatchObject({ sideFt: 5, save: { ability: 'dex', dc: 15 }, fails: { stops: true, damage: { amount: 1, type: 'piercing' }, walkingSpeed: -10 }, until: 'regainsHitPoint' });
  expect(SPREAD_GEAR['ball bearings']).toMatchObject({ sideFt: 10, save: { ability: 'dex', dc: 10 }, fails: { prone: true } });
  expect(spreadGearSave(SPREAD_GEAR.caltrops, false)).toEqual({ ability: 'dex', dc: 15 });
  expect(spreadGearSave(SPREAD_GEAR.caltrops, true)).toBeNull();
});

it('has the hunting trap, the bonds and the net', () => {
  expect(HUNTING_TRAP).toEqual({
    save: { ability: 'dex', dc: 13 }, damage: { dice: '1d4', type: 'piercing' }, chainFt: 3, free: { ability: 'str', dc: 13 }, freeFails: { amount: 1, type: 'piercing' },
  });
  expect(GEAR_BONDS.manacles).toEqual({ hitPoints: 15, escape: { ability: 'dex', dc: 20 }, burst: { ability: 'str', dc: 20 }, pick: { ability: 'dex', dc: 15 }, sizes: ['Small', 'Medium'] });
  expect(GEAR_BONDS.chain).toEqual({ hitPoints: 10, burst: { ability: 'str', dc: 20 } });
  expect(GEAR_BONDS.rope).toEqual({ hitPoints: 2, burst: { ability: 'str', dc: 17 } });
  expect(GEAR_BONDS.lock).toEqual({ pick: { ability: 'dex', dc: 15 } });
  expect(NET).toMatchObject({ rangeFt: { normal: 5, long: 15 }, sizes: ['Tiny', 'Small', 'Medium', 'Large'], condition: 'restrained', free: { ability: 'str', dc: 10 }, cut: { ac: 10, damage: 5, type: 'slashing' } });
});

it('helps a check with the ram and the crowbar, and holds a fall at 25 feet from the anchor', () => {
  expect(portableRam(false)).toEqual({ bonus: 4, advantage: false });
  expect(portableRam(true)).toEqual({ bonus: 4, advantage: true });
  expect(crowbar(true)).toEqual({ bonus: 0, advantage: true });
  expect(crowbar(false)).toEqual({ bonus: 0, advantage: false });
  expect(anchoredFallFt(60, true)).toBe(25);
  expect(anchoredFallFt(10, true)).toBe(10);
  expect(anchoredFallFt(60, false)).toBe(60);
});

it('has the numbers of the flasks and vials', () => {
  expect(GEAR_VIALS.acid).toEqual({ splashFt: 5, throwFt: 20, damage: { dice: '2d6', type: 'acid' } });
  expect(GEAR_VIALS.alchemistsFire).toEqual({ throwFt: 20, damage: { dice: '1d4', type: 'fire' }, each: 'turnStart', extinguish: { ability: 'dex', dc: 10 } });
  expect(GEAR_VIALS.holyWater).toMatchObject({ damage: { dice: '2d6', type: 'radiant' }, only: ['fiend', 'undead'] });
  expect(GEAR_VIALS.oil).toMatchObject({ covered: { amount: 5, type: 'fire', minutes: 1 }, poured: { sideFt: 5, amount: 5, type: 'fire', rounds: 2 } });
  expect(GEAR_VIALS.basicPoison).toEqual({ damage: { dice: '1d4', type: 'poison' }, save: { ability: 'con', dc: 10 }, minutes: 1, ammunition: 3 });
  expect(HEALERS_KIT_USES).toBe(10);
  expect(ANTITOXIN).toEqual({ hours: 1, noBenefit: ['undead', 'construct'] });
});

it('names the gear a carried light is by its radii, and none for another light', () => {
  expect(carriedGearLight({ brightRadius: 4, dimRadius: 8 }, 5)).toEqual({ label: 'Torch', hours: 1 });
  expect(carriedGearLight({ brightRadius: 6, dimRadius: 12 }, 5)).toEqual({ label: 'Lantern', hours: 6 });
  expect(carriedGearLight({ brightRadius: 2, dimRadius: 4 }, 5)).toBeNull();
  // On a map of 10-foot squares: in its own squares, and as the Lights panel's preset sets it.
  expect(carriedGearLight({ brightRadius: 2, dimRadius: 4 }, 10)).toEqual({ label: 'Torch', hours: 1 });
  expect(carriedGearLight({ brightRadius: 4, dimRadius: 8 }, 10)).toEqual({ label: 'Torch', hours: 1 });
  // Its squares worked out again as the map went from 5 feet a square to 15.
  expect(carriedGearLight({ brightRadius: 4 * (5 / 15), dimRadius: 8 * (5 / 15) }, 15)).toEqual({ label: 'Torch', hours: 1 });
});

it.each([5, 10, 15, 20, 30])('knows a hooded lantern on a map of %i-foot squares, lit and with its hood down', (feet) => {
  for (const mode of ['lit', 'hooded'] as const) expect(carriedGearLight(lanternLight(mode, feet), feet)).toEqual({ label: 'Lantern', hours: 6 });
});
