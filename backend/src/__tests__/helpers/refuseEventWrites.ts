// Added for Mistwarden on 2026-12-22.
import { prisma } from '../../config/database';

/** An event that is being closed as applied. */
export const CLOSING = `NEW.data->>'stage' = 'applied'`;

/**
 * The database refuses to change this campaign's combat events while `when` (SQL over the row NEW) holds, so the
 * transaction the change is in fails as a whole. Returns what lifts it; a name is made of the campaign's id, so files
 * running beside each other do not meet.
 */
export async function refuseEventWrites(campaignId: string, when: string): Promise<() => Promise<void>> {
  const name = `"refuse_event_${campaignId}"`;
  await prisma.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION ${name}() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'the event cannot be written'; END $$ LANGUAGE plpgsql`);
  await prisma.$executeRawUnsafe(`CREATE TRIGGER ${name} BEFORE UPDATE ON "CombatEvent" FOR EACH ROW WHEN (NEW."campaignId" = '${campaignId}' AND ${when}) EXECUTE FUNCTION ${name}()`);
  return async () => { await prisma.$executeRawUnsafe(`DROP FUNCTION IF EXISTS ${name}() CASCADE`); };
}
