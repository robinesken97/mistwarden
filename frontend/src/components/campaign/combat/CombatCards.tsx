// Added for Mistwarden on 2026-12-19.
// ============================================
// The cards of a combat event (Robin's target-pick mock, steps 3 to 5; moved here from pages/dev/targetPick/Panels.tsx), each on PromptCard:
// - SavePromptCard: a save asked of a player's creature. Roll save, Let it fail; where the campaign rolls at the table also the d20 typed in.
// - SavesCard: the GM while the saves come in: who has rolled what, who still waits, Roll the save for one, Roll the rest and go on for all.
// - ResultCard: the GM's resolved event: what each target takes and what goes on it, Apply. Applied, it says what was not set and offers Undo,
//   for all and for each target; taken back, the same button applies it again, or takes back what was left because somebody changed it since.
// They only show what they are given (an event or a prompt as the server sent it) and call back; CombatPrompts.tsx wires them to the table.
// The targets' rows are the dice log's own (EventLog.tsx EventTargets). What the mock had and the server has no word for is left out: a
// countdown, a save's advantage and its parts, Edit amounts.
// ============================================

import { withSymbol } from '@/components/ui/nameSymbol';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, Dices, Redo2, Shield, ShieldCheck, ShieldOff, SkipForward, Sparkles, Sword, Undo2, WandSparkles } from 'lucide-react';
import { EventTargets, abilityOf } from '@/components/campaign/combat/EventLog';
import { StaticLibraryRow } from '@/components/campaign/LibraryRow';
import { StateDisc } from '@/components/campaign/tokenCard/stateTone';
import { SymbolDisc, TokenSymbolAvatar } from '@/components/campaign/TokenSymbol';
import AbilityWord, { ICON_ON_CAPS_14 } from '@/components/ui/AbilityWord';
import AutomationHint from '@/components/ui/AutomationHint';
import Button from '@/components/ui/Button';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import DamageTypeIcon from '@/components/ui/DamageTypeIcon';
import DcPart from '@/components/ui/DcPart';
import { What, Who } from '@/components/ui/FeedLine';
import { Hint } from '@/components/ui/Block';
import IconButton from '@/components/ui/IconButton';
import { SCROLL_TO_EDGE_CARD } from '@/components/ui/Modal';
import PromptCard from '@/components/ui/PromptCard';
import TotalField, { TOTAL_SLOT } from '@/components/ui/TotalField';
import { scrollFade, useScrollMore } from '@/components/ui/ScrollCue';
import { TRACK_SEG } from '@/components/ui/SettingsBlocks';
import { TokenType, type Token } from '@/types';
import type { AutomationMode } from '@/types/librarySources';
import { cn } from '@/utils/cn';
import { listed } from '@/utils/listed';
import { SCULPT_SPELLS } from '@/utils/rules/effects/castingOptions';
import { eventHead, eventWord, notSetOn, rowCreature, type CombatTargetRow } from '@/utils/combatEventRows';
import { allEvents, type CombatEventsState } from '@/stores/combatEventsStore';
import { takenBackNote, undoAll, undoOf, type Undo } from '@/utils/undoCards';
import { spellSymbol } from '@/utils/libraryRowContent';
import { abilityCode } from '@/utils/libraryRowMeta';
import { totalHint } from '@/components/sheet/askedRoll';
import { typedTotal, TOTAL_WRONG } from '@/utils/typedTotal';
import { formatModifier } from '@/utils/rules/fifthEdition';
import type { CombatConsequence, CombatEventSent, CombatFollowUp, CombatSaveAnswer, CombatSavePrompt } from '@/utils/rules/effects/combatEvent';
import type { AbilityKey } from '@/utils/rules/effects/model';
import RuleText from '@/components/ui/RuleText';

/** Words centred on their cap height (text-box; Safari 17 centres the line box). */
const CAP = '[text-box:trim-both_cap_alphabetic]';
const WAND = <WandSparkles aria-hidden="true" strokeWidth={1.6} className="ink-gap ml-0.5 mr-1.5 inline-block size-4 [vertical-align:calc(.35em-7px)] text-ink" />;
/** A card's place in the notices: the mock's width, in the middle over a phone's map, at the right edge from 1024 px as the notices are. */
export const PLACE = 'mx-auto w-full min-[1024px]:mr-0';
/** "Your save" in a row's status slot: the log's outcome look in the warning ink, no pill (Robin 18.12.). */
export const STATUS_SLOT = 96;

/** "Odo", "Odo and Tamsin", "Odo, Tamsin and Imp". */
export { listed };
/** A creature by the name the GM knows it by. */
export const gmName = (c: CombatEventSent['targets'][number]['creature']) => { const row = rowCreature(c); return row.realName ?? row.name; };

/**
 * A card's lead line with the DC and ability flush right on it (Robin 18.12., 04; 19.12., B1): one cap top and one cap middle. A line too
 * short for words and pair puts the pair at the start of the next line; the pair itself never breaks. An ability alone, and `beside` the pair too, stays at the right, the words wrap beside it.
 */
export function LeadWithDc({ dc, ability, save = true, beside, children }: { /** Null: not sent, the ability stands alone. */ dc: number | null; /** Null: a choice, which the card names itself. */ ability: AbilityKey | null; /** False: an ability check's DC. */ save?: boolean; /** The pair keeps its place at the right at every width. */ beside?: boolean; children: ReactNode }) {
  const words = cn('text-ink-secondary', CAP);
  const alone = dc === null;
  const pair = !alone ? <DcPart save={save} dc={dc} ability={ability ? abilityOf(ability) : undefined} className={words} /> : ability && <span className="flex h-[.7em] shrink-0 items-center supports-[height:1cap]:h-[1cap]"><AbilityWord ability={abilityOf(ability)} className={words} /></span>;
  return (
    <span className={cn('flex items-start justify-between gap-x-3 gap-y-3', !alone && !beside && 'flex-wrap')} data-dc-right="">
      <span className={CAP}>{children}.</span>
      {pair}
    </span>
  );
}

// ---- the player's save ----

export interface SavePromptCardProps {
  prompt: CombatSavePrompt;
  /** The event as this player was sent it: what a fail and a success do. The prompt can come before it. */
  event?: CombatEventSent;
  /** Their token; not on the character's play page, which has no map. */
  token?: Token;
  /** Their bonus with an ability; null where it is not known here (the server adds it either way). */
  bonusOf: (ability: AbilityKey) => number | null;
  /** The campaign rolls its dice at the table: the total is typed, nothing is rolled here. */
  atTable: boolean;
  /** The creature's player rolls real dice (the sheet's switch): the total is typed, in every campaign. */
  realDice?: boolean;
  /** Dice the server adds to this save (Bless), as terms after the bonus. */
  diceOf?: (ability: AbilityKey) => string;
  busy?: boolean;
  onAnswer: (answer: CombatSaveAnswer) => void;
}

export function SavePromptCard({ prompt, event, token, bonusOf, diceOf, atTable, realDice = false, busy = false, onAnswer }: SavePromptCardProps) {
  const { eventId, tokenId, abilities } = prompt;
  const at = prompt.at === undefined ? {} : { at: prompt.at };
  const [entered, setEntered] = useState('');
  const byHand = atTable || realDice;
  const total = entered ? typedTotal(entered) : undefined;
  const [picked, setPicked] = useState<AbilityKey | null>(null);
  // A choice of ability starts on the best bonus; while one is unknown none is named and the server takes the best.
  const known = abilities?.map((a) => { const b = bonusOf(a); return [a, b === null ? null : b + (prompt.d20?.[a]?.plus?.amount ?? 0)] as const; }) ?? [];
  const best = known.length > 0 && known.every(([, b]) => b !== null) ? known.reduce((top, one) => (one[1]! > top[1]! ? one : top))[0] : null;
  const choice = picked ?? best;
  const ability = abilities ? choice : prompt.ability;
  const own = ability ? bonusOf(ability) : null;
  // With the flat number the server takes off the d20, which real dice need too.
  const bonus = own === null ? null : own + (prompt.d20?.[ability!]?.modifier ?? 0);
  const plus = ability ? prompt.d20?.[ability]?.plus : undefined;
  const withAbility = abilities && choice ? { ability: choice } : {};
  const roll = () => { if (!busy && total !== null && (!byHand || total !== undefined)) onAnswer(total === undefined ? { eventId, tokenId, choice: 'roll', ...withAbility, ...at } : { eventId, tokenId, choice: 'typed', total, ...withAbility, ...at }); };
  const cast = <>{WAND}<What>{prompt.spell}</What></>;
  const lead = prompt.by && prompt.spell ? <><Who>{prompt.by}</Who> casts {cast}{' at\u00a0you'}</>
    : prompt.action ? <>{prompt.by && <><Who>{prompt.by}</Who>&apos;s </>}<What>{actionWords(prompt.action)}</What> asks for a <What>saving throw</What></>
    : prompt.by ? <><Who>{prompt.by}</Who> asks for a <What>saving throw</What></>
      : prompt.spell ? <>{cast} strikes you</> : <>You are asked for a <What>saving throw</What></>;
  return (
    <PromptCard
      title="Saving throw"
      icon={ShieldCheck}
      lead={<LeadWithDc dc={prompt.dc} ability={abilities ? null : prompt.ability}>{lead}</LeadWithDc>}
      // What a hit's own save decides is not the damage of the hit.
      note={event?.damage && event.against?.kind !== 'ac' && <RuleText text={event.onSuccess?.damage === 'none' ? 'A fail takes the full damage, a success none.' : event.onSuccess?.damage === 'full' ? 'A success takes the damage, a fail drops to 0 hit points.' : 'A fail takes the full damage, a success half.'} />}
      row={(
        <StaticLibraryRow
          symbol={<TokenSymbolAvatar token={token} name={prompt.name} type={token?.type ?? TokenType.PLAYER} disposition={token?.disposition} className="size-10" />}
          name={prompt.name}
          parts={[
            ...(ability ? [<><AbilityWord ability={abilityOf(ability)} />{bonus !== null && ` ${formatModifier(bonus)}${diceOf?.(ability) ?? ''}`}</>] : []),
            ...(plus ? [`${plus.label} ${formatModifier(plus.amount)}`] : []),
            ...(prompt.disadvantage ? [`Disadvantage: ${prompt.disadvantage}`] : []),
          ]}
          slots={[{ width: TOTAL_SLOT, center: true, node: <TotalField label={`Total of ${prompt.name}`} value={entered} onChange={setEntered} onEnter={roll} invalid={total === null} /> }]}
        />
      )}
      primary={{ label: byHand || entered ? 'Use total' : 'Roll save', onClick: roll, disabled: busy || total === null || (byHand && total === undefined) }}
      secondary={{ label: 'Let it fail', onClick: () => onAnswer({ eventId, tokenId, choice: 'fail', ...at }), disabled: busy }}
      className={cn(PLACE, 'max-w-[28rem]')}
    >
      <Hint>{total === null ? TOTAL_WRONG : totalHint(ability ? prompt.d20?.[ability]?.mode : undefined, { byHand, noBonus: bonus === null })}</Hint>
      {abilities && (
        <ChoiceSegments label="Save with" value={choice} onChange={setPicked} disabled={busy} className={TRACK_SEG}
          options={known.map(([a, b]) => [a, withSymbol(abilityOf(a), b === null ? abilityCode(abilityOf(a)) : `${abilityCode(abilityOf(a))} ${formatModifier(b)}`, 'ability')] as const)} />
      )}
    </PromptCard>
  );
}

// ---- the GM's cards ----

/** A creature action as the cards call it: without its stat block's note on recharge, uses or cost. */
const actionWords = (name: string) => name.replace(/\s*\((?=[^)]*(?:Recharge|\/\s*Day|\bCosts?\b))[^)]*\)/gi, '').trim();

/** What the GM's cards call an event: its spell or creature action, else what it is. */
export const eventTitle = (event: CombatEventSent) => event.spell?.name ?? (event.action ? actionWords(event.action.name) : eventWord(event));
const eventIcon = (event: CombatEventSent) => (event.spell ? WandSparkles : event.against?.kind === 'ac' ? Sword : Dices);

/** Who does what, with the DC once (Robin 18.12., 05: no row repeats it). An attack's Armor Class stands in the note. */
function EventLead({ event }: { event: CombatEventSent }) {
  const { actor, against, weapon } = eventHead(event);
  const who = actor && <Who>{actor.realName ?? actor.name}</Who>;
  const save = against?.kind === 'dc';
  const words = event.spell ? <>{who}{who && ' casts '}{WAND}<What>{event.spell.name}</What></>
    : save && event.action ? <>{who}{who && <>&apos;s </>}<What>{actionWords(event.action.name)}</What> asks for a <What>saving throw</What></>
      : save ? <>{who}{who ? ' asks for a ' : 'A '}<What>saving throw</What>{!who && ' is asked'}</>
      : event.kind === 'heal' ? <>{who ? <>{who} heals </> : 'Healing for '}<What>{listed(event.targets.map((t) => gmName(t.creature)))}</What></>
      : <>{who} attacks <What>{listed(event.targets.map((t) => gmName(t.creature)))}</What>{weapon && <>{' with '}<What>{weapon.name}</What></>}</>;
  return <LeadWithDc dc={save ? against.dc : null} ability={save && against.abilities.length === 1 ? against.ability : null}>{words}</LeadWithDc>;
}

/** Nothing of the damage before the last save is in: the mock's waiting list names outcomes only. */
const withoutDamage = (event: CombatEventSent): CombatEventSent => ({ ...event, targets: event.targets.map(({ damage: _damage, ...t }) => t) });

/** Of a cast Sculpt Spells may spare creatures from, as long as nothing of it is applied: the button that puts one under it or takes it off. */
function spareButton(event: CombatEventSent, row: CombatTargetRow, busy: boolean, onSpare: GmCardProps['onSpare']): ReactNode {
  const { tokenId } = row.creature;
  const actorId = event.actor && 'tokenId' in event.actor ? event.actor.tokenId : null;
  if (!event.spares || !onSpare || tokenId === null || tokenId === actorId || event.stage === 'applied' || event.targets.some((t) => t.damage?.applied || t.consequences?.some((c) => c.status === 'applied'))) return null;
  const on = row.passedBy === SCULPT_SPELLS;
  if (!on && event.targets.filter((t) => t.passedBy === SCULPT_SPELLS).length >= event.spares) return null;
  const name = row.creature.realName ?? row.creature.name;
  const label = on ? `Stop sparing ${name}` : `Spare ${name}`;
  return <IconButton icon={on ? ShieldOff : Shield} label={label} title={label} size="hit" disabled={busy} onClick={() => onSpare(tokenId, !on)} />;
}

interface GmCardProps {
  event: CombatEventSent;
  busy?: boolean;
  /** Corrects whom Sculpt Spells spares. */
  onSpare?: (tokenId: string, on: boolean) => void;
  /** Puts the card away as one button; nothing is decided. */
  onLater?: () => void;
}

export function SavesCard({ event, busy = false, folded = false, onLater, onSpare, onRoll, onPass, onResolve }: GmCardProps & { onRoll: (tokenId: string) => void; /** A hit's save: it is not made, and nothing of what it decides follows. */ onPass?: (tokenId: string) => void; onResolve: () => void; /** DRAFT (dev page, variant B of the covered-targets question): the list starts folded to the head while saves are missing. */ folded?: boolean }) {
  const [open, setOpen] = useState(!folded);
  const waiting = event.targets.filter((t) => t.pending).map((t) => gmName(t.creature));
  const ofHit = event.against?.kind === 'ac';
  return (
    <PromptCard
      title={eventTitle(event)}
      icon={eventIcon(event)}
      lead={<EventLead event={event} />}
      note={ofHit ? `The hit asks ${listed(waiting)} for a saving throw, with real dice. What follows waits for it.` : `${event.targets.length - waiting.length} of ${event.targets.length} saves are in. Waiting for ${listed(waiting)}.`}
      row={!open ? (
        <li className="list-none"><Button variant="soft-ghost" className="w-full justify-between" onClick={() => setOpen(true)}>Show the saves<ChevronDown aria-hidden="true" className="size-5 shrink-0" /></Button></li>
      ) : (
        <TargetList>
          <EventTargets className={ROWS} event={withoutDamage(event)} actionOf={(row) => {
            const roll = row.state === 'waiting' && row.creature.tokenId !== null && (ofHit && onPass ? (
              <IconButton icon={SkipForward} label="Skip the save" title="No save: only the hit lands, no half damage." size="hit" disabled={busy} onClick={() => onPass(row.creature.tokenId!)} />
            ) : (
              <IconButton icon={Dices} label={`Roll the save for ${row.creature.realName ?? row.creature.name}`} title={`Roll for ${row.creature.realName ?? row.creature.name}`} size="hit" disabled={busy} onClick={() => onRoll(row.creature.tokenId!)} />
            ));
            const spare = spareButton(event, row, busy, onSpare);
            return roll && spare ? <span className="flex flex-col gap-3">{roll}{spare}</span> : roll || spare;
          }} />
        </TargetList>
      )}
      ruled
      primary={{ label: ofHit ? 'Roll and go on' : 'Roll the rest and go on', onClick: onResolve, disabled: busy, soft: true }}
      secondary={onLater && { label: 'Later', onClick: onLater }}
      aria-label={`${eventTitle(event)}, saves`}
      className={cn(PLACE, 'max-w-[36rem]')}
    >
      <AutomationHint ruleKey="dice">{ofHit ? 'This has the app roll the save. The result opens by itself once every save of the hit is in.' : 'This rolls for everyone still waiting. The result opens by itself when every save is in.'}</AutomationHint>
    </PromptCard>
  );
}

/** An attack that hit and whose damage nobody has rolled yet: the GM may have the server roll it. */
export function WaitingHitCard({ event, busy = false, onLater, onResolve }: GmCardProps & { onResolve: () => void }) {
  const title = eventTitle(event);
  const weapon = event.weapon?.name ?? 'An attack';
  return (
    <PromptCard
      title={title}
      icon={eventIcon(event)}
      lead={<span className={CAP}><What>{weapon}</What> hit <What>{listed(event.targets.map((t) => gmName(t.creature)))}</What>.</span>}
      note="Waiting for the damage."
      primary={{ label: 'Resolve', onClick: onResolve, disabled: busy, soft: true }}
      secondary={onLater && { label: 'Later', onClick: onLater }}
      aria-label={`${title}, waiting for the damage`}
      className={cn(PLACE, 'max-w-[36rem]')}
    />
  );
}

/** What a hit or a failed save causes besides (CombatFollowUp, the DM's alone), one row each: what Apply puts on, or what is only told. */
function FollowUps({ event }: { event: CombatEventSent }) {
  const rows = event.targets.flatMap((t) => (t.followUps ?? []).map((followUp, at) => ({
    followUp, at, creature: gmName(t.creature), condition: t.consequences?.flatMap((c) => (c.followUp === at && c.kind === 'condition' ? [c.condition] : []))[0],
  })));
  if (rows.length === 0) return null;
  return (
    <ul className="border-t border-hairline pb-3" data-follow-ups="">
      {rows.map(({ followUp, at, creature, condition }) => (
        <StaticLibraryRow
          key={`${creature}:${at}`}
          slots={[]}
          symbol={condition ? <StateDisc icon={condition} kind="harms" /> : <SymbolDisc ring={spellSymbol(null).ring} className="size-10">{followUp.from === 'feature' ? <Sparkles className="size-5" strokeWidth={1.75} /> : <Sword className="size-5" strokeWidth={1.75} />}</SymbolDisc>}
          name={followUp.name}
          parts={[
            ...(event.targets.length > 1 ? [creature] : []),
            ...(followUp.save ? [<DcPart save dc={followUp.save.dc} ability={abilityOf(followUp.save.ability)} />] : []),
            ...[followUpDoes(followUp)].filter(Boolean),
            ...(FOLLOW_UP_SAID[followUp.result] ? [FOLLOW_UP_SAID[followUp.result]] : []),
            ...(followUp.notes ?? []),
          ]}
        />
      ))}
    </ul>
  );
}
/** The server's words without the save its DcPart shows already (utils/hitFollowUps.ts wordsOf), as a part's first word. */
function followUpDoes({ does, save }: CombatFollowUp): string {
  const rest = save ? does.replace(/^.*? saving throw, DC \d+(: )?/, '') : does;
  return rest.charAt(0).toUpperCase() + rest.slice(1);
}
const FOLLOW_UP_SAID: Partial<Record<CombatFollowUp['result'], string>> = { saved: 'Passed the save', immune: 'Immune', notFor: 'Does nothing to it' };

/** The rows in the card: a long list (an area over a crowd) scrolls in itself, so the buttons stay in reach. `results`: the keys of the rows with a result (`data-result` on the row): a new one is scrolled to, over the fade. 8 px of room each side for the roll button's 44 px hit area, which a scrolling list would cut. */
export function TargetList({ results, children }: { results?: readonly string[]; children: ReactNode }) {
  const own = useRef<HTMLLIElement | null>(null);
  const seen = useRef(results);
  useEffect(() => {
    const newest = results?.find((key) => !seen.current?.includes(key));
    seen.current = results;
    if (newest !== undefined) [...own.current!.querySelectorAll<HTMLElement>('[data-result]')].find((row) => row.dataset.result === newest)?.scrollIntoView({ block: 'nearest' });
  }, [results]);
  const { ref, more } = useScrollMore<HTMLLIElement>(own, 'y');
  // A list that scrolls ends in the middle of a row, never on a row's edge: that, with the fade, says it goes on. Measured again with every render and resize.
  useLayoutEffect(() => {
    const fit = () => {
      const el = own.current;
      if (!el || el.scrollTop > 0) return;
      el.style.maxHeight = '';
      // Held below its own max height by the card (a phone's): the card's size says where it ends, and a fixed cut would outlast that size.
      if (el.scrollHeight <= el.clientHeight + 1 || el.clientHeight < parseFloat(getComputedStyle(el).maxHeight) - 1) return;
      const top = el.getBoundingClientRect().top;
      const rows = [...el.querySelectorAll('[data-log-entry]')].map((r) => r.getBoundingClientRect());
      const cut = rows.findIndex((r) => r.bottom - top > el.clientHeight);
      if (cut > 0) el.style.maxHeight = `${rows[cut].top - top + rows[cut].height * 0.4}px`;
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  });
  return <li ref={ref} className={cn('-ml-2 min-h-0 max-h-[min(26rem,45dvh)] list-none overflow-y-auto overscroll-contain pl-2 max-sm:max-h-[38dvh]', SCROLL_TO_EDGE_CARD, scrollFade(more, { axis: 'y' }))} data-scroll="targets">{children}</li>;
}

/** The list's own outer air stays (a negative margin would scroll it by itself); 12 px under the last row, as under the hairline after it. */
const ROWS = 'my-0! [&>:last-child]:pb-3!';

const effectName = (c: CombatConsequence): string | null => (c.kind === 'condition' ? c.condition : c.kind === 'effect' ? c.name : null);
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** The effects of the event's targets that `want` picks, each with who has it: "Paralyzed" → ["Cult Fanatic", "Hobgoblin"]. */
function effectsOn(event: CombatEventSent, want: (c: CombatConsequence) => boolean): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const t of event.targets) {
    for (const c of t.consequences ?? []) {
      const name = want(c) ? effectName(c) : null;
      if (name) out.set(capital(name), [...(out.get(capital(name)) ?? []), gmName(t.creature)]);
    }
  }
  return out;
}

/** What an applied event did not put on, for its card and for whether it has one at all. */
export const notSet = (event: CombatEventSent) => effectsOn(event, (c) => notSetOn(event, c));

/** The applied events that did not put something on and whose card is not closed: shown after the results to apply, before the saves. */
export const notSetCards = (s: Pick<CombatEventsState, 'events' | 'closed'>) =>
  allEvents({ events: s.events, prompts: {}, offers: {} }).filter((e) => e.stage === 'applied' && !s.closed.includes(e.id) && notSet(e).size > 0);

/** "28 [fire] fire damage rolled, half on a passed save." That half is a guess where the server read nowhere what a pass leaves. */
function damageRolled(event: CombatEventSent): ReactNode {
  if (!event.damage) return null;
  const guess = event.against?.kind === 'dc' && event.onSuccess?.from === 'default';
  return (
    <>
      {event.damage.parts.map((p, i) => <span key={p.type ?? i}>{i > 0 && ' and '}{p.amount} {p.type && <><DamageTypeIcon type={p.type} size={14} className={cn('inline-block', ICON_ON_CAPS_14)} /> {p.type} </>}</span>)}
      damage rolled{event.targets.some((t) => t.darts) && ' for each dart'}{event.against?.kind === 'dc' && !guess && (event.onSuccess?.damage === 'none' ? ', none on a passed save' : event.onSuccess?.damage === 'full' ? ' for a passed save, a failed one drops to 0 hit points' : ', half on a passed save')}.{' '}
      {guess && 'Nothing says what a passed save takes, so half is a guess. '}
    </>
  );
}

export function ResultCard({ event, effectsMode, busy = false, onLater, onSpare, onApply, onDone, onUndo }: GmCardProps & { /** The campaign's Effects rule: under `auto` only a player's event still waits. */ effectsMode: AutomationMode; onApply: () => void; /** An applied event's card closes. */ onDone: () => void; /** Takes back what was applied, to one target or to all, or the other way round. */ onUndo?: (undo: Undo) => void }) {
  const title = eventTitle(event);
  const attack = event.against?.kind === 'ac';
  const applied = event.stage === 'applied';
  // What Apply puts on: a target whose outcome the server left open is the GM's, by hand.
  const decided = event.targets.filter((t) => t.outcome !== null && t.outcome !== undefined);
  // What has not landed yet: an Apply that failed halfway leaves the rest to the next one.
  const toHurt = decided.flatMap((t) => (t.damage && !t.damage.applied ? [t.damage] : []));
  const total = toHurt.reduce((n, damage) => n + (damage.amount ?? 0), 0);
  const open = event.targets.filter((t) => t.outcome === null).map((t) => gmName(t.creature));
  const effects = [...effectsOn(event, (c) => c.status === 'proposed')];
  const conditions = [...effectsOn(event, (c) => c.kind === 'condition' && c.status === 'proposed').keys()].map((c) => c.toLowerCase());
  // An effect that is no condition has no row of its own: it is said here.
  const named = [...effectsOn(event, (c) => c.kind === 'effect' && c.status === 'proposed')];
  const put = event.targets.filter((t) => t.consequences?.some((c) => c.status === 'proposed' && effectName(c))).length;
  const hit = toHurt.length;
  const healed = event.targets.filter((t) => t.heal && !t.heal.withheld && !t.heal.applied).length;
  const verb = event.heal && healed > 0 ? `Apply ${event.heal.total} healing${healed > 1 ? ` to ${healed}` : ''}` : total > 0 ? `Apply ${total} damage${hit > 1 ? ` to ${hit}` : ''}` : effects.length === 1 ? `Apply ${effects[0][0]}${put > 1 ? ` to ${put}` : ''}` : effects.length > 1 ? 'Apply effects' : 'Done';
  const landed = event.targets.some((t) => t.damage?.applied || t.heal?.applied || t.consequences?.some((c) => c.status === 'applied'));
  const ac = event.targets[0]?.ac;
  // Applied: the rows say "not set", the note says why. An attack's numbers stand in its row, so the note only names the AC.
  const undo = applied && onUndo && event.undoable ? undoAll(event) : null;
  const note = applied ? [notSet(event).size > 0 && 'The creature takes no more effects, or the caster no longer concentrates on the spell.', takenBackNote(event)].filter(Boolean).join(' ') || 'Applied.' : (
    <>
      {attack ? (typeof ac === 'number' && `Against AC ${ac}. `) : damageRolled(event)}
      {event.against && !event.damage && conditions.length > 0 && `A ${attack ? 'hit' : 'fail'} leaves the target ${listed(conditions)}. `}
      {named.map(([name, who]) => `${name} goes on ${listed(who)}. `).join('')}
      {open.length > 0 && `${listed(open)} ${open.length === 1 ? 'is' : 'are'} yours to decide: Apply changes nothing there.`}
    </>
  );
  return (
    <PromptCard
      title={title}
      icon={eventIcon(event)}
      lead={<EventLead event={event} />}
      note={note}
      row={<TargetList><EventTargets className={ROWS} event={event} actionOf={undo && event.targets.length > 1 ? (row) => {
        const one = undoOf(event, row.key);
        const name = row.creature.realName ?? row.creature.name;
        return one && <IconButton icon={one.again ? Redo2 : Undo2} label={`${one.label} for ${name}`} title={`${one.label} for ${name}`} size="hit" disabled={busy} onClick={() => onUndo!(one)} />;
      } : !applied && event.spares && onSpare ? (row) => spareButton(event, row, busy, onSpare) : undefined} /><FollowUps event={event} /></TargetList>}
      ruled
      primary={applied ? { label: 'Done', onClick: onDone } : { label: verb, onClick: onApply, disabled: busy }}
      secondary={undo ? { label: undo.label, onClick: () => onUndo!(undo), disabled: busy } : applied || !onLater ? undefined : { label: 'Later', onClick: onLater, disabled: busy }}
      aria-label={`${title}, ${!applied ? 'result' : notSet(event).size > 0 ? 'not all set' : 'applied'}`}
      className={cn(PLACE, 'max-w-[36rem]')}
    >
      {applied ? null
        // A spell that landed and proposes nothing: effects by hand, an immune creature, or a spell the app has no effect for. Not one already put on.
        : verb === 'Done' ? (event.spell && !landed && (!event.against || decided.some((t) => t.outcome === 'fail' || t.outcome === 'hit')) ? <Hint>The app sets nothing here. Apply effect sets it by hand.</Hint> : null)
          : event.open ? <Hint>What the app cannot decide, or a player does not see, waits for you.</Hint>
            : effectsMode === 'auto' ? <AutomationHint ruleKey="playerResults">A player&apos;s result waits for you.</AutomationHint>
              : total > 0 && effectsMode === 'suggest' ? <AutomationHint ruleKey="damageDefenses">Resistances and immunities are applied by the app. Nothing changes until you apply.</AutomationHint>
                : <AutomationHint ruleKey="effects">Nothing changes until you apply.</AutomationHint>}
    </PromptCard>
  );
}
