// Added for Mistwarden on 2026-12-14.
// ============================================
// The token card's control section (approved ctrl mock, card 11): for the
// player who controls the creature through an effect (Dominate Person), a
// "Controlling" block with the creature as a library row, "Ends on damage" in
// the warning ink where damage gives it a new save, and Give back in a fixed
// slot, which hands it back now (`effect.giveBack`; the effect stays). The
// time left is on the effect's row above. The GM's card shows nothing here:
// the effect's row names the controller (EffectsSection).
// ============================================

import { useState } from 'react';
import { useCharacterIcons, useEffectsOfToken } from '@/stores/gameStore';
import socket from '@/services/socket';
import { PREVIEW_OFF, useTableChrome } from '@/stores/tableChromeStore';
import { tokenDisplayName } from '@/utils/tokenDisplayName';
import { Block, BlockHeader, Hint } from '@/components/ui/Block';
import Button from '@/components/ui/Button';
import { StaticLibraryRow } from '@/components/campaign/LibraryRow';
import TokenSymbol from '../TokenSymbol';
import { tokenIcon } from '../map/tokenSymbols';
import type { TokenCardSlotProps } from './slotProps';

/** Give back's slot: the mock's 112 px, so the words fit beside a long name. */
const GIVE_BACK_SLOT = 112;

export default function ControlSlot({ token, gmView, interactive }: TokenCardSlotProps) {
  const effects = useEffectsOfToken(token);
  const classIcons = useCharacterIcons();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const previewing = useTableChrome((s) => s.playerPreview);
  const held = gmView ? undefined : effects.find((e) => e.control && e.canGiveBack && !e.pending);
  if (!held?.control) return null;
  const name = tokenDisplayName(token);
  const giveBack = async () => {
    setBusy(true);
    setError('');
    const answer = await socket.emitEffectGiveBack(held.id).catch((e: unknown) => ({ ok: false as const, error: e instanceof Error ? e.message : 'No answer from the server.' }));
    setBusy(false);
    if (!answer.ok) setError(answer.error);
  };
  return (
    <Block>
      <BlockHeader tone="sub" as="div">Controlling</BlockHeader>
      <ul aria-label="Controlling">
        <StaticLibraryRow
          symbol={<TokenSymbol icon={tokenIcon(token, classIcons)} name={token.name} type={token.type} disposition={token.disposition} className="size-10" />}
          name={name}
          parts={held.control.endsOnDamage ? [<span key="dmg" className="text-warning-ink">Ends on damage</span>] : []}
          slots={[{
            width: GIVE_BACK_SLOT,
            node: interactive && (
              <Button variant="soft" className="w-full px-0!" loading={busy} disabled={previewing} onClick={giveBack} aria-label={`Give back ${name}`}>
                Give back
              </Button>
            ),
          }]}
        />
      </ul>
      {/* The row's 10 px under its text count in the 12 px to the note (mock r7: row + hint). */}
      <Hint className="-mt-2.5">{`You move and act with this creature on its turn${!interactive ? '' : previewing ? `. ${PREVIEW_OFF}` : '. Give back hands it back now'}`}</Hint>
      {error && <p role="alert" className="text-sm text-danger-ink">{error}</p>}
    </Block>
  );
}
