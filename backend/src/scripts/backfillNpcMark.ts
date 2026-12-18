// Added for Mistwarden on 2026-12-18.
/**
 * backfillNpcMark.ts
 * Marks the campaign sheets made before Character.npc: the GM's NPC sheets,
 * the players' characters (services/npcMarkBackfill.ts). Prints the counts
 * per campaign before it writes.
 *
 * Run with:
 *   npx ts-node src/scripts/backfillNpcMark.ts --dry-run
 *   npx ts-node src/scripts/backfillNpcMark.ts
 * In the production container:
 *   docker compose exec -u appuser backend node dist/scripts/backfillNpcMark.js --dry-run
 *   docker compose exec -u appuser backend node dist/scripts/backfillNpcMark.js
 *
 * Safe to run more than once and while people play: it writes only the
 * column `npc` of sheets still unmarked, never a sheet's `data`.
 */

// Loads backend/.env, which the database client does not read itself.
import 'dotenv/config';
import { prisma } from '../config/database';
import { backfillNpcMark } from '../services/npcMarkBackfill';

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  console.log('Mistwarden NPC Mark Backfill');
  console.log(dryRun ? 'DRY RUN — reporting what would change, writing nothing.\n' : 'Marking unmarked campaign sheets.\n');
  const counts = await backfillNpcMark({ dryRun: true });
  for (const c of counts) console.log(`${c.campaignId} ${c.campaignName}: NPC ${c.npc} | PC ${c.pc} | left unmarked ${c.left}`);
  console.log(`Campaigns: ${counts.length}, NPC ${counts.reduce((n, c) => n + c.npc, 0)}, PC ${counts.reduce((n, c) => n + c.pc, 0)}`);
  if (dryRun) {
    console.log('\nDry run complete. Nothing was written.');
    return;
  }
  await backfillNpcMark({ dryRun: false });
  console.log('\nDone.');
}

main()
  .catch((e) => {
    console.error('Backfill failed:', e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
