/**
 * Sharing a document with a campaign, and filing or hiding it there.
 *
 * Only the id is taken from the request. Whether the document exists, is a
 * document, and may be read by the caller are all decided by the route against
 * the database, never from anything the client says about it.
 */

import { z } from 'zod';
import { FolderPathSchema } from './folders';

export const LinkDocumentSchema = z.object({
  assetId: z.string().uuid('A document must be named by its asset id'),
  // Mistwarden, 2026-12-12: where it is filed on the Documents tab, and whether the players may not read it yet.
  folder: FolderPathSchema.optional(),
  hidden: z.boolean().optional(),
});

/** Moving a document to a folder, hiding it or showing it again; either alone is an edit. */
export const UpdateDocumentLinkSchema = z
  .object({ folder: FolderPathSchema.optional(), hidden: z.boolean().optional() })
  .refine((body) => body.folder !== undefined || body.hidden !== undefined, { message: 'Nothing to update: send a folder or hidden' });

export type LinkDocumentInput = z.infer<typeof LinkDocumentSchema>;
