// Added for Mistwarden on 2027-01-01.
/**
 * shortcut: the tab bar's look on trial, for the owner's choice by picture; gone with the look he does not take.
 * A development build reads it from the address (?tabs=b), everything else has the band:
 *   b   on the card's surface, the active tab a soft fill
 *   c   on the card's surface, a lilac line under the active tab on the row's hairline
 *   d   as c, the line as wide as the word, the other tabs muted
 *   e   as d, words alone on one line, symbols beside them where there is room
 */
const LOOKS = ['b', 'c', 'd', 'e'] as const;
export type TabLook = 'band' | (typeof LOOKS)[number];

export const TAB_LOOK: TabLook = (import.meta.env.DEV && typeof window !== 'undefined'
  && LOOKS.find((look) => look === new URLSearchParams(window.location.search).get('tabs'))) || 'band';
