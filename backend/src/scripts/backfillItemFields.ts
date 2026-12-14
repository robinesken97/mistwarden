// Added for Mistwarden on 2026-12-14.
/**
 * backfillItemFields.ts
 * Fills the Item Library's structured columns (the item editor's material,
 * weapon, armor and shield fields) from each item's text fields.
 *
 * Run with:
 *   npx ts-node src/scripts/backfillItemFields.ts --dry-run
 *   npx ts-node src/scripts/backfillItemFields.ts
 * In the production container:
 *   docker compose exec -u appuser backend node dist/scripts/backfillItemFields.js
 *
 * Safe to run more than once: only empty columns are filled, so a value the
 * editor or an import gave is never replaced, and a second run writes nothing.
 */

// Loads backend/.env, which the database client does not read itself.
import 'dotenv/config';
import { prisma } from '../config/database';
import { backfillItemFields } from '../services/itemFieldsBackfill';

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  console.log('Mistwarden Item Fields Backfill');
  console.log(dryRun ? 'DRY RUN — reporting what would change, writing nothing.\n' : 'Filling empty item columns from each item\'s text fields.\n');

  const counts = await backfillItemFields({ dryRun });
  console.log(`${'Source'.padEnd(28)} ${'Items'.padStart(7)} ${(dryRun ? 'Would write' : 'Written').padStart(11)}`);
  for (const [source, c] of Object.entries(counts)) {
    console.log(`${source.padEnd(28)} ${String(c.total).padStart(7)} ${String(c.written).padStart(11)}`);
  }
  console.log(dryRun ? '\nDry run complete. Nothing was written.' : '\nDone.');
}

main()
  .catch((e) => {
    console.error('Backfill failed:', e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
