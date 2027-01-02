// Added for Mistwarden on 2026-12-11.
/**
 * A fresh instance's SRD library: once the setup wizard has run
 * (routes/setup.ts), the creatures, spells, classes, character options and
 * items are fetched from Open5e in the background, as an administrator's seed
 * buttons do. Setup never waits for it: a seed that cannot reach Open5e is
 * logged and left, and the administrator can run it later from the library.
 * Never started on an existing instance, nor because SRD rows are missing.
 *
 * A restore stops it first (routes/admin.ts): moving to a new server is the
 * setup and then a restore, and what was still to import would otherwise be
 * written into the restored library.
 */

import { prisma } from '../config/database';
import { seedSrdCreatures } from './creatureSeed';
import { seedSrdSpells } from './spellSeed';
import { seedSrdClasses } from './classSeed';
import { seedSrdCharacterOptions } from './characterOptionSeed';
import { seedSrdItems } from './itemSeed';
import logger from '../utils/logger';

const SEEDS: Array<[string, () => Promise<unknown>]> = [
  ['creatures', () => seedSrdCreatures(prisma)],
  ['spells', () => seedSrdSpells(prisma)],
  ['classes', () => seedSrdClasses(prisma)],
  ['character options', () => seedSrdCharacterOptions(prisma)],
  ['items', () => seedSrdItems(prisma)],
];

let running: Promise<void> | null = null;
let stopping = false;

/** Run every SRD seed in turn, each on its own; resolves when all have run or failed, or it was stopped. */
export async function importSrdLibrary(): Promise<void> {
  for (const [what, seed] of SEEDS) {
    if (stopping) return;
    try {
      await seed();
      logger.info(`The SRD ${what} were imported after setup`);
    } catch (error) {
      logger.error(`The SRD ${what} were not imported after setup; an administrator can import them from the library`, { err: error });
    }
  }
}

/** Start importSrdLibrary without waiting for it. */
export function startSrdAutoImport(): void {
  const mine = importSrdLibrary().finally(() => { if (running === mine) running = null; });
  running = mine;
}

/** Stop the import startSrdAutoImport began, and wait for the seed it is on; whether one was under way. */
export async function stopSrdAutoImport(): Promise<boolean> {
  if (!running) return false;
  stopping = true;
  try {
    await running;
  } finally {
    stopping = false;
  }
  return true;
}
