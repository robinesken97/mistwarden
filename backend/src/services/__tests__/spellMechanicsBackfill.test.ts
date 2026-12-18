// Added for Mistwarden on 2026-12-18.
/**
 * The spell mechanics backfill's dry run: it lists every spell it would
 * write, with the columns, and a damage it would replace with its old value;
 * it replaces only the old joined reading, never a damage edited by hand;
 * and it writes nothing. Only a dry run here: a real run writes every spell
 * of the shared test database.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import { prisma } from '../../__tests__/helpers/db';
import { backfillSpellMechanics, type SpellMechanicsChange } from '../spellMechanicsBackfill';

const run = randomUUID().slice(0, 8);
const source = `custom:a4-${run}`;
// SRD 5.1, Acid Arrow (Open5e wotc-srd), as the seed stores it.
const ACID_ARROW = 'A shimmering green arrow streaks toward a target within range and bursts in a spray of acid. Make a ranged spell attack against the target. '
  + 'On a hit, the target takes 4d4 acid damage immediately and 2d4 acid damage at the end of its next turn. '
  + 'On a miss, the arrow splashes the target with acid for half as much of the initial damage and no damage at the end of its next turn.\n\n'
  + '**At Higher Levels.** When you cast this spell using a spell slot of 3rd level or higher, the damage (both initial and later) increases by 1d4 for each slot level above 2nd.';
const stored = { source, level: 2, castingTime: '1 action', castingTimeKind: 'action', description: ACID_ARROW, attackType: 'ranged', higherLevel: '1d4' };

afterAll(async () => {
  await prisma.spellTemplate.deleteMany({ where: { source } });
  await prisma.$disconnect();
});

it('lists every spell a dry run would write, replaces only the old joined damage, and writes nothing', async () => {
  await prisma.spellTemplate.createMany({
    data: [
      { ...stored, name: `Acid Arrow ${run}`, damage: '4d4 acid; 2d4 acid' },
      { ...stored, name: `Edited Arrow ${run}`, damage: '5d4 acid; 2d4 acid' },
      { ...stored, name: `Done Arrow ${run}`, damage: '4d4 acid', delayedDamage: '2d4 acid', missEffect: 'half' },
    ],
  });
  const changes: SpellMechanicsChange[] = [];
  const counts = await backfillSpellMechanics({ dryRun: true, onChange: (change) => { if (change.source === source) changes.push(change); } });

  expect(counts[source]).toEqual({ total: 3, parsed: 3, unparsed: 0, written: 2 });
  expect(changes.map(({ name, patch, damageBefore }) => ({ name, patch, damageBefore }))).toEqual([
    { name: `Acid Arrow ${run}`, patch: { damage: '4d4 acid', delayedDamage: '2d4 acid', missEffect: 'half' }, damageBefore: '4d4 acid; 2d4 acid' },
    { name: `Edited Arrow ${run}`, patch: { delayedDamage: '2d4 acid', missEffect: 'half' }, damageBefore: undefined },
  ]);
  const after = await prisma.spellTemplate.findMany({ where: { source }, select: { name: true, damage: true, delayedDamage: true }, orderBy: { name: 'asc' } });
  expect(after).toEqual([
    { name: `Acid Arrow ${run}`, damage: '4d4 acid; 2d4 acid', delayedDamage: null },
    { name: `Done Arrow ${run}`, damage: '4d4 acid', delayedDamage: '2d4 acid' },
    { name: `Edited Arrow ${run}`, damage: '5d4 acid; 2d4 acid', delayedDamage: null },
  ]);
});
