// Added for Mistwarden on 2026-12-11.
/**
 * backfillSpellMechanics.ts
 * Fills the Spell Library's mechanics columns (damage, saving throw, spell
 * attack, higher-level dice, healing, projectiles, delayed damage, what a
 * miss or a successful save leaves, hit point pool, casting cost) from each
 * spell's description.
 *
 * Run with:
 *   npx ts-node src/scripts/backfillSpellMechanics.ts --dry-run
 *   npx ts-node src/scripts/backfillSpellMechanics.ts
 * In the production container:
 *   docker compose exec -u appuser backend node dist/scripts/backfillSpellMechanics.js
 *
 * Safe to run more than once: only empty columns are filled, so a value an
 * import or a GM gave is never replaced, and a second run writes nothing.
 * The one exception: a damage that is exactly the old joined reading of a
 * later damage ("4d4 acid; 2d4 acid", Acid Arrow) is read again, never a
 * value edited by hand. Every spell written (or, with --dry-run, that would
 * be) is listed with its columns, and a replaced damage with its old value.
 */

// Loads backend/.env, which the database client does not read itself.
import 'dotenv/config';
import { prisma } from '../config/database';
import { backfillSpellMechanics } from '../services/spellMechanicsBackfill';

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  console.log('Mistwarden Spell Mechanics Backfill');
  console.log(dryRun ? 'DRY RUN — reporting what would change, writing nothing.\n' : 'Filling empty mechanics columns from each spell\'s description.\n');

  const counts = await backfillSpellMechanics({
    dryRun,
    onChange: ({ id, name, source, patch, damageBefore }) => {
      const fields = Object.entries(patch).map(([key, value]) => (key === 'damage' && damageBefore !== undefined
        ? `damage ${JSON.stringify(damageBefore)} -> ${JSON.stringify(value)} (REPLACED)`
        : `${key}=${JSON.stringify(value)}`));
      console.log(`${dryRun ? 'Would write' : 'Wrote'} [${source}] ${name} (${id}): ${fields.join(', ')}`);
    },
  });
  console.log('');
  console.log(`${'Source'.padEnd(28)} ${'Spells'.padStart(7)} ${'Parsed'.padStart(7)} ${'Unparsed'.padStart(9)} ${(dryRun ? 'Would write' : 'Written').padStart(11)}`);
  for (const [source, c] of Object.entries(counts)) {
    console.log(`${source.padEnd(28)} ${String(c.total).padStart(7)} ${String(c.parsed).padStart(7)} ${String(c.unparsed).padStart(9)} ${String(c.written).padStart(11)}`);
  }
  console.log(dryRun ? '\nDry run complete. Nothing was written.' : '\nDone.');
}

main()
  .catch((e) => {
    console.error('Backfill failed:', e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
