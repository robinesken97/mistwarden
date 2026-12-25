// Added for Mistwarden on 2026-12-26.
// The DM's house rules (backend validators/eventPrompts.ts): a moment of the table's own, of which the DM gets a card.

import type { AbilityKey } from '@/utils/rules/fifthEdition';

export type PromptWhen = 'half' | 'zero' | 'critical' | 'bigHit' | 'turnEnd';
export type PromptWho = 'characters' | 'creatures' | 'both';

export interface EventPromptInput {
  /** The server's: sent back as read, left out for a new one. */
  id?: string;
  label: string;
  when: PromptWhen;
  /** The least damage of a `bigHit`, there alone. */
  amount?: number;
  who: PromptWho;
  save?: { ability: AbilityKey; dc?: number };
  /** A random table of the campaign. */
  tableId?: string;
  note?: string;
  on: boolean;
}
export type EventPrompt = EventPromptInput & { id: string };

/** The server's limits. */
export const EVENT_PROMPT_LIMITS = { prompts: 10, label: 80, note: 500, amount: 9999, dc: 99 } as const;
