// Added for Mistwarden on 2026-12-25.
/**
 * The bar at the sheet's foot for "first the attack, then the target" (sketch bogen-final `.ask`): the choice, the wait,
 * the result as the log draws it, the question a hit leaves (Divine Smite) and a refusal. The state is stores/targetStore.ts.
 */

import { useEffect, useRef, useState, type FC, type ReactNode } from 'react';
import { ArrowBigDown, ArrowBigUp, X } from 'lucide-react';
import Button from '@/components/ui/Button';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import DamageTypeIcon from '@/components/ui/DamageTypeIcon';
import IconButton from '@/components/ui/IconButton';
import { Select } from '@/components/ui/Select';
import SmiteIcon from '@/components/ui/SmiteIcon';
import LogRow from '@/components/campaign/log/LogRow';
import { eventEntry, type LogViewer } from '@/components/campaign/log/eventEntry';
import { LogRing } from '@/components/campaign/log/parts';
import { useAuth } from '@/contexts/AuthContext';
import { useOptionalCampaign } from '@/contexts/CampaignContext';
import { useOptionalWebSocket } from '@/contexts/WebSocketContext';
import { useCombatEvents } from '@/stores/combatEventsStore';
import { useGameStore } from '@/stores/gameStore';
import {
  cancelTargets, clearTargetResult, pickTargetMode, pressTarget, rollWithoutTarget, sendTargets, targetAgain, useTargets, type TargetResult,
} from '@/stores/targetStore';
import { damageWithAdditions, type HitAddition } from '@/utils/combatCast';
import type { RollMode } from '@/utils/rollModes';
import type { CombatEventSent } from '@/utils/rules/effects/combatEvent';
import { riderTurn } from '@/utils/sheetMechanics';
import { tokenDisplayName } from '@/utils/tokenDisplayName';
import { controlsToken } from '@/utils/tokenOwnership';
import type { SheetCore } from '../model/core';
import { riderAdds } from '../tab-sheet/fight/model';
import { Ask } from '../states/FootStrips';
import type { SheetProps } from '../types';
import type { HitAsk } from './request';

interface BarProps { props: SheetProps; core: SheetCore }

const PLAIN_RING = 'border-[rgb(var(--rgb-ring-plain))]';
const MODES: ReadonlyArray<readonly [RollMode, ReactNode]> = [
  ['disadvantage', <><ArrowBigDown aria-hidden="true" className="size-4 shrink-0" />Disadvantage</>],
  ['normal', 'Normal'],
  ['advantage', <><ArrowBigUp aria-hidden="true" className="size-4 shrink-0" />Advantage</>],
];
const nth = (n: number) => `${n}${['th', 'st', 'nd', 'rd'][n] ?? 'th'}`;
const QUIET = 'text-sm text-ink-muted [text-box:trim-both_cap_alphabetic]';

/** Mounted for as long as the sheet is: the bar shows only while there is something to say, and nothing outlives the sheet, the map or the turn. */
const TargetBar: FC<BarProps> = ({ props, core }) => {
  const shown = useTargets((t) => !!(t.choice || t.result || t.refusal));
  const characterId = props.character.id;
  const mapId = useOptionalCampaign()?.viewedMap?.id;
  const status = useOptionalWebSocket()?.status;
  const turn = useGameStore((s) => riderTurn(s.combat, characterId));

  useEffect(() => () => { cancelTargets(); clearTargetResult(); }, [characterId, mapId]);
  // A result goes with the turn and with a broken connection: the events it names are sent again, or not at all.
  const turnBefore = useRef(turn);
  useEffect(() => {
    if (turnBefore.current !== turn) clearTargetResult();
    turnBefore.current = turn;
  }, [turn]);
  useEffect(() => { if (status === 'disconnected' || status === 'error') clearTargetResult(); }, [status]);

  return shown ? <Bar props={props} core={core} /> : null;
};

const Bar: FC<BarProps> = ({ props, core }) => {
  const { choice, result, refusal, sending, picked, marks } = useTargets();
  const tokens = useGameStore((s) => s.tokens);
  const selected = useGameStore((s) => s.selectedTokenId);
  const root = useRef<HTMLDivElement>(null);
  const choosing = !!choice && !sending;

  // A token pressed on the map is the target; the one that was selected before the row was pressed is not.
  const selectedBefore = useRef(selected);
  useEffect(() => {
    if (selected !== selectedBefore.current && choosing && selected) pressTarget(selected);
    selectedBefore.current = selected;
  }, [selected, choosing]);

  // The bar takes the focus while it asks for something, and gives it back to where it came from.
  const open = !!choice || !!result;
  useEffect(() => {
    if (!open) return;
    const from = document.activeElement as HTMLElement | null;
    const bar = root.current;
    bar?.focus({ preventScroll: true });
    return () => { if (from?.isConnected && (document.activeElement === document.body || bar?.contains(document.activeElement))) from.focus({ preventScroll: true }); };
  }, [open]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      const state = useTargets.getState();
      if (state.result || (state.refusal && !state.choice)) clearTargetResult();
      else if (state.choice && !state.sending) cancelTargets();
      else return;
      e.preventDefault();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const ringOf = (tokenId: string) => <LogRing ring={{ kind: 'creature', token: tokens[tokenId] ?? null }} name={tokens[tokenId] ? tokenDisplayName(tokens[tokenId]) : ''} />;
  const nameOf = (tokenId: string) => (tokens[tokenId] ? tokenDisplayName(tokens[tokenId]) : 'Unknown creature');

  let body: ReactNode = null;
  if (result) body = <Result key={result.eventIds.join()} props={props} core={core} result={result} />;
  else if (choice && sending) {
    const target = marks[0];
    body = (
      <Ask ring={target ? 'border-transparent' : PLAIN_RING} symbol={target ? ringOf(target) : choice.source.symbol}
        title={target ? nameOf(target) : choice.source.name} parts={target ? [choice.source.name] : undefined} line="Waiting for the result." />
    );
  } else if (choice) {
    const again = targetAgain(useTargets.getState());
    body = (
      <Ask ring={PLAIN_RING} symbol={choice.source.symbol} title={choice.source.name}
        line={refusal?.text ?? 'Choose a target on the map.'} onClose={cancelTargets} closeLabel="Cancel">
        <div className="flex flex-col gap-4">
          <ChoiceSegments label="Roll mode" hideLabel fit value={picked ?? 'normal'} options={MODES} onChange={pickTargetMode} className="[&>[role=radiogroup]]:bg-surface" />
          <div className="flex gap-2 empty:hidden">
            {refusal?.anyway ? <>
              <Button variant="soft" className="flex-1 basis-0 bg-hover!" onClick={cancelTargets}>Cancel</Button>
              <Button variant="primary" className="flex-1 basis-0" onClick={() => void sendTargets(true)}>Cast anyway</Button>
            </> : <>
              {again && tokens[again] && (
                <Button variant="soft" className="min-w-0 flex-1 basis-0 gap-2 bg-hover!" onClick={() => pressTarget(again)}>
                  <span className="flex size-6 shrink-0 items-center justify-center [&>*]:scale-60">{ringOf(again)}</span>
                  <span className="min-w-0 truncate">{nameOf(again)} again</span>
                </Button>
              )}
              {choice.without && <Button variant="soft" className="flex-1 basis-0 bg-hover!" onClick={rollWithoutTarget}>Without target</Button>}
            </>}
          </div>
        </div>
      </Ask>
    );
  } else if (refusal) {
    body = (
      <div role="status" className="flex items-center gap-3 border-t border-hairline bg-fill p-4">
        <p className={`min-w-0 flex-1 ${QUIET}`}>{refusal.text}</p>
        <span className="-my-4 -mr-3 flex"><IconButton icon={X} label="Close" size="hit" ghost onClick={clearTargetResult} /></span>
      </div>
    );
  }

  return <div ref={root} tabIndex={-1} data-target-bar="" className="outline-hidden">{body}</div>;
};

/** What became of the attack: the log's own row, and under it what is still open. */
const Result: FC<BarProps & { result: TargetResult }> = ({ props, core, result }) => {
  const events = useCombatEvents((s) => s.events);
  const tokens = useGameStore((s) => s.tokens);
  const campaign = useOptionalCampaign();
  const { user } = useAuth();
  const isGm = campaign?.userRole === 'GM';
  const viewer: LogViewer = { isGm, lookup: (id) => tokens[id], controls: (token) => controlsToken(token, user?.id, campaign?.userRole ?? undefined) };
  const mine = result.eventIds.flatMap((id) => (events[id] ? [events[id]] : []));
  const close = <IconButton icon={X} label="Close" size="hit" ghost onClick={clearTargetResult} />;

  if (!mine.length) {
    return <Ask ring={PLAIN_RING} symbol={result.source.symbol} title={result.source.name} line="Waiting for the result." onClose={clearTargetResult} closeLabel="Close" />;
  }
  return (
    <div role="status" className="flex flex-col gap-4 border-t border-hairline bg-fill py-1 pr-1 pl-2">
      {mine.map((event) => <ResultEvent key={event.id} props={props} core={core} result={result} event={event} viewer={viewer} close={close} />)}
      {result.warning && <p className={`px-2 pb-3 ${QUIET}`}>{result.warning}</p>}
    </div>
  );
};

const ResultEvent: FC<BarProps & { result: TargetResult; event: CombatEventSent; viewer: LogViewer; close: ReactNode }> = ({ props, core, result, event, viewer, close }) => {
  const entry = eventEntry(event.id, event, [], viewer);
  const row = entry.rows[0] ?? entry.head;
  const waits = event.stage === 'awaitingReaction' || (event.stage === 'rolled' && !event.awaitsDamage);
  const forDm = !viewer.isGm && !!event.damage && event.stage === 'resolved';
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-1">
        <div className="min-w-0 flex-1">
          {row && <LogRow row={{ ...row, details: null, second: [{ kind: 'weapon', name: result.source.name }] }} open={false} onToggle={() => {}}
            className="[&>div]:grid-cols-[2.5rem_minmax(0,1fr)_1px_4.5rem_1px_4.5rem]" />}
        </div>
        {close}
      </div>
      {(waits || forDm) && <p className={`px-2 pb-3 ${QUIET}`}>{waits ? 'Waiting for the result.' : 'Waits for the DM.'}</p>}
      {event.awaitsDamage && <HitQuestion props={props} core={core} event={event} ask={result.source.ask} who={row?.name.text ?? 'the target'} />}
    </div>
  );
};

/** After a hit that something is decided at: the slot first, then the kind of creature where the server does not say it. */
const HitQuestion: FC<BarProps & { event: CombatEventSent; ask?: HitAsk; who: string }> = ({ props, core, event, ask, who }) => {
  const socket = useOptionalWebSocket()?.socket;
  const [level, setLevel] = useState<number | undefined>(ask?.picked?.level ?? ask?.option.slotLevel);
  const [yes, setYes] = useState(false);
  const [sending, setSending] = useState(false);
  const [unsaved, setUnsaved] = useState(false);
  const { data } = core;
  const targetType = event.damageQuestion?.targetType;
  const versus = ask?.option.rider.versus;
  const taken = !!ask && (yes || !!ask.picked);
  // Asked second: whether it is one of the kinds the extra die is for.
  const askKind = taken && !!versus && targetType === undefined;
  const adds = (against?: boolean) => riderAdds(ask!.option, data, level, targetType, against);

  const send = async (withIt: boolean, against?: boolean) => {
    if (sending || !socket) return;
    const additions: HitAddition[] = [];
    if (withIt && ask) {
      const damage = adds(against);
      if ('expression' in damage) {
        additions.push({
          name: ask.option.name, expression: damage.expression, type: damage.type ?? null,
          ...(versus && { versus: { types: versus.types, answer: against ?? versus.types.includes(targetType ?? '') } }),
          ...(ask.option.rider.oncePer === 'turn' && { once: true }),
          ...(ask.option.rider.slot && level !== undefined && { spend: level }),
        });
      }
    }
    setSending(true);
    const sent = await damageWithAdditions((answer) => socket.answerDamage(answer), async (uses) => !!(await props.live?.recordRiders?.(uses)), event, additions);
    setSending(false);
    if (sent.ok && !sent.spent) setUnsaved(true);
  };

  if (unsaved) return <p className={`px-2 pb-3 ${QUIET}`}>The slot could not be saved. Take it off by hand.</p>;
  if (!ask) {
    return <div className="flex px-2 pb-3"><Button variant="primary" className="flex-1" disabled={sending} onClick={() => void send(false)}>Roll damage</Button></div>;
  }
  const shown = adds(askKind ? false : undefined);
  const extra = askKind && versus && 'expression' in shown ? `+${versus.dice}${/d\d+/.exec(shown.expression)?.[0] ?? ''}` : null;
  const type = 'expression' in shown ? shown.type : undefined;
  return (
    <div className="flex flex-col gap-4 border-t border-hairline px-2 pt-4 pb-3">
      <div className="flex items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-hover text-brand-ink"><SmiteIcon sign="" className="size-6" /></span>
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <p className="text-base font-semibold text-ink [text-box:trim-both_cap_alphabetic]">{askKind ? `Is ${who} ${versus!.types.join(' or ')}?` : ask.option.name}</p>
          <p className={QUIET}>{askKind ? `${ask.option.name}, ${nth(level ?? 1)} level slot` : `${nth(level ?? 1)} level slot`}</p>
        </div>
        {!askKind && ask.option.slotLevels.length > 1 && (
          <Select aria-label="Slot level" value={String(level)} onChange={(e) => setLevel(Number(e.target.value))}>
            {ask.option.slotLevels.map((l) => <option key={l} value={l}>{nth(l)}</option>)}
          </Select>
        )}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Button variant="soft" className="bg-hover!" disabled={sending} onClick={() => void send(askKind, askKind ? false : undefined)}>No</Button>
        <Button variant="primary" className="gap-1" disabled={sending || !('expression' in shown)}
          onClick={() => (askKind ? void send(true, true) : versus && targetType === undefined ? setYes(true) : void send(true))}>
          Yes, {extra ?? ('expression' in shown ? shown.expression : '')}
          {type && <DamageTypeIcon type={type} size={16} />}
        </Button>
      </div>
    </div>
  );
};

export default TargetBar;
