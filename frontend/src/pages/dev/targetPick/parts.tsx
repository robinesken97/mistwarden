// Added for Mistwarden on 2026-12-18.
// ============================================
// Small parts of /dev/target-pick shared by its cards and its log entries.
// The consequence marks (half, resisted, immune, vulnerable) are a NEUTRAL
// PLACEHOLDER: a dashed ring with the word's first letter, until Robin has
// seen the designed symbols (handoff 15.12., task Symbole). Their name is a
// tooltip and the words for a screen reader. Conditions use the app's own
// state symbols (StateIcon).
// ============================================

import type { ReactNode } from 'react';
import type { Token } from '@/types';
import { SymbolDisc } from '@/components/campaign/TokenSymbol';
import { tokenIcon, tokenIconUrl } from '@/components/campaign/map/tokenSymbols';
import { hueColour, TOKEN_HUES, tokenKind } from '@/utils/tokenColours';
import { cn } from '@/utils/cn';

/** Words centred on their cap height (text-box; Safari 17 centres the line box). */
export const CAP = '[text-box:trim-both_cap_alphabetic]';

export type MarkKind = 'half' | 'resistance' | 'immunity' | 'vulnerability';
const MARK: Record<MarkKind, { word: string; letter: string }> = {
  half: { word: 'Half damage, the save succeeded', letter: 'H' },
  resistance: { word: 'Resisted', letter: 'R' },
  immunity: { word: 'Immune', letter: 'I' },
  vulnerability: { word: 'Vulnerable', letter: 'V' },
};

/** The placeholder symbol of a consequence: 16 px, dashed, neutral. */
export function ConsequenceMark({ kind }: { kind: MarkKind }) {
  const { word, letter } = MARK[kind];
  return (
    <span role="img" aria-label={word} title={word} data-placeholder-mark={kind}
      className="inline-grid size-4 shrink-0 place-items-center rounded-full border border-dashed border-ink-muted text-xs leading-none font-bold text-ink-muted">
      <span className={CAP}>{letter}</span>
    </span>
  );
}

/** A creature's token as a 40 px ring (the library rows' symbol), in the colour of its kind. */
export function TokenRing({ token, children }: { token: Token; children?: ReactNode }) {
  const ring = hueColour(TOKEN_HUES[tokenKind(token.type, token.disposition)]);
  return (
    <SymbolDisc ring={ring} className="size-10" src={children ? undefined : tokenIconUrl(tokenIcon(token, {}))}>
      {children}
    </SymbolDisc>
  );
}

/** A number inside a ring (a save's total). */
export function RingNumber({ children }: { children: ReactNode }) {
  return <span className={cn('text-base font-bold text-ink tabular-nums lining-nums', CAP)}>{children}</span>;
}
