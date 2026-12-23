// Added for Mistwarden on 2026-12-18.
// ============================================
// Small parts of /dev/target-pick: the pick list's ring and distance, the mock note.
// ============================================

import type { ReactNode } from 'react';
import { Ruler } from 'lucide-react';
import type { Token } from '@/types';
import { SymbolDisc } from '@/components/campaign/TokenSymbol';
import { tokenIcon, tokenIconUrl, tokenLetter } from '@/components/campaign/map/tokenSymbols';
import { CREATURE_DISC, hueColour, TOKEN_RING_HUES, tokenKind } from '@/utils/tokenColours';
import { cn } from '@/utils/cn';

/** Words centred on their cap height (text-box; Safari 17 centres the line box). */
export const CAP = '[text-box:trim-both_cap_alphabetic]';

/** A creature's token as a 40 px ring (the library rows' symbol), in the colour of its kind. */
export function TokenRing({ token, children }: { token: Token; children?: ReactNode }) {
  const ring = hueColour(TOKEN_RING_HUES[tokenKind(token.type, token.disposition)]);
  const icon = tokenIcon(token, {});
  return (
    <SymbolDisc ring={ring} {...CREATURE_DISC} className="size-10" src={children || !icon ? undefined : tokenIconUrl(icon)}>
      {children ?? (icon ? undefined : tokenLetter(token.name))}
    </SymbolDisc>
  );
}

/** A distance with its symbol (rules 5: every distance gets one): the ruler of the map toolbar, then the number. The icon sits on the capitals as the live inline symbols do. */
export function Dist({ ft, children }: { ft: number | string; children?: ReactNode }) {
  return (
    <span className="whitespace-nowrap">
      <Ruler aria-hidden="true" strokeWidth={1.6} className="mr-1 inline-block size-3.5 text-ink-secondary [vertical-align:calc(.35em-7px)] supports-[vertical-align:1cap]:[vertical-align:calc(.5cap-.4375rem)]" />{ft} ft{children}
    </span>
  );
}

/** The second line of a row as parts with the short hairlines between them (the library rows' own line 2). */
export function Parts({ parts }: { parts: ReactNode[] }) {
  return <span className="library-row-parts">{parts.filter(Boolean).map((part, i) => <span key={i}>{part}</span>)}</span>;
}

/**
 * A note that belongs to the mock, not to the app: dashed amber frame and a "Mock note" label, so no one reads it as UI
 * (the picture legend's look).
 */
export function MockNote({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <p data-mock-note="" className={cn('m-0 rounded-lg border border-dashed border-warning/60 bg-warning/10 px-3 py-2 text-sm leading-5 text-warning-ink', className)}>
      <span className="mr-2 font-bold uppercase tracking-[.05em]">Mock note</span>{children}
    </p>
  );
}
