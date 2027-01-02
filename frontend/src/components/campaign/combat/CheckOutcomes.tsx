// Added for Mistwarden on 2027-01-02.
// ============================================
// What an asked check or a search came to, in the DM's card: each thing found once, whoever found it, with the one button that gives it
// to the players, and a disarm with the button that puts it on the trap. Nothing is shown by itself. A button that was pressed is locked
// and its row says what happened; one that is true already, by whoever, stands locked from the start.
// SearchCard: the Search action's, which has no request and so no card of its own.
// ============================================

import { useState, type ReactNode } from 'react';
import { Bomb, Search } from 'lucide-react';
import { HandoutRing } from '@/components/campaign/HandoutsDialogs';
import { TokenSymbolAvatar } from '@/components/campaign/TokenSymbol';
import { PLACE, TargetList } from '@/components/campaign/combat/CombatCards';
import { findingsOf, type Finding } from '@/components/campaign/checkPurposes';
import { useAreasOnScreen } from '@/components/campaign/map/areasOnScreen';
import { disarmWords, playersHave, trapName } from '@/components/campaign/map/areaWords';
import { trapDoors } from '@/components/campaign/map/trapRules';
import Button from '@/components/ui/Button';
import PromptCard from '@/components/ui/PromptCard';
import { Row, RowGroup } from '@/components/ui/Row';
import { useToast } from '@/contexts/ToastContext';
import { api } from '@/services/api';
import type socketClient from '@/services/socket';
import { useGameStore } from '@/stores/gameStore';
import { TokenType } from '@/types';
import type { EffectHookEvent } from '@/types/effects';
import type { CheckOutcome } from '@/types/tableCards';
import { cn } from '@/utils/cn';
import { isUnfoundDoor } from '@/utils/doorLocks';
import { apiErrorMessage } from '@/utils/errors';
import { asSentence } from '@/utils/format';

export type OutcomeSocket = Pick<typeof socketClient, 'setTrapState' | 'showDoor' | 'disarmTrap' | 'clearStealth'>;

// Behind a wall or out of the light the players may still not see it.
const SEEN = 'No longer hidden.';
const LIGHT = { dim: 'Dim light', dark: 'Darkness, by hearing alone', blocked: 'Behind a wall' } as const;

/** One row: what it is, what can be done with it. `done`: what the line says once it is. */
function FindingRow({ lead, title, line, act, done, doneLabel, beside, run }: {
  lead: ReactNode; title: string; line?: ReactNode; /** The button's words; none: nothing to press. */ act?: { label: string; off?: boolean };
  done: string | null; doneLabel?: string; /** The button stays beside the name on a phone too. */ beside?: boolean; run?: () => Promise<boolean>;
}) {
  const [busy, setBusy] = useState(false);
  const press = async () => { setBusy(true); await run!(); setBusy(false); };
  return (
    <Row as="li" lead={lead} title={title} stack={beside ? undefined : 'phone'} data-finding
      line={done !== null ? <span role="status">{done}</span> : line}
      trailing={act && <Button variant="soft-accent" disabled={busy || done !== null || act.off} onClick={() => void press()}>{done !== null ? doneLabel : act.label}</Button>} />
  );
}

export function CheckFindings({ outcomes, socket, campaignId }: { outcomes: ReadonlyArray<CheckOutcome | undefined>; socket: OutcomeSocket; campaignId: string | undefined }) {
  const { showToast } = useToast();
  const { areas, walls, map } = useAreasOnScreen();
  const { tokens, tokensMapId } = useGameStore();
  /** What a disarm sent from here came to, by trap. */
  const [sent, setSent] = useState<Record<string, string>>({});
  /** What was shown from here: a trap of another scene is not on this screen, and no Stealth total is on any DM's. */
  const [shown, setShown] = useState<readonly string[]>([]);
  const findings = findingsOf(outcomes);
  if (findings.length === 0) return null;

  const refused = (why: string) => { showToast(asSentence(why), 'error'); return false; };
  const row = (f: Finding) => {
    if (f.kind === 'trap') {
      const area = areas.find((a) => a.id === f.areaId);
      return (
        <FindingRow key={f.key} lead={<HandoutRing icon={Bomb} />} title={area ? trapName(area) : f.name ?? 'Trap'} line="Still hidden from the players."
          act={{ label: 'Show the trap' }} done={(area ? playersHave(area) : shown.includes(f.key)) ? SEEN : null} doneLabel="Shown"
          run={async () => { const answer = await socket.setTrapState({ areaId: f.areaId, hidden: false }); if (answer.ok) setShown((was) => [...was, f.key]); return answer.ok || refused(answer.error); }} />
      );
    }
    if (f.kind === 'door') {
      const wall = map?.id === f.mapId ? walls.find((w) => w.id === f.wallId) : undefined;
      const name = map && trapDoors(walls, map).find((d) => d.id === f.wallId)?.name;
      return (
        <FindingRow key={f.key} lead={<HandoutRing icon={Search} />} title={name || 'Secret door'} line={wall ? 'Still hidden from the players.' : 'It is on another scene. Open that scene to show it.'}
          act={{ label: 'Show the door', off: !wall }} done={wall && !isUnfoundDoor(wall) ? SEEN : null} doneLabel="Shown"
          run={async () => { socket.showDoor(f.mapId, wall!); return true; }} />
      );
    }
    if (f.kind === 'creature') {
      const token = tokens[f.tokenId];
      const label = `Show ${f.name}`;
      return (
        <FindingRow key={f.key} lead={<TokenSymbolAvatar token={token} name={f.name} type={token?.type ?? TokenType.NPC} disposition={token?.disposition} className="size-10" />} title={f.name}
          line={token ? <span className="library-row-parts"><span>Stealth {f.stealth}</span>{f.light && <span>{LIGHT[f.light]}</span>}<span>{token.visible ? 'Still hiding.' : 'Still hidden from the players.'}</span></span> : 'It is on another scene. Open that scene to show it.'}
          act={{ label, off: !token || !campaignId || !tokensMapId }} beside={label.length <= 14} done={shown.includes(f.key) ? SEEN : null} doneLabel="Shown"
          run={async () => {
            // First its Stealth total, which would keep it hidden in the next comparison, surprise and search: the server refuses that
            // while the table is on another map, and then nothing is shown either.
            const answer = await socket.clearStealth(f.tokenId);
            if (!answer.ok) return refused(answer.error);
            const { patchToken } = useGameStore.getState();
            if (!token.visible) {
              patchToken(f.tokenId, { visible: true }, tokensMapId!);
              try { await api.updateToken(campaignId!, tokensMapId!, f.tokenId, { visible: true }); } catch (err) {
                patchToken(f.tokenId, { visible: false }, tokensMapId!);
                return refused(`${asSentence(apiErrorMessage(err) ?? 'Could not show the creature')} Its Stealth total is cleared already. Press ${label} again to finish.`);
              }
            }
            setShown((was) => [...was, f.key]);
            return true;
          }} />
      );
    }
    const { areaId, success, applied, setOff, disarm, problem } = f.outcome;
    const area = areas.find((a) => a.id === areaId);
    const goesOff = !success && disarm?.setsOff === true;
    const words = sent[areaId] ?? (applied || (success && area?.disabled) ? disarmWords({ disabled: success, setOff }) : null);
    return (
      <FindingRow key={f.key} beside lead={<HandoutRing icon={Bomb} />} title={trapName(area)}
        line={problem ? <span className="text-danger-ink">{asSentence(problem)}</span> : success ? 'The check is enough.' : goesOff ? 'The check fails. A failure sets it off.' : 'The check fails. The trap stays armed.'}
        act={(success || goesOff) && (disarm || words !== null) ? { label: success ? 'Disarm' : 'Set it off' } : undefined} done={words} doneLabel={success ? 'Disarmed' : setOff || goesOff ? 'Set off' : undefined}
        run={async () => {
          const answer = await socket.disarmTrap(disarm!);
          if (!answer.ok) return refused(answer.error);
          setSent((was) => ({ ...was, [areaId]: disarmWords(answer) }));
          return true;
        }} />
    );
  };
  return <RowGroup title={findings[0].kind === 'disarm' ? 'Disarm' : 'Found'} count={findings.length > 1 ? findings.length : undefined}><ul>{findings.map(row)}</ul></RowGroup>;
}

/** What a creature's Search action found, for the DM. */
export function SearchCard({ event, socket, campaignId, onClose }: { event: EffectHookEvent; socket: OutcomeSocket; campaignId: string | undefined; onClose: () => void }) {
  return (
    <PromptCard title="Search" icon={Search} lead={asSentence(event.text)} ruled
      // The card's own air over a list is part of the head's.
      row={<TargetList><div className="[--sub-above:.75rem]"><CheckFindings outcomes={[event.outcome]} socket={socket} campaignId={campaignId} /></div></TargetList>}
      primary={{ label: 'Done', onClick: onClose, soft: findingsOf([event.outcome]).length > 0 }} className={cn(PLACE, 'max-w-[36rem]')} />
  );
}
