/**
 * Sharing a document with a campaign, and filing or hiding it there.
 *
 * Only the id is taken from the request. Whether the document exists, is a
 * document, and may be read by the caller are all decided by the route against
 * the database, never from anything the client says about it.
 */

import { z } from 'zod';
import { FolderPathSchema } from './folders';

// Mistwarden, 2026-12-12: where it is filed on the Documents tab, and whether the players may not read it yet;
// 2026-12-22: the players it is shown to all the same (utils/documentViewers.ts).
const filing = {
  folder: FolderPathSchema.optional(),
  hidden: z.boolean().optional(),
  shownTo: z.array(z.string().uuid('Players are named by their user id')).max(100).optional(),
};
const oneAnswer = (body: { hidden?: boolean; shownTo?: string[] }) => !(body.hidden === false && body.shownTo?.length);
const ONE_ANSWER = { message: 'A document shown to everyone takes no list of players' };

export const LinkDocumentSchema = z
  .object({ assetId: z.string().uuid('A document must be named by its asset id'), ...filing })
  .refine(oneAnswer, ONE_ANSWER);

/** Moving a document to a folder, or changing who sees it; either alone is an edit. */
export const UpdateDocumentLinkSchema = z
  .object(filing)
  .refine((body) => Object.values(body).some((value) => value !== undefined), { message: 'Nothing to update: send a folder, hidden or shownTo' })
  .refine(oneAnswer, ONE_ANSWER);

export type LinkDocumentInput = z.infer<typeof LinkDocumentSchema>;
