// Added for Mistwarden on 2026-12-26.
// ============================================
// What the DM is told of traps, each a table notice as the trigger's card is
// (TriggerPrompts): who notices one, asked from the trap's card
// (`trap.notice`) or told unasked as a creature comes near (`trap.noticed`),
// one row per character, and what Find Traps senses (`trap.sense`), a line to
// read out over the traps in range. The DM's alone: the server tells nobody
// else, and the page mounts none of it for a player.
// ============================================

import { cn } from '@/utils/cn';
import { VALUE_WORD } from '@/components/ui/AbilityWord';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Search, ShieldCheck } from 'lucide-react';
import { useOptionalWebSocket, useWebSocket } from '@/contexts/WebSocketContext';
import { useToast } from '@/contexts/ToastContext';
import { useGameStore } from '@/stores/gameStore';
import type { Token } from '@/types';
import type { MapArea, TrapCharacter, TrapNoticedEvent, TrapSenseAck } from '@/types/areas';
import AskCheckDialog from '@/components/campaign/AskCheckDialog';
import { TableNotice } from '@/components/campaign/DeathSaveTurnNotice';
import CombatantPicture, { tokenPictureEntry } from '@/components/campaign/CombatantPicture';
import PromptCard from '@/components/ui/PromptCard';
import { ICON_ON_CAPS_16 } from '@/components/ui/DcPart';
import { What, Who } from '@/components/ui/FeedLine';
import { Row } from '@/components/ui/Row';
import { trapChecks } from '@/utils/rules/traps';
import { tokenDisplayName } from '@/utils/tokenDisplayName';
import { playersHave, trapName } from './areaWords';
import { isBurningSide } from './spellWalls';
import { PartsLine } from '@/components/ui/TermParts';
import RuleText from '@/components/ui/RuleText';
import { symbolPart } from '@/components/ui/nameSymbol';

/** "[shield] DC 15", as the damage and save cards say a DC. */
export const TrapDc = ({ dc }: { dc: number }) => <span className={cn('whitespace-nowrap', VALUE_WORD)}><ShieldCheck aria-hidden="true" className={`mr-1 inline-block size-4 ${ICON_ON_CAPS_16}`} />DC {dc}</span>;

const Parts = ({ parts }: { parts: ReactNode[] }) => <span className="library-row-parts">{parts.map((part, i) => <span key={i}>{part}</span>)}</span>;

const OUTCOME = { yes: ['Notices', 'text-success-ink'], no: ['Misses it', 'text-ink-muted'], open: ['Unclear', 'text-warning-ink'] } as const;

/** One character against the trap: whether it notices, then what that was read from. */
function CharacterRow({ character: c }: { character: TrapCharacter }) {
  const token = useGameStore((s) => s.tokens[c.tokenId]);
  const [word, ink] = OUTCOME[c.notices === null ? 'open' : c.notices ? 'yes' : 'no'];
  return (
    <Row
      as="li"
      lead={token && <CombatantPicture entry={tokenPictureEntry(token)} token={token} down={false} slot decorative />}
      title={c.name}
      line={<Parts parts={[
        c.passive === null ? 'No passive Perception' : `Passive ${c.passive}`,
        ...(c.light === 'clear' ? [] : [c.light === 'dim' ? 'Dim light' : 'Darkness']),
        ...(c.reasons ?? []),
        <RuleText key="d" text={`${c.distanceFt} ft`} />,
        ...(c.inSight ? [] : ['Behind a wall']),
      ]} />}
      trailing={<span className={`text-sm font-bold ${ink}`}>{word}</span>}
    />
  );
}

/** Who notices a trap, one row per character. */
export function TrapNoticeCard({ name, detectDc, magical, characters, unasked = false, onAsk, onClose }: {
  name: string; detectDc?: number | null; magical?: boolean | null; characters: readonly TrapCharacter[];
  /** Told as a creature came near, not asked for. */ unasked?: boolean;
  /** Asks a creature's player to disarm it; absent where it has no DC for that. */ onAsk?: (tokenId: string) => void; onClose: () => void;
}) {
  const [first] = characters;
  const finder = characters.find((c) => c.notices) ?? characters.find((c) => c.notices === null);
  return (
    <PromptCard
      title="Trap"
      icon={Search}
      aria-label={`Who notices ${name}`}
      lead={unasked && characters.length === 1
        ? <><Who>{first.name}</Who> {first.notices ? 'notices' : 'may notice'} <What>{name}</What>.</>
        : <>Who notices <What>{name}</What> in passing.</>}
      note={detectDc === undefined ? undefined : detectDc === null ? 'It has no DC to notice it.' : <TrapDc dc={detectDc} />}
      leadAir
      row={characters.length > 0 ? characters.map((c) => <CharacterRow key={c.tokenId} character={c} />) : undefined}
      primary={{ label: 'Done', onClick: onClose, soft: onAsk && finder ? true : undefined }}
      secondary={onAsk && finder && { label: 'Ask the player', onClick: () => onAsk(finder.tokenId) }}
    >
      {characters.length === 0
        ? <p className="hint text-sm text-ink-muted">No character is on this scene.</p>
        : <PartsLine spoken className="hint text-ink-muted" parts={trapChecks(magical).map((check, i) => (i ? check : `Checks: ${check}`))} />}
    </PromptCard>
  );
}

/** The unasked reports, one card per trap; a second creature joins its card, and one reported again takes its own row's place. */
export function TableTrapNotices({ away = false }: { /** Kept, but not shown (the player preview). */ away?: boolean }) {
  const { socket } = useWebSocket();
  const [notices, setNotices] = useState<TrapNoticedEvent[]>([]);
  const [disarm, setDisarm] = useState<{ areaId: string; tokenId: string } | null>(null);
  // The areas as this page was sent them: a notice carries the trap's id alone.
  const [areas, setAreas] = useState<ReadonlyMap<string, MapArea>>(new Map());
  const areasNow = useRef(areas);
  useEffect(() => { areasNow.current = areas; });
  useEffect(() => {
    const drop = (gone: (n: TrapNoticedEvent) => boolean) => setNotices((list) => (list.some(gone) ? list.filter((n) => !gone(n)) : list));
    const noticed = (event: TrapNoticedEvent) => setNotices((list) => {
      const now = list.find((n) => n.areaId === event.areaId);
      if (!now) return [...list, event];
      const again = new Set(event.characters.map((c) => c.tokenId));
      return list.map((n) => (n === now ? { ...n, characters: [...n.characters.filter((c) => !again.has(c.tokenId)), ...event.characters] } : n));
    });
    const state = ({ mapId, areas: sent }: { mapId: string; areas: MapArea[] }) => {
      const now = new Map(sent.map((a) => [a.id, a]));
      setAreas(now);
      // Found, disabled or gone since, here or on another DM's page: nothing is left to tell.
      drop((n) => n.mapId === mapId && (!now.has(n.areaId) || playersHave(now.get(n.areaId)!) || now.get(n.areaId)!.disabled === true));
    };
    const added = ({ area }: { area: MapArea }) => setAreas((map) => new Map(map).set(area.id, area));
    const removed = ({ areaId }: { areaId: string }) => drop((n) => n.areaId === areaId);
    // Every area of the map, or one member's own: a trap whose author is not known here stays with those.
    const cleared = ({ mapId, authorId }: { mapId: string; authorId?: string }) => drop((n) => n.mapId === mapId && (authorId === undefined || areasNow.current.get(n.areaId)?.authorId === authorId));
    socket.onTrapNoticed(noticed);
    socket.onAreasState(state);
    socket.onAreaAdded(added);
    socket.onAreaRemoved(removed);
    socket.onAreasCleared(cleared);
    return () => {
      socket.off('trap.noticed', noticed);
      socket.off('areas:state', state);
      socket.off('area:added', added);
      socket.off('area:removed', removed);
      socket.off('areas:cleared', cleared);
    };
  }, [socket]);
  if (away) return null;
  return (
    <>
      {notices.map((n) => {
        const area = areas.get(n.areaId);
        return (
          <TableNotice key={n.areaId} data-trap-card>
            <TrapNoticeCard name={trapName(area)} detectDc={area?.detectDc} magical={area?.magical} characters={n.characters} unasked onAsk={typeof area?.disableDc === 'number' ? (tokenId) => setDisarm({ areaId: n.areaId, tokenId }) : undefined} onClose={() => setNotices((list) => list.filter((x) => x.areaId !== n.areaId))} />
          </TableNotice>
        );
      })}
      {disarm && <AskCheckDialog disarm={disarm} onClose={() => setDisarm(null)} />}
    </>
  );
}

/** What Find Traps senses: the line to read out, then the traps in range for the DM's own eyes. */
export function TrapSenseCard({ casterName, sensed, areas, onClose }: { casterName: string; sensed: Extract<TrapSenseAck, { ok: true }>; areas: readonly MapArea[]; onClose: () => void }) {
  return (
    <PromptCard
      title="Sense traps"
      icon={Search}
      lead={sensed.line}
      note={sensed.traps.length > 0 ? 'Read this line out. The traps below are for you alone.' : 'Read this line out.'}
      leadAir
      row={sensed.traps.length > 0 ? sensed.traps.map((t) => (
        <Row as="li" key={t.areaId} title={trapName(areas.find((a) => a.id === t.areaId))} line={<Parts parts={[symbolPart(t.nature.replace(/ damage$/, ''), t.nature.charAt(0).toUpperCase() + t.nature.slice(1)), <RuleText key="d" text={`${t.distanceFt} ft`} />]} />} />
      )) : undefined}
      primary={{ label: 'Done', onClick: onClose }}
    >
      <p className="hint text-sm text-ink-muted">Find Traps, cast by {casterName}. <RuleText text={'It reaches 120\u00a0ft and stops at walls.'} /></p>
    </PromptCard>
  );
}

/** Asks what this creature senses and shows it; a refusal is said and closes it. */
export function TrapSenseNotice({ token, areas, onClose }: { token: Token; areas: readonly MapArea[]; onClose: () => void }) {
  const socket = useOptionalWebSocket()?.socket;
  const { showToast } = useToast();
  const [sensed, setSensed] = useState<Extract<TrapSenseAck, { ok: true }> | null>(null);
  const said = useRef({ showToast, onClose });
  useEffect(() => { said.current = { showToast, onClose }; });
  useEffect(() => {
    if (!socket) return;
    let live = true;
    void socket.senseTraps(token.id).then((answer) => {
      if (!live) return;
      if (answer.ok) setSensed(answer);
      else { said.current.showToast(answer.error, 'error'); said.current.onClose(); }
    });
    return () => { live = false; };
  }, [socket, token.id]);
  if (!sensed) return null;
  return (
    <TableNotice data-trap-card>
      <TrapSenseCard casterName={tokenDisplayName(token)} sensed={sensed} areas={areas.filter((a) => !isBurningSide(a))} onClose={onClose} />
    </TableNotice>
  );
}
