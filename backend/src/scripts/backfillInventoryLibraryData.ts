// Added for Mistwarden on 2026-12-14.
/**
 * backfillInventoryLibraryData.ts
 * Copies the Item Library's own data (kind, subtype, damage, properties, a
 * weapon's bonus, an armor's stealth disadvantage) onto 5E inventory rows
 * that link to a library row but were given before rows kept it
 * (services/inventoryLibraryBackfill.ts).
 *
 * Run with:
 *   npx ts-node src/scripts/backfillInventoryLibraryData.ts --dry-run
 *   npx ts-node src/scripts/backfillInventoryLibraryData.ts
 * In the production container:
 *   docker compose exec -u appuser backend node dist/scripts/backfillInventoryLibraryData.js
 *
 * Safe to run more than once: only missing fields are filled, and a row whose
 * link finds no library row is left alone. Take a backup first. Each sheet is
 * read again and written under its row's lock, so a save made meanwhile stays.
 */

// Loads backend/.env, which the database client does not read itself.
import 'dotenv/config';
import { prisma } from '../config/database';
import { backfillInventoryLibraryData } from '../services/inventoryLibraryBackfill';

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  console.log('Mistwarden Inventory Library Data Backfill');
  console.log(dryRun ? 'DRY RUN — reporting what would change, writing nothing.\n' : 'Copying library data onto linked inventory rows.\n');
  const counts = await backfillInventoryLibraryData({ dryRun });
  console.log(`5E characters: ${counts.characters}`);
  console.log(`${dryRun ? 'Would write' : 'Written'}: ${counts.written} characters, ${counts.rows} rows`);
  console.log(dryRun ? '\nDry run complete. Nothing was written.' : '\nDone.');
}

main()
  .catch((e) => {
    console.error('Backfill failed:', e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
