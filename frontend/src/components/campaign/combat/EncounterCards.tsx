// Added for Mistwarden on 2027-01-01.
// ============================================
// The cards of an encounter in sight and of the initiative asked for, each on PromptCard in a table notice (types/encounters.ts):
// - SpottedCard: the DM: which creatures met whom, how far, who sees whom, and who would be surprised. Leave creatures out, change the
//   marks, then Roll initiative for all in one press, or Dismiss. What the server cannot say is asked first, yes or no. A creature that joins while it is open is marked "New".
// - SpottedStrip: the same told in one small banner at the top of the map, the creatures still in sight: Roll initiative for all, or Look for the card (TableStrip).
// - InitiativeWaitCard: the DM after the press: what did not work and who has not rolled, every total so far folded, Start combat, Call it off.
// - InitiativePromptCard: a player asked: one big d20, their creatures, Roll, or the total typed from real dice; then what was rolled.
// They show what the events carried and call back: TableEncounters mounts them, and the sample table (/dev/themes-table?encounter=).
// ============================================

import { useRef, useState, type ReactNode } from 'react';
import { CloudFog, Plus, Swords, Zap } from 'lucide-react';
import { StaticLibraryRow } from '@/components/campaign/LibraryRow';
import { CARD, CreatureSymbol, inSlot, many, WIDE_CARD, Word } from '@/components/campaign/combat/TableCards';
import TableStrip from '@/components/campaign/combat/TableStrip';
import WholeRowsList from '@/components/campaign/combat/WholeRowsList';
import FoldHead from '@/components/campaign/npcEditor/FoldHead';
import { CheckList, CheckRow } from '@/components/character/RadioRow';
import { ICON_ON_CAPS_18 } from '@/components/ui/AbilityWord';
import ActionIcon from '@/components/ui/ActionIcon';
import { Hint } from '@/components/ui/Block';
import Button from '@/components/ui/Button';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import { DieIcon } from '@/components/ui/DieButton';
import { What, Who } from '@/components/ui/FeedLine';
import { HiddenMark } from '@/components/ui/HiddenMark';
import { Input } from '@/components/ui/Input';
import PromptCard from '@/components/ui/PromptCard';
import { Row, RowGroup } from '@/components/ui/Row';
import { OnOff } from '@/components/ui/SettingsBlocks';
import StatusPill from '@/components/ui/StatusPill';
import { isPhoneLayout, useTableLayout } from '@/contexts/LayoutContext';
import { useCoarsePointer } from '@/hooks/useMediaQuery';
import type { EncounterSpottedEvent, EncounterStartAck, EncounterStartEvent, InitiativeMissingEvent } from '@/types/encounters';
import { cn } from '@/utils/cn';
import { areSurprised, encounterStart, failedWords, inQuestion, meetWords, metCharacters, metCreatures, oneSided, pressDoes, pressOf, rollLabel, sightOf, spottedNote, stripNotes, surpriseReason, typedInitiative, UNDECIDED, type EncounterChanges, type MetCreature } from '@/utils/encounterCard';
import { listed } from '@/utils/listed';
import { RING_INK } from '@/utils/spellKinds';

/** A row's second line as whole parts, short hairlines between them. All of it quiet (data-plain): a symbol stands for a creature here, not for a value. */
const Parts = ({ parts }: { parts: ReactNode[] }) => <span className="library-row-parts" data-plain="">{parts.map((part, i) => <span key={i}>{part}</span>)}</span>;
const IN_LINE = cn('mr-1.5 inline-block size-4.5', ICON_ON_CAPS_18);

// The word is quiet beside "Hidden" and the others of a second line (data-plain), the symbol red as in the turn order.
const SURPRISED = <span key="surprised" data-plain="" className="whitespace-nowrap"><ActionIcon name="surprised" size={18} className={cn(IN_LINE, RING_INK.harms)} />Surprised</span>;

/** "Borin 20 ft | See each other | Seen by Aria 25 ft | Does not see them | Stays under the fog". */
function aboutCreature(c: MetCreature): ReactNode[] {
  return [
    ...sightOf(c.met).map((part) => (typeof part === 'string' ? part : (
      <>{part.verb && `${part.verb} `}<span className={cn(IN_LINE, 'overflow-hidden', part.verb && 'ml-1')}><CreatureSymbol tokenId={part.character.tokenId} name={part.character.name} className="size-4.5 [&>span]:text-[.625rem]" /></span>{`\u2060${part.character.name} ${part.distanceFt} ft`}</>
    ))),
    ...(c.underFog ? [<span key="fog" className="whitespace-nowrap"><CloudFog aria-hidden="true" className={IN_LINE} />Stays under the fog</span>] : c.hidden ? [<HiddenMark key="hidden" />] : []),
  ];
}

// ---- the DM: an encounter in sight ----

const COMES_BACK = 'It comes back when they meet again or somebody new comes into sight.';
/** The same under the buttons, where nobody has a tooltip. */
const DISMISSED = 'Dismiss closes this until they meet again.';

/** Who met whom, for the card's lead and the strip's. `short` stands for the characters' names, so the strip keeps its lines for the surprise and what the press does. */
function Meets({ creatures, characters, short }: { creatures: ReadonlyArray<{ name: string }>; characters: ReadonlyArray<{ name: string }>; short?: string }) {
  const [who, verb, whom] = meetWords(creatures, characters);
  return <><What>{who}</What> {verb} <Who>{short ?? whom}</Who>.</>;
}

export interface SpottedProps { event: EncounterSpottedEvent; /** Who is in the fight that runs already, and is not offered. */ fighting?: ReadonlySet<string>; /** Why nobody is surprised, where nobody is (nobodySurprised). */ nobody: string; busy?: boolean; onStart: (start: EncounterStartEvent) => void; onDismiss: () => void }

const NOBODY: ReadonlySet<string> = new Set();

/** The strip of an encounter: while a fight runs (`duringFight`) its press adds the creatures to it. `wholeParty`: nobody of the party on the map is missing among those met. */
export function SpottedStrip({ event, fighting = NOBODY, nobody, wholeParty = false, busy = false, onStart, onDismiss, onLook }: SpottedProps & { wholeParty?: boolean; onLook: () => void }) {
  const { surprise } = event;
  const met = metCreatures(event.pairs);
  const creatures = met.filter((c) => !fighting.has(c.tokenId));
  const characters = metCharacters(event.pairs);
  const namesOf = (ids: readonly string[]) => [...creatures, ...characters].filter((c) => ids.includes(c.tokenId)).map((c) => c.name);
  const open = namesOf(surprise.unknown);
  const surprised = namesOf(surprise.surprised);
  const press = pressOf(event);
  return (
    <TableStrip
      title="Encounter"
      icon={Swords}
      lead={(short) => <Meets creatures={met} characters={characters} short={short ? (wholeParty ? 'the party' : many(characters.length, 'character')) : undefined} />}
      shorter={characters.length > 1}
      said={meetWords(met, characters).join(' ')}
      notes={stripNotes({ open, surprised, nobody, all: creatures.length > 0 && surprised.length === creatures.length && creatures.every((c) => surprise.surprised.includes(c.tokenId)) }, creatures, press)}
      spare={press}
      dismiss={{ title: COMES_BACK, onClick: onDismiss }}
      busy={busy}
      onOpen={onLook}
      actions={[
        // A decision is open: the answer comes first, and the card asks for it.
        { label: 'Look', title: 'Opens who joins combat and who is surprised.', onClick: onLook, soft: open.length === 0 },
        { label: press, onClick: () => onStart(encounterStart(event, NOBODY, (id) => surprise.surprised.includes(id), fighting)), soft: open.length > 0, loading: busy },
      ]}
    />
  );
}

/** `changes` are the caller's, so that they outlive the card (a look as a player, a reconnect). */
export function SpottedCard({ event, fighting = NOBODY, nobody, takesFocus, busy = false, onStart, onDismiss, changes, onChange }: SpottedProps & { takesFocus?: boolean; changes: EncounterChanges; onChange: (changes: EncounterChanges) => void }) {
  const { leftOut, byHand } = changes;
  // The pressed answer is gone: the keyboard goes on at the switch that took its place.
  const answered = useRef(false);
  const focusSwitch = (el: HTMLElement | null) => { if (el && answered.current) { answered.current = false; el.querySelector('button')?.focus({ preventScroll: true }); } };
  const [everyone, setEveryone] = useState(false);
  const touch = useCoarsePointer(), noTooltip = isPhoneLayout(useTableLayout()) || touch;
  const { surprise } = event;
  const press = pressOf(event);
  const met = metCreatures(event.pairs);
  const creatures = met.filter((c) => !fighting.has(c.tokenId));
  const characters = metCharacters(event.pairs);
  const joining = creatures.filter((c) => !leftOut.has(c.tokenId));
  const isSurprised = (tokenId: string) => byHand[tokenId] ?? surprise.surprised.includes(tokenId);
  const toggle = (tokenId: string) => { const next = new Set(leftOut); if (!next.delete(tokenId)) next.add(tokenId); onChange({ leftOut: next, byHand }); };
  const candidates = [...characters.filter((c) => !fighting.has(c.tokenId)), ...joining];
  // What the server cannot say stands on top until all of it is answered. Then "Surprised" takes that place and begins with it; those the DM adds come last, so no row moves under the pointer.
  const undecided = candidates.filter((c) => surprise.unknown.includes(c.tokenId));
  const open = undecided.filter((c) => byHand[c.tokenId] === undefined);
  const told = candidates.filter((c) => !undecided.includes(c) && inQuestion(surprise, c.tokenId));
  const asking = open.length > 0;
  const named = [...(asking ? [] : undecided), ...told, ...candidates.filter((c) => !inQuestion(surprise, c.tokenId) && (everyone || byHand[c.tokenId] !== undefined))];
  const mark = (tokenId: string) => (on: boolean) => onChange({ leftOut, byHand: { ...byHand, [tokenId]: on } });
  // As the server judged them, and what the DM made of it: an open question answered is the DM's too.
  const namesOf = (those: typeof candidates) => those.map((c) => c.name);
  const judged = candidates.filter((c) => surprise.surprised.includes(c.tokenId) && isSurprised(c.tokenId));
  const surprised = (
    <RowGroup as="div" title="Surprised" count={named.filter((c) => isSurprised(c.tokenId)).length || undefined}>
      {named.map((c) => (
        <Row key={c.tokenId} lead={<CreatureSymbol tokenId={c.tokenId} name={c.name} />} title={c.name} line={surpriseReason(event, c.tokenId)}
          trailing={<span ref={undecided.includes(c) ? focusSwitch : undefined} className="contents"><OnOff label={`${c.name} surprised`} checked={isSurprised(c.tokenId)} disabled={busy} onChange={mark(c.tokenId)} /></span>} />
      ))}
      {named.length + (asking ? undecided.length : 0) < candidates.length && (
        <Row as="button" className="w-full text-left" title={<span className="flex items-center gap-3"><span className="grid w-10 place-items-center"><Plus aria-hidden="true" className="size-5 text-ink-secondary" /></span><span className="[text-box:trim-both_cap_alphabetic]">Add someone surprised</span></span>} onClick={() => setEveryone(true)} />
      )}
    </RowGroup>
  );
  return (
    <PromptCard
      title="Encounter"
      icon={Swords}
      lead={joining.length === creatures.length ? <Meets creatures={met} characters={characters} /> : <><What>{joining.length > 0 ? `${joining.length} of ${creatures.length} creatures` : 'No creature'}</What> {joining.length > 0 ? 'join' : 'joins'}.</>}
      note={spottedNote({
        open: namesOf(open), fresh: creatures.filter((c) => c.isNew).length, nobody,
        surprised: namesOf(judged), all: creatures.length > 0 && judged.length === creatures.length && creatures.every((c) => judged.includes(c)),
        added: namesOf(candidates.filter((c) => isSurprised(c.tokenId) && !judged.includes(c))),
        removed: namesOf(candidates.filter((c) => byHand[c.tokenId] === false && [...surprise.surprised, ...surprise.unknown].includes(c.tokenId))),
      })}
      row={(
        <WholeRowsList>
          {asking ? (
            <RowGroup as="div" title="You decide" count={open.length} note={UNDECIDED}>
              {undecided.map((c) => {
                const answer = byHand[c.tokenId], asked = answer === undefined;
                return (
                  <Row key={c.tokenId} lead={<CreatureSymbol tokenId={c.tokenId} name={c.name} />} title={c.name}
                    line={asked ? surpriseReason(event, c.tokenId) : answer ? 'Surprised.' : 'Not surprised.'}
                    trailing={!asked && <span ref={focusSwitch} className="contents"><OnOff label={`${c.name} surprised`} checked={answer} disabled={busy} onChange={mark(c.tokenId)} /></span>}>
                    {asked && (
                      // Yes or no, nothing chosen yet: the accent asks for it. Then it is the switch every other row has.
                      <ChoiceSegments label={`Is ${c.name} surprised?`} hideLabel value={null} options={[['yes', 'Surprised'], ['no', 'Not surprised']]} disabled={busy} onChange={(v) => { answered.current = true; mark(c.tokenId)(v === 'yes'); }}
                        className="col-span-2 col-start-2 mt-3 mb-1 relative rounded-[10px] after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:border after:border-brand [&_button]:text-brand-ink [&_button+button]:rounded-l-none [&_button+button]:shadow-[-1px_0_0_var(--color-brand)]" />
                    )}
                  </Row>
                );
              })}
            </RowGroup>
          ) : undecided.length > 0 && surprised}
          {creatures.length > 0 && <CheckList label="Creatures that join combat" groups>
            <RowGroup as="div" title="Hostile" count={creatures.length} note={`Checked creatures join combat and roll initiative.${oneSided(event.pairs) ? ' It is enough that one side sees the other.' : ''}`}>
              {creatures.map((c) => (
                <CheckRow key={c.tokenId} checked={!leftOut.has(c.tokenId)} onChange={() => toggle(c.tokenId)} disabled={busy}
                  lead={<CreatureSymbol tokenId={c.tokenId} name={c.name} />} title={c.name} pill={c.isNew && <StatusPill>New</StatusPill>} line={<Parts parts={aboutCreature(c)} />} />
              ))}
            </RowGroup>
          </CheckList>}
          {(asking || undecided.length === 0) && surprised}
        </WholeRowsList>
      )}
      grouped
      primary={{ label: press, onClick: () => onStart(encounterStart(event, leftOut, isSurprised, fighting)), disabled: joining.length === 0 && creatures.length > 0, loading: busy, soft: asking }}
      secondary={{ label: 'Dismiss', onClick: onDismiss, disabled: busy, title: COMES_BACK }}
      takesFocus={takesFocus}
      className={cn(WIDE_CARD, 'text-pretty')}
    >
      {(joining.length > 0 || noTooltip) && <Hint>{[joining.length > 0 && pressDoes(joining, noTooltip, press), noTooltip && DISMISSED].filter(Boolean).join(' ')}</Hint>}
    </PromptCard>
  );
}

// ---- the DM: waiting for the players ----

type Failed = Extract<EncounterStartAck, { ok: true }>['failed'];

export interface InitiativeWaitCardProps {
  missing: InitiativeMissingEvent['tokens'];
  /** The characters that have their value, from the order. */
  rolled: ReadonlyArray<{ tokenId: string; name: string; userIds: string[]; value: number }>;
  /** The creatures in the order, as the press rolled them. */
  creatures: ReadonlyArray<{ tokenId: string; name: string; value: number }>;
  failed: Failed;
  /** The tokens the start marked (`EncounterStartAck.surprised`). */
  surprised: readonly string[];
  /** Of them, those the server judged so, who get its reason; a mark of the DM's has none. */
  judged?: readonly string[];
  nameOf: (tokenId: string) => string;
  playerOf: (userId: string) => string;
  busy?: boolean;
  takesFocus?: boolean;
  onRoll: (tokenId: string) => void;
  /** That part of the start once more (`encounter.start` with this token). */
  onRetry: (step: Failed[number]['step'], tokenId: string) => void;
  /** `initiative.end`: the order is emptied, as if nobody had pressed Roll initiative. */
  onCallOff: () => void;
  onStart: () => void;
}

const total = (value: number) => inSlot(<Word tone="text-ink">{String(value)}</Word>);

export function InitiativeWaitCard({ missing, rolled, creatures, failed, surprised, judged = [], nameOf, playerOf, busy = false, takesFocus, onRoll, onRetry, onCallOff, onStart }: InitiativeWaitCardProps) {
  const waiting = missing.length > 0;
  const mark = (tokenId: string) => (surprised.includes(tokenId) ? [SURPRISED] : []);
  const totals = [...rolled, ...creatures.map((c) => ({ ...c, userIds: [] }))].sort((a, b) => b.value - a.value);
  const order = (
    <ul>
      {totals.map((r) => <StaticLibraryRow key={r.tokenId} symbol={<CreatureSymbol tokenId={r.tokenId} name={r.name} />} name={r.name} parts={[...(r.userIds.length > 0 ? [listed(r.userIds.map(playerOf))] : []), ...mark(r.tokenId)]} slots={[total(r.value)]} />)}
    </ul>
  );
  return (
    <PromptCard
      title="Initiative"
      icon={Zap}
      lead={waiting ? <><Who>{listed(missing.map((m) => m.name))}</Who> {missing.length === 1 ? 'has' : 'have'} not rolled yet.</> : 'Everyone has rolled.'}
      note={[areSurprised(surprised.filter((id) => judged.includes(id)).map(nameOf), surprised.filter((id) => !judged.includes(id)).map(nameOf)), waiting && 'Anyone who has not rolled when combat starts acts last.'].filter(Boolean).join(' ')}
      row={(
        <WholeRowsList>
          {failed.length > 0 && (
            <RowGroup as="div" title="Did not work" count={failed.flatMap((f) => f.tokenIds).length}>
              <ul>
                {failed.flatMap(({ step, tokenIds, error }) => tokenIds.map((id) => {
                  const { parts, again } = failedWords({ step, error });
                  return (
                    <StaticLibraryRow key={`${step}-${id}`} symbol={<CreatureSymbol tokenId={id} name={nameOf(id)} />} name={nameOf(id)} parts={parts}
                      slots={again ? [inSlot(<Button variant="soft" className="w-full px-0!" aria-label={`Try again for ${nameOf(id)}`} disabled={busy} onClick={() => onRetry(step, id)}>Try again</Button>)] : []} />
                  );
                }))}
              </ul>
            </RowGroup>
          )}
          {waiting && (
            <RowGroup as="div" title="Not rolled yet" count={missing.length}>
              <ul>
                {missing.map((m) => (
                  <StaticLibraryRow key={m.tokenId} symbol={<CreatureSymbol tokenId={m.tokenId} name={m.name} />} name={m.name}
                    parts={[m.userIds.length > 0 ? `Waiting for ${listed(m.userIds.map(playerOf))}` : 'No player can roll', ...mark(m.tokenId)]}
                    slots={[inSlot(
                      <Button variant="soft" className="w-full gap-1.5! px-0!" aria-label={`Roll for ${m.name}`} title={`Roll for ${m.name}.`} disabled={busy} onClick={() => onRoll(m.tokenId)}>
                        <DieIcon face={20} /><span className="[text-box:trim-both_cap_alphabetic]">Roll</span>
                      </Button>,
                    )]} />
                ))}
              </ul>
            </RowGroup>
          )}
          {totals.length > 0 && (waiting
            // 16 px for the shut head's tap area, which reaches under the buttons (PromptCard).
            ? <RowGroup as="div" className="has-[>.group-head:last-child]:pb-4"><FoldHead title="Rolled" className="[--sub-has:var(--row-air)]" value={totals.length} keep>{order}</FoldHead></RowGroup>
            : <RowGroup as="div" title="Rolled" count={totals.length}>{order}</RowGroup>)}
        </WholeRowsList>
      )}
      grouped
      primary={{ label: 'Start combat', onClick: onStart, disabled: busy, soft: waiting }}
      secondary={{ label: 'Call it off', onClick: onCallOff, disabled: busy }}
      takesFocus={takesFocus}
      className={cn(WIDE_CARD, 'text-pretty')}
    >
      <Hint>Calling it off empties the initiative order. Creatures already shown stay in sight.</Hint>
    </PromptCard>
  );
}

// ---- a player asked ----

export interface InitiativePromptCardProps {
  /** `value`: rolled, the total in the order. */
  tokens: ReadonlyArray<{ tokenId: string; name: string; /** What is added to the d20 (initiativeAdds). */ adds: string; value?: number }>;
  busy?: boolean;
  /** One answer a creature that has not rolled; without `typed` the server rolls. The server takes a typed total in every dice mode. */
  onRoll: (answers: Array<{ tokenId: string; typed?: { total: number } }>) => void;
  /** Takes the card away once all have rolled. */
  onClose: () => void;
}

export function InitiativePromptCard({ tokens, busy = false, onRoll, onClose }: InitiativePromptCardProps) {
  const [entered, setEntered] = useState<Readonly<Record<string, string>>>({});
  const answers = tokens.filter((t) => t.value === undefined).map(({ tokenId }) => ({ tokenId, text: entered[tokenId] ?? '' })).map((a) => ({ ...a, total: a.text ? typedInitiative(a.text) : undefined }));
  const wrong = answers.some((a) => a.total === null);
  const left = answers.filter((a) => !a.text).length;
  const done = answers.length === 0;
  const typed = answers.flatMap((a) => (typeof a.total === 'number' ? [a.total] : []));
  const roll = () => { if (!busy && !wrong) onRoll(answers.map(({ tokenId, total: own }) => ({ tokenId, ...(typeof own === 'number' && { typed: { total: own } }) }))); };
  return (
    <PromptCard
      title={done ? 'Initiative' : 'Roll initiative'}
      icon={Zap}
      lead={done ? 'You have rolled. The DM starts combat.' : tokens.length === 1 ? 'Combat begins.' : <>Combat begins. Roll for <Who>{`your ${many(answers.length, 'creature')}`}</Who>.</>}
      row={(
        <>
          {!done && (
            <li className="flex list-none justify-center pt-3 pb-2">
              {/* The button under the list does the same by name: the die is the picture to press. */}
              <button type="button" tabIndex={-1} aria-hidden="true" disabled={busy || wrong || left === 0} onClick={roll} className="rounded-full transition hover:scale-105 disabled:scale-100 disabled:opacity-40 motion-reduce:transform-none"><DieIcon face={20} size={112} /></button>
            </li>
          )}
          {tokens.map((t) => (
            <StaticLibraryRow key={t.tokenId} symbol={<CreatureSymbol tokenId={t.tokenId} name={t.name} />} name={t.name} parts={[t.adds]}
              slots={[{ width: 80, center: true, node: t.value !== undefined ? <Word tone="text-ink">{String(t.value)}</Word> : (
                <Input aria-label={`Total of ${t.name}`} inputMode="text" autoComplete="off" placeholder="Total" maxLength={3} value={entered[t.tokenId] ?? ''} aria-invalid={answers.find((a) => a.tokenId === t.tokenId)?.total === null || undefined}
                  onChange={(e) => { const text = e.target.value.trim(); setEntered((was) => ({ ...was, [t.tokenId]: text })); }} onKeyDown={(e) => { if (e.key === 'Enter') roll(); }} className="min-h-11 text-center" />
              ) }]} />
          ))}
        </>
      )}
      primary={done ? { label: 'Close', onClick: onClose, soft: true } : { label: wrong && left === 0 ? 'Use total' : rollLabel(typed, left, tokens.length === 1), onClick: roll, disabled: wrong, loading: busy }}
      className={cn(CARD, 'text-pretty')}
    >
      {!done && <Hint>{wrong ? 'A total is a whole number from -20 to 99.' : 'Real dice? Type the total with your bonus.'}</Hint>}
    </PromptCard>
  );
}
