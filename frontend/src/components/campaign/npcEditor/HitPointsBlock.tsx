// Added for Mistwarden on 2026-12-25.
/**
 * A creature's hit points in the editor (sketch zeigen-npc-2): the head's figures and bar, then ONE row,
 * number | Damage | Heal | "...". Damage opens the form that asks for the type and weapon, so the creature's defenses
 * act; "..." holds Half damage (the same form), Temporary hit points and Set hit points. Without hit points: the
 * maximum and "Track hit points".
 */

import { useRef, useState } from 'react';
import HitPointsForm, { HitResultLine, useHitResult } from '@/components/campaign/tokenCard/HitPointsForm';
import type { HpMode } from '@/components/campaign/tokenCard/handDamage';
import HitPointRow from '@/components/campaign/HitPointRow';
import HeadHitPoints from '@/components/sheet-head/HeadHitPoints';
import Button from '@/components/ui/Button';
import { tokenDisplayName } from '@/utils/tokenDisplayName';
import type { Token, TokenHp } from '@/types';
import { NUMBER_BOX } from './shared';

interface HitPointsBlockProps {
  token: Token;
  mapId: string;
  hp: TokenHp | null;
  onHeal: (amount: number) => void;
  onTemp: (amount: number) => void;
  onSet: (value: number) => void;
  onTrack: (max: number) => void;
}

const digits = (raw: string) => raw.replace(/[^0-9]/g, '').slice(0, 5);

export default function HitPointsBlock({ token, mapId, hp, onHeal, onTemp, onSet, onTrack }: HitPointsBlockProps) {
  const [typed, setTyped] = useState('');
  const [damage, setDamage] = useState<{ amount?: number } | null>(null);
  const [mode, setMode] = useState<HpMode>('damage');
  const [result, setResult] = useHitResult(token);
  const amount = typed === '' ? 0 : Number(typed);
  const done = () => setTyped('');
  // The row and the form take each other's place, with the pressed button: the focus stays on the block, so Escape still closes the editor.
  const block = useRef<HTMLDivElement>(null);
  const holdFocus = () => block.current?.focus({ preventScroll: true });
  const openDamage = (value: number) => { holdFocus(); setMode('damage'); setDamage({ amount: value > 0 ? value : undefined }); };

  if (!hp || hp.max <= 0) {
    return (
      <>
        <p className="-mt-1 text-center text-sm text-ink-muted [text-box:trim-both_cap_alphabetic]">No hit point tracking.</p>
        <form
          className="mt-6 grid grid-cols-[5.5rem_minmax(0,1fr)] gap-2"
          onSubmit={(e) => { e.preventDefault(); if (amount > 0) { onTrack(amount); done(); } }}
        >
          <input inputMode="numeric" value={typed} onChange={(e) => setTyped(digits(e.target.value))} placeholder="Max HP" aria-label="Max HP" className={NUMBER_BOX} />
          <Button type="submit" variant="soft">Track hit points</Button>
        </form>
      </>
    );
  }

  return (
    <div ref={block} tabIndex={-1} className="flex flex-col gap-3 outline-none">
      <div className="[&>[data-head-hp]]:mt-0"><HeadHitPoints current={hp.current} max={hp.max} temp={hp.temp} /></div>
      {damage ? (
        <HitPointsForm
          token={token}
          mapId={mapId}
          mode={mode}
          onMode={setMode}
          onClose={() => { holdFocus(); setDamage(null); }}
          onResult={setResult}
          start={damage}
        />
      ) : (
        <HitPointRow
          onDamage={openDamage}
          onHeal={onHeal}
          items={(value, clear) => {
            const half = Math.floor((value ?? 0) / 2);
            return [
              { kind: 'command', id: 'half', label: `Half damage ${half}`, disabled: half < 1, run: () => openDamage(half) },
              { kind: 'command', id: 'temp', label: 'Temporary hit points', run: () => { onTemp(value ?? 0); clear(); } },
              { kind: 'command', id: 'set', label: 'Set hit points', disabled: value === null, run: () => { onSet(value ?? 0); clear(); } },
            ];
          }}
        />
      )}
      {result && <HitResultLine name={tokenDisplayName(token)} result={result} />}
    </div>
  );
}
