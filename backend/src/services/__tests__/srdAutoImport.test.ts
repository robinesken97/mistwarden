// Added for Mistwarden on 2026-12-11.
/**
 * A fresh instance's SRD import (services/srdAutoImport.ts): every seed runs
 * in turn, one that cannot reach Open5e is logged and the others still run,
 * and nothing is thrown to the setup that started it. The seeds are mocked:
 * none fetches.
 */

jest.mock('../creatureSeed', () => ({ seedSrdCreatures: jest.fn() }));
jest.mock('../spellSeed', () => ({ seedSrdSpells: jest.fn() }));
jest.mock('../classSeed', () => ({ seedSrdClasses: jest.fn() }));
jest.mock('../characterOptionSeed', () => ({ seedSrdCharacterOptions: jest.fn() }));
jest.mock('../itemSeed', () => ({ seedSrdItems: jest.fn() }));
jest.mock('../../utils/logger', () => ({ __esModule: true, default: { info: jest.fn(), error: jest.fn(), warn: jest.fn() } }));

import { seedSrdCreatures } from '../creatureSeed';
import { seedSrdSpells } from '../spellSeed';
import { seedSrdClasses } from '../classSeed';
import { seedSrdCharacterOptions } from '../characterOptionSeed';
import { seedSrdItems } from '../itemSeed';
import logger from '../../utils/logger';
import { importSrdLibrary, startSrdAutoImport, stopSrdAutoImport } from '../srdAutoImport';

const seeds = [seedSrdCreatures, seedSrdSpells, seedSrdClasses, seedSrdCharacterOptions, seedSrdItems] as jest.Mock[];

beforeEach(() => {
  for (const seed of seeds) seed.mockReset().mockResolvedValue({});
  (logger.error as jest.Mock).mockClear();
});

it('runs every SRD seed once, in turn', async () => {
  await importSrdLibrary();
  for (const seed of seeds) expect(seed).toHaveBeenCalledTimes(1);
  expect(logger.error).not.toHaveBeenCalled();
});

it('logs a seed that fails and runs the others', async () => {
  (seedSrdSpells as jest.Mock).mockRejectedValue(new Error('Open5e could not be reached'));
  await expect(importSrdLibrary()).resolves.toBeUndefined();
  for (const seed of seeds) expect(seed).toHaveBeenCalledTimes(1);
  expect(logger.error).toHaveBeenCalledTimes(1);
  expect((logger.error as jest.Mock).mock.calls[0][0]).toMatch(/SRD spells were not imported/);
});

it('starts without waiting and throws nothing', async () => {
  let finish: () => void = () => {};
  (seedSrdCreatures as jest.Mock).mockReturnValue(new Promise<void>((resolve) => { finish = resolve; }));
  expect(startSrdAutoImport()).toBeUndefined();
  expect(seedSrdSpells).not.toHaveBeenCalled();
  finish();
  await new Promise((resolve) => setImmediate(resolve));
  expect(seedSrdSpells).toHaveBeenCalledTimes(1);
});

it('stops for a restore once the seed it is on is done, and says whether it was cut short', async () => {
  let finish: () => void = () => {};
  (seedSrdCreatures as jest.Mock).mockReturnValue(new Promise<void>((resolve) => { finish = resolve; }));
  startSrdAutoImport();
  let stopped: boolean | undefined;
  const stopping = stopSrdAutoImport().then((cut) => { stopped = cut; });
  await new Promise((resolve) => setImmediate(resolve));
  expect(stopped).toBeUndefined();
  finish();
  await stopping;
  expect(stopped).toBe(true);
  expect(seedSrdSpells).not.toHaveBeenCalled();
  expect(await stopSrdAutoImport()).toBe(false);

  // Started again, as after a restore that changed nothing, it runs whole.
  (seedSrdCreatures as jest.Mock).mockResolvedValue({});
  startSrdAutoImport();
  await new Promise((resolve) => setImmediate(resolve));
  for (const seed of seeds.slice(1)) expect(seed).toHaveBeenCalledTimes(1);
});
