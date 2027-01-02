// Added for Mistwarden on 2026-12-26.
// ============================================
// The DM's part of a trap's card on the map (AreaCard): how hard it is to
// notice, disarm and dispel, whether the players have it and whether it is
// armed, the two buttons that change that (`trap.state`), who would notice it
// (`trap.notice`, a table notice), and the total of a check to disarm it
// (`trap.disarm`). What it shows is the area as the server last sent it, never
// what a button hopes for. Rendered for the DM alone (MapCanvas).
// ============================================

import Unfold from '@/components/ui/Unfold';
import { HiddenMark } from '@/components/ui/HiddenMark';
import { useId, useRef, useState } from 'react';
import { useOptionalWebSocket } from '@/contexts/WebSocketContext';
import { useToast } from '@/contexts/ToastContext';
import type { Token } from '@/types';
import type { MapArea, TrapDisarmEvent, TrapNoticeAck } from '@/types/areas';
import AskCheckDialog from '@/components/campaign/AskCheckDialog';
import { TableNotice } from '@/components/campaign/DeathSaveTurnNotice';
import Button from '@/components/ui/Button';
import { BlockRow, BlockRows, Hint } from '@/components/ui/Block';
import { Select } from '@/components/ui/Input';
import { RowGroup } from '@/components/ui/Row';
import { OnOff, SettingsRow } from '@/components/ui/SettingsBlocks';
import StatusPill from '@/components/ui/StatusPill';
import TotalField from '@/components/ui/TotalField';
import { typedTotal } from '@/utils/typedTotal';
import { tokenDisplayName } from '@/utils/tokenDisplayName';
import { GHOST_IN_ROW } from './cardParts';
import { disarmWords, playersHave, trapName } from './areaWords';
import { TrapDc, TrapNoticeCard } from './TrapNotices';

export interface TrapControlsProps {
  area: MapArea;
  /** The map's tokens: who may try to disarm it. */
  tokens: readonly Token[];
  /** The creature chosen on the map: the first to be offered. */
  who?: string;
}

const HOW: Record<TrapDisarmEvent['how'], string> = { tools: "Thieves' tools", arcana: 'Arcana', dispel: 'Dispel Magic' };

export default function TrapControls({ area, tokens, who }: TrapControlsProps) {
  const socket = useOptionalWebSocket()?.socket;
  const { showToast } = useToast();
  const formId = useId();
  const [asked, setAsked] = useState<Extract<TrapNoticeAck, { ok: true }> | null>(null);
  const [open, setOpen] = useState(false);
  const [total, setTotal] = useState('');
  const [chosen, setChosen] = useState<string | null>(null);
  const [howChosen, setHow] = useState<TrapDisarmEvent['how'] | null>(null);
  const [setsOff, setSetsOff] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** Whose player is asked for the roll. */
  const [asking, setAsking] = useState<string | null>(null);
  const inFlight = useRef(false);

  const { detectDc = null, disableDc = null, dispelDc = null, magical, disabled = false } = area;
  const shown = playersHave(area);
  const creatures = tokens.filter((t) => t.type !== 'object');
  const creature = creatures.find((t) => t.id === chosen) ?? creatures.find((t) => t.id === who) ?? creatures.find((t) => t.type === 'player' || !!t.controlledBy) ?? creatures[0];
  // What the server takes for this trap: Arcana for a magical one, Dispel Magic where it has a DC for it.
  const ways = [...(disableDc !== null ? ['tools' as const, ...(magical ? ['arcana' as const] : [])] : []), ...(dispelDc !== null ? ['dispel' as const] : [])];
  const how = howChosen && ways.includes(howChosen) ? howChosen : ways[0];
  const number = typedTotal(total);
  const ready = !!creature && !!how && number !== null;

  /** One request at a time: a double tap asks once. */
  const run = async <T extends { ok: true }>(ask: () => Promise<T | { ok: false; error: string }> | undefined, then: (answer: T) => void) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    const answer = await ask();
    inFlight.current = false;
    setBusy(false);
    if (!answer) return;
    if (answer.ok) then(answer);
    else showToast(answer.error, 'error');
  };
  const change = (state: { hidden?: boolean; disabled?: boolean }) => run(() => socket?.setTrapState({ areaId: area.id, ...state }), () => setDone(null));
  const disarm = () => {
    if (!ready) return;
    void run(() => socket?.disarmTrap({ areaId: area.id, tokenId: creature!.id, total: number!, how: how!, setsOff }), (answer) => { setDone(disarmWords(answer)); setTotal(''); if (answer.disabled) setOpen(false); });
  };

  // The one button for what comes next: find it, then disarm it. Open, the form has its own.
  const disarms = ways.length > 0 && !disabled;
  const next = disabled || open ? null : !shown ? 'notice' : disarms ? 'disarm' : null;
  const look = (step: typeof next) => (next === step ? 'soft-accent' : 'soft');
  const dcs = [['Notice', detectDc], ['Disarm', disableDc], ['Dispel', dispelDc]] as const;
  const parts = dcs.filter(([, dc]) => dc !== null);
  return (
    <RowGroup as="div" title="Trap" className="[--sub-above:1rem]">
      <div className="flex flex-col gap-3">
        {parts.length > 0 && (
          <p className="parts-line text-sm">
            <span className="library-row-parts">
              {parts.map(([word, dc]) => <span key={word} className="whitespace-nowrap">{word} <TrapDc dc={dc!} /></span>)}
            </span>
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {shown ? <StatusPill size="md" tone="ok">Found</StatusPill> : <HiddenMark />}
          <StatusPill size="md" tone={disabled ? 'muted' : 'danger'}>{disabled ? 'Turned off' : 'Armed'}</StatusPill>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Button type="button" variant="soft" disabled={busy} onClick={() => void change({ hidden: shown })}>{shown ? 'Hide' : 'Show'}</Button>
          <Button type="button" variant="soft" disabled={busy} onClick={() => void change({ disabled: !disabled })}>{disabled ? 'Turn on' : 'Turn off'}</Button>
          <Button type="button" variant={look('notice')} disabled={busy} className={disarms ? undefined : 'col-span-2'} onClick={() => void run(() => socket?.noticeTrap(area.id), setAsked)}>Who notices</Button>
          {disarms && <Button type="button" variant={look('disarm')} aria-expanded={open} aria-controls={formId} onClick={() => { setOpen((v) => !v); setDone(null); }}>Disarm</Button>}
        </div>
        <Unfold open={open && disarms}>
          <form id={formId} className="flex flex-col gap-3 [--select-col:9.5rem]" onSubmit={(e) => { e.preventDefault(); disarm(); }}>
            <BlockRows>
              <BlockRow label="Who">
                <Select aria-label="Who disarms it" value={creature?.id ?? ''} onChange={(e) => setChosen(e.target.value)} className={GHOST_IN_ROW}>
                  {creatures.map((t) => <option key={t.id} value={t.id}>{tokenDisplayName(t)}</option>)}
                </Select>
              </BlockRow>
              <BlockRow label="How">
                <Select aria-label="How it is disarmed" value={how} onChange={(e) => setHow(e.target.value as TrapDisarmEvent['how'])} className={GHOST_IN_ROW}>
                  {ways.map((way) => <option key={way} value={way}>{HOW[way]}</option>)}
                </Select>
              </BlockRow>
              <BlockRow label="Total" hint="The whole check.">
                <span className="w-20"><TotalField label="Total of the check" value={total} onChange={setTotal} onEnter={disarm} invalid={total !== '' && number === null} /></span>
              </BlockRow>
              <SettingsRow label="Failure sets it off"><OnOff label="Failure sets it off" checked={setsOff} onChange={setSetsOff} /></SettingsRow>
            </BlockRows>
            <div className="grid grid-cols-2 gap-3 *:only:col-span-2">
              {disableDc !== null && <Button type="button" variant={ready ? 'soft' : 'soft-accent'} disabled={!creature || busy} onClick={() => setAsking(creature!.id)}>Ask the player</Button>}
              <Button type="submit" variant="soft-accent" disabled={!ready || busy}>Check</Button>
            </div>
          </form>
        </Unfold>
        {done && <Hint role="status">{done}</Hint>}
      </div>
      {asked && (
        <TableNotice data-trap-card>
          <TrapNoticeCard name={trapName(area)} detectDc={asked.detectDc} magical={magical} characters={asked.characters} onAsk={disableDc !== null && !disabled ? setAsking : undefined} onClose={() => setAsked(null)} />
        </TableNotice>
      )}
      {asking && <AskCheckDialog disarm={{ areaId: area.id, tokenId: asking }} onClose={() => setAsking(null)} />}
    </RowGroup>
  );
}
