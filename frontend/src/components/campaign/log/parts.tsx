// Added for Mistwarden on 2026-12-22.
// The roll log's small drawing parts: the card of an entry, the column of its number, the critical die and the head over a group.

import type { ReactNode } from 'react';
import { User } from 'lucide-react';
import FramedPicture from '@/components/assets/FramedPicture';
import { TokenSymbolAvatar } from '@/components/campaign/TokenSymbol';
import { stamp, TIME_LINE } from '@/components/campaign/DiceResult';
import Tooltip from '@/components/ui/Tooltip';
import { Who } from '@/components/ui/FeedLine';
import { useGameStore } from '@/stores/gameStore';
import { cn } from '@/utils/cn';
import d20Twenty from '@/assets/library-icons/d20-twenty.svg';
import d20One from '@/assets/library-icons/d20-one.svg';
import type { Token } from '@/types';
import type { LogHead } from './model';

/** Words centred on their cap height (text-box; Safari 17 centres the line box). */
export const CAP = '[text-box:trim-both_cap_alphabetic]';

/** An entry's card: the card surface and frame, on the panel and on the sheet alike. */
export const CARD = 'rounded-xl border border-ink/12 bg-surface px-4 text-ink';

/**
 * The right column of an entry: the symbol in a slot of its own, the number centred in one width for every entry (so the numbers of
 * the log share one vertical line), and the word for the number under it.
 */
export function Figure({ symbol, value, word }: { symbol?: ReactNode; value: ReactNode; word?: ReactNode }) {
  return (
    // The first row is the name line's 16 px, so the number stands on the name whatever its symbol; the third column mirrors the
    // symbol's, so the number is the middle of the column and the word under it has the whole width.
    // In a list with events (--roll-result) the number stands on the middle of their result column, as their totals do.
    <span data-figure className="grid w-(--roll-result,auto) shrink-0 grid-cols-[1.25rem_2.5rem_1.25rem] grid-rows-[1rem] items-center justify-center gap-x-u4 @min-[56rem]:w-auto">
      <span className="flex flex-col items-end">{symbol}</span>
      <span data-number className={cn('text-center text-xl leading-6 font-extrabold lining-nums', CAP)}>{value}</span>
      {word && <span data-figure-word className={cn('col-span-3 mt-u12 text-center text-sm leading-5 text-ink-muted [overflow-wrap:anywhere]', CAP)}>{word}</span>}
    </span>
  );
}

/** A natural 20 or 1 as its own die (game-icons.net, Delapouite), drawn in the ink of its colour. */
export function CritDie({ face, attack, className = 'size-5' }: { face: 20 | 1; attack: boolean; className?: string }) {
  const name = face === 1 ? 'Critical miss' : attack ? 'Critical hit' : 'Critical success';
  const url = `url("${face === 20 ? d20Twenty : d20One}")`;
  return (
    <Tooltip content={name} tap>
      <span
        role="img"
        aria-label={name}
        data-crit={face}
        className={cn('pointer-events-auto inline-block shrink-0 bg-current', face === 20 ? 'text-success-ink' : 'text-danger-ink', className)}
        style={{ maskImage: url, WebkitMaskImage: url, maskSize: 'contain', WebkitMaskSize: 'contain' }}
      />
    </Tooltip>
  );
}

/** The ring of a head: the creature's own picture or symbol where the viewer has its token, else a plain ring. */
function HeadRing({ tokenId }: { tokenId?: string }) {
  const token = useGameStore((s) => (tokenId ? (s.tokens[tokenId] as Token | undefined) : undefined));
  return (
    <span aria-hidden="true" className="row-ring">
      {token?.imageUrl ? <FramedPicture src={token.imageUrl} alt="" className="size-full rounded-full object-cover" />
        : token ? <TokenSymbolAvatar token={token} type={token.type} disposition={token.disposition} className="size-full" />
          : <span className="grid size-full place-items-center rounded-full bg-surface-light text-ink-muted ring-2 ring-inset ring-ink-muted"><User className="size-5" /></span>}
    </span>
  );
}

/** Whose rows follow: a turn ("Maren's turn") or a person, with the time of the first of them. */
export function GroupHead({ head, at }: { head: LogHead; at: string }) {
  return (
    <h3 data-log-head className="row row-lead row-flush m-0 font-body">
      <HeadRing tokenId={head.tokenId} />
      <span className="row-text col-[2/-1]">
        <span className="row-title text-base font-normal!">
          <Who>{head.name}</Who>
          {head.turn && <span className="text-ink-muted">’s turn</span>}
          {head.hidden && <span className="text-ink-muted">{'\u00a0'}(hidden)</span>}
          <span className={cn('ml-2 text-sm font-normal whitespace-nowrap text-ink-muted', TIME_LINE)}>{stamp(at)}</span>
        </span>
      </span>
    </h3>
  );
}

/** The bar that opens a round of a fight. */
export function RoundBar({ round }: { round: number }) {
  return (
    <h3 data-round-bar className="m-0 flex h-9 items-center justify-center rounded-[10px] bg-fill font-body text-sm leading-5 font-bold tracking-[.05em] text-ink uppercase">
      <span className={CAP}>Round {round}</span>
    </h3>
  );
}
