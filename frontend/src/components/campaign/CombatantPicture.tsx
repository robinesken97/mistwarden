// ============================================
// A combatant's picture: the token's picture or symbol in its disposition ring, the one block of the combat list, the Start Combat
// dialog and every list that names a token (a row's leading slot).
// ============================================

import { Skull } from 'lucide-react';
import type { CombatantEntry, Token } from '@/types';
import { useCharacterDead } from '@/stores/gameStore';
import Tooltip from '@/components/ui/Tooltip';
import { cn } from '@/utils/cn';
import FramedPicture from '@/components/assets/FramedPicture';
import { tokenDisplayName } from '@/utils/tokenDisplayName';
import { TokenSymbolAvatar } from '@/components/campaign/TokenSymbol';

/** What the picture reads: a combatant entry, or a token itself. */
export type CombatantPictureEntry = Pick<CombatantEntry, 'name' | 'imageUrl' | 'type' | 'disposition' | 'characterId'>;

/** A token as the picture reads it (a list that names tokens, not combatants): its masked name, its picture or symbol. */
export function tokenPictureEntry(token: Token): CombatantPictureEntry {
  return { name: tokenDisplayName(token), imageUrl: token.imageUrl, type: token.type ?? 'npc', disposition: token.disposition ?? null, characterId: token.characterId ?? null };
}

/**
 * Whose turn it is: the map's turn gold as a ring round the picture (sketch tisch-panels 4), 2 px of the surface behind it
 * (`--turn-gap`) between them, so a downed fighter's dimmed picture leaves the ring at full strength.
 */
const TURN_RING = 'rounded-full shadow-[0_0_0_2px_var(--turn-gap,var(--color-fill-on)),0_0_0_4px_var(--color-token-neutral)]';

/** From the hit points this viewer sees, else from what the server says in their place. */
export function combatantDown(entry: CombatantEntry): boolean {
  return entry.hp ? entry.hp.current <= 0 : entry.down === true;
}

/** Behind a name in the order: "Down" at 0 hit points, the sheet's skull once dead. */
export function DownMark({ entry, className }: { entry: CombatantEntry; className?: string }) {
  if (useCharacterDead(entry.characterId)) {
    return <Tooltip content="Dead" tap><Skull role="img" aria-label="Dead" viewBox="0 .5 24 24" className="-my-[calc((1rem-1cap)/2)] block size-4 text-ink-muted" /></Tooltip>;
  }
  return combatantDown(entry) ? <span className={cn('text-sm font-semibold text-danger-ink', className)}>Down</span> : null;
}

/**
 * A combatant's picture, one block for the combat list and the Start Combat dialog: the token's picture in a round frame, else its symbol,
 * its own ring being the disposition. A downed fighter is dimmed; the turn's ring (TURN_RING) is drawn round it.
 */
export default function CombatantPicture({ entry, token, active = false, down, coarsePointer = false, slot = false, decorative = false }: {
  entry: CombatantPictureEntry; token?: Token; active?: boolean; down: boolean; coarsePointer?: boolean;
  /** The row names it already: the picture says nothing of its own (a masked name never reaches it). */
  decorative?: boolean;
  /** The whole 40 px of a row's leading slot (rules §2: the ring's ink starts on the card's left line), where the combat list's 32 px picture stands centred in it. */
  slot?: boolean;
}) {
  return entry.imageUrl ? (
    // A flex box, so the picture (an inline <img>) leaves no line-height gap under it: the ring is a circle round the picture.
    <span className={cn('flex rounded-full', active && TURN_RING)}>
      <FramedPicture
        src={entry.imageUrl}
        alt={decorative ? '' : entry.name}
        // A picture is a drag of its own to a browser: on a touch screen
        // only the grip drags.
        draggable={coarsePointer ? false : undefined}
        className={`${slot ? 'w-10 h-10' : 'w-8 h-8'} rounded-full object-cover shrink-0 border-2 border-moss-green/20${down ? ' opacity-50' : ''}`}
      />
    </span>
  ) : (
    // A 28 px symbol in a 32 px box (the picture's size): its own ring is the disposition, the turn's ring is drawn round the box.
    <div className={cn('rounded-full', !slot && 'border-2 border-transparent', active && TURN_RING)}>
      <span className="block rounded-full">
        <TokenSymbolAvatar token={token} name={entry.name} type={entry.type} disposition={entry.disposition} characterId={entry.characterId} className={cn(slot ? 'w-10 h-10' : 'w-7 h-7', down && 'opacity-50')} />
      </span>
    </div>
  );
}

