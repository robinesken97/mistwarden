// Added for Mistwarden on 2026-12-25.
/** The token itself, folded: the symbol drawn without a picture, and the player who may move it. */

import { useId } from 'react';
import { Hint } from '@/components/ui/Block';
import { Select } from '@/components/ui/Input';
import { FieldLabel } from '@/components/ui/SettingsBlocks';
import { cn } from '@/utils/cn';
import { TOKEN_ICONS, isTokenIcon, type TokenIcon } from '@/utils/tokenIcons';
import type { tokenControllerStanding } from '@/utils/tokenCopy';
import FoldHead from './FoldHead';
import { FIELD_BOX } from './shared';

const iconLabel = (icon: TokenIcon) => icon.charAt(0).toUpperCase() + icon.slice(1);

interface TokenFoldProps {
  icon: string | null | undefined;
  /** The symbol "Automatic" draws, null for the letter. */
  autoIcon: TokenIcon | null;
  onIcon: (icon: TokenIcon | null) => void;
  controlledBy: string | null;
  controller: ReturnType<typeof tokenControllerStanding>;
  players: { id: string; name: string }[];
  onController: (userId: string | null) => void;
}

export default function TokenFold({ icon, autoIcon, onIcon, controlledBy, controller, players, onController }: TokenFoldProps) {
  const symbolId = useId();
  const former = controller.kind === 'not a player' ? controller : null;
  const summary = controller.kind === 'nobody' ? 'DM controls' : controller.name ?? 'A former member';
  return (
    <FoldHead title="Token" value={summary}>
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-3">
          <FieldLabel htmlFor={symbolId}>Symbol</FieldLabel>
          <Select id={symbolId} value={isTokenIcon(icon) ? icon : 'auto'} onChange={(e) => onIcon(e.target.value === 'auto' ? null : e.target.value as TokenIcon)} className={cn(FIELD_BOX, 'w-full')}>
            <option value="auto">Automatic ({autoIcon ? iconLabel(autoIcon) : 'Letter'})</option>
            {TOKEN_ICONS.map((i) => <option key={i} value={i}>{iconLabel(i)}</option>)}
          </Select>
          <Hint>Drawn while the token has no picture.</Hint>
        </div>
        <div className="flex flex-col gap-3">
          <FieldLabel as="div">Controlled by</FieldLabel>
          <Select aria-label="Controlled By" value={controlledBy ?? 'none'} onChange={(e) => onController(e.target.value === 'none' ? null : e.target.value)} className={cn(FIELD_BOX, 'w-full')}>
            <option value="none">Nobody (DM controls)</option>
            {/* A controller who is no longer a player is shown, so the box says who the token names, and cannot be picked again. */}
            {former && controlledBy && <option value={controlledBy} disabled>{former.name ?? 'A former member'} (no longer a player)</option>}
            {players.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
          {controller.kind === 'player' && <Hint>This player can move the token on the map.</Hint>}
          {former && <Hint className="text-warning-ink">{former.name ?? 'They'} {former.name ? 'is' : 'are'} no longer a player here, so they cannot move the token. Choose a player, or Nobody.</Hint>}
        </div>
      </div>
    </FoldHead>
  );
}
