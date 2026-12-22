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
import { hueColour, TOKEN_HUES, tokenKind } from '@/utils/tokenColours';
import { cn } from '@/utils/cn';
import d20Twenty from '@/assets/library-icons/d20-twenty.svg';
import d20One from '@/assets/library-icons/d20-one.svg';
import type { Token } from '@/types';
import type { LogHead } from './model';

/** Words centred on their cap height (text-box; Safari 17 centres the line box). */
export const CAP = '[text-box:trim-both_cap_alphabetic]';

/** An entry's card: the card surface without a frame, on the panel and on the sheet alike. */
export const CARD = 'rounded-xl bg-surface px-4 text-ink';

/**
 * The right column of an entry: the symbol in a slot of its own, the number in a box of one width (--roll-box, set by the list) that ends
 * on the card's content line, so the numbers of the log share one vertical line. The word for the number stands under the middle of symbol
 * and number; a long one moves left until it reaches no more than 8 px past the content line.
 */
export function Figure({ symbol, value, word }: { symbol?: ReactNode; value: ReactNode; word?: ReactNode }) {
  return (
    <span data-figure className="flex w-[calc(1.25rem+var(--roll-box,1.75rem))] shrink-0 flex-col">
      {/* The row is the name line's 16 px, so the number stands on the name whatever its symbol. */}
      <span className="flex h-4 items-center">
        <span className="mr-u4 flex w-4 shrink-0 flex-col items-center">{symbol}</span>
        <span data-number className={cn('flex w-(--roll-box,1.75rem) justify-center text-xl leading-6 font-extrabold lining-nums', CAP)}>{value}</span>
      </span>
      {word && (
        <span className="mt-u12 flex justify-center">
          <span data-figure-word className={cn('shrink-0 text-sm leading-5 whitespace-nowrap text-ink-muted', CAP)} style={{ translate: 'calc(-1 * max(0px, 50% - 1.125rem - var(--roll-box, 1.75rem) / 2))' }}>{word}</span>
        </span>
      )}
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

/** A picture in a disposition's ring, as the map frames a token. */
const Portrait = ({ src, type, disposition }: { src: string; type: string; disposition?: string | null }) => (
  <span className="block size-full overflow-hidden rounded-full border-2" style={{ borderColor: hueColour(TOKEN_HUES[tokenKind(type, disposition)]) }}>
    <FramedPicture src={src} alt="" className="size-full rounded-full object-cover" />
  </span>
);

/**
 * The ring of a head: the picture or symbol of the token that goes by the sent name for this viewer, else the character's picture,
 * else a plain ring. Never another name's: an old "Unknown creature" keeps its plain ring after the token has been shown.
 */
function HeadRing({ name, tokenId, picture }: { name: string; tokenId?: string; picture?: string }) {
  const token = useGameStore((s) => {
    if (tokenId) return (s.tokens[tokenId] as Token | undefined)?.name === name ? (s.tokens[tokenId] as Token) : undefined;
    // Outside a fight no token is named by id: the one on the map by that name, none where two share it.
    const same = Object.values(s.tokens as Record<string, Token>).filter((t) => t.name === name);
    return same.length === 1 ? same[0] : undefined;
  });
  return (
    <span aria-hidden="true" className="row-ring">
      {token?.imageUrl ? <Portrait src={token.imageUrl} type={token.type} disposition={token.disposition} />
        : token ? <TokenSymbolAvatar token={token} type={token.type} disposition={token.disposition} className="size-full" />
          : picture ? <Portrait src={picture} type="player" />
            : <span className="grid size-full place-items-center rounded-full bg-surface-light text-ink-muted ring-2 ring-inset ring-ink-muted"><User className="size-4" /></span>}
    </span>
  );
}

/** Whose rows follow: a turn ("Maren's turn") or a person, with the time of the first of them. */
export function GroupHead({ head, at, picture }: { head: LogHead; at: string; picture?: string }) {
  return (
    <h3 data-log-head className="row row-lead row-flush m-0 font-body">
      <HeadRing name={head.name} tokenId={head.tokenId} picture={picture} />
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
