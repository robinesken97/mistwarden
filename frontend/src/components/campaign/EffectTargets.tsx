// Added for Mistwarden on 2026-12-14 (moved from ApplyEffectDialog.tsx on 2026-12-25, for the Affliction window too).
// ============================================
// The creatures an effect goes on: a chip each with a remove button, and
// Add target, which opens the shared picker over the map's creatures. Its
// Cancel gives back the targets as they were when it opened.
// ============================================

import { TokenSymbolAvatar } from '@/components/campaign/TokenSymbol';
import { useState } from 'react';
import { CircleUserRound, Plus, X } from 'lucide-react';
import { TokenType, type Token } from '@/types';
import type { CreatureRef } from '@/types/effects';
import { tokenDisplayName } from '@/utils/tokenDisplayName';
import { useGameStore } from '@/stores/gameStore';
import { Block, BlockHeader } from '@/components/ui/Block';
import { CAP } from '@/components/ui/SettingsBlocks';
import { PickerDialog } from '@/components/character-sheets/fifth-edition/components/LibraryPicker';

/** The most creatures one request takes (validators/effects.ts). */
export const TARGETS_MAX = 20;

/** Each target once, its character where it has one, at most `max` (one request's). */
export function targetRefs(tokens: ReadonlyArray<Pick<Token, 'id' | 'characterId'>>, max = TARGETS_MAX): CreatureRef[] {
  const seen = new Set<string>();
  const targets: CreatureRef[] = [];
  for (const t of tokens) {
    const ref: CreatureRef = t.characterId ? { characterId: t.characterId } : { tokenId: t.id };
    const key = 'characterId' in ref ? `c:${ref.characterId}` : `t:${ref.tokenId}`;
    if (!seen.has(key) && targets.length < max) { seen.add(key); targets.push(ref); }
  }
  return targets;
}

const DONE_QUERY = { isLoading: false, isError: false, error: null };

/** A target: its name and a remove button, 44 px; Add target is the same chip with a plus. */
export const CHIP = 'inline-flex h-11 shrink-0 items-center gap-2 rounded-full border border-ink/30 text-base text-ink transition-colors hover:bg-ink/5 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand';

/** A chosen creature: its token's ring, its name and a remove button. */
export function TargetChip({ token, characterId, name, onRemove }: { token: Token | undefined; /** A character without a token on the map. */ characterId?: string; name: string; onRemove: () => void }) {
  return (
    <li className={`${CHIP} pr-1.5 pl-1.5`}>
      <TokenSymbolAvatar token={token} name={name} characterId={characterId} type={token ? token.type : 'player'} disposition={token?.disposition ?? null} className="size-8" />
      <span className={CAP}>{name}</span>
      <button type="button" aria-label={`Remove ${name}`} onClick={onRemove}
        className="hit-44 grid size-8 place-items-center rounded-full text-ink-muted hover:bg-ink/10 hover:text-ink focus-visible:outline-2 focus-visible:outline-brand">
        <X className="size-3.5" aria-hidden="true" />
      </button>
    </li>
  );
}

export default function EffectTargets({ targetIds, onChange }: { targetIds: string[]; onChange: (ids: string[]) => void }) {
  const tokens = useGameStore((s) => s.tokens);
  const [picking, setPicking] = useState(false);
  /** The targets as their picker opened, which its Cancel gives back. */
  const [before, setBefore] = useState<string[]>([]);
  const [search, setSearch] = useState('');

  const targets = targetIds.map((id) => tokens[id]).filter((t): t is Token => !!t);
  const others = Object.values(tokens).filter((t) => t.type !== TokenType.OBJECT && !targetIds.includes(t.id));
  const wanted = search.trim().toLowerCase();
  const found = others.filter((t) => tokenDisplayName(t).toLowerCase().includes(wanted));
  const close = () => { setPicking(false); setSearch(''); };

  return (
    <Block>
      <BlockHeader tone="sub" as="div" count={targets.length}>Targets</BlockHeader>
      <ul aria-label="Targets" className="flex flex-wrap justify-center gap-2">
        {targets.map((t) => (
          <TargetChip key={t.id} token={t} name={tokenDisplayName(t)} onRemove={() => onChange(targetIds.filter((id) => id !== t.id))} />
        ))}
        {targets.length < TARGETS_MAX && (
          <li>
            <button type="button" onClick={() => { setBefore(targetIds); setPicking(true); }} aria-haspopup="dialog" className={`${CHIP} pr-4 pl-3`}>
              <Plus className="size-3.5 text-ink-muted" aria-hidden="true" />
              <span className={CAP}>Add target</span>
            </button>
          </li>
        )}
      </ul>
      {picking && (
        <PickerDialog
          title="Add targets"
          icon={CircleUserRound}
          what="creatures"
          search={search}
          onSearch={setSearch}
          filters={null}
          query={DONE_QUERY}
          total={others.length}
          rows={found.map((t) => ({ id: t.id, name: tokenDisplayName(t), group: t.type === TokenType.PLAYER ? 'Players' : 'Creatures' }))
            .sort((a, b) => a.group.localeCompare(b.group) || a.name.localeCompare(b.name))}
          onPick={(id) => {
            const name = tokenDisplayName(tokens[id]);
            // Said only when it happened: a target already in the list, or the list full, is no "Added".
            if (targetIds.includes(id)) return { refused: `${name} is a target already.` };
            if (targetIds.length >= TARGETS_MAX) return { refused: `A cast takes at most ${TARGETS_MAX} targets.` };
            onChange([...targetIds, id]);
            return `Added ${name}.`;
          }}
          onClose={() => { onChange(before); close(); }}
          onDone={close}
        />
      )}
    </Block>
  );
}
