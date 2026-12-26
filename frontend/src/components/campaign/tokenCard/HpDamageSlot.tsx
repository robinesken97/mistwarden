// Added for Mistwarden on 2026-12-14.
// ============================================
// The token card's hit points block (page p05b, approved ride mock cards 8
// to 12): for the GM in the card that stays open, the hit point row
// (HitPointsControl), damage with its type and weapon so the target's
// resistances act; for every viewer, the last hit on the token while the
// card is open, as the result at the target (a line per damage type, "Wight takes 5"). A player is told the defenses
// only where the campaign shows them (the server's `token.damaged`).
// ============================================

import { tokenDisplayName } from '@/utils/tokenDisplayName';
import { HitPointsControl, HitResultLine, useHitResult, useTokenHp } from './HitPointsForm';
import type { TokenCardSlotProps } from './slotProps';

/** 28 px of ink under the rows before it: the card's stack is 24 apart and a row brings 12 of its own. */
const APART = 'not-first:-mt-2';
/** The buttons close the card like a footer: 16 px of ink under the last row (which brings about 9). */
const FOOTER = 'not-first:-mt-4.25';

export default function HpDamageSlot({ token, gmView, interactive, docked }: TokenCardSlotProps) {
  const hp = useTokenHp(token);
  if (gmView && interactive && hp) return <div className={FOOTER}><HitPointsControl key={token.id} token={token} docked={docked} /></div>;
  return <LastHit {...{ token }} />;
}

/** The result line alone (a player's card, the hover card): nothing until the token is hit. */
function LastHit({ token }: Pick<TokenCardSlotProps, 'token'>) {
  const [result] = useHitResult(token);
  return result ? <div className={APART}><HitResultLine name={tokenDisplayName(token)} result={result} /></div> : null;
}
