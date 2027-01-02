// Added for Mistwarden on 2026-12-05.
/**
 * The sound of a roll on this screen: every knock of the dice thrown over the
 * map (hits.ts), or a short rattle where none are. Off unless this device
 * turned it on (Display on this device › Dice sound).
 *
 * Synthesised with the Web Audio API, so there is no audio file to ship or
 * license. iOS only lets a page make sound once a tap or key has unlocked its
 * AudioContext, so the context is made or resumed only from a gesture
 * (`unlockDiceSound`, which DiceOverlay listens for); a roll never creates
 * one. Web Audio follows the device's silent switch and volume as it is.
 */

import { optionalStorage } from '@/utils/optionalStorage';
import { soundThrow } from './hits';
import type { Throw } from './throw';
import type { Show } from './timeline';

export const DICE_SOUND_KEY = 'mistwarden.diceSound';

/** This device's choice; off unless it was turned on. */
export const diceSoundOn = (): boolean => optionalStorage.getItem(DICE_SOUND_KEY) === 'on';

export function setDiceSound(on: boolean): void {
  optionalStorage.setItem(DICE_SOUND_KEY, on ? 'on' : 'off');
  // The toggle itself is a gesture: unlock now, so the next roll is heard.
  unlockDiceSound();
}

/** Rolls closer together than this make one rattle. */
export const DICE_SOUND_GAP_MS = 150;

let ctx: AudioContext | null = null;
let lastAt = -Infinity;

/** Make or resume the context. Call only from a user gesture (iOS). */
export function unlockDiceSound(): void {
  if (!diceSoundOn() || ctx?.state === 'running') return;
  try {
    ctx ??= new AudioContext();
    if (ctx.state !== 'running') void ctx.resume().catch(() => {});
  } catch {
    // No Web Audio here: stay silent.
    ctx = null;
  }
}

/** The context where a roll may sound now: the setting is on, the tab visible, audio unlocked, and no other roll just before. */
function ready(now: number): AudioContext | null {
  if (!diceSoundOn() || document.visibilityState !== 'visible' || ctx?.state !== 'running') return null;
  if (now - lastAt < DICE_SOUND_GAP_MS) return null;
  lastAt = now;
  return ctx;
}

/** One rattle for a roll that is not thrown over the map. */
export function playDiceSound(now = Date.now()): boolean {
  const audio = ready(now);
  if (!audio) return false;
  try {
    rattle(audio);
    return true;
  } catch {
    return false;
  }
}

/** The knocks of a throw as it is drawn; returns what stops them. */
export function playThrowSound(thrown: Throw, { mood }: Show, now = Date.now()): () => void {
  const audio = ready(now);
  return audio ? soundThrow(audio, audio.destination, thrown, mood, Math.random, audio.currentTime) : () => {};
}

/** Four to six short noise clicks with small random gaps, about 0.3–0.45 s, as one buffer. */
function rattle(audio: AudioContext): void {
  const rate = audio.sampleRate;
  const buffer = audio.createBuffer(1, Math.ceil(rate * 0.45), rate);
  const data = buffer.getChannelData(0);
  const clicks = 4 + Math.floor(Math.random() * 3);
  let at = 0;
  for (let i = 0; i < clicks && at < data.length; i++) {
    const length = Math.floor(rate * (0.012 + Math.random() * 0.02));
    const peak = 0.5 + Math.random() * 0.5;
    for (let s = 0; s < length && at + s < data.length; s++) {
      data[at + s] = (Math.random() * 2 - 1) * peak * Math.exp((-6 * s) / length);
    }
    at += length + Math.floor(rate * (0.03 + Math.random() * 0.06));
  }
  const source = audio.createBufferSource();
  source.buffer = buffer;
  const filter = audio.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = 2500 + Math.random() * 1500;
  filter.Q.value = 1.2;
  const gain = audio.createGain();
  gain.gain.value = 0.08;
  source.connect(filter);
  filter.connect(gain);
  gain.connect(audio.destination);
  source.start();
}
