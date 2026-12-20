// ============================================
// Which tokens go along when the table moves
//
// Shown before the table is moved to another map, from the Map Library's
// Set Active and from Bring everyone here while the GM prepares a map: the
// tokens on the table's map, to tick the ones that go with it.
// ============================================

import { useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import type { CampaignMap, Token } from '@/types';
import Button from '@/components/ui/Button';
import { Block } from '@/components/ui/Block';
import { Row } from '@/components/ui/Row';
import { CheckList, CheckRow } from '@/components/character/RadioRow';
import CombatantPicture, { tokenPictureEntry } from './CombatantPicture';

export interface TokenTransferProps {
  tokens: Token[];
  /** The table's map, the one the tokens are on: named, since the map on screen may be another. */
  fromMap: Pick<CampaignMap, 'name'> | null;
  targetMap: CampaignMap;
  onConfirm: (selectedTokenIds: string[]) => void;
  onCancel: () => void;
  isSwitching: boolean;
  /** In a dialog, which is the card already: no frame of its own, so the names have the frame's 32 px (rules §4, no framed inner boxes). */
  plain?: boolean;
}

export default function TokenTransferConfirmation({
  tokens,
  fromMap,
  targetMap,
  onConfirm,
  onCancel,
  isSwitching,
  plain = false,
}: TokenTransferProps) {
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const toggleToken = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAll = () => setSelected(new Set(tokens.map((t) => t.id)));
  const selectNone = () => setSelected(new Set());

  return (
    <div className={plain ? undefined : 'rounded-lg border border-warm-amber/30 bg-surface p-4'}>
      <Block>
        {/* The warning stands level with the head's first line: its slot is one cap high at the top, the 20 px icon centred on it, so a head of four lines does not leave it floating in the middle. */}
        <Row
          flush
          className="[&>.row-ring]:h-[.7em]! supports-[vertical-align:1cap]:[&>.row-ring]:h-[1cap]! [&>.row-ring]:self-start! [&>.row-ring]:[align-content:unsafe_center]!"
          lead={<AlertTriangle className="size-5 text-accent-ink" aria-hidden="true" />}
          title={<>{fromMap ? <>{fromMap.name}, the table&apos;s map,</> : <>The table&apos;s map</>} has {tokens.length} token{tokens.length !== 1 ? 's' : ''}</>}
          line={<>Select which to transfer to <span className="font-medium">{targetMap.name}</span>.</>}
        />

        {/* Filled like the Cancel and Switch Map pair below (a ghost pair floated: 28 px of air over its words, 44 under). The head's note to the pair's frame is 24 (rules §1); the list keeps the rows' own air under it. */}
        <div className="mt-3 grid grid-cols-2 gap-3">
          <Button type="button" variant="soft" onClick={selectAll}>Select all</Button>
          <Button type="button" variant="soft" onClick={selectNone}>Select none</Button>
        </div>

        {/* Several can go along, so each token is a CheckRow (an empty square, a filled one with a check once chosen). The list grows with the window (the 27.25rem is what the "Bring everyone here" dialog spends around it, so that host does not scroll as a whole too; 25.25 without the frame's 2 rem) and fades where it scrolls. */}
        <CheckList label="Tokens to bring" scrolls={plain ? 'max-h-[max(12rem,calc(100dvh-25.25rem))]' : 'max-h-[max(12rem,calc(100dvh-27.25rem))]'}>
          {tokens.map((token) => {
            const down = token.hp ? token.hp.current <= 0 : false;
            return (
            <CheckRow
              key={token.id}
              checked={selected.has(token.id)}
              onChange={() => toggleToken(token.id)}
              // The token's picture and its name in the accent ink, as the combat list and the Start Combat dialog show them.
              lead={<CombatantPicture entry={tokenPictureEntry(token)} token={token} down={down} slot />}
              title={<span className="text-brand-ink">{token.name}</span>}
              pill={token.layer === 'spirit' ? <span className="rounded-sm bg-spirit-purple/10 px-1 text-xs text-spirit-ink">spirit</span> : undefined}
              // As the Start Combat dialog: the dimmed picture says why.
              line={down ? <span className="library-row-parts"><span className="font-semibold text-danger-ink">Down</span></span> : undefined}
            />
            );
          })}
        </CheckList>

        {/* One two-column grid at every width and in every state, as on dev. */}
        <div className="grid grid-cols-2 gap-3">
          <Button type="button" variant="soft" onClick={onCancel} disabled={isSwitching}>Cancel</Button>
          <Button type="button" variant="soft-accent" onClick={() => onConfirm(Array.from(selected))} loading={isSwitching}>
            {isSwitching ? 'Switching' : 'Switch Map'}
          </Button>
        </div>
      </Block>
    </div>
  );
}
