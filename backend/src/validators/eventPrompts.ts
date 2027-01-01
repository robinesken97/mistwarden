// Added for Mistwarden on 2026-12-26.
/** The DM's event prompts (Campaign.eventPrompts, routes/campaignEventPrompts.ts), and closing a card of one. */

import { z } from 'zod';
import { ABILITY_KEYS } from '../utils/rules/fifthEdition';
import { CHECK_DC_MAX } from './rollRequests';

export const MAX_EVENT_PROMPTS = 10;
export const MAX_PROMPT_LABEL = 80;
export const MAX_PROMPT_NOTE = 500;
export const MAX_PROMPT_AMOUNT = 9999;

export const PROMPT_WHEN = ['half', 'zero', 'critical', 'bigHit', 'turnEnd'] as const;
export const PROMPT_WHO = ['characters', 'creatures', 'both'] as const;

const id = z.string().min(1).max(100);

const EventPromptInputSchema = z.object({
  /** Left out for a new entry: the server gives it one. */
  id: id.optional(),
  label: z.string({ error: 'label is required' }).trim().min(1, { error: 'label is required' }).max(MAX_PROMPT_LABEL, { error: `label is at most ${MAX_PROMPT_LABEL} characters` }),
  when: z.enum(PROMPT_WHEN, { error: `when must be one of ${PROMPT_WHEN.join(', ')}` }),
  /** The least damage of a `bigHit`. */
  amount: z.int({ error: 'amount must be a whole number' }).min(1).max(MAX_PROMPT_AMOUNT).optional(),
  who: z.enum(PROMPT_WHO, { error: `who must be one of ${PROMPT_WHO.join(', ')}` }),
  save: z.object({
    ability: z.enum(ABILITY_KEYS, { error: 'ability must be str, dex, con, int, wis or cha' }),
    dc: z.int({ error: 'dc must be a whole number' }).min(1).max(CHECK_DC_MAX).optional(),
  }).strict().optional(),
  tableId: id.optional(),
  note: z.string().trim().max(MAX_PROMPT_NOTE, { error: `note is at most ${MAX_PROMPT_NOTE} characters` }).optional(),
  on: z.boolean({ error: 'on must be true or false' }),
}).strict().refine((p) => (p.when === 'bigHit') === (p.amount !== undefined), { error: 'bigHit needs an amount, and nothing else has one' });

export const EventPromptListSchema = z.array(EventPromptInputSchema)
  .max(MAX_EVENT_PROMPTS, { error: `A campaign holds at most ${MAX_EVENT_PROMPTS} event prompts` })
  .refine((list) => { const ids = list.flatMap((p) => p.id ?? []); return new Set(ids).size === ids.length; }, { error: 'Two event prompts have the same id' });

export const EventPromptsSchema = z.object({ prompts: EventPromptListSchema }, { error: 'prompts is required' }).strict();

export type EventPromptInput = z.infer<typeof EventPromptInputSchema>;
/** An entry as stored. */
export type EventPrompt = EventPromptInput & { id: string };

/** `event.prompt.close`: a DM is done with a card. `apply`: what it asks about is done first (a card with `boons`). */
export const EventPromptCloseSchema = z.object({ id, apply: z.literal(true).optional() }).strict();
export type EventPromptClose = z.infer<typeof EventPromptCloseSchema>;
