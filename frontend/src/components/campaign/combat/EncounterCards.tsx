// Added for Mistwarden on 2027-01-01.
// ============================================
// The cards of an encounter in sight and of the initiative asked for, each on PromptCard in a table notice (types/encounters.ts):
// - SpottedCard: the DM: which creatures met whom, how far, who sees whom, and who would be surprised. Leave creatures out, change the
//   marks, then Roll initiative for all in one press, or Dismiss. A creature that joins while it is open is marked "New".
// - InitiativeWaitCard: the DM after the press: what did not work, who has not rolled, Ask again, Start combat.
// - InitiativePromptCard: a player asked: one big d20, their creatures, Roll, or the total typed where the campaign rolls at the table.
// They show what the events carried and call back. Nothing mounts them yet but the sample table (/dev/themes-table?encounter=).
// ============================================

import { useState, type ReactNode } from 'react';
import { CloudFog, Dices, Plus, Swords, Zap } from 'lucide-react';
import { StaticLibraryRow } from '@/components/campaign/LibraryRow';
import { listed, TargetList } from '@/components/campaign/combat/CombatCards';
import { CARD, CreatureSymbol, inSlot, many, WIDE_CARD, Word } from '@/components/campaign/combat/TableCards';
import { CheckList, CheckRow } from '@/components/character/RadioRow';
import { ICON_ON_CAPS_18 } from '@/components/ui/AbilityWord';
import { Hint } from '@/components/ui/Block';
import { DieIcon } from '@/components/ui/DieButton';
import { What, Who } from '@/components/ui/FeedLine';
import { HiddenMark } from '@/components/ui/HiddenMark';
import IconButton from '@/components/ui/IconButton';
import { Input } from '@/components/ui/Input';
import PromptCard from '@/components/ui/PromptCard';
import { Row, RowGroup } from '@/components/ui/Row';
import { OnOff } from '@/components/ui/SettingsBlocks';
import StatusPill from '@/components/ui/StatusPill';
import type { EncounterSpottedEvent, EncounterStartAck, EncounterStartEvent, InitiativeMissingEvent } from '@/types/encounters';
import { cn } from '@/utils/cn';
import { encounterStart, metCharacters, metCreatures, sightWords, surpriseReason, typedInitiative, type MetCreature } from '@/utils/encounterCard';

/** A row's second line as whole parts, short hairlines between them. */
const Parts = ({ parts }: { parts: ReactNode[] }) => <span className="library-row-parts">{parts.map((part, i) => <span key={i}>{part}</span>)}</span>;
const symbolWord = (icon: ReactNode, word: string) => <span className="whitespace-nowrap">{icon}{word}</span>;

const aboutCreature = (c: MetCreature): ReactNode[] => [
  ...c.met.map(({ character, distanceFt }) => symbolWord(<span className={cn('mr-1.5 inline-block size-4.5 overflow-hidden', ICON_ON_CAPS_18)}><CreatureSymbol tokenId={character.tokenId} name={character.name} className="size-4.5 [&>span]:text-[.625rem]" /></span>, `${character.name} ${distanceFt} ft`)),
  ...sightWords(c),
  ...(c.hidden ? [<HiddenMark key="hidden" />] : c.underFog ? [symbolWord(<CloudFog aria-hidden="true" className={cn('mr-1.5 inline-block size-4.5', ICON_ON_CAPS_18)} />, 'Under fog')] : []),
];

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
  const named = candidates.filter((c) => everyone || byHand[c.tokenId] !== undefined || surpriseReason(surprise, c.tokenId));
  const fresh = creatures.filter((c) => c.isNew).length;
  const marked = candidates.filter((c) => isSurprised(c.tokenId)).map((c) => c.name);
  return (
    <PromptCard
      title="Encounter"
      icon={Swords}
      lead={<><What>{creatures.length === 1 ? creatures[0].name : many(creatures.length, 'creature')}</What> {creatures.length === 1 ? 'meets' : 'meet'} <Who>{listed(characters.map((c) => c.name))}</Who>.</>}
      note={[fresh > 0 && `${many(fresh, 'creature')} just joined.`, `${marked.length === 0 ? 'Nobody' : marked.length > 3 ? marked.length : listed(marked)} would be surprised.`].filter(Boolean).join(' ')}
      row={(
        <TargetList>
          <CheckList label="Creatures that fight" groups>
            <RowGroup as="div" title="Hostile" count={creatures.length}>
              {creatures.map((c) => (
                <CheckRow key={c.tokenId} checked={!leftOut.has(c.tokenId)} onChange={() => toggle(c.tokenId)} disabled={busy}
                  lead={<CreatureSymbol tokenId={c.tokenId} name={c.name} />} title={c.name} pill={c.isNew && <StatusPill size="md" tone="accent">New</StatusPill>} line={<Parts parts={aboutCreature(c)} />} />
              ))}
            </RowGroup>
          </CheckList>
          <RowGroup as="div" title="Surprised" count={marked.length}>
            {named.map((c) => (
              <Row key={c.tokenId} lead={<CreatureSymbol tokenId={c.tokenId} name={c.name} />} title={c.name} line={surpriseReason(surprise, c.tokenId)}
                trailing={<OnOff label={`${c.name} surprised`} checked={isSurprised(c.tokenId)} disabled={busy} onChange={(on) => setByHand((was) => ({ ...was, [c.tokenId]: on }))} />} />
            ))}
            {named.length < candidates.length && <Row as="button" className="w-full text-left" lead={<Plus aria-hidden="true" className="size-5 text-ink-secondary" />} title="Someone else" onClick={() => setEveryone(true)} />}
          </RowGroup>
        </TargetList>
      )}
      ruled
      primary={{ label: 'Roll initiative', onClick: () => onStart(encounterStart(event, leftOut, isSurprised)), disabled: joining.length === 0, loading: busy }}
      secondary={{ label: 'Dismiss', onClick: onDismiss, disabled: busy }}
      className={WIDE_CARD}
    >
      <Hint>{`${joining.some((c) => c.hidden) ? 'Shows the hidden creatures, rolls' : 'Rolls'} for your creatures and asks the players to roll.`}</Hint>
    </PromptCard>
  );
}

// ---- the DM: waiting for the players ----

const NOT_DONE: Record<Extract<EncounterStartAck, { ok: true }>['failed'][number]['step'], string> = {
  show: 'Not shown', add: 'Not in the order', surprise: 'Not surprised', ask: 'Not asked', roll: 'Not rolled',
};

export interface InitiativeWaitCardProps {
  missing: InitiativeMissingEvent['tokens'];
  /** The characters that have their value, from the order. */
  rolled: ReadonlyArray<{ tokenId: string; name: string; userIds: string[]; value: number }>;
  failed: Extract<EncounterStartAck, { ok: true }>['failed'];
  nameOf: (tokenId: string) => string;
  playerOf: (userId: string) => string;
  busy?: boolean;
  onRoll: (tokenId: string) => void;
  onAskAgain: () => void;
  onStart: () => void;
}

export function InitiativeWaitCard({ missing, rolled, failed, nameOf, playerOf, busy = false, onRoll, onAskAgain, onStart }: InitiativeWaitCardProps) {
  const waiting = missing.length > 0;
  const players = (userIds: string[]) => [userIds.length > 0 ? listed(userIds.map(playerOf)) : 'No player can roll'];
  return (
    <PromptCard
      title="Initiative"
      icon={Zap}
      lead={waiting ? <><Who>{listed(missing.map((m) => m.name))}</Who> {missing.length === 1 ? 'has' : 'have'} not rolled yet.</> : 'Everyone has rolled.'}
      row={(
        <TargetList>
          {failed.length > 0 && (
            <RowGroup as="div" title="Did not work" count={failed.flatMap((f) => f.tokenIds).length}>
              <ul>
                {failed.flatMap(({ step, tokenIds, error }) => tokenIds.map((id) => (
                  <StaticLibraryRow key={`${step}-${id}`} slots={[]} symbol={<CreatureSymbol tokenId={id} name={nameOf(id)} />} name={nameOf(id)} parts={[NOT_DONE[step], `${error.replace(/\.$/, '')}.`]} />
                )))}
              </ul>
            </RowGroup>
          )}
          <RowGroup as="div" title="Party" count={missing.length + rolled.length}>
            <ul>
              {missing.map((m) => (
                <StaticLibraryRow key={m.tokenId} symbol={<CreatureSymbol tokenId={m.tokenId} name={m.name} />} name={m.name}
                  parts={players(m.userIds)}
                  slots={[inSlot(<Word>Waiting</Word>), { width: 44, center: true, node: <IconButton icon={Dices} label={`Roll for ${m.name}`} title={`Roll for ${m.name}`} size="hit" disabled={busy} onClick={() => onRoll(m.tokenId)} /> }]} />
              ))}
              {rolled.map((r) => (
                <StaticLibraryRow key={r.tokenId} symbol={<CreatureSymbol tokenId={r.tokenId} name={r.name} />} name={r.name} parts={players(r.userIds)}
                  slots={[inSlot(<Word tone="text-ink">{String(r.value)}</Word>), ...(waiting ? [{ width: 44 }] : [])]} />
              ))}
            </ul>
          </RowGroup>
        </TargetList>
      )}
      ruled
      primary={{ label: 'Start combat', onClick: onStart, disabled: busy, soft: waiting }}
      secondary={waiting ? { label: 'Ask again', onClick: onAskAgain, disabled: busy } : undefined}
      className={WIDE_CARD}
    />
  );
}

// ---- a player asked ----

export interface InitiativePromptCardProps {
  tokens: ReadonlyArray<{ tokenId: string; name: string }>;
  /** The campaign rolls its dice at the table: the total may be typed in (the server refuses one otherwise). */
  atTable: boolean;
  busy?: boolean;
  /** One answer a creature; without `typed` the server rolls. */
  onRoll: (answers: Array<{ tokenId: string; typed?: { total: number } }>) => void;
}

export function InitiativePromptCard({ tokens, atTable, busy = false, onRoll }: InitiativePromptCardProps) {
  const [entered, setEntered] = useState<Readonly<Record<string, string>>>({});
  const answers = tokens.map(({ tokenId }) => ({ tokenId, text: atTable ? entered[tokenId] ?? '' : '' })).map((a) => ({ ...a, total: a.text ? typedInitiative(a.text) : undefined }));
  const wrong = answers.some((a) => a.total === null);
  const typed = answers.filter((a) => a.text).length;
  const roll = () => { if (!busy && !wrong) onRoll(answers.map(({ tokenId, total }) => ({ tokenId, ...(typeof total === 'number' && { typed: { total } }) }))); };
  return (
    <PromptCard
      title="Roll initiative"
      icon={Zap}
      lead={<>A fight begins. Roll for <Who>{tokens.length === 1 ? tokens[0].name : `your ${tokens.length} creatures`}</Who>.</>}
      leadAir
      row={(
        <>
          <li className="flex list-none justify-center pt-3 pb-2">
            {/* The button under the list does the same by name: the die is the picture to press. */}
            <button type="button" tabIndex={-1} aria-hidden="true" disabled={busy || wrong} onClick={roll} className="rounded-full transition-transform hover:scale-105 motion-reduce:transform-none"><DieIcon face={20} size={112} /></button>
          </li>
          {tokens.map((t, i) => (
            <StaticLibraryRow key={t.tokenId} symbol={<CreatureSymbol tokenId={t.tokenId} name={t.name} />} name={t.name} parts={[]}
              slots={atTable ? [{ width: 80, node: (
                <Input aria-label={`Total of ${t.name}`} inputMode="text" autoComplete="off" placeholder="Total" maxLength={3} value={entered[t.tokenId] ?? ''} aria-invalid={answers[i].total === null || undefined}
                  onChange={(e) => { const text = e.target.value.trim(); setEntered((was) => ({ ...was, [t.tokenId]: text })); }} onKeyDown={(e) => { if (e.key === 'Enter') roll(); }} className="min-h-11 text-center" />
              ) }] : []} />
          ))}
        </>
      )}
      primary={{ label: typed === 0 ? 'Roll' : typed < tokens.length ? 'Roll the rest' : tokens.length === 1 ? `Use ${entered[tokens[0].tokenId]}` : 'Use these', onClick: roll, disabled: wrong, loading: busy }}
      className={CARD}
    >
      {atTable && <Hint>{wrong ? 'A total is a whole number from -20 to 99.' : 'Real dice? Type the total with your bonus.'}</Hint>}
    </PromptCard>
  );
}
