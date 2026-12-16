// ============================================
// Which tokens go along when the table moves
//
// Shown before the table is moved to another map, from the Map Library's
// Set Active and from Bring everyone here while the GM prepares a map: the
// tokens on the table's map, to tick the ones that go with it.
// ============================================

import { useState } from 'react';
import { AlertTriangle, Check, ChevronRight } from 'lucide-react';
import type { CampaignMap, Token } from '@/types';
import Button from '@/components/ui/Button';
import { Block } from '@/components/ui/Block';
import { Row, RowText } from '@/components/ui/Row';
import { DIALOG_ACTIONS } from '@/components/ui/Modal';
import { cn } from '@/utils/cn';

export interface TokenTransferProps {
  tokens: Token[];
  /** The table's map, the one the tokens are on: named, since the map on screen may be another. */
  fromMap: Pick<CampaignMap, 'name'> | null;
  targetMap: CampaignMap;
  onConfirm: (selectedTokenIds: string[]) => void;
  onCancel: () => void;
  isSwitching: boolean;
}

export default function TokenTransferConfirmation({
  tokens,
  fromMap,
  targetMap,
  onConfirm,
  onCancel,
  isSwitching,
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
    <div className="rounded-lg border border-warm-amber/30 bg-warm-amber/10 p-3">
      <Block>
        <Row
          flush
          lead={<AlertTriangle className="size-5 text-accent-ink" aria-hidden="true" />}
          title={<>{fromMap ? <>{fromMap.name}, the table&apos;s map,</> : <>The table&apos;s map</>} has {tokens.length} token{tokens.length !== 1 ? 's' : ''}</>}
          line={<>Select which to transfer to <span className="font-medium">{targetMap.name}</span></>}
        />

        <div className="grid grid-cols-2 gap-3">
          <Button type="button" variant="soft" onClick={selectAll}>Select all</Button>
          <Button type="button" variant="soft" onClick={selectNone}>Select none</Button>
        </div>

        {/* Each token a row that is pressed while it goes along (a fill and a check): no check boxes. The rows reach 8 px past the list, so a fill and a focus ring are not cut by its scroll. */}
        <div role="group" aria-label="Tokens to bring" className="-mx-2 flex max-h-64 flex-col overflow-y-auto px-2">
          {tokens.map((token) => {
            const on = selected.has(token.id);
            return (
              <button
                key={token.id}
                type="button"
                aria-pressed={on}
                onClick={() => toggleToken(token.id)}
                className={cn('row -mx-2 w-[calc(100%+1rem)] px-2 text-left focus-visible:outline-2 -outline-offset-2 focus-visible:outline-brand', on ? 'bg-fill-on' : 'hover:bg-fill')}
              >
                <RowText
                  title={token.name}
                  pill={token.layer === 'spirit' ? <span className="rounded-sm bg-spirit-purple/10 px-1 text-xs text-spirit-ink">spirit</span> : undefined}
                />
                <span className="row-trail"><span className="row-slot">{on && <Check className="size-5 text-brand-ink" aria-hidden="true" />}</span></span>
              </button>
            );
          })}
        </div>

        <div className={DIALOG_ACTIONS}>
          <Button type="button" onClick={onCancel} disabled={isSwitching} variant="secondary">
            Cancel
          </Button>
          <Button type="button" onClick={() => onConfirm(Array.from(selected))} disabled={isSwitching} loading={isSwitching} icon={ChevronRight}>
            {isSwitching ? 'Switching...' : 'Switch Map'}
          </Button>
        </div>
      </Block>
    </div>
  );
}
