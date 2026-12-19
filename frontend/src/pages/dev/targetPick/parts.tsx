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
import { Ruler } from 'lucide-react';
import type { Token } from '@/types';
import SharedAbilityWord from '@/components/ui/AbilityWord';
import SharedDcPart from '@/components/ui/DcPart';
import Tooltip from '@/components/ui/Tooltip';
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

/** A save not yet rolled, worded like OutcomeWord (16 px bold on its capitals) in the muted ink: no pill, no fill, no border (Robin 18.12., step 4). */
export function WaitingWord() {
  return <span data-outcome="waiting" className={cn('text-base leading-5 font-bold whitespace-nowrap text-ink-muted', CAP)}>Waiting</span>;
}

/** The save this card asks for, worded like WaitingWord in the warning ink: no pill, no fill, no border (Robin 18.12., the save prompt). */
export function YourSaveWord() {
  return <span data-outcome="yours" className={cn('text-base leading-5 font-bold whitespace-nowrap text-warning-ink', CAP)}>Your save</span>;
}

/** ?marks=solid (r14a2, dev only, beside the default until Robin has seen it): the letter alone, 14 px bold in the muted ink, no dashed ring. */
const SOLID_MARKS = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('marks') === 'solid';

/** The placeholder symbol of a consequence: 16 px, dashed, neutral (?marks=solid: the letter alone). */
export function ConsequenceMark({ kind }: { kind: MarkKind }) {
  const { word, letter } = MARK[kind];
  return (
    <Tooltip content={`${word}.`} tap>
      <span role="img" aria-label={word} data-placeholder-mark={kind}
        className={cn('inline-grid size-4 shrink-0 place-items-center font-bold text-ink-muted', SOLID_MARKS ? 'text-sm leading-none' : 'rounded-full border border-dashed border-ink-muted text-xs leading-none')}>
        <span className={CAP}>{letter}</span>
      </span>
    </Tooltip>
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

const ABILITY_NAME = { dex: 'dexterity', wis: 'wisdom' } as const;

/** "[symbol] DEX": the app's inline ability part (components/ui/AbilityWord), by the fixture's short keys. */
export function AbilityWord({ ability, className }: { ability: 'dex' | 'wis'; className?: string }) {
  return <SharedAbilityWord ability={ABILITY_NAME[ability]} className={className} />;
}

/** A distance with its symbol (rules 5: every distance gets one): the ruler of the map toolbar, then the number. The icon sits on the capitals as the live inline symbols do. */
export function Dist({ ft, children }: { ft: number | string; children?: ReactNode }) {
  return (
    <span className="whitespace-nowrap">
      <Ruler aria-hidden="true" strokeWidth={1.6} className="mr-1 inline-block size-3.5 text-ink-secondary [vertical-align:calc(.35em-7px)] supports-[vertical-align:1cap]:[vertical-align:calc(.5cap-.4375rem)]" />{ft} ft{children}
    </span>
  );
}

export { ICON_ON_CAPS_16 } from '@/components/ui/DcPart';

/** The same for a 14 px symbol (a damage or die symbol in a second line). */
export const ICON_ON_CAPS_14 = '[vertical-align:calc(.35em-7px)] supports-[vertical-align:1cap]:[vertical-align:calc(.5cap-.4375rem)]';

/** "[target] DC 15", with `ability` the pair "DC 15 [symbol] DEX" (components/ui/DcPart), by the fixture's short keys. */
export function DcPart({ dc, ability, className }: { dc: number; ability?: 'dex' | 'wis'; className?: string }) {
  return <SharedDcPart dc={dc} ability={ability && ABILITY_NAME[ability]} className={className} />;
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
