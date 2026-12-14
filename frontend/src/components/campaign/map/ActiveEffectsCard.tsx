// Added for Mistwarden on 2026-12-14.
// ============================================
// Active effects, the GM's overview in a card beside the rail (approved token
// mock, card 6): who carries what, at a glance. One library row per token on
// the map with any state (utils/tokenStates.ts: its conditions, the effects
// in force on it, Concentrating): its symbol, its name (Hidden for one the
// players do not see), a line of its states' symbols in their kind's colour,
// each named in a tooltip, and at the right the badge the map draws on it
// first (harmful first; two or more of a kind show the kind's mark and the
// count). Every row is one height, however many states. A tap selects the
// token, which opens its details card.
// ============================================

import { useMemo } from 'react';
import type { Token } from '@/types';
import { useGameStore } from '@/stores/gameStore';
import { stateBadges, tokenStates } from '@/utils/tokenStates';
import { tokenDisplayName } from '@/utils/tokenDisplayName';
import { StaticLibraryRow } from '@/components/campaign/LibraryRow';
import { TokenSymbolAvatar } from '@/components/campaign/TokenSymbol';
import StateIcon from '@/components/ui/StateIcon';
import Tooltip from '@/components/ui/Tooltip';
import { STATE_KIND_TONE } from '../tokenCard/stateTone';
import { Help } from './cardParts';
import { cn } from '@/utils/cn';

/** The badge slot's width in px: the 26 px badge and its ring. */
const BADGE_SLOT = 28;

export default function ActiveEffectsCard({ tokens, onPick }: {
  /** The tokens this view draws on the map. */
  tokens: Token[];
  onPick: (token: Token) => void;
}) {
  const effects = useGameStore((s) => s.effects);
  const rows = useMemo(
    () => tokens.map((token) => ({ token, states: tokenStates(token, effects) })).filter((row) => row.states.length > 0),
    [tokens, effects],
  );
  if (rows.length === 0) return <Help className="pb-4">No token on this map has a condition or an effect.</Help>;
  return (
    <ul aria-label="Tokens with conditions or effects" className="pb-1">
      {rows.map(({ token, states }) => {
        const badge = stateBadges(states)[0];
        const name = tokenDisplayName(token);
        return (
          <StaticLibraryRow
            key={token.id}
            role="button"
            tabIndex={0}
            aria-label={`${name}: ${states.map((s) => s.name).join(', ')}. Show its details`}
            onClick={() => onPick(token)}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(token); } }}
            className="cursor-pointer hover:bg-brand/5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand"
            symbol={<TokenSymbolAvatar token={token} type={token.type} disposition={token.disposition} className="size-10" />}
            name={name}
            parts={[]}
            extra={(
              <span className="flex flex-nowrap items-center gap-1">
                {states.map((state) => (
                  <Tooltip key={`${state.kind}:${state.name}`} content={state.name}>
                    <span className={cn('grid size-4.5 place-items-center rounded-full text-white ring-1', STATE_KIND_TONE[state.kind].badge)}>
                      <StateIcon name={state.icon} size={12} />
                    </span>
                  </Tooltip>
                ))}
                {token.visible === false && <span className="ml-1.5 text-xs leading-none font-semibold text-brand-ink">Hidden</span>}
              </span>
            )}
            slots={[{
              width: BADGE_SLOT,
              node: badge && (
                // The disc and its count side by side in one box: the count is not text inside the disc, it hangs at its lower right.
                <span className="relative size-6.5">
                  <span className={cn('grid size-full place-items-center rounded-full text-white ring-[1.5px]', STATE_KIND_TONE[badge.kind].badge)}>
                    <StateIcon name={badge.icon} size={20} />
                  </span>
                  {badge.count > 1 && (
                    // The count as the map draws it: small, white, shadowed.
                    <span className="absolute -right-1 -bottom-1.5 text-xs leading-none font-extrabold text-white tabular-nums [text-shadow:0_0_2px_#000,0_0_2px_#000,0_0_3px_#000]">
                      {badge.count}
                    </span>
                  )}
                </span>
              ),
            }]}
          />
        );
      })}
    </ul>
  );
}
