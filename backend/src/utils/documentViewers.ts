/**
 * Who may see a document of a campaign (CampaignDocument).
 *
 * Everyone is `hidden` false; listed members `hidden` true with their ids in
 * `shownTo`; nobody `hidden` true with an empty list. So a server from before
 * `shownTo`, which reads `hidden` alone, shows a listed document to no player.
 * `hidden` false wins over any list.
 */

import type { Prisma } from '@prisma/client';
import type { Viewers } from './shownAt';

export interface DocumentViewers {
  hidden: boolean;
  shownTo: string[];
}

/**
 * Whether a member of the campaign may see a document of it. `link` is the
 * document's row there; the campaign's own document may have none, and is
 * then everyone's. Membership is the caller's to check.
 */
export function maySeeDocument(link: DocumentViewers | null | undefined, userId: string, isGM: boolean): boolean {
  return isGM || !link || !link.hidden || link.shownTo.includes(userId);
}

/** The players who may see a document, as its dates are kept (utils/shownAt.ts). */
export const documentReaders = (link: DocumentViewers): Viewers => (link.hidden ? link.shownTo : 'everyone');

/** The same rule as a filter on link rows, for a member who is not the GM. */
export function documentsSeenBy(userId: string): Prisma.CampaignDocumentWhereInput {
  return { OR: [{ hidden: false }, { shownTo: { has: userId } }] };
}

/**
 * What a request to change who sees a document stores; nothing when it names
 * neither field. `hidden` alone, as a client from before the list sends it,
 * empties the list.
 */
export function viewersToStore(asked: { hidden?: boolean; shownTo?: string[] }): Partial<DocumentViewers> {
  if (asked.hidden === undefined && asked.shownTo === undefined) return {};
  return { hidden: asked.hidden ?? true, shownTo: [...new Set(asked.shownTo ?? [])] };
}

/**
 * Take a user off the lists of these campaigns' documents and gallery
 * pictures, with the date each was shown to them: they are no longer a player
 * there, and must not find themselves listed on coming back. Part of the
 * serializable transaction that changes their membership.
 */
export async function takeOffShownLists(tx: Prisma.TransactionClient, userId: string, campaignIds: string[]): Promise<void> {
  await tx.$executeRaw`
    UPDATE "CampaignDocument" SET "shownTo" = array_remove("shownTo", ${userId}), "shownAt" = "shownAt" - ${userId}::text
    WHERE "campaignId" = ANY(${campaignIds}::text[]) AND ${userId} = ANY("shownTo")`;
  await tx.$executeRaw`
    UPDATE "GalleryPicture" SET "shownTo" = array_remove("shownTo", ${userId}), "shownAt" = "shownAt" - ${userId}::text
    WHERE "campaignId" = ANY(${campaignIds}::text[]) AND ${userId} = ANY("shownTo")`;
}
