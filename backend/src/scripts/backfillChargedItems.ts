// Added for Mistwarden on 2026-12-14.
/**
 * backfillChargedItems.ts
 * Gives 5E inventory rows of an SRD wand or staff (Wand of Magic Missiles,
 * Wand of Fireballs, Wand of Lightning Bolts, Staff of Healing and others in
 * utils/rules/effects/chargedItems.ts) their charges and the roll each charge
 * spent grows, where they lack them (services/chargedItemsBackfill.ts).
 *
 * Run with:
 *   npx ts-node src/scripts/backfillChargedItems.ts --dry-run
 *   npx ts-node src/scripts/backfillChargedItems.ts
 * In the production container:
 *   docker compose exec -u appuser backend node dist/scripts/backfillChargedItems.js
 *
 * Safe to run more than once: only missing fields are filled, so charges set
 * or spent by hand stay. Take a backup first. Each sheet is read again and
 * written under its row's lock, so a save made meanwhile stays.
 */

// Loads backend/.env, which the database client does not read itself.
import 'dotenv/config';
import { prisma } from '../config/database';
import { backfillChargedItems } from '../services/chargedItemsBackfill';

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  console.log('Mistwarden Wand and Staff Charges Backfill');
  console.log(dryRun ? 'DRY RUN — reporting what would change, writing nothing.\n' : 'Giving wand and staff rows their charges and rolls.\n');
  const counts = await backfillChargedItems({ dryRun });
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
