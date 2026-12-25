// Added for Mistwarden on 2026-12-25.
/**
 * The bar at the sheet's foot for "first the attack, then the target" (sketch bogen-final `.ask`): the choice, the wait,
 * the result as the log draws it, the question a hit leaves (Divine Smite) and a refusal. The state is stores/targetStore.ts.
 */

import { useEffect, useRef, useState, type FC, type ReactNode } from 'react';
import { ArrowBigDown, ArrowBigUp, Hourglass, X } from 'lucide-react';
import Button from '@/components/ui/Button';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import DamageTypeIcon from '@/components/ui/DamageTypeIcon';
import DiceTerm from '@/components/ui/DiceTerm';
import { DieIcon } from '@/components/ui/DieButton';
import IconButton from '@/components/ui/IconButton';
import { PartsLine } from '@/components/ui/TermParts';
import RolledDie from '@/components/ui/RolledDie';
import { Select } from '@/components/ui/Select';
import SmiteIcon from '@/components/ui/SmiteIcon';
import { Name } from '@/components/campaign/log/LogRow';
import { eventEntry, type LogViewer } from '@/components/campaign/log/eventEntry';
import { LogRing, ModeArrow } from '@/components/campaign/log/parts';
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

const PLAIN_RING = 'border-ink/22 text-ink-secondary';
const segment = (icon: ReactNode, word: string) => <span className="flex items-center justify-center gap-1">{icon}{word}</span>;
const MODES: ReadonlyArray<readonly [RollMode, ReactNode]> = [
  ['disadvantage', segment(<ArrowBigDown aria-hidden="true" className="size-4 shrink-0" />, 'Disadvantage')],
  ['normal', segment(<DieIcon face={20} size={16} className="text-current" />, 'Normal')],
  ['advantage', segment(<ArrowBigUp aria-hidden="true" className="size-4 shrink-0" />, 'Advantage')],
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
          <ChoiceSegments label="Roll mode" hideLabel value={picked ?? 'normal'} options={MODES} onChange={pickTargetMode} className="pointer-fine:[&_[role=radio]]:min-h-10 [&>[role=radiogroup]]:bg-surface [&>[role=radiogroup]]:[grid-template-columns:1.25fr_1fr_1.1fr]" />
          <div className="flex gap-2 empty:hidden">
            {refusal?.anyway ? <>
              <Button variant="soft" className="flex-1 basis-0 bg-fill-on!" onClick={cancelTargets}>Cancel</Button>
              <Button variant="primary" className="flex-1 basis-0" onClick={() => void sendTargets(true)}>Cast anyway</Button>
            </> : <>
              {again && tokens[again] && (
                <Button variant="soft" className="min-w-0 flex-1 basis-0 gap-2 bg-fill-on!" onClick={() => pressTarget(again)}>
                  <span className="flex size-6 shrink-0 items-center justify-center [&>*]:scale-60">{ringOf(again)}</span>
                  <span className="min-w-0 truncate">{nameOf(again)} again</span>
                </Button>
              )}
              {choice.without && <Button variant="soft" className="flex-1 basis-0 bg-fill-on!" onClick={rollWithoutTarget}>Without target</Button>}
            </>}
          </div>
        </div>
      </Ask>
    );
  } else if (refusal) {
    body = (
      <div role="status" className="flex items-center gap-3 border-t border-hairline bg-fill p-4">
        <p className={`min-w-0 flex-1 ${QUIET}`}>{refusal.text}</p>
        <span className="-my-4 -mr-3 flex"><IconButton icon={X} label="Close" size="hit" ghost className="[&>svg]:size-5" onClick={clearTargetResult} /></span>
      </div>
    );
  }

  return <div ref={root} tabIndex={-1} data-target-bar="" className="outline-hidden">{body}</div>;
};

/** What became of the attack, and under it what is still open. */
const Result: FC<BarProps & { result: TargetResult }> = ({ props, core, result }) => {
  const events = useCombatEvents((s) => s.events);
  const tokens = useGameStore((s) => s.tokens);
  const campaign = useOptionalCampaign();
  const { user } = useAuth();
  const isGm = campaign?.userRole === 'GM';
  const viewer: LogViewer = { isGm, lookup: (id) => tokens[id], controls: (token) => controlsToken(token, user?.id, campaign?.userRole ?? undefined) };
  const mine = result.eventIds.flatMap((id) => (events[id] ? [events[id]] : []));

  if (!mine.length) {
    return <Ask ring={PLAIN_RING} symbol={result.source.symbol} title={result.source.name} line="Waiting for the result." onClose={clearTargetResult} closeLabel="Close" />;
  }
  return (
    <div role="status" className="flex flex-col gap-4 border-t border-hairline bg-fill p-4">
      {mine.map((event) => <ResultEvent key={event.id} props={props} core={core} result={result} event={event} viewer={viewer} />)}
      {result.warning && <p className={QUIET}>{result.warning}</p>}
    </div>
  );
};

const CAPS = '[text-box:trim-both_cap_alphabetic]';
const COLUMN = 'flex w-18 shrink-0 flex-col items-center justify-center gap-2 self-stretch border-l border-hairline pl-3';
const TONES = { success: 'text-success-ink', danger: 'text-danger-ink', critical: 'text-warning-ink', plain: 'text-ink', muted: 'text-ink-muted' } as const;

/** The sketch's `.lg`: who was attacked with what, the die with its total, and what was taken or is still to come. */
const ResultEvent: FC<BarProps & { result: TargetResult; event: CombatEventSent; viewer: LogViewer }> = ({ props, core, result, event, viewer }) => {
  // The words, the ring and the figures are the log's own reading of the event.
  const entry = eventEntry(event.id, event, [], viewer);
  const row = entry.rows[0] ?? entry.head;
  const waits = event.stage === 'awaitingReaction' || (event.stage === 'rolled' && !event.awaitsDamage);
  const forDm = !viewer.isGm && !!event.damage && event.stage === 'resolved';
  if (!row) return null;
  const word = row.result?.kind === 'word' ? row.result : null;
  const figure = row.result?.kind === 'figure' ? row.result : null;
  const own = row.middle?.caption;
  // A critical hit and a natural 1 say so; else the outcome stands under the die.
  const caption = own && (own.tone === 'critical' || own.tone === 'danger') ? own
    : word ? { text: word.word, tone: word.tone } : figure ? { text: 'Hit', tone: 'success' as const } : null;
  const die = row.middle?.show?.kind === 'die' ? row.middle.show : null;
  return (
    <>
      <div className="flex items-center gap-2 sm:gap-3">
        <LogRing ring={row.ring} name={row.name.text} />
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <p className={`text-base font-semibold text-ink [overflow-wrap:anywhere] ${CAPS}`}><Name name={row.name} /></p>
          <p className="flex items-center gap-1.5 text-sm text-ink-muted">
            <span aria-hidden="true" className="flex size-3.5 shrink-0 items-center justify-center [&>*]:size-3.5">{result.source.symbol}</span>
            <span className={CAPS}>{result.source.name}</span>
          </p>
        </div>
        <div className={COLUMN}>
          {die && (
            <span className="flex min-h-9 items-center gap-1.5 text-xl font-bold text-ink lining-nums">
              <RolledDie faces={die.die.faces} value={die.die.value} state={die.die.state} size={36} />
              {die.figure !== null && <span className={CAPS}>{die.figure}</span>}
            </span>
          )}
          {caption && (
            <span className="relative flex">
              {row.middle?.mode && <span className="absolute top-1/2 right-full mr-1.5 flex -translate-y-1/2"><ModeArrow mode={row.middle.mode} /></span>}
              <span className={`text-sm font-semibold ${CAPS} ${TONES[caption.tone]}`}>{caption.text}</span>
            </span>
          )}
        </div>
        {figure ? (
          <div className={COLUMN}>
            <span className={`text-2xl font-bold lining-nums ${figure.applied ? 'text-ink' : 'text-ink-muted'} ${CAPS}`}>{figure.value}</span>
            <span className="flex items-center gap-2 text-sm font-bold whitespace-nowrap text-ink-secondary">
              {figure.types.map((t) => (
                <span key={t.type} className="flex items-center gap-0.5">
                  {figure.types.length > 1 && t.amount !== null && <span className={CAPS}>{t.amount}</span>}
                  <DamageTypeIcon type={t.type} size={14} />
                </span>
              ))}
            </span>
          </div>
        ) : event.awaitsDamage || waits ? (
          <div className={COLUMN}>
            <span className="flex min-h-9 items-center text-ink-muted"><Hourglass aria-hidden="true" className="size-6" strokeWidth={1.6} /></span>
            <span className={`text-sm text-ink-muted ${CAPS}`}>Damage</span>
          </div>
        ) : null}
        <span className="-mr-2 flex w-8 shrink-0 justify-center"><IconButton icon={X} label="Close" size="hit" ghost className="[&>svg]:size-5" onClick={clearTargetResult} /></span>
      </div>
      {(waits || forDm) && <p className={QUIET}>{waits ? 'Waiting for the result.' : 'Waits for the DM.'}</p>}
      {event.awaitsDamage && <HitQuestion props={props} core={core} event={event} ask={result.source.ask} who={row.name.text} />}
    </>
  );
};

/** "undead or a fiend": the two mass words take no article. */
const oneOf = (types: readonly string[]) => types.map((t) => (t === 'undead' || t === 'fey' ? t : `${/^[aeiou]/.test(t) ? 'an' : 'a'} ${t}`)).join(' or ');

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

  if (unsaved) return <p className={QUIET}>The slot could not be saved. Take it off by hand.</p>;
  if (!ask) {
    return <Button variant="primary" className="w-full" disabled={sending} onClick={() => void send(false)}>Roll damage</Button>;
  }
  const shown = adds(askKind ? false : undefined);
  const extra = askKind && versus && 'expression' in shown ? `+${versus.dice}${/d\d+/.exec(shown.expression)?.[0] ?? ''}` : null;
  const type = 'expression' in shown ? shown.type : undefined;
  return (
    <div className="flex flex-col gap-4 border-t border-hairline pt-4">
      <div className="flex items-center gap-3">
        <span className={`grid size-10 shrink-0 place-items-center rounded-full border-[1.5px] text-ink-secondary ${PLAIN_RING}`}><SmiteIcon sign="" className="size-5" /></span>
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <p className={`text-base font-semibold text-ink ${CAPS}`}>{askKind ? `Is ${who} ${oneOf(versus!.types)}?` : ask.option.name}</p>
          {askKind
            ? <PartsLine spoken parts={[ask.option.name, `${nth(level ?? 1)} level slot`]} className="text-ink-muted" />
            : <p className={QUIET}>{nth(level ?? 1)} level slot</p>}
        </div>
        {!askKind && ask.option.slotLevels.length > 1 && (
          <Select aria-label="Slot level" className="w-auto" value={String(level)} onChange={(e) => setLevel(Number(e.target.value))}>
            {ask.option.slotLevels.map((l) => <option key={l} value={l}>{nth(l)}</option>)}
          </Select>
        )}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Button variant="soft" className="bg-fill-on!" disabled={sending} onClick={() => void send(askKind, askKind ? false : undefined)}>No</Button>
        <Button variant="soft" className="bg-fill-on!" disabled={sending || !('expression' in shown)}
          onClick={() => (askKind ? void send(true, true) : versus && targetType === undefined ? setYes(true) : void send(true))}>
          <span className="flex items-center justify-center gap-1">
            <span className={CAPS}>Yes,</span>{' '}
            {'expression' in shown && <DiceTerm groups={[{ expression: extra ?? shown.expression, type }]} size={16} tap={false} className={`text-base ${CAPS}`} />}
          </span>
        </Button>
      </div>
    </div>
  );
};

export default TargetBar;
