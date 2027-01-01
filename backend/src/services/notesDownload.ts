// Added for Mistwarden on 2027-01-01, from routes/leftCampaigns.ts.
// ============================================
// A person's notes written out whole, for a download
//
// Used for a campaign they have left (routes/leftCampaigns.ts) and for one
// they are in (routes/campaigns.ts). The caller says which notes its reader may
// have; every read here is scoped to those again.
// ============================================

import type { Prisma } from '@prisma/client';
import type { Response } from 'express';
import type { AuthenticatedRequest } from '../middleware/rbac';
import { prisma } from '../config/database';
import logger from '../utils/logger';

/**
 * How many notes are read and written at a time. Ten full-length notes are a
 * million characters, a few megabytes, whatever the campaign holds.
 */
const NOTES_PER_BATCH = 10;

/** Write a piece of the answer, waiting for the connection to drain when it is full. */
function writeChunk(res: Response, chunk: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (res.destroyed) {
      reject(new Error('The client went away'));
      return;
    }
    if (res.write(chunk)) {
      resolve();
      return;
    }
    const finish = (error?: Error) => {
      res.off('drain', onDrain);
      res.off('close', onClose);
      if (error) reject(error);
      else resolve();
    };
    const onDrain = () => finish();
    const onClose = () => finish(new Error('The client went away'));
    res.once('drain', onDrain);
    res.once('close', onClose);
  });
}

/**
 * Answers `{ "notes": [...] }` with the text of each note of `ids` that `readable`
 * covers, in the order given (`named`: each with its author's name), then each list of `rest` under its key. The
 * notes are written a batch at a time, so a campaign of 1,000 full-length ones
 * is never held in memory whole.
 */
export async function sendNotes(
  res: Response,
  readable: Prisma.PersonalNoteWhereInput,
  ids: string[],
  rest: Record<string, unknown[]> = {},
  named = false,
): Promise<void> {
  // The status line goes out with the first batch, so a failure reading it
  // is still an ordinary 500.
  let started = false;
  const start = async () => {
    if (started) return;
    started = true;
    res.status(200);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'private, no-store');
    await writeChunk(res, '{"notes":[');
  };

  let wrote = false;
  for (let from = 0; from < ids.length; from += NOTES_PER_BATCH) {
    const batch = ids.slice(from, from + NOTES_PER_BATCH);
    const where: Prisma.PersonalNoteWhereInput = { AND: [{ id: { in: batch } }, readable] };
    const rows = named
      ? (await prisma.personalNote.findMany({ where, include: { user: { select: { displayName: true } } } })).map(({ user, ...note }) => ({ ...note, author: user.displayName }))
      : await prisma.personalNote.findMany({ where });
    await start();
    const position = new Map(batch.map((id, i) => [id, i]));
    rows.sort((a, b) => (position.get(a.id) ?? 0) - (position.get(b.id) ?? 0));
    if (rows.length > 0) {
      await writeChunk(res, (wrote ? ',' : '') + rows.map((row) => JSON.stringify(row)).join(','));
      wrote = true;
    }
  }
  await start();
  await writeChunk(res, ']');
  for (const [key, list] of Object.entries(rest)) await writeChunk(res, `,${JSON.stringify(key)}:${JSON.stringify(list)}`);
  res.end('}');
}

/** Ends a download that failed: a 500 while nothing is out yet, else the connection is cut off. `what` is for the log. */
export function downloadFailed(req: AuthenticatedRequest, res: Response, error: unknown, what: string): Response {
  // A client that closed the tab or lost its connection part-way is
  // nobody's fault, so it is information. Anything else is an error.
  if (res.headersSent && (res.destroyed || req.destroyed)) {
    logger.info(`A notes download from ${what} ended part-way: the client went away`, { campaignId: req.params.campaignId });
  } else {
    logger.error(`Error fetching the notes from ${what}`, { err: error });
  }
  // Part of the answer is already out: all that is left is to cut it off.
  if (res.headersSent) {
    res.destroy();
    return res;
  }
  return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to fetch your notes.' });
}
