// Added for Mistwarden on 2026-12-25.
// ============================================
// Who notices a secret door, told to the DM alone, each door a table notice as
// the trigger's card is (TriggerPrompts): asked from the door's menu
// (`door.notice`) or told unasked as a creature comes near (`door.noticed`),
// one row per character. A card goes once its door is open, found or gone.
// ============================================

import { useEffect, useState, type ReactNode } from 'react';
import { Search, ShieldCheck } from 'lucide-react';
import type socketClient from '@/services/socket';
import { useGameStore } from '@/stores/gameStore';
import type { DoorNoticedEvent, DoorNoticer, WallSegment } from '@/types/walls';
import { TableNotice } from '@/components/campaign/DeathSaveTurnNotice';
import CombatantPicture, { tokenPictureEntry } from '@/components/campaign/CombatantPicture';
import { ICON_ON_CAPS_16 } from '@/components/ui/DcPart';
import { What, Who } from '@/components/ui/FeedLine';
import PromptCard from '@/components/ui/PromptCard';
import { Row } from '@/components/ui/Row';
import { isUnfoundDoor } from '@/utils/doorLocks';
import { asSentence } from '@/utils/format';

const OUTCOME = { yes: ['Notices', 'text-success-ink'], no: ['Misses it', 'text-ink-muted'], open: ['Unclear', 'text-warning-ink'] } as const;

// shortcut: the traps' notice has the same row (map/TrapNotices.tsx, on its way in a pull request of its own); share one once both are in.
/** One character against the door: whether it notices, then what that was read from. */
function NoticerRow({ character: c }: { character: DoorNoticer }) {
  const token = useGameStore((s) => s.tokens[c.tokenId]);
  const [word, ink] = OUTCOME[c.notices === null ? 'open' : c.notices ? 'yes' : 'no'];
  const parts: ReactNode[] = [
    c.passive === null ? 'No passive Perception' : `Passive ${c.passive}`,
    ...(c.light === 'clear' ? [] : [c.light === 'dim' ? 'Dim light' : 'Darkness']),
    ...(c.reasons ?? []),
    `${c.distanceFt} ft`,
    ...(c.inSight ? [] : ['Behind a wall']),
  ];
  return (
    <Row
      as="li"
      lead={token && <CombatantPicture entry={tokenPictureEntry(token)} token={token} down={false} slot decorative />}
      title={<span className="text-brand-ink">{c.name}</span>}
      line={<span className="library-row-parts">{parts.map((part, i) => <span key={i}>{part}</span>)}</span>}
      trailing={<span className={`text-sm font-bold ${ink}`}>{word}</span>}
    />
  );
}

export function DoorNoticeCard({ findDc, characters, unasked = false, onClose }: {
  /** Null: none is set. */
  findDc: number | null;
  characters: readonly DoorNoticer[];
  /** Told as a creature came near, not asked for. */
  unasked?: boolean;
  onClose: () => void;
}) {
  const [first] = characters;
  return (
    <PromptCard
      title="Secret door"
      icon={Search}
      aria-label="Who notices the secret door"
      lead={unasked && characters.length === 1
        ? <><Who>{first.name}</Who> {first.notices ? 'notices' : 'may notice'} a <What>secret door</What>.</>
        : <>Who notices the <What>secret door</What> in passing.</>}
      note={findDc === null ? 'It has no DC to find it.'
        : <span className="whitespace-nowrap"><ShieldCheck aria-hidden="true" className={`mr-1 inline-block size-4 text-ink-secondary ${ICON_ON_CAPS_16}`} />{`DC ${findDc}`}</span>}
      leadAir
      row={characters.length > 0 ? characters.map((c) => <NoticerRow key={c.tokenId} character={c} />) : undefined}
      primary={{ label: 'Done', onClick: onClose }}
    >
      <p className="hint text-sm text-ink-muted">{characters.length === 0 ? 'No character is on this map.' : 'The players are told nothing. Take Secret off the door to show it to them.'}</p>
    </PromptCard>
  );
}

type Notice = DoorNoticedEvent & { unasked: boolean };
type Socket = Pick<typeof socketClient, 'noticeDoor' | 'onDoorNoticed' | 'off'>;

export function useDoorNotices({ socket, isGM, mapId, walls, away, say }: {
  socket: Socket | null | undefined;
  isGM: boolean;
  mapId: string | undefined;
  walls: readonly WallSegment[];
  /** Kept, but not shown (the player preview). */
  away: boolean;
  say: (message: string, type: 'error') => void;
}): { ask: (door: WallSegment) => Promise<void>; cards: ReactNode } {
  const [notices, setNotices] = useState<Notice[]>([]);

  useEffect(() => {
    if (!socket || !isGM) return;
    // A second creature joins its door's card, and one told of again takes its own row's place.
    const noticed = (event: DoorNoticedEvent) => setNotices((list) => {
      const now = list.find((n) => n.wallId === event.wallId && n.mapId === event.mapId);
      if (!now) return [...list, { ...event, unasked: true }];
      const again = new Set(event.characters.map((c) => c.tokenId));
      return list.map((n) => (n === now ? { ...n, characters: [...n.characters.filter((c) => !again.has(c.tokenId)), ...event.characters] } : n));
    });
    socket.onDoorNoticed(noticed);
    return () => { socket.off('door.noticed', noticed); };
  }, [socket, isGM]);

  const ask = async (door: WallSegment) => {
    if (!socket || !mapId) return;
    const answer = await socket.noticeDoor(mapId, door.id);
    if (!answer.ok) return say(asSentence(answer.error), 'error');
    const { wallId, characters } = answer;
    setNotices((list) => [...list.filter((n) => n.wallId !== wallId), { mapId: answer.mapId, wallId, characters, unasked: false }]);
  };

  // Of the map on screen, while its door is still one the players have as a wall.
  const shown = isGM && !away ? notices.flatMap((n) => {
    const door = n.mapId === mapId ? walls.find((w) => w.id === n.wallId) : undefined;
    return door && isUnfoundDoor(door) ? [{ ...n, door }] : [];
  }) : [];
  return {
    ask,
    cards: shown.map(({ door, wallId, characters, unasked }) => (
      <TableNotice key={wallId} data-door-notice>
        <DoorNoticeCard findDc={door.findDc ?? null} characters={characters} unasked={unasked} onClose={() => setNotices((list) => list.filter((n) => n.wallId !== wallId))} />
      </TableNotice>
    )),
  };
}
