// Added for Mistwarden on 2027-01-01.
// ============================================
// The cards of an encounter in sight and of the initiative asked for, each on PromptCard in a table notice (types/encounters.ts):
// - SpottedCard: the DM: which creatures met whom, how far, who sees whom, and who would be surprised. Leave creatures out, change the
//   marks, then Roll initiative for all in one press, or Dismiss. A creature that joins while it is open is marked "New".
// - InitiativeWaitCard: the DM after the press: what did not work, who has not rolled, every total so far, Start combat, Call it off.
// - InitiativePromptCard: a player asked: one big d20, their creatures, Roll, or the total typed from real dice; then what was rolled.
// They show what the events carried and call back. Nothing mounts them yet but the sample table (/dev/themes-table?encounter=).
// ============================================

import { useState, type ReactNode } from 'react';
import { CloudFog, Plus, Swords, Zap } from 'lucide-react';
import { StaticLibraryRow } from '@/components/campaign/LibraryRow';
import { CARD, CreatureSymbol, inSlot, many, WIDE_CARD, Word } from '@/components/campaign/combat/TableCards';
import WholeRowsList from '@/components/campaign/combat/WholeRowsList';
import { CheckList, CheckRow } from '@/components/character/RadioRow';
import { ICON_ON_CAPS_18 } from '@/components/ui/AbilityWord';
import { Hint } from '@/components/ui/Block';
import Button from '@/components/ui/Button';
import { DieIcon } from '@/components/ui/DieButton';
import { What, Who } from '@/components/ui/FeedLine';
import { HiddenMark } from '@/components/ui/HiddenMark';
import { Input } from '@/components/ui/Input';
import PromptCard from '@/components/ui/PromptCard';
import { Row, RowGroup } from '@/components/ui/Row';
import { OnOff } from '@/components/ui/SettingsBlocks';
import StatusPill from '@/components/ui/StatusPill';
import type { EncounterSpottedEvent, EncounterStartAck, EncounterStartEvent, InitiativeMissingEvent } from '@/types/encounters';
import { cn } from '@/utils/cn';
import { encounterStart, failedWords, metCharacters, metCreatures, pressDoes, sightOf, surpriseReason, typedInitiative, type MetCreature } from '@/utils/encounterCard';
import { listed } from '@/utils/listed';

/** A row's second line as whole parts, short hairlines between them. */
const Parts = ({ parts }: { parts: ReactNode[] }) => <span className="library-row-parts">{parts.map((part, i) => <span key={i}>{part}</span>)}</span>;
const IN_LINE = cn('mr-1.5 inline-block size-4.5', ICON_ON_CAPS_18);

/** "Sees Borin 20 ft | Aria 25 ft | Does not see Cael 25 ft | Cael does not see it | Hidden". */
function aboutCreature(c: MetCreature): ReactNode[] {
  const { met, unseenBy } = sightOf(c);
  return [
    ...met.map(({ character, distanceFt, verb }) => (
      <>{verb && `${verb} `}<span className={cn(IN_LINE, 'overflow-hidden', verb && 'ml-1')}><CreatureSymbol tokenId={character.tokenId} name={character.name} className="size-4.5 [&>span]:text-[.625rem]" /></span>{`\u2060${character.name} ${distanceFt} ft`}</>
    )),
    ...(unseenBy ? [unseenBy] : []),
    ...(c.hidden ? [<HiddenMark key="hidden" />] : c.underFog ? [<span key="fog" className="whitespace-nowrap"><CloudFog aria-hidden="true" className={IN_LINE} />Under fog</span>] : []),
  ];
}

// ---- the DM: an encounter in sight ----

/** Keyed by `encounterId`: what the DM changed stays while the encounter grows. */
export function SpottedCard({ event, busy = false, onStart, onDismiss }: { event: EncounterSpottedEvent; busy?: boolean; onStart: (start: EncounterStartEvent) => void; onDismiss: () => void }) {
  const [leftOut, setLeftOut] = useState<ReadonlySet<string>>(() => new Set());
  const [byHand, setByHand] = useState<Readonly<Record<string, boolean>>>({});
  const [everyone, setEveryone] = useState(false);
  const { surprise } = event;
  const creatures = metCreatures(event.pairs);
  const characters = metCharacters(event.pairs);
  const joining = creatures.filter((c) => !leftOut.has(c.tokenId));
  const isSurprised = (tokenId: string) => byHand[tokenId] ?? surprise.surprised.includes(tokenId);
  const toggle = (tokenId: string) => setLeftOut((was) => { const next = new Set(was); if (!next.delete(tokenId)) next.add(tokenId); return next; });
  const candidates = [...characters, ...joining];
  const noticesLittle = (c: { tokenId: string }) => !!surpriseReason(surprise, c.tokenId);
  // Those the DM adds come after, so no row moves under the pointer.
  const named = [...candidates.filter(noticesLittle), ...candidates.filter((c) => !noticesLittle(c) && (everyone || byHand[c.tokenId] !== undefined))];
  const fresh = creatures.filter((c) => c.isNew).length;
  const marked = candidates.filter((c) => isSurprised(c.tokenId)).map((c) => c.name);
  return (
    <PromptCard
      title="Encounter"
      icon={Swords}
      lead={<><What>{creatures.length === 1 ? creatures[0].name : many(creatures.length, 'creature')}</What> {creatures.length === 1 ? 'meets' : 'meet'} <Who>{listed(characters.map((c) => c.name))}</Who>.</>}
      note={[fresh > 0 && `${many(fresh, 'creature')} just joined.`, `${marked.length === 0 ? 'Nobody' : marked.length > 3 ? marked.length : listed(marked)} would be surprised.`].filter(Boolean).join(' ')}
      row={(
        <WholeRowsList>
          <CheckList label="Creatures that fight" groups>
            <RowGroup as="div" title="Hostile" count={creatures.length} note="Checked creatures join the fight and roll initiative.">
              {creatures.map((c) => (
                <CheckRow key={c.tokenId} checked={!leftOut.has(c.tokenId)} onChange={() => toggle(c.tokenId)} disabled={busy}
                  lead={<CreatureSymbol tokenId={c.tokenId} name={c.name} />} title={c.name} pill={c.isNew && <StatusPill size="md" tone="muted">New</StatusPill>} line={<Parts parts={aboutCreature(c)} />} />
              ))}
            </RowGroup>
          </CheckList>
          <RowGroup as="div" title="Surprise">
            {named.map((c) => (
              <Row key={c.tokenId} lead={<CreatureSymbol tokenId={c.tokenId} name={c.name} />} title={c.name} line={surpriseReason(surprise, c.tokenId)}
                trailing={<OnOff label={`${c.name} surprised`} checked={isSurprised(c.tokenId)} disabled={busy} onChange={(on) => setByHand((was) => ({ ...was, [c.tokenId]: on }))} />} />
            ))}
            {named.length < candidates.length && (
              <Row as="button" className="w-full text-left" title={<span className="flex items-center gap-3"><span className="grid w-10 place-items-center"><Plus aria-hidden="true" className="size-5 text-ink-secondary" /></span><span className="[text-box:trim-both_cap_alphabetic]">Add someone surprised</span></span>} onClick={() => setEveryone(true)} />
            )}
          </RowGroup>
        </WholeRowsList>
      )}
      grouped
      primary={{ label: 'Roll initiative', onClick: () => onStart(encounterStart(event, leftOut, isSurprised)), disabled: joining.length === 0, loading: busy }}
      secondary={{ label: 'Dismiss', onClick: onDismiss, disabled: busy }}
      className={WIDE_CARD}
    >
      <Hint>{pressDoes(joining.filter((c) => c.hidden).map((c) => c.name))}</Hint>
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
  nameOf: (tokenId: string) => string;
  playerOf: (userId: string) => string;
  busy?: boolean;
  onRoll: (tokenId: string) => void;
  /** That part of the start once more (`encounter.start` with this token). */
  onRetry: (step: Failed[number]['step'], tokenId: string) => void;
  /** `initiative.end`: the order is emptied, as if nobody had pressed Roll initiative. */
  onCallOff: () => void;
  onStart: () => void;
}

const total = (value: number) => inSlot(<Word tone="text-ink">{String(value)}</Word>);

export function InitiativeWaitCard({ missing, rolled, creatures, failed, nameOf, playerOf, busy = false, onRoll, onRetry, onCallOff, onStart }: InitiativeWaitCardProps) {
  const waiting = missing.length > 0;
  return (
    <PromptCard
      title="Initiative"
      icon={Zap}
      lead={waiting ? <><Who>{listed(missing.map((m) => m.name))}</Who> {missing.length === 1 ? 'has' : 'have'} not rolled yet.</> : 'Everyone has rolled.'}
      note={waiting ? 'Who has not rolled by the start acts last.' : undefined}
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
          <RowGroup as="div" title="Party" count={missing.length + rolled.length}>
            <ul>
              {missing.map((m) => (
                <StaticLibraryRow key={m.tokenId} symbol={<CreatureSymbol tokenId={m.tokenId} name={m.name} />} name={m.name}
                  parts={[m.userIds.length > 0 ? `Waiting for ${listed(m.userIds.map(playerOf))}` : 'No player can roll']}
                  slots={[inSlot(
                    <Button variant="soft" className="w-full gap-1.5! px-0!" aria-label={`Roll for ${m.name}`} title={`Roll for ${m.name}.`} disabled={busy} onClick={() => onRoll(m.tokenId)}>
                      <DieIcon face={20} /><span className="[text-box:trim-both_cap_alphabetic]">Roll</span>
                    </Button>,
                  )]} />
              ))}
              {rolled.map((r) => <StaticLibraryRow key={r.tokenId} symbol={<CreatureSymbol tokenId={r.tokenId} name={r.name} />} name={r.name} parts={r.userIds.length > 0 ? [listed(r.userIds.map(playerOf))] : []} slots={[total(r.value)]} />)}
            </ul>
          </RowGroup>
          {creatures.length > 0 && (
            <RowGroup as="div" title="Hostile" count={creatures.length}>
              <ul>{creatures.map((c) => <StaticLibraryRow key={c.tokenId} symbol={<CreatureSymbol tokenId={c.tokenId} name={c.name} />} name={c.name} parts={[]} slots={[total(c.value)]} />)}</ul>
            </RowGroup>
          )}
        </WholeRowsList>
      )}
      grouped
      primary={{ label: 'Start combat', onClick: onStart, disabled: busy, soft: waiting }}
      secondary={{ label: 'Call it off', onClick: onCallOff, disabled: busy }}
      className={WIDE_CARD}
    >
      <Hint>Calling it off empties the initiative order. Creatures already shown stay in sight.</Hint>
    </PromptCard>
  );
}

// ---- a player asked ----

export interface InitiativePromptCardProps {
  /** `value`: rolled, the total in the order. */
  tokens: ReadonlyArray<{ tokenId: string; name: string; value?: number }>;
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
  const roll = () => { if (!busy && !wrong) onRoll(answers.map(({ tokenId, total: typed }) => ({ tokenId, ...(typeof typed === 'number' && { typed: { total: typed } }) }))); };
  return (
    <PromptCard
      title={done ? 'Initiative' : 'Roll initiative'}
      icon={Zap}
      lead={done ? 'You have rolled. The DM starts the fight.' : tokens.length === 1 ? 'A fight begins.' : <>A fight begins. Roll for <Who>{`your ${many(answers.length, 'creature')}`}</Who>.</>}
      leadAir
      row={(
        <>
          {!done && (
            <li className="flex list-none justify-center pt-3 pb-2">
              {/* The button under the list does the same by name: the die is the picture to press. */}
              <button type="button" tabIndex={-1} aria-hidden="true" disabled={busy || wrong} onClick={roll} className="rounded-full transition-transform hover:scale-105 motion-reduce:transform-none"><DieIcon face={20} size={112} /></button>
            </li>
          )}
          {tokens.map((t) => (
            <StaticLibraryRow key={t.tokenId} symbol={<CreatureSymbol tokenId={t.tokenId} name={t.name} />} name={t.name} parts={[]}
              slots={[{ width: 80, center: true, node: t.value !== undefined ? <Word tone="text-ink">{String(t.value)}</Word> : (
                <Input aria-label={`Total of ${t.name}`} inputMode="text" autoComplete="off" placeholder="Total" maxLength={3} value={entered[t.tokenId] ?? ''} aria-invalid={answers.find((a) => a.tokenId === t.tokenId)?.total === null || undefined}
                  onChange={(e) => { const text = e.target.value.trim(); setEntered((was) => ({ ...was, [t.tokenId]: text })); }} onKeyDown={(e) => { if (e.key === 'Enter') roll(); }} className="min-h-11 text-center" />
              ) }]} />
          ))}
        </>
      )}
      primary={done ? { label: 'Close', onClick: onClose, soft: true } : { label: left === 0 ? (answers.length > 1 ? 'Use these' : wrong ? 'Use total' : `Use ${answers[0].text}`) : tokens.length === 1 ? 'Roll' : `Roll for ${left}`, onClick: roll, disabled: wrong, loading: busy }}
      className={CARD}
    >
      {!done && <Hint>{wrong ? 'A total is a whole number from -20 to 99.' : 'Real dice? Type the total with your bonus.'}</Hint>}
    </PromptCard>
  );
}
