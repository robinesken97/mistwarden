// Added for Mistwarden on 2026-12-11.
/** The editions a campaign and a library source have, and a source's display title (services/librarySources.ts). */

import { z } from 'zod';

export const EDITIONS = ['2014', '2024'] as const;
export type Edition = (typeof EDITIONS)[number];
export const EditionSchema = z.enum(EDITIONS, { error: 'edition must be 2014 or 2024' });
export const SourceNameSchema = z.string().trim().min(1, 'A name cannot be empty').max(100, 'A name is at most 100 characters');
