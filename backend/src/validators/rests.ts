// Added for Mistwarden on 2027-01-01.
import { z } from 'zod';

/** `rest.decline`: "Not now" on a rest card (services/restOffers.ts). */
export const RestDeclineSchema = z.object({ offerId: z.uuid() }).strict();
