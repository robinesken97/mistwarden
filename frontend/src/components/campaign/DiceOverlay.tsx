// Added for Mistwarden on 2026-11-27.
/**
 * Every roll the table sees is thrown over the map, turns to the viewer and
 * goes into the log (src/dice); the log's figures wait for it. Each device picks 3D, simple or off in
 * its display settings (DisplaySettings.tsx); the choice stays on that
 * device. A roll this viewer may not see is never drawn, exactly as the Dice
 * tab decides.
 */

import { useEffect, useRef } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { useCampaign } from '@/contexts/CampaignContext';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { createDiceLayer } from '@/dice/layer';
import { parseDiceMode, type DiceMode } from '@/dice/mode';
import { useRollingDice } from '@/dice/rolling';
import { playDiceSound, playThrowSound, unlockDiceSound } from '@/dice/sound';
import { rollKey } from '@/utils/diceLog';
import { diceLogOnScreen } from '@/utils/diceLogOnScreen';
import { optionalStorage } from '@/utils/optionalStorage';
import { mayDisplayRoll } from '@/utils/secretRolls';
import type { DiceRolledEvent } from '@/types';
import '@/styles/dice.css';

export const DICE_MODE_KEY = 'mistwarden.diceMode';

/** This device's choice: 3D unless it chose otherwise. */
export const diceMode = (): DiceMode => parseDiceMode(optionalStorage.getItem(DICE_MODE_KEY));

/** The roller's own dice are amber, everyone else's lavender: the lantern's two colours. */
const OWN = '#e0a458';
const OTHERS = '#baafe6';

/** The free map beside the log, where the dice fall; all of it where the log leaves less than a throw needs. */
function freeMap() {
  const right = (diceLogOnScreen() && logList()?.closest('section')?.getBoundingClientRect().right) || 0;
  return { x: window.innerWidth - right > 420 ? (right + window.innerWidth) / 2 : window.innerWidth / 2, y: window.innerHeight / 2 };
}
const logList = () => document.querySelector<HTMLElement>('[data-log-scroll]');

/** Where a roll goes at the end: `row`, its own in the log, else the newest one there; the tab's button while the log is shut. */
function goalOf(row: HTMLElement | null): HTMLElement | null {
  if (!diceLogOnScreen()) return document.getElementById('session-tab-log');
  return row?.isConnected ? row : [...(logList()?.querySelectorAll<HTMLElement>('[data-log-row]') ?? [])].pop() ?? null;
}
function middleOf(goal: HTMLElement | null) {
  const box = goal?.getBoundingClientRect();
  if (!box) return { x: 0, y: window.innerHeight / 2 };
  // A row scrolled out of the list is met at the list's edge.
  const list = goal?.closest('[data-log-scroll]')?.getBoundingClientRect() ?? box;
  return { x: box.left + box.width / 2, y: Math.min(list.bottom, Math.max(list.top, box.top + box.height / 2)) };
}
/** The dice are in: what they went into lights up once. */
const lightUp = (el: HTMLElement | null) => void el?.animate?.([0, 0.3, 0].map((a, i) => ({ boxShadow: `inset 0 0 0 200px rgb(var(--rgb-accent) / ${a})`, offset: [0, 0.22, 1][i] })), { duration: 620, easing: 'ease-out' });

export default function DiceOverlay() {
  const host = useRef<HTMLDivElement>(null);
  const { socket } = useWebSocket();
  const { user } = useAuth();
  const { userRole } = useCampaign();

  useEffect(() => {
    if (!socket || !host.current) return;
    let row: HTMLElement | null = null, goal: HTMLElement | null = null;
    const layer = createDiceLayer({
      mode: diceMode,
      center: freeMap,
      target: () => middleOf((goal = goalOf(row))),
      arrived: () => lightUp(goal),
      rolling: (key) => {
        // The row that waited for them is the one they go into.
        row = key ? null : logList()?.querySelector<HTMLElement>('[data-late]') ?? null;
        useRollingDice.setState({ key });
      },
      sound: playThrowSound,
    });
    host.current.appendChild(layer.el);
    const onRolled = (roll: DiceRolledEvent) => {
      if (!mayDisplayRoll(roll, user?.id, userRole === 'GM')) return;
      const color = roll.userId && roll.userId === user?.id ? OWN : OTHERS;
      // Rolls without an id (made while the session is paused) throw the same on every screen by what they are.
      if (!layer.play(roll.breakdown, roll.id ?? `${roll.timestamp}${roll.expression}`, rollKey(roll), color)) playDiceSound();
    };
    socket.onDiceRolled(onRolled);
    // Mistwarden, 2026-12-05: the dice sound's AudioContext may only start from a gesture (iOS).
    // A touch's pointerdown is no user activation, its pointerup is; capture so nothing below can swallow them.
    const gestures = ['pointerdown', 'pointerup', 'keydown'] as const;
    gestures.forEach((type) => document.addEventListener(type, unlockDiceSound, true));
    return () => {
      gestures.forEach((type) => document.removeEventListener(type, unlockDiceSound, true));
      socket.off('dice.rolled', onRolled);
      layer.destroy();
    };
  }, [socket, user?.id, userRole]);

  return <div ref={host} className="fixed inset-0 z-[45] pointer-events-none" aria-hidden="true" />;
}

/** Mistwarden, 2026-11-27: how this device draws fog: drifting mist, still mist, or flat as before. */
export const FOG_MIST_MODES = ['mist', 'still', 'flat'] as const;
export type FogMistMode = (typeof FOG_MIST_MODES)[number];
export const FOG_MIST_KEY = 'mistwarden.fogMist';
/** Sent when this device's choice changes, so the map redraws without a reload. */
export const FOG_MIST_EVENT = 'mistwarden:fogmist';
export const fogMistMode = (): FogMistMode => {
  const value = optionalStorage.getItem(FOG_MIST_KEY);
  return FOG_MIST_MODES.some((m) => m === value) ? (value as FogMistMode) : 'mist';
};
