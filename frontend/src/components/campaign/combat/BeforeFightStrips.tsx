// Added for Mistwarden on 2027-01-02.
// ============================================
// What the DM is told before a fight, on the encounter's strip (TableStrip) and cards:
// - NearStrip: hostile creatures are near and nobody sees anybody yet: Sneak, which asks every character for Stealth.
// - AttackStrip: somebody attacked and no fight runs: Roll initiative, with the surprise an ambush still brings.
// - NightStrip and NightCard: an encounter broke the long rest: who is awake, who sleeps, Wake, Fight, Go on resting, End the night. "Later" leaves it to Pass time.
// They show what the events carried and call back: TableEncounters mounts them, and the sample table (/dev/themes-table?encounter=).
// ============================================

import { useState } from 'react';
import { Footprints, Moon, Sun, Swords } from 'lucide-react';
import { TableNotice } from '@/components/campaign/DeathSaveTurnNotice';
import { StaticLibraryRow } from '@/components/campaign/LibraryRow';
import { CARD, CreatureSymbol, inSlot } from '@/components/campaign/combat/TableCards';
import TableStrip, { type TableStripProps } from '@/components/campaign/combat/TableStrip';
import WholeRowsList from '@/components/campaign/combat/WholeRowsList';
import { RingSymbol } from '@/components/common/ChangeList';
import Button from '@/components/ui/Button';
import { What, Who } from '@/components/ui/FeedLine';
import PromptCard from '@/components/ui/PromptCard';
import { RowGroup } from '@/components/ui/Row';
import { useGameStore } from '@/stores/gameStore';
import type { NightView } from '@/types/beforeFight';
import type { EncounterAttackEvent, EncounterNearEvent, EncounterStartEvent } from '@/types/encounters';
import { brokenWords, clock, nearWords, NIGHT_GOES_ON, nightNotes } from '@/utils/beforeFight';
import { cn } from '@/utils/cn';
import { stripNotes, unbroken } from '@/utils/encounterCard';

/** A strip with one thing to do. Opened from a phone's folded line, its card says the same. */
function OneAnswer(props: Omit<TableStripProps, 'onOpen'>) {
  const [open, setOpen] = useState(false);
  const { title, icon, lead, notes, actions, dismiss, busy } = props;
  if (!open) return <TableStrip {...props} onOpen={() => setOpen(true)} />;
  return <TableNotice><PromptCard title={title} icon={icon} lead={lead(false)} note={notes[0]} primary={actions[0]} secondary={{ label: 'Dismiss', ...dismiss, disabled: busy }} takesFocus className={cn(CARD, 'text-pretty')} /></TableNotice>;
}

interface StripProps { busy?: boolean; onDismiss: () => void }

/** `tooFast`: why nobody can sneak now (the travel pace). */
export function NearStrip({ event, tooFast, busy, onDismiss, onAsk }: StripProps & { event: EncounterNearEvent; tooFast?: string; onAsk: () => void }) {
  const { who, rest } = nearWords(event);
  return (
    <OneAnswer
      title="Creatures near"
      icon={Footprints}
      lead={() => <><What>{who}</What> {rest}</>}
      said={`${who} ${rest}`}
      notes={tooFast ? [tooFast] : ['Is the party sneaking? Every character rolls Stealth, in secret.', 'Is the party sneaking?']}
      dismiss={{ title: 'It comes back when others come near.', onClick: onDismiss }}
      busy={busy}
      actions={[{ label: 'Sneak', onClick: onAsk, loading: busy, disabled: !!tooFast }]}
    />
  );
}

const START = 'Roll initiative';

export function AttackStrip({ event, nobody, busy, onDismiss, onStart }: StripProps & { event: EncounterAttackEvent; /** Why nobody is surprised, where nobody is (nobodySurprised). */ nobody: string; onStart: (start: EncounterStartEvent) => void }) {
  const { mapId, attacker, target, surprise } = event;
  const tokens = useGameStore((s) => s.tokens);
  const both = [attacker, target];
  const hidden = both.filter((c) => tokens[c.tokenId]?.visible === false);
  const namesOf = (ids: readonly string[]) => both.filter((c) => ids.includes(c.tokenId)).map((c) => c.name);
  const notes = stripNotes({ open: namesOf(surprise.unknown), surprised: namesOf(surprise.surprised), nobody }, hidden.map((c) => ({ name: c.name, hidden: true, underFog: false, met: [] })), START);
  // Whom the press shows to the players is never what a narrow strip drops: this strip has no card that says it.
  const reveals = notes.filter((note) => note.includes(`${START} shows `));
  return (
    <OneAnswer
      title="Attack"
      icon={Swords}
      lead={() => <><Who>{unbroken(attacker.name)}</Who> attacks <What>{unbroken(target.name)}</What> before combat.</>}
      said={`${attacker.name} attacks ${target.name} before combat.`}
      notes={hidden.length > 0 ? reveals : notes}
      dismiss={{ title: 'The next attack is told again.', onClick: onDismiss }}
      busy={busy}
      actions={[{ label: START, loading: busy, onClick: () => onStart({ mapId, tokenIds: both.map((c) => c.tokenId), show: hidden.map((c) => c.tokenId), surprised: surprise.surprised }) }]}
    />
  );
}

/** `onFight`: what broke the rest can be fought here. It is the main action then, and going on with the rest the quiet one. */
interface NightProps { night: NightView; busy?: boolean; onResume: () => void; onFight?: () => void }

/** Put away, from the strip and from its card. */
const LATER = { label: 'Later', title: 'The rest waits in Pass time.' };

export function NightStrip({ night, busy, onDismiss, onLook, onResume, onFight }: NightProps & StripProps & { onLook: () => void }) {
  return (
    <TableStrip
      title="Long rest"
      icon={Moon}
      lead={(short) => brokenWords(night, short)}
      shorter
      said={brokenWords(night)}
      notes={nightNotes(night)}
      dismiss={{ ...LATER, onClick: onDismiss }}
      busy={busy}
      onOpen={onLook}
      actions={[{ label: 'Look', title: 'Opens who is awake and who sleeps, to wake them or end the night.', onClick: onLook, soft: true }, { label: 'Go on resting', onClick: onResume, soft: !!onFight, loading: busy && !onFight }, ...(onFight ? [{ label: 'Fight', onClick: onFight, loading: busy }] : [])]}
    />
  );
}

export function NightCard({ night, busy = false, takesFocus, onResume, onFight, onEnd, onWake, onDismiss }: NightProps & StripProps & { takesFocus?: boolean; onEnd: () => void; onWake: (characterId: string) => void }) {
  const tokens = useGameStore((s) => s.tokens);
  const tokenOf = (characterId: string) => Object.values(tokens).find((t) => t.characterId === characterId)?.id ?? null;
  const rows = (those: NightView['awake'], wake = false) => (
    <ul>
      {those.map(({ characterId, name }) => (
        <StaticLibraryRow key={characterId} symbol={<CreatureSymbol tokenId={tokenOf(characterId)} name={name} />} name={name} parts={[]}
          slots={wake ? [inSlot(<Button variant="soft" className="w-full px-0!" aria-label={`Wake ${name}`} disabled={busy} onClick={() => onWake(characterId)}>Wake</Button>)] : []} />
      ))}
    </ul>
  );
  return (
    <PromptCard
      title="Long rest"
      icon={Moon}
      lead={brokenWords(night)}
      note={`${clock(night.restMinutes - night.restedMinutes)} of rest to go. ${NIGHT_GOES_ON}`}
      row={(
        <WholeRowsList>
          {night.asleep.length > 0 && <RowGroup as="div" title="Asleep" count={night.asleep.length} note="Unconscious if combat starts, until hurt or woken.">{rows(night.asleep, true)}</RowGroup>}
          {night.awake.length > 0 && <RowGroup as="div" title="Awake" count={night.awake.length}>{rows(night.awake)}</RowGroup>}
          <RowGroup as="div" title="Rest">
            <ul>
              {onFight && (
                <StaticLibraryRow symbol={<RingSymbol><Moon /></RingSymbol>} name="Go on resting" parts={['For what is left of it.']}
                  slots={[inSlot(<Button variant="soft" className="w-full px-0!" aria-label="Go on resting" disabled={busy} onClick={onResume}>Go on</Button>)]} />
              )}
              <StaticLibraryRow symbol={<RingSymbol><Sun /></RingSymbol>} name="End the night" parts={['Nobody gets this long rest.']}
                slots={[inSlot(<Button variant="soft" className="w-full px-0!" aria-label="End the night" disabled={busy} onClick={onEnd}>End</Button>)]} />
            </ul>
          </RowGroup>
        </WholeRowsList>
      )}
      grouped
      primary={onFight ? { label: 'Fight', onClick: onFight, loading: busy } : { label: 'Go on resting', onClick: onResume, loading: busy }}
      secondary={{ ...LATER, onClick: onDismiss, disabled: busy }}
      takesFocus={takesFocus}
      className={cn(CARD, 'text-pretty')}
    />
  );
}
