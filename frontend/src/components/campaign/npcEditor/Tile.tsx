// Added for Mistwarden on 2026-12-25.
/** One of the two tiles (Initiative, Flying height): the figure over its name; a press opens it to type, blur or Enter saves. */

import { useState, type ReactNode } from 'react';
import { Feather, type LucideIcon } from 'lucide-react';
import { cn } from '@/utils/cn';

interface TileProps {
  label: string;
  icon: LucideIcon;
  /** The stored value as text, '' for none. */
  value: string;
  /** The value as typed, null while nothing is. */
  draft?: string | null;
  unit?: ReactNode;
  title: string;
  signed?: boolean;
  onType: (value: string) => void;
  onDone: () => void;
}

export default function Tile({ label, icon: Icon, value, draft, unit, title, signed, onType, onDone }: TileProps) {
  const [open, setOpen] = useState(false);
  const shown = draft ?? value;
  const box = 'flex h-17 flex-col items-center justify-center gap-2.5 rounded-xl border border-ink/20 bg-surface-dark';
  const figure = (
    <>
      <span className={cn('flex h-6 items-baseline gap-1 text-2xl leading-6 font-bold tabular-nums', shown === '' && 'font-normal text-ink-muted')}>
        {shown === '' ? '–' : shown}
        {unit && <small className="text-sm font-normal text-ink-muted">{unit}</small>}
      </span>
      <span className="flex items-center gap-1.5 text-sm leading-4 text-ink-muted">
        <Icon className="size-4" aria-hidden="true" />
        <span className="[text-box:trim-both_cap_alphabetic]">{label}</span>
      </span>
    </>
  );
  if (!open) {
    return (
      <button type="button" title={title} onClick={() => setOpen(true)} className={cn(box, 'hover:bg-fill focus-visible:outline-2 focus-visible:outline-brand')}>
        {figure}
      </button>
    );
  }
  return (
    <label className={cn(box, 'outline-2 -outline-offset-1 outline-brand')}>
      <input
        autoFocus
        type="text"
        inputMode={signed ? 'text' : 'numeric'}
        value={shown}
        aria-label={label}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => onType(e.target.value.replace(signed ? /[^0-9-]/g : /[^0-9]/g, '').slice(0, 4))}
        onBlur={() => { setOpen(false); onDone(); }}
        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
        className="h-6 w-full bg-transparent text-center text-2xl font-bold tabular-nums text-ink outline-none"
      />
      <span className="flex items-center gap-1.5 text-sm leading-4 text-ink-muted">
        <Icon className="size-4" aria-hidden="true" />
        <span className="[text-box:trim-both_cap_alphabetic]">{label}</span>
      </span>
    </label>
  );
}

/** The flying height in feet, 0 or more, saved on blur. */
export function FlyingTile({ elevation, onSave }: { elevation: number; onSave: (feet: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const done = () => {
    const feet = draft === null ? elevation : Math.max(0, Math.round(Number(draft)) || 0);
    setDraft(null);
    if (feet !== elevation) onSave(feet);
  };
  return <Tile label="Flying height" icon={Feather} value={String(elevation)} draft={draft} unit="ft" title="Press to type the height." onType={setDraft} onDone={done} />;
}
