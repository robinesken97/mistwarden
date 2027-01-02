// Added for Mistwarden on 2026-12-25.
/** The editor's head: the token's picture with its picture badge, the name (press to rename), what it is, and Close. */

import { useState } from 'react';
import { Image as ImageIcon, X } from 'lucide-react';
import TokenSymbol, { SymbolDisc } from '@/components/campaign/TokenSymbol';
import { CLOSE_BUTTON_IN_ROW } from '@/components/ui/Modal';
import { SKETCH_LINE } from '@/components/sheet-head/InkIcon';
import { cn } from '@/utils/cn';
import { CREATURE_DISC, tokenKind, tokenRing } from '@/utils/tokenColours';
import type { TokenIcon } from '@/utils/tokenIcons';
import type { Token } from '@/types';
import { FIELD_BOX } from './shared';

interface EditorHeadProps {
  token: Token;
  type: string;
  icon: TokenIcon | null;
  disposition: string | null;
  /** The name as typed, or the token's. */
  name: string;
  onName: (name: string | null) => void;
  onNameDone: () => void;
  onPicture: () => void;
  onClose: () => void;
}

export default function EditorHead({ token, type, icon, disposition, name, onName, onNameDone, onPicture, onClose }: EditorHeadProps) {
  const [renaming, setRenaming] = useState(false);
  const picture = token.imageUrl ? 'Change token image' : 'Add a token image';
  const ring = tokenRing(tokenKind(type, disposition));
  const kind = type === 'object' ? 'Object' : type === 'player' ? 'Player' : 'NPC';
  const words = [kind, token.obscured && 'Obscured', token.visible === false && 'Hidden'].filter(Boolean) as string[];
  return (
    <>
      <button type="button" onClick={onPicture} aria-label={picture} title={`${picture}.`} className="relative size-10 shrink-0 rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand">
        {token.imageUrl
          ? <SymbolDisc picture={token.imageUrl} ring={ring} {...CREATURE_DISC} className="size-10" />
          : <TokenSymbol icon={icon} name={token.name} type={type} disposition={disposition} className="size-10" />}
        <span className={cn('absolute -right-1 -bottom-1 grid size-[1.125rem] place-items-center rounded-full bg-surface text-ink-secondary', SKETCH_LINE)}>
          <ImageIcon className="size-3" aria-hidden="true" />
        </span>
      </button>
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        {renaming ? (
          <input
            type="text"
            autoFocus
            value={name}
            aria-label="Token name"
            onChange={(e) => onName(e.target.value)}
            onBlur={() => { onNameDone(); setRenaming(false); }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur();
              // Escape keeps the old name, and the editor open.
              if (e.key === 'Escape') { e.preventDefault(); onName(null); setRenaming(false); }
            }}
            className={`${FIELD_BOX} -mt-2 w-full`}
          />
        ) : (
          <h2 className="flex font-body text-xl leading-5 font-bold break-words text-ink">
            <button type="button" title="Press to rename." onClick={() => setRenaming(true)} className="max-w-full rounded-sm text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand [text-box:trim-both_cap_alphabetic]">
              {name}
            </button>
          </h2>
        )}
        <div className="parts-line text-sm text-ink-muted"><div className="library-row-parts">{words.map((w) => <span key={w}>{w}</span>)}</div></div>
      </div>
      <button type="button" onClick={onClose} aria-label="Close" className={cn(CLOSE_BUTTON_IN_ROW, '-my-0.5')}>
        <X aria-hidden="true" />
      </button>
    </>
  );
}
