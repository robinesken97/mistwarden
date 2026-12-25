// Added for Mistwarden on 2026-12-25.
// ============================================
// Who charmed or frightened a creature, under the condition on the DM's token
// card (`condition.source`): a select of the creatures on the map. The server
// keeps it as a DM-only effect, which is where the select reads it back from,
// so it shows nothing the server has not said. Not there where an effect gives
// the condition and names its creature: that one is the source.
// ============================================

import { useState, type ReactNode } from 'react';
import { TokenType, type Token } from '@/types';
import type { EffectView } from '@/types/effects';
import socket from '@/services/socket';
import { useEffectsOfToken, useGameStore } from '@/stores/gameStore';
import { asSentence } from '@/utils/format';
import { tokenDisplayName } from '@/utils/tokenDisplayName';
import { Select } from '@/components/ui/Input';
import { Hint } from '@/components/ui/Block';
import { FieldLabel } from '@/components/ui/SettingsBlocks';

export type SourcedCondition = 'charmed' | 'frightened';
/** The conditions with a source to set, by a condition's key (utils/conditions.ts). */
export const sourcedCondition = (key: string): SourcedCondition | null => (key === 'charmed' || key === 'frightened' ? key : null);

/** The row that keeps the DM's word (backend services/bindingSources.ts sourceRow). */
const isDmsWord = ({ effect }: EffectView, condition: SourcedCondition): boolean =>
  effect.source.kind === 'condition' && effect.source.name === 'Set by the DM' && effect.modifiers.length === 0 && effect.name.toLowerCase() === condition;

/** `before`: the row's Hidden pill, on one middle with "From" and its select. */
export default function ConditionSource({ token, condition, before }: { token: Token; condition: SourcedCondition; before?: ReactNode }) {
  const effects = useEffectsOfToken(token);
  const tokens = useGameStore((s) => s.tokens);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState('');

  const given = effects.some((e) => !e.pending && (e.sourceTokenId || e.sourceCharacterId) && e.effect.modifiers.some((m) => m.kind === 'condition' && m.condition === condition));
  if (given) return before ?? null;
  const from = effects.find((e) => isDmsWord(e, condition))?.sourceTokenId ?? '';
  const others = Object.values(tokens)
    .filter((t) => t.type !== TokenType.OBJECT && t.id !== token.id && !(t.characterId && t.characterId === token.characterId))
    .sort((a, b) => tokenDisplayName(a).localeCompare(tokenDisplayName(b)));

  const set = async (sourceTokenId: string) => {
    if (sourceTokenId === from) return;
    setBusy(true);
    setRefused('');
    const answer = await socket.setConditionSource({ tokenId: token.id, condition, sourceTokenId: sourceTokenId || null });
    setBusy(false);
    if (!answer.ok) setRefused(asSentence(answer.error));
  };

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex min-w-0 items-center gap-3">
        {before}
        <FieldLabel as="div">From</FieldLabel>
        <Select aria-label={`From, ${condition}`} value={from} disabled={busy} onChange={(e) => void set(e.target.value)} className="min-w-0">
          <option value="">Nobody</option>
          {from && !others.some((t) => t.id === from) && <option value={from}>Not on this map</option>}
          {others.map((t) => <option key={t.id} value={t.id}>{tokenDisplayName(t)}</option>)}
        </Select>
      </div>
      {refused && <Hint role="alert" className="text-danger-ink">{refused}</Hint>}
    </div>
  );
}
