// ============================================
// Which tokens go along when the table moves
//
// Shown before the table is moved to another map, from the Map Library's
// Set Active and from Bring everyone here while the GM prepares a map: the
// tokens on the table's map, to tick the ones that go with it.
// ============================================

import { useState } from 'react';
import { AlertTriangle, ChevronRight, Loader2 } from 'lucide-react';
import type { CampaignMap, Token } from '@/types';
import Button from '@/components/ui/Button';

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
    <div className="p-3 bg-warm-amber/10 border border-warm-amber/30 rounded-lg space-y-3">
      <div className="flex items-start gap-2">
        <AlertTriangle className="w-4 h-4 text-accent-ink shrink-0 mt-0.5" />
        <div>
          <p className="text-sm font-medium text-stone-gray">
            {fromMap ? <>{fromMap.name}, the table&apos;s map,</> : <>The table&apos;s map</>} has {tokens.length} token{tokens.length !== 1 ? 's' : ''}
          </p>
          <p className="text-xs text-stone-gray">
            Select which to transfer to <span className="font-medium">{targetMap.name}</span>
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 text-xs">
        <button type="button" onClick={selectAll} className="min-h-8 pointer-coarse:min-h-11 rounded-lg text-brand-ink hover:bg-brand/10">
          Select all
        </button>
        <button type="button" onClick={selectNone} className="min-h-8 pointer-coarse:min-h-11 rounded-lg text-stone-gray hover:bg-brand/10">
          Select none
        </button>
      </div>

      {/* Each token a pill that is pressed while it goes along: no check boxes. */}
      <div role="group" aria-label="Tokens to bring" className="grid grid-cols-2 gap-2 max-h-36 overflow-y-auto p-0.5">
        {tokens.map((token) => {
          const on = selected.has(token.id);
          return (
            <button
              key={token.id}
              type="button"
              aria-pressed={on}
              onClick={() => toggleToken(token.id)}
              className={`flex min-h-8 pointer-coarse:min-h-11 min-w-0 items-center justify-center gap-1 rounded-xl border px-3 text-sm transition-colors ${
                on ? 'border-brand bg-brand/20 font-semibold text-brand-ink' : 'border-ink/20 text-stone-gray hover:bg-warm-amber/10'
              }`}
            >
              <span className="truncate">{token.name}</span>
              {token.layer === 'spirit' && (
                <span className="text-xs text-spirit-ink bg-spirit-purple/10 px-1 rounded-sm">spirit</span>
              )}
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-2 gap-2 pt-1">
        <Button
          type="button"
          onClick={onCancel}
          disabled={isSwitching}
          variant="secondary" className="touch-target text-xs py-1 px-3 justify-center"
        >
          Cancel
        </Button>
        <Button
          type="button"
          onClick={() => onConfirm(Array.from(selected))}
          disabled={isSwitching}
          className="touch-target text-xs py-1 px-3 flex items-center justify-center gap-1.5"
        >
          {isSwitching ? (
            <>
              <Loader2 className="w-3 h-3 animate-spin" />
              Switching...
            </>
          ) : (
            <>
              <ChevronRight className="w-3 h-3" />
              Switch Map
            </>
          )}
        </Button>
      </div>
    </div>
  );
}
