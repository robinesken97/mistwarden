// Added for Mistwarden on 2026-12-14.
// ============================================
// The token card's hit points block (page p05b, approved ride mock cards 8
// to 12): for the GM in the card that stays open, Damage, Heal and Temp HP
// by hand (HitPointsForm), damage with its type and weapon so the target's
// resistances act; for every viewer, the last hit on the token while the
// card is open, as the result line at the target ("Wight resists piercing
// from non-magical weapons: 10 becomes 5"). A player is told the defenses
// only where the campaign shows them (the server's `token.damaged`).
// ============================================

import { tokenDisplayName } from '@/utils/tokenDisplayName';
import { HitPointsControl, HitResultLine, useHitResult, useTokenHp } from './HitPointsForm';
import type { TokenCardSlotProps } from './slotProps';

export default function HpDamageSlot({ token, gmView, interactive, docked }: TokenCardSlotProps) {
  const hp = useTokenHp(token);
  if (gmView && interactive && hp) return <HitPointsControl token={token} docked={docked} />;
  return <LastHit {...{ token }} />;
}

/** The result line alone (a player's card, the hover card): nothing until the token is hit. */
function LastHit({ token }: Pick<TokenCardSlotProps, 'token'>) {
  const [pieces] = useHitResult(token);
  return pieces ? <HitResultLine name={tokenDisplayName(token)} pieces={pieces} /> : null;
}
