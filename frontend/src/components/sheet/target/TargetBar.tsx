// Added for Mistwarden on 2026-12-25.
/**
 * The bar at the sheet's foot (or a creature block's) for "first the attack, then the target" (sketch bogen-final `.ask`): the choice, the wait,
 * the result as the log draws it, the question a hit leaves (Divine Smite) and a refusal. The state is stores/targetStore.ts.
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FC, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ArrowBigDown, ArrowBigUp, Check, Hourglass, X } from 'lucide-react';
import Button from '@/components/ui/Button';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import DamageTypeIcon from '@/components/ui/DamageTypeIcon';
import DiceTerm from '@/components/ui/DiceTerm';
import { DieIcon } from '@/components/ui/DieButton';
import IconButton from '@/components/ui/IconButton';
import Tooltip from '@/components/ui/Tooltip';
import { PartsLine } from '@/components/ui/TermParts';
import RolledDie from '@/components/ui/RolledDie';
import { Select } from '@/components/ui/Select';
import SmiteIcon from '@/components/ui/SmiteIcon';
import { slotPart } from '@/components/ui/nameSymbol';
import { INK_ROW } from '@/components/sheet-head/types';
import { Name } from '@/components/campaign/log/LogRow';
import { TARGET_BAR } from '@/components/campaign/map/useTargetTool';
import { eventEntry, type LogViewer } from '@/components/campaign/log/eventEntry';
import { dartsText } from '@/utils/combatEventRows';
import { LogRing, ModeArrow } from '@/components/campaign/log/parts';
import { useAuth } from '@/contexts/AuthContext';
import { useOptionalCampaign } from '@/contexts/CampaignContext';
import { useOptionalWebSocket } from '@/contexts/WebSocketContext';
import { useCombatEvents } from '@/stores/combatEventsStore';
import { useGameStore } from '@/stores/gameStore';
import { useTableChrome } from '@/stores/tableChromeStore';
import {
  actorOf, barOf, cancelTargets, closeTargetResult, isOpenHit, pickTargetLevel, pickTargetMode, pressTarget, rayWord, rollWithoutTarget, sendTargets, takeBackRay, targetAgain, targetsComplete, useTargets, warnResult,
  type TargetChoice, type TargetNeed, type TargetResult,
} from '@/stores/targetStore';
import { damageWithAdditions, sentAdditions, type HitAddition } from '@/utils/combatCast';
import type { RollMode } from '@/utils/rollModes';
import type { CombatDamageAsked, CombatEventSent } from '@/utils/rules/effects/combatEvent';
import { concentratesOn, levelName, spendsOnCast } from '@/utils/sheetMechanics';
import { tokenDisplayName, UNKNOWN_CREATURE } from '@/utils/tokenDisplayName';
import { transformSpell } from '@/utils/rules/transform';
import { controlsToken } from '@/utils/tokenOwnership';
import type { SheetCore } from '../model/core';
import { riderAdds } from '../tab-sheet/fight/model';
import { SMALL_SELECT } from '../smallSelect';
import { Ask } from '../states/FootStrips';
import type { SheetProps } from '../types';
import { menuRiders } from '@/components/character-sheets/fifth-edition/components/attackParts';
import { CAMPAIGN_ROLE_SHORT } from '@/utils/campaignRoles';
import FormQuestion, { FormOrder, formNoun, formWord } from './FormQuestion';
import { askAgain } from './hits';
import type { HitAsk } from './request';
import TypedDice, { d20Question, damageQuestion, dartsQuestion } from './TypedDice';

/** Without a sheet (a creature's bar) both are absent. */
interface BarProps { props?: SheetProps; core?: SheetCore }

const PLAIN_RING = 'border-ink/22 text-ink-secondary';
/** On a phone the three words fill the row: each symbol stands over its word (Robin's B23: never hidden). */
const CAPS = '[text-box:trim-both_cap_alphabetic]';
const segment = (icon: ReactNode, word: string) => <span className="flex items-center justify-center gap-1 max-[27rem]:flex-col max-[27rem]:gap-1.5 max-[27rem]:py-1.5">{icon}<span className={CAPS}>{word}</span></span>;
const MODES: ReadonlyArray<readonly [RollMode, ReactNode]> = [
  ['disadvantage', segment(<ArrowBigDown aria-hidden="true" className="size-4 shrink-0" />, 'Disadvantage')],
  ['normal', segment(<DieIcon face={20} size={16} className="text-current" />, 'Normal')],
  ['advantage', segment(<ArrowBigUp aria-hidden="true" className="size-4 shrink-0" />, 'Advantage')],
];
const nth = (n: number) => `${n}${['th', 'st', 'nd', 'rd'][n] ?? 'th'}`;
const QUIET = 'text-sm text-ink-muted [text-box:trim-both_cap_alphabetic]';

/** The creatures a choice lists in the bar, a button each. */
const MARK_LIST = '-my-2 max-h-44 overflow-y-auto';
const MARK_ROW = 'flex min-h-11 w-full items-center gap-2 rounded-lg text-left hover:bg-fill-on focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand';

/** What the choice asks for. Never how many could be reached, or that nobody could. */
const LINE: { [K in TargetNeed['kind']]: (need: Extract<TargetNeed, { kind: K }>) => string } = {
  one: () => 'Choose a target on the map.',
  several: ({ max, min }) => `Choose ${min === max ? '' : 'up to '}${max} targets on the map.`,
  rays: (need) => `Choose a target for each ${rayWord(need, 1)}.`,
  area: () => 'Place the area on the map.',
};
/** For one side alone it says whom, and within how far: those the map does not dim. */
const SIDE = { ally: ['an ally', 'allies'], foe: ['an enemy', 'enemies'] } as const;
const lineOf = ({ need, side, reachFt, self }: TargetChoice) => {
  if (!side || (need.kind !== 'one' && need.kind !== 'several')) return (LINE[need.kind] as (n: TargetNeed) => string)(need);
  const [one, many] = SIDE[side];
  const whom = need.kind === 'several' ? `up to ${need.max} ${many}` : `${self && side === 'ally' ? 'yourself or ' : ''}${one}`;
  return `Choose ${whom}${reachFt ? ` within ${reachFt.near} feet` : ''}.`;
};

/** The hit of this bar's owner (a character or a creature's token) whose damage is still to be rolled and that was not put away: one sent from here, or for a player any their token made (after a reload). */
function useOpenHit(id: string): CombatEventSent | undefined {
  const events = useCombatEvents((s) => s.events);
  const sent = useTargets((s) => s.sent);
  const tokens = useGameStore((s) => s.tokens);
  const aside = useTargets((s) => s.aside);
  const isGm = useOptionalCampaign()?.userRole === 'GM';
  return useMemo(() => Object.values(events).find((e) => isOpenHit(e) && !aside.includes(e.id)
    && (sent[e.id] ? sent[e.id].sheet === id : !isGm && (actorOf(e)?.tokenId === id || tokens[actorOf(e)?.tokenId ?? '']?.characterId === id))), [events, sent, aside, tokens, isGm, id]);
}

/**
 * Mounted for as long as the sheet is: the bar shows only while there is something to say. One bar: it stands in the
 * sheet's foot, or where the table has a place for it because the sheet does not show (TargetFoot). A creature's bar is
 * mounted only for what is its own (CreatureBar) and stands at the foot of its block.
 */
const TargetBar: FC<BarProps & { tokenId?: string }> = ({ props, core, tokenId }) => {
  const shown = useTargets((t) => !!(t.choice || t.result || t.offer || t.refusal));
  const owner = useTargets(barOf);
  const creatureFoot = useTableChrome((s) => s.creatureFoot);
  const tableFoot = useTableChrome((s) => s.targetFootSlot);
  const slot = (tokenId && creatureFoot) || tableFoot;
  const id = tokenId ?? props!.character.id;
  const openHit = useOpenHit(id);
  // A concentration spell's offer goes once the sheet no longer holds it. Only after it did: the cast's own save may still be on its way.
  const offer = useTargets((t) => t.offer);
  const holds = !!offer?.holds && concentratesOn(core?.data.concentration, offer.holds);
  const held = useRef<typeof offer>(null);
  useEffect(() => {
    if (holds) held.current = offer;
    else if (offer && held.current === offer) useTargets.setState({ offer: null });
  }, [offer, holds]);

  useEffect(() => () => {
    const at = barOf(useTargets.getState());
    if (at !== undefined && at !== id) return;
    cancelTargets();
    useTargets.setState({ result: null, offer: null, refusal: null });
  }, [id]);
  // A hit nobody has rolled the damage of asks again, whatever took it out of the bar.
  useEffect(() => { if (openHit && !shown) askAgain(openHit, id); }, [openHit, shown, id]);

  // Another's choice or result has its own bar. "Damage" in the log asks for another character's hit before their sheet is up: this one's smites and slots are not for it.
  if (!shown || (tokenId ? owner !== tokenId || !slot : owner && owner !== id)) return null;
  const bar = <Bar props={props} core={core} id={id} openHit={openHit} />;
  return slot ? createPortal(bar, slot) : bar;
};

const Bar: FC<BarProps & { id: string; openHit?: CombatEventSent }> = ({ props, core, id, openHit }) => {
  const { choice, result, offer, refusal, sending, picked, marks, throwing, drawn } = useTargets();
  const tokens = useGameStore((s) => s.tokens);
  const ringOf = (tokenId: string) => <LogRing ring={{ kind: 'creature', token: tokens[tokenId] ?? null }} name={nameOf(tokenId)} />;
  const smallRing = (tokenId: string) => <span className="flex size-6 shrink-0 items-center justify-center [&>*]:scale-60">{ringOf(tokenId)}</span>;
  const nameOf = (tokenId: string) => (tokens[tokenId] ? tokenDisplayName(tokens[tokenId]) : 'Unknown creature');

  let body: ReactNode;
  if (result) body = <Result key={result.eventIds.join()} props={props} core={core} result={result} />;
  else if (choice && sending) {
    const target = marks.length === 1 ? marks[0] : undefined;
    body = (
      <Ask ring={target ? 'border-transparent' : choice.source.ring ?? PLAIN_RING} symbol={target ? ringOf(target) : choice.source.symbol}
        title={target ? nameOf(target) : choice.source.name} parts={target ? [choice.source.name] : undefined} line={throwing ? undefined : 'Waiting for the result.'} {...(throwing && { onClose: cancelTargets, closeLabel: 'Cancel' })}>
        {throwing && <TypedDice {...(throwing.darts ? dartsQuestion(throwing.darts) : d20Question(throwing.attacks))} done={throwing.darts ? 'Cast' : 'Attack'} onDone={throwing.answer} back={{ word: 'Back', run: () => throwing.answer(null) }} />}
      </Ask>
    );
  } else if (choice) {
    const { need, levels, words } = choice;
    const again = targetAgain(useTargets.getState());
    const rays = need.kind === 'rays' ? [...new Set(marks)] : [];
    const listed = need.kind === 'several' ? need.of?.filter((id) => tokens[id] && (drawn?.has(id) ?? true)) ?? [] : [];
    body = <>
      {openHit && (
        <div className="flex items-center gap-3 border-t border-hairline bg-fill p-4">
          <p className={`min-w-0 flex-1 ${QUIET}`}>{openHit.awaitsForm ? `${openHit.spell!.name}: ${formNoun(openHit)} not chosen yet.` : `${openHit.weapon?.name ?? 'Attack'}: damage not rolled yet.`}</p>
          <Button variant="soft" className="bg-fill-on!" onClick={() => askAgain(openHit, id)}>{openHit.awaitsForm ? formWord(openHit) : 'Damage'}</Button>
        </div>
      )}
      <Ask ring={choice.source.ring ?? PLAIN_RING} symbol={choice.source.symbol} title={choice.source.name}
        line={refusal?.text ?? words?.line ?? lineOf(choice)} onClose={cancelTargets} closeLabel="Cancel">
        <div className="flex flex-col gap-4">
          {choice.mode && <ChoiceSegments label="Roll mode" hideLabel value={picked ?? choice.mode} options={MODES} onChange={pickTargetMode} className="pointer-fine:[&_[role=radio]]:min-h-10 [&>[role=radiogroup]]:bg-surface [&>[role=radiogroup]]:[grid-template-columns:1.25fr_1fr_1.1fr]" />}
          {rays.length > 0 && (
            <ul aria-label={need.kind === 'rays' && need.darts ? 'Darts' : 'Rays'} className={MARK_LIST}>
              {rays.map((id) => {
                const count = marks.filter((m) => m === id).length;
                return (
                  <li key={id} className="border-hairline [li+&]:border-t">
                    <button type="button" aria-label={`Take back a ${rayWord(need, 1)} from ${nameOf(id)}`} onClick={() => takeBackRay(marks.lastIndexOf(id))} className={MARK_ROW}>
                      {smallRing(id)}
                      <span className={`min-w-0 flex-1 text-base text-ink [overflow-wrap:anywhere] ${CAPS}`}>{nameOf(id)}</span>
                      <span className={QUIET}>{count} {rayWord(need, count)}</span>
                      <span className="flex w-5 shrink-0 justify-center text-ink-secondary"><X aria-hidden="true" className="size-4" /></span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {listed.length > 0 && !refusal?.anyway && (
            <ul aria-label="Creatures in the area" className={MARK_LIST}>
              {listed.map((id) => (
                <li key={id} className="border-hairline [li+&]:border-t">
                  <button type="button" aria-pressed={marks.includes(id)} onClick={() => pressTarget(id)} className={MARK_ROW}>
                    {smallRing(id)}
                    <span className={`min-w-0 flex-1 text-base text-ink [overflow-wrap:anywhere] ${CAPS}`}>{nameOf(id)}</span>
                    <span className="flex w-5 shrink-0 justify-center text-brand-ink">{marks.includes(id) && <Check aria-hidden="true" className="size-4" />}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex gap-2 empty:hidden">
            {refusal?.anyway ? <>
              <Button variant="soft" className="flex-1 basis-0 bg-fill-on!" onClick={cancelTargets}>Cancel</Button>
              <Button variant="soft-accent" className="flex-1 basis-0" onClick={() => void sendTargets(true)}>{choice?.anywayWord ?? 'Cast anyway'}</Button>
            </> : <>
              {again && tokens[again] && (
                <Button variant="soft" className="min-w-0 flex-1 basis-0 gap-2 bg-fill-on!" onClick={() => pressTarget(again)}>
                  {smallRing(again)}
                  <span className="min-w-0 truncate">{nameOf(again)} again</span>
                </Button>
              )}
              {levels && (
                <Select aria-label="Slot level" className={`-ml-2 shrink-0 ${SMALL_SELECT}`} value={String(levels.at)} onChange={(e) => pickTargetLevel(Number(e.target.value))}>
                  {levels.of.map((level) => <option key={level} value={level}>{levelName(level)}</option>)}
                </Select>
              )}
              {/* Beside the level there is room for one button: the way without a target goes once a creature is marked. */}
              {choice.without && (!levels || marks.length === 0) && <Button variant="soft" className="flex-1 basis-0 bg-fill-on!" onClick={rollWithoutTarget}>{choice.withoutWord ?? 'Without target'}</Button>}
              {(need.kind === 'several' || need.kind === 'rays') && (!levels || marks.length > 0) && (
                <Button variant="soft-accent" className="flex-1 basis-0" disabled={!targetsComplete(useTargets.getState())} onClick={() => void sendTargets()}>
                  {words ? (marks.length === 0 && words.none) || `${words.done} ${marks.length}` : need.kind === 'rays' ? `Cast ${marks.length} of ${need.count}` : need.max === 0 ? 'Try again' : `Cast on ${marks.length}`}
                </Button>
              )}
            </>}
          </div>
        </div>
      </Ask>
    </>;
  } else {
    // A refusal is said first. Under it, or alone: a lasting area cast with nobody in it, or without a target, still has to get onto the map.
    body = <>
      {refusal && (
        <div role="status" className="flex items-center gap-3 border-t border-hairline bg-fill p-4">
          <p className={`min-w-0 flex-1 ${QUIET}`}>{refusal.text}</p>
          <span className="-my-4 -mr-3 flex"><IconButton icon={X} label="Close" size="hit" ghost className="[&>svg]:size-5" onClick={closeTargetResult} /></span>
        </div>
      )}
      {offer && (
        <Ask ring={offer.ring ?? PLAIN_RING} symbol={offer.symbol} title={offer.name} line="Its area is not on the map yet." onClose={closeTargetResult} closeLabel="Close">
          <PlaceOffer core={core} />
        </Ask>
      )}
    </>;
  }

  return <div {...{ [TARGET_BAR]: '' }} role="group" aria-label="Target" tabIndex={-1} className="outline-hidden">{body}</div>;
};

/** What became of the attack, and under it what is still open. */
const Result: FC<BarProps & { result: TargetResult }> = ({ props, core, result }) => {
  const events = useCombatEvents((s) => s.events);
  const tokens = useGameStore((s) => s.tokens);
  const campaign = useOptionalCampaign();
  const { user } = useAuth();
  const isGm = campaign?.userRole === 'GM';
  const viewer: LogViewer = { isGm, lookup: (id) => tokens[id], controls: (token) => controlsToken(token, user?.id, campaign?.userRole ?? undefined) };
  const nameOf = (id: string) => (tokens[id] ? tokenDisplayName(tokens[id]) : UNKNOWN_CREATURE);
  const mine = result.eventIds.flatMap((id) => (events[id] ? [events[id]] : []));
  const offer = useTargets((s) => s.offer);
  // The spell just cast is named by its result (without a target by its name alone, useSheetActions castOrTell); under another attack's or spell's, its offer says which spell it is.
  const own = offer?.key === result.source.key || (result.source.key.startsWith('cast:') && offer?.name === result.source.name);
  const other = offer && !own && (
    // Its X puts the offer away alone: the result over it stays.
    <Ask ring={offer.ring ?? PLAIN_RING} symbol={offer.symbol} title={offer.name} line="Its area is not on the map yet." onClose={() => useTargets.setState({ offer: null })} inResultColumn={!!mine.length}>
      <PlaceOffer core={core} />
    </Ask>
  );

  if (!mine.length) {
    return (
      <>
        {/* With no event to come (a cast only told, `tellCast`) its warning is all there is. */}
        <Ask ring={result.source.ring ?? PLAIN_RING} symbol={result.source.symbol} title={result.source.name} line={(!result.eventIds.length && result.warning) || 'Waiting for the result.'} onClose={closeTargetResult} closeLabel="Close">
          {own && <PlaceOffer core={core} />}
        </Ask>
        {other}
      </>
    );
  }
  // Several lines scroll under a head that names the action and holds the one Close; a single one keeps its own at its end.
  const several = mine.length > 1 || linesOf(eventEntry(mine[0].id, mine[0], [], viewer), mine[0]).rows.length > 1;
  const lines = mine.map((event) => <ResultEvent key={event.id} props={props} core={core} result={result} event={event} viewer={viewer} nameOf={nameOf} alone={!several} />);
  const chosenLater = mine.find((event) => event.awaitsForm);
  const order = mine.map((event) => <FormOrder key={event.id} event={event} nameOf={nameOf} />);
  return (
    <>
      <div role="status" className="flex flex-col gap-4 border-t border-hairline bg-fill p-4">
        {several ? (
          <>
            {/* 16 px of ink from the bar's edge and to the line: the head's box is taller than its capitals. */}
            <div className="-my-1 flex items-center gap-1.5">
              <span aria-hidden="true" className="flex size-5 shrink-0 items-center justify-center text-brand-ink [&>*]:size-5">{result.source.symbol}</span>
              <p className={`min-w-0 flex-1 text-base font-bold text-ink [overflow-wrap:anywhere] ${CAPS}`}>{result.source.name}</p>
              <span className="-my-1.5 -mr-2 flex w-8 shrink-0 justify-center">
                {closeButton(chosenLater)}
              </span>
            </div>
            {order}
            <div role="group" aria-label="Results" tabIndex={0} className={`flex max-h-44 min-w-0 flex-col gap-3 overflow-y-auto border-t border-hairline pt-3 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand ${ROW_LINES}`}>{lines}</div>
          </>
        ) : <>{lines}{order}</>}
        {result.warning && <p className={QUIET}>{result.warning}</p>}
        {own && <PlaceOffer core={core} />}
      </div>
      {other}
    </>
  );
};

/** The area of the spell just cast, onto the map (the AoE tool, filled with its caster's DC and concentration). */
const PlaceOffer: FC<{ core?: SheetCore }> = ({ core }) => (
  <Button variant="soft-accent" onClick={() => {
    const { offer } = useTargets.getState();
    useTargets.setState({ offer: null });
    offer?.place(!!offer.holds && concentratesOn(core?.data.concentration, offer.holds));
  }}>Place area</Button>
);

/** The hairline between one target's row and the next: 12 px above and under it. */
const ROW_LINES = '[&>[data-target-row]+[data-target-row]]:border-t [&>[data-target-row]+[data-target-row]]:border-hairline [&>[data-target-row]+[data-target-row]]:pt-3';

/** The bar's Close. Where a form is still to be chosen it only puts the question away, and says so. */
const closeButton = (later?: CombatEventSent) => {
  const x = <IconButton icon={X} label="Close" size="hit" ghost className="[&>svg]:size-5" onClick={closeTargetResult} />;
  return later ? <Tooltip float content={`Close. Choose the ${formNoun(later)} later from the log.`}>{x}</Tooltip> : x;
};

/** The key of a target's row in its event's entry (combatEventRows.ts). */
const rowKey = (entry: ReturnType<typeof eventEntry>, tokenId: string) => `${entry.key}:${tokenId}`;

/** The lines one event shows: one that names them all where several targets have nothing of their own (Bless), else one each. Where forms are to be chosen,
 *  the creatures that wait stand first, in their order, and one that has its form and nothing of its own to show is done. */
const linesOf = (entry: ReturnType<typeof eventEntry>, { awaitsForm }: CombatEventSent) => {
  const plain = entry.rows.length > 1 && entry.rows.every((r) => !r.result && !r.middle);
  const waiting = (awaitsForm ?? []).flatMap((id) => entry.rows.filter((r) => r.key === rowKey(entry, id)));
  if (waiting.length > 0) {
    return { together: false, rows: [...waiting, ...(plain ? [] : entry.rows.filter((r) => !waiting.includes(r)))] };
  }
  return { together: plain, rows: plain ? entry.rows.slice(0, 1) : entry.rows };
};

const COLUMN = 'flex min-w-18 shrink-0 flex-col items-center justify-center gap-2 self-stretch border-l border-hairline pl-3';
const TONES = { success: 'text-success-ink', danger: 'text-danger-ink', critical: 'text-warning-ink', plain: 'text-ink', muted: 'text-ink-muted' } as const;

/** Every name, or how many there are where two lines do not hold them all. */
function Names({ names, count }: { names: string; count: number }) {
  const all = useRef<HTMLSpanElement>(null);
  const [fits, setFits] = useState(true);
  useLayoutEffect(() => {
    const el = all.current!;
    const measure = () => setFits(el.scrollHeight <= el.clientHeight);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [names]);
  // Kept in place with no height while it does not fit, so a wider sheet is measured again.
  return (
    <span className="block">
      <span ref={all} className={fits ? 'line-clamp-2' : 'invisible line-clamp-2 h-0'}>{names}</span>
      {!fits && `${count} targets`}
    </span>
  );
}

/** The sketch's `.lg`: who was attacked with what, the die with its total, and what was taken or is still to come. */
const ResultEvent: FC<BarProps & { result: TargetResult; event: CombatEventSent; viewer: LogViewer; nameOf: (tokenId: string) => string; /** No head over it: the row names the action and holds the Close. */ alone: boolean }> = ({ props, core, result, event, viewer, nameOf, alone }) => {
  // The words, the ring and the figures are the log's own reading of the event.
  const entry = eventEntry(event.id, event, [], viewer);
  const { together, rows } = linesOf(entry, event);
  const asked = event.awaitsForm?.[0];
  const question = asked !== undefined && <FormQuestion key={asked} event={event} tokenId={asked} name={nameOf(asked)} />;
  const names = entry.rows.map((r) => r.name.text + (r.name.hidden ? ' (hidden)' : '')).join(', ');
  const waits = !event.unanswered && (event.stage === 'awaitingReaction' || (event.stage === 'rolled' && !event.awaitsDamage));
  const turns = !!transformSpell(event.spell?.name);
  const forDm = !viewer.isGm && !event.unanswered && (!!event.damage || turns) && event.stage === 'resolved';
  if (!rows.length) return null;
  return (
    <>
      {rows.map((row) => {
        const word = row.result?.kind === 'word' ? row.result : null;
        const figure = row.result?.kind === 'figure' ? row.result : null;
        const own = row.middle?.caption;
        const darts = event.targets.find((t) => 'tokenId' in t.creature && rowKey(entry, t.creature.tokenId) === row.key)?.darts;
        // A critical hit and a natural 1 say so; else the outcome stands under the die.
        const caption = own && (own.tone === 'critical' || own.tone === 'danger') ? own
          : word ? { text: word.word, tone: word.tone } : !figure ? null : event.against?.kind === 'ac' ? { text: 'Hit', tone: 'success' as const } : darts ? { text: dartsText(darts), tone: 'plain' as const } : own?.tone === 'success' ? own : null;
        const die = row.middle?.show?.kind === 'die' ? row.middle.show : null;
        return (
          <div key={row.key} data-target-row="" className="flex flex-col gap-3">
          <div className="flex items-center gap-2 sm:gap-3">
            <LogRing ring={together ? entry.head!.ring : row.ring} name={together ? result.source.name : row.name.text} />
            <div className="flex min-w-0 flex-1 flex-col gap-3">
              <p className={`text-base font-semibold text-ink [overflow-wrap:anywhere] ${CAPS}`}>{together ? <Names names={names} count={entry.rows.length} /> : <Name name={row.name} />}</p>
              {/* As tall as its capitals: the symbol's box adds nothing to the 12 px under the name. */}
              {alone && <p className={`${INK_ROW} gap-1.5 text-sm text-ink-muted`}>
                <span aria-hidden="true" className="flex size-3.5 shrink-0 items-center justify-center [&>*]:size-3.5">{result.source.symbol}</span>
                <span className={CAPS}>{result.source.name}</span>
              </p>}
            </div>
            {(die || caption) && <div className={COLUMN}>
              {die && (
                <span className="flex min-h-9 items-center gap-1.5 text-xl font-bold text-ink lining-nums">
                  <RolledDie faces={die.die.faces} value={die.die.value} state={die.die.state} size={36} />
                  {die.figure !== null && <span className={CAPS}>{die.figure}</span>}
                </span>
              )}
              {caption && (
                <span className="flex items-center gap-1 whitespace-nowrap">
                  {row.middle?.mode && <ModeArrow mode={row.middle.mode} />}
                  <span className={`text-sm font-semibold ${CAPS} ${TONES[caption.tone]}`}>{caption.text}</span>
                </span>
              )}
            </div>}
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
            {alone && <span className="-mr-2 flex w-8 shrink-0 justify-center">{closeButton(event.awaitsForm ? event : undefined)}</span>}
          </div>
          {asked !== undefined && row.key === rowKey(entry, asked) && question}
          </div>
        );
      })}
      {/* One whose row does not say which creature it is (its roll was masked) is asked for all the same. */}
      {asked !== undefined && !rows.some((row) => row.key === rowKey(entry, asked)) && question}
      {(waits || forDm) && <p className={QUIET}>{waits ? 'Waiting for the result.' : turns ? `The ${CAMPAIGN_ROLE_SHORT.GM} applies the result, then you choose the ${formNoun(event)}.` : `Waits for the ${CAMPAIGN_ROLE_SHORT.GM}.`}</p>}
      {event.awaitsDamage && <HitQuestion props={props} core={core} event={event} ask={result.source.ask} who={entry.rows[0].name.text} />}
    </>
  );
};

/** "undead or a fiend": the two mass words take no article. */
const oneOf = (types: readonly string[]) => types.map((t) => (t === 'undead' || t === 'fey' ? t : `${/^[aeiou]/.test(t) ? 'an' : 'a'} ${t}`)).join(' or ');

/** After a hit that something is decided at: the slot first, then the kind of creature where the server does not say it. */
const HitQuestion: FC<BarProps & { event: CombatEventSent; ask?: HitAsk; who: string }> = ({ props, core, event, ask: kept, who }) => {
  // As the sheet stands now: a hit may wait while slots go elsewhere, and after a reload nothing is kept of the press.
  const now = core && menuRiders(core.data, core.mods.applied).find((o) => (kept ? o.name === kept.option.name : !!o.rider.slot));
  // With no slot to take, a smite that is on (its slot taken off by hand, or spent with real dice) asks its kind alone and spends nothing.
  const settled = !!kept?.picked?.spend && !!core?.data.riderUses?.some((u) => u.id === kept.picked!.id);
  const noSlot = !!now && (settled || !now.slotLevels.length);
  const ask: HitAsk | undefined = now && (!noSlot || (!!now.rider.versus && !!kept?.picked && (settled || !kept.picked.spend))) ? { ...kept, option: now } : undefined;
  const socket = useOptionalWebSocket()?.socket;
  const [level, setLevel] = useState<number | undefined>(() => ask && (noSlot || ask.option.slotLevels.includes(ask.picked?.level ?? -1) ? ask.picked!.level : ask.option.slotLevel));
  const [yes, setYes] = useState(false);
  const [sending, setSending] = useState(false);
  // Only a sheet's hit is asked anything (`ask`).
  const data = core?.data;
  const targetType = event.damageQuestion?.targetType;
  const versus = ask?.option.rider.versus;
  const taken = !!ask && (yes || !!ask.picked);
  // Asked second: whether it is one of the kinds the extra die is for.
  const askKind = taken && !!versus && targetType === undefined;
  const adds = (against?: boolean) => riderAdds(ask!.option, data!, level, targetType, against);

  // As the row does: by hand none is taken, and where the table asks, the row's answer counts. One saved already is not taken twice.
  const mode = spendsOnCast(props?.live?.slotsOnCast ?? 'auto');
  const spends = !noSlot && !!ask?.option.rider.slot && !!props?.live?.recordRiders && (mode === 'spend' || (mode === 'ask' && !!ask.picked?.spend))
    && !data?.riderUses?.some((u) => u.id === ask.picked?.id);

  const [asked, setAsked] = useState<{ dice: CombatDamageAsked; additions: HitAddition[] } | null>(null);

  const answer = async (additions: HitAddition[], typed?: number[]) => {
    setSending(true);
    const sent = await damageWithAdditions((a) => socket!.answerDamage(a), async (uses) => !!(await props?.live?.recordRiders?.(uses)), event, additions, typed);
    setSending(false);
    if (!sent.ok) return;
    kept?.answered?.();
    if (!sent.spent) warnResult('The use could not be saved on the sheet.');
  };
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
          ...(spends && level !== undefined && { spend: level }),
        });
      }
    }
    if (!props?.realDice) return answer(additions);
    // Real dice: the server says which dice they are, a critical hit's and what was added among them.
    setSending(true);
    const dice = await socket.askDamage({ eventId: event.id, additions: sentAdditions(additions) });
    setSending(false);
    if (!dice.ok) return;
    if (dice.parts.length) setAsked({ dice, additions });
    else await answer(additions);
  };

  // With no slot to list and the kind known to this viewer, nothing is left to ask.
  const settledAsk = !ask || (noSlot && targetType !== undefined);
  // Real dice: after the hit the damage is asked for at once.
  const atOnce = !!props?.realDice && settledAsk && !!socket;
  const begun = useRef(false);
  useEffect(() => {
    if (!atOnce || begun.current) return;
    begun.current = true;
    void send(!!ask);
  });

  if (asked) {
    return (
      <div className="border-t border-hairline pt-4">
        <TypedDice {...damageQuestion(asked.dice)} done="Deal damage" busy={sending} onDone={(typed) => void answer(asked.additions, typed)}
          {...(!settledAsk && { back: { word: 'Back', run: () => { setAsked(null); setYes(false); } } })} />
      </div>
    );
  }
  if (settledAsk) {
    return <Button variant="soft-accent" className="w-full" disabled={sending} onClick={() => void send(!!ask)}>{props?.realDice ? 'Type the damage' : 'Roll damage'}</Button>;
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
            ? <PartsLine spoken parts={noSlot ? [ask.option.name] : [ask.option.name, slotPart(`${nth(level ?? 1)} level slot`)]} className="text-ink-muted" />
            : <p className={QUIET}>{slotPart(`${nth(level ?? 1)} level slot${spends ? '' : ', taken off by hand'}`)}</p>}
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
