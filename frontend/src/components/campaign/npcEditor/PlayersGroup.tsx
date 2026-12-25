// Added for Mistwarden on 2026-12-25.
/** What players see of the token: seen at all, its name, its identity (and who still knows it), its HP bar. */

import { BlockHeader, Hint } from '@/components/ui/Block';
import { FieldLabel } from '@/components/ui/SettingsBlocks';
import TogglePill from '@/components/ui/TogglePill';
import type { Token } from '@/types';
import Switch from './Switch';

interface PlayersGroupProps {
  token: Token;
  /** Waiting for a save: hidden and obscured are shown from the table alone, never ahead of it. */
  saving: boolean;
  onVisible: () => void;
  onNameHidden: (hidden: boolean) => void;
  onObscured: () => void;
  /** Null where the token has no bar to show. */
  hpBar: { on: boolean; onToggle: () => void } | null;
  players: { id: string; name: string }[];
  revealedTo: string[];
  onReveal: (ids: string[]) => void;
}

export default function PlayersGroup({ token, saving, onVisible, onNameHidden, onObscured, hpBar, players, revealedTo, onReveal }: PlayersGroupProps) {
  const obscured = token.obscured ?? false;
  return (
    <>
      <BlockHeader tone="sub">What players see</BlockHeader>
      <div>
        <Switch title="Visible to players" checked={token.visible !== false} disabled={saving} onChange={onVisible} />
        <Switch title="Hide name from players" hint="Players see no name plate and the turn order calls it an unknown creature." checked={token.nameHidden ?? false} onChange={onNameHidden} />
        <Switch title="Obscure identity" hint="Players see an unknown shape." checked={obscured} disabled={saving} onChange={onObscured} />
        {obscured && players.length > 0 && (
          <div className="flex flex-col gap-3 border-b border-hairline pt-1 pb-3 last:border-b-0 last:pb-0">
            <FieldLabel as="div">Show its identity to</FieldLabel>
            <div role="group" aria-label="Show its identity to" className="flex flex-wrap gap-2">
              {players.map((p) => (
                <TogglePill
                  key={p.id}
                  on={revealedTo.includes(p.id)}
                  onToggle={() => onReveal(revealedTo.includes(p.id) ? revealedTo.filter((id) => id !== p.id) : [...revealedTo, p.id])}
                  className="h-11! px-4! text-sm! font-semibold! aria-pressed:bg-brand/22 aria-pressed:text-ink"
                >
                  {p.name}
                </TogglePill>
              ))}
            </div>
            <Hint>These players see what it is. Everyone else still sees an unknown shape.</Hint>
          </div>
        )}
        {hpBar && <Switch title="HP bar for players" label="Show HP bar to players" checked={hpBar.on} onChange={hpBar.onToggle} />}
      </div>
    </>
  );
}
