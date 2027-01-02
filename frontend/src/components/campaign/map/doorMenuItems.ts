// ============================================
// The door menu as data: what a right-click or a long-press on a door offers
// a viewer, for a door the map offers them (map/doorAccess.ts). The GM opens,
// closes, locks and unlocks; anyone else opens and closes, and reads that a
// locked door is locked; a player may also force a shut door or pick it.
//
// Pure: no React, no DOM.
// ============================================

import { DoorClosed, DoorOpen, Eye, Hammer, KeyRound, Lock, LockOpen, SlidersHorizontal, WandSparkles } from 'lucide-react';
import socketClient from '@/services/socket';
import { CampaignRole } from '@/types';
import type { WallSegment, WallType } from '@/types/walls';
import type { MenuItem } from '@/components/ui/menu';
import { isUnfoundDoor } from '@/utils/doorLocks';

export interface DoorMenuContext {
  /** The viewer's role in the campaign; null until it is known. */
  role: CampaignRole | null;
  actions: {
    /** Makes the door `type`, for everyone. */
    setType: (door: WallSegment, type: WallType) => void;
    knock: (door: WallSegment) => void;
    /** Asks who would notice this secret door in passing (map/DoorNotices.tsx). */
    notice?: (door: WallSegment) => void;
    /** Opens the DM tools' Walls tab with this door chosen: its DCs, Arcane Lock, Stuck and Secret. */
    lockSettings?: (door: WallSegment) => void;
    /** A player forces or picks the door (`door.try`); the socket's own where unset. */
    tryDoor?: (door: WallSegment, how: 'force' | 'pick') => void;
  };
}

export function doorMenuItems(door: WallSegment, ctx: DoorMenuContext): MenuItem[] {
  const isGM = ctx.role === CampaignRole.GM;
  const set = (type: WallType) => () => ctx.actions.setType(door, type);
  // At 0 hit points: it stands open until the DM mends it, so nobody shuts, locks or forces it.
  if (door.broken) {
    return [
      { kind: 'heading', id: 'state', label: 'Broken', icon: DoorOpen },
      ...(isGM ? [{ kind: 'command' as const, id: 'mend', label: 'Mend it', icon: Hammer, run: set('door-closed') }] : [{ kind: 'text' as const, id: 'broken', label: 'It stands open until the DM mends it.' }]),
    ];
  }
  const items: MenuItem[] = [{
    kind: 'heading',
    id: 'state',
    label: door.type === 'door-closed' ? 'Closed Door' : door.type === 'door-open' ? 'Open Door' : 'Locked Door',
    icon: door.type === 'door-closed' ? DoorClosed : door.type === 'door-open' ? DoorOpen : Lock,
  }];

  if (door.type === 'door-closed') items.push({ kind: 'command', id: 'open', label: 'Open Door', icon: DoorOpen, run: set('door-open') });
  if (door.type === 'door-open') items.push({ kind: 'command', id: 'close', label: 'Close Door', icon: DoorClosed, run: set('door-closed') });
  if (isGM && door.type !== 'door-locked') items.push({ kind: 'command', id: 'lock', label: 'Lock Door', icon: Lock, run: set('door-locked') });
  if (isGM && door.type === 'door-locked') items.push({ kind: 'command', id: 'unlock', label: 'Unlock Door', icon: LockOpen, run: set('door-closed') });
  // Knock cast by hand: on a door that is locked, or shut and held by an Arcane Lock that is not suppressed (backend doorLocks.ts).
  if (isGM && (door.type === 'door-locked' || (door.type === 'door-closed' && door.arcaneLock && !door.lockSuppressedRounds))) {
    items.push({ kind: 'command', id: 'knock', label: 'Knock', icon: WandSparkles, run: () => ctx.actions.knock(door) });
  }
  if (isGM && isUnfoundDoor(door)) items.push({ kind: 'command', id: 'notice', label: 'Who notices?', icon: Eye, run: () => ctx.actions.notice?.(door) });
  const { lockSettings } = ctx.actions;
  if (isGM && lockSettings) items.push({ kind: 'command', id: 'lock-settings', label: 'Lock and secret', icon: SlidersHorizontal, run: () => lockSettings(door) });
  // A player is sent a locked door as a closed one, so any shut door offers both: the server says where there is no lock.
  if (ctx.role === CampaignRole.PLAYER && door.type !== 'door-open') {
    const attempt = (how: 'force' | 'pick') => () => (ctx.actions.tryDoor ?? ((d, h) => void socketClient.tryDoor(d.id, h)))(door, how);
    items.push({ kind: 'command', id: 'force', label: 'Force it', icon: Hammer, run: attempt('force') });
    items.push({ kind: 'command', id: 'pick', label: 'Pick the lock', icon: KeyRound, run: attempt('pick') });
  }
  if (!isGM && door.type === 'door-locked') items.push({ kind: 'text', id: 'locked', label: 'This door is locked.' });
  return items;
}
