// Added for Mistwarden on 2026-12-07.
import { MAX_ROLL_PURPOSE_LENGTH } from '@/constants/diceLimits';
import { rollKindLabel } from '@/utils/rollKinds';
import type { InspirationEffect } from '@/types';

/** Most inspiration a sheet holds, as the server's schema allows. */
export const INSPIRATION_MAX = 99;

/** Inspiration as a count: legacy `true` is 1, `false` or missing 0, numbers clamped to 0-99. */
export function inspirationCount(value: unknown): number {
  if (value === true) return 1;
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.min(INSPIRATION_MAX, Math.max(0, Math.trunc(value)));
}

/**
 * The count after giving (+1) or taking (-1) one. Without the campaign's
 * "Inspiration as points" a character holds at most one, the rules default.
 */
export function adjustInspiration(value: unknown, delta: number, asPoints: boolean): number {
  const cap = asPoints ? INSPIRATION_MAX : 1;
  // A count kept from when points were on reads as one, so using it leaves none.
  return Math.min(cap, Math.max(0, Math.min(inspirationCount(value), cap) + delta));
}

/**
 * The roll that offers "Reroll (Inspiration)", and its character: the user's
 * newest roll (rolls newest first), if the server stored it and its character
 * name matches exactly one of `characters` (those the user may edit).
 */
export function inspirationRerollPick<
  R extends { id?: string; userId: string | null; characterName: string | null; breakdown?: { rolls: readonly { type: string; sides?: number }[] } },
  C extends { id: string; name: string },
>(rolls: readonly R[], userId: string, characters: readonly C[]): { roll: R; character: C } | null {
  const roll = rolls.find((r) => r.userId === userId);
  const name = roll?.characterName?.trim();
  if (!roll?.id || !name) return null;
  // Inspiration rerolls a d20 test only, never damage or other dice.
  if (!roll.breakdown?.rolls.some((d) => d.type === 'dice' && d.sides === 20)) return null;
  const matches = characters.filter((c) => c.name.trim() === name);
  return matches.length === 1 ? { roll, character: matches[0] } : null;
}

const INSPIRATION_TAG = ' (Inspiration)';

/**
 * What an inspiration reroll is sent as: the roll's kind (a free roll's is
 * custom, shown as "Roll") and its label and purpose marked "(Inspiration)",
 * once, however often it is rerolled.
 */
export function inspirationRerollFields(roll: { kind?: string | null; label?: string | null; purpose?: string | null }): { kind: string; label: string; purpose?: string } {
  const tag = (text: string) => `${text.slice(0, MAX_ROLL_PURPOSE_LENGTH - INSPIRATION_TAG.length)}${INSPIRATION_TAG}`;
  const bare = (text: string | null | undefined) => (text ?? '').trim().replace(/\s*\(Inspiration\)$/, '');
  const { kind, label } = rollKindLabel(roll);
  return {
    kind: kind ?? 'custom',
    label: bare(label) ? tag(bare(label)) : 'Inspiration',
    purpose: bare(roll.purpose) ? tag(bare(roll.purpose)) : undefined,
  };
}

/** The rules presets of Campaign Settings, as the parameters each sets. */
export const RULES_PRESETS = {
  '2014': { inspirationEffect: 'advantage', inspirationAsPoints: false },
  '2024': { inspirationEffect: 'reroll', inspirationAsPoints: false },
} as const satisfies Record<string, { inspirationEffect: InspirationEffect; inspirationAsPoints: boolean }>;

export type RulesPreset = keyof typeof RULES_PRESETS | 'custom';

/** The preset the parameters match; not stored, so any other mix is custom. */
export function rulesPreset(inspirationEffect: InspirationEffect, inspirationAsPoints: boolean): RulesPreset {
  const match = (Object.keys(RULES_PRESETS) as (keyof typeof RULES_PRESETS)[]).find((key) =>
    RULES_PRESETS[key].inspirationEffect === inspirationEffect && RULES_PRESETS[key].inspirationAsPoints === inspirationAsPoints);
  return match ?? 'custom';
}
