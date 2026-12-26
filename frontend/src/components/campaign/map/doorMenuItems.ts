// ============================================
// The door menu as data: what a right-click or a long-press on a door offers
// a viewer, for a door the map offers them (map/doorAccess.ts). The GM opens,
// closes, locks and unlocks; anyone else opens and closes, and reads that a
// locked door is locked.
//
// Pure: no React, no DOM.
// ============================================

import { DoorClosed, DoorOpen, Eye, Lock, LockOpen, WandSparkles } from 'lucide-react';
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
  };
}

export function doorMenuItems(door: WallSegment, ctx: DoorMenuContext): MenuItem[] {
  const isGM = ctx.role === CampaignRole.GM;
  const set = (type: WallType) => () => ctx.actions.setType(door, type);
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
  if (!isGM && door.type === 'door-locked') items.push({ kind: 'text', id: 'locked', label: 'This door is locked.' });
  return items;
}
