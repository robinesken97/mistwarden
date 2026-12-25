// Added for Mistwarden on 2026-12-25.
/**
 * The one choice of targets at the table: an action was pressed in a sheet or a creature's block, its targets are marked on
 * the map or in a list, then it is sent. The sheet, the map and the panel's foot bar are far apart, so it is held here.
 *
 * It holds token ids only, never a name: who is drawn for this viewer says what may be read of them. What a press can send
 * is components/sheet/target/request.ts, what the map says of a target components/sheet/target/reach.ts.
 */

import type { ReactNode } from 'react';
import { create } from 'zustand';
import type { HitAsk } from '@/components/sheet/target/request';
import type { AreaSpec } from '@/utils/areaGeometry';
import type { RollMode } from '@/utils/rollModes';
import type { SpellArea } from '@/types/spells';

/** `area`: its shape and size, for the map's area tool. */
export type TargetNeed = { kind: 'one' } | { kind: 'several'; max: number } | { kind: 'rays'; count: number } | { kind: 'area'; area: SpellArea };

/** How a choice is sent besides its targets. `mode`: picked by hand. `anyway`: the server's refusal that allows it was answered with yes. */
export interface SendHow { mode?: RollMode; anyway?: true }

/** What came of sending. `anyway`: the same may be sent again with it. `plain`: no event can say it for this target, today's plain roll takes its place. */
export type Sent = { ok: true; eventIds: string[]; warning?: string } | { ok: false; error: string; anyway?: true; plain?: true };

export interface TargetChoice {
  mapId: string;
  actorTokenId: string;
  secret: boolean;
  /** `key` marks the pressed row. */
  /** `ask`: what is still to be asked once it has hit (Divine Smite). */
  source: { key: string; name: string; symbol: ReactNode; ask?: HitAsk };
  need: TargetNeed;
  /** Null: no reach is judged. */
  reachFt: { near: number; far?: number } | null;
  /** The own token may be pressed. */
  self: boolean;
  /** Only where a d20 is rolled: the mode the segments start at. */
  mode?: RollMode;
  send: (targets: string[], area?: AreaSpec, how?: SendHow) => Promise<Sent>;
  /** Today's plain roll; null where there is none. */
  without: (() => void) | null;
}

/** What was sent last, until it is put away: the bar reads its events from combatEventsStore by id. */
export interface TargetResult {
  source: TargetChoice['source'];
  actorTokenId: string;
  targets: string[];
  eventIds: string[];
  warning?: string;
}

interface TargetState {
  choice: TargetChoice | null;
  /** The marked tokens in the order they were pressed; for rays one entry a ray, the same token as often as it was named. */
  marks: string[];
  area: AreaSpec | null;
  /** The mode picked by hand; null while the app's stands. */
  picked: RollMode | null;
  /** Sent and not answered: nothing can be marked. */
  sending: boolean;
  /** Said in the bar, in the server's words. With `anyway` the same can be sent again. It may outlive its choice. */
  refusal: { text: string; anyway: boolean } | null;
  result: TargetResult | null;
  /** The one target of the last action sent, for "again". */
  last: { mapId: string; actorTokenId: string; key: string; target: string } | null;
  /** The tokens drawn for this viewer (tableSeen); null until the map has said. No other can be marked, from whatever list. */
  drawn: ReadonlySet<string> | null;
}

const EMPTY = { choice: null, marks: [], area: null, picked: null, sending: false, refusal: null } satisfies Partial<TargetState>;

export const useTargets = create<TargetState>(() => ({ ...EMPTY, result: null, last: null, drawn: null }));

const { getState: get, setState: set } = useTargets;

/** Said after an action whose plain roll was made in place of an event. */
export const WITHOUT_TARGET = 'Rolled without a target.';

/** An action was pressed: it replaces the choice and puts the last result away. The same row pressed again ends its choice. */
export function chooseTargets(choice: TargetChoice): void {
  const now = get().choice;
  if (now?.source.key === choice.source.key && now.actorTokenId === choice.actorTokenId) return cancelTargets();
  set({ ...EMPTY, choice, result: null });
}

/** End the choice, nothing sent or spent (X, Escape). One sent already goes on. */
export const cancelTargets = (): void => set(EMPTY);

/** Put the result and what was said away (X, Escape, the end of the turn). */
export const clearTargetResult = (): void => set({ result: null, refusal: null });

/** The mode picked in the segments; null gives it back to the app. */
export const pickTargetMode = (picked: RollMode | null): void => set({ picked });

/** Whether the choice can be sent as it stands. */
export function targetsComplete({ choice, marks, area }: Pick<TargetState, 'choice' | 'marks' | 'area'>): boolean {
  switch (choice?.need.kind) {
    case 'one': return marks.length === 1;
    case 'several': return marks.length > 0;
    case 'rays': return marks.length === choice.need.count;
    case 'area': return area !== null;
    default: return false;
  }
}

/** A creature was pressed, on the map or in the list: one target is sent at once, of several it is marked or unmarked, for rays it takes one more. */
export function pressTarget(tokenId: string): void {
  const { choice, marks, sending, drawn } = get();
  if (!choice || sending || (tokenId === choice.actorTokenId && !choice.self) || (drawn && !drawn.has(tokenId))) return;
  const { need } = choice;
  if (need.kind === 'one') {
    set({ marks: [tokenId], refusal: null });
    void sendTargets();
  } else if (need.kind === 'several') {
    const on = marks.includes(tokenId);
    if (on || marks.length < need.max) set({ marks: on ? marks.filter((id) => id !== tokenId) : [...marks, tokenId], refusal: null });
  } else if (need.kind === 'rays' && marks.length < need.count) set({ marks: [...marks, tokenId], refusal: null });
}

/** Whether a press on a creature takes it now: an open choice of creatures, not of an area. */
export const takesCreatures = ({ choice }: Pick<TargetState, 'choice'>): boolean => choice !== null && choice.need.kind !== 'area';

/** Escape: the question or the result goes first, then the marks, then the choice. False when there was nothing to let go. */
export function escapeTargets(): boolean {
  const { choice, marks, sending, refusal, result } = get();
  if (refusal || result) clearTargetResult();
  else if (marks.length > 0 && !sending) set({ marks: [] });
  else if (choice) cancelTargets();
  else return false;
  return true;
}

/** Take back one ray, by its place in `marks`. */
export function takeBackRay(index: number): void {
  const { marks, sending } = get();
  if (!sending) set({ marks: marks.filter((_, i) => i !== index), refusal: null });
}

/** How many may be marked now, a higher or lower slot picked in the bar: marks past it go. */
export function changeTargetCount(count: number): void {
  const { choice, marks, sending } = get();
  if (!choice || sending || (choice.need.kind !== 'several' && choice.need.kind !== 'rays')) return;
  set({ choice: { ...choice, need: choice.need.kind === 'rays' ? { kind: 'rays', count } : { kind: 'several', max: count } }, marks: marks.slice(0, count), refusal: null });
}

/** The area was placed on the map: it is sent at once, whoever is in it. */
export function placeTargetArea(area: AreaSpec): void {
  const { choice, sending } = get();
  if (choice?.need.kind !== 'area' || sending) return;
  set({ area, refusal: null });
  void sendTargets();
}

/** Send the choice as it stands ("Cast on 2"); `anyway` after a refusal that allows it. */
export async function sendTargets(anyway?: true): Promise<void> {
  const { choice, marks, area, picked, sending } = get();
  if (!choice || sending || !targetsComplete(get())) return;
  set({ sending: true, refusal: null });
  const sent = await choice.send([...marks], area ?? undefined, { ...(picked && { mode: picked }), ...(anyway && { anyway }) })
    .catch((error: unknown): Sent => ({ ok: false, error: error instanceof Error ? error.message : 'It could not be sent.' }));
  const now = get().choice;
  // A slot picked meanwhile is refused above, so another object is another choice.
  const open = now === choice;
  if (sent.ok) {
    // Not where the target left the viewer's sight, or the choice ended, while it was under way.
    if (choice.need.kind === 'one' && get().marks.includes(marks[0])) set({ last: { mapId: choice.mapId, actorTokenId: choice.actorTokenId, key: choice.source.key, target: marks[0] } });
    // Another action was pressed meanwhile: the bar is its.
    if (open || !now) set({ ...EMPTY, result: { source: choice.source, actorTokenId: choice.actorTokenId, targets: marks, eventIds: sent.eventIds, ...(sent.warning && { warning: sent.warning }) } });
    return;
  }
  if (sent.plain && choice.without && open) {
    set({ ...EMPTY, refusal: { text: WITHOUT_TARGET, anyway: false } });
    choice.without();
    return;
  }
  // Nobody else says it: also where the choice has ended meanwhile, unless another stands in the bar.
  if (open || !now) set({ sending: false, refusal: { text: sent.error, anyway: open && sent.anyway === true && get().marks.length === marks.length } });
  // Another row was pressed meanwhile: the first one's refusal is still said, under its name, and nothing of it can be cast anyway.
  else set({ refusal: { text: `${choice.source.name}: ${sent.error}`, anyway: false } });
}

/** "Without target": today's plain roll, and the choice is over. */
export function rollWithoutTarget(): void {
  const { choice, sending } = get();
  if (!choice?.without || sending) return;
  set(EMPTY);
  choice.without();
}

/** The target "again" offers on this row, or null: the last action's one target, while it is drawn for this viewer (tableSeen). */
export function targetAgain({ choice, last }: Pick<TargetState, 'choice' | 'last'>): string | null {
  return choice?.need.kind === 'one' && last?.key === choice.source.key && last.actorTokenId === choice.actorTokenId && last.mapId === choice.mapId ? last.target : null;
}

/**
 * What the map shows changed. `there`: the ids of the tokens on it; `drawn`: of those drawn for this viewer (fog, sight,
 * Player Preview). A choice ends with its map or its actor; a target no longer drawn loses its mark and its "again".
 */
export function tableSeen({ mapId, there, drawn }: { mapId: string | null; there: ReadonlySet<string>; drawn: ReadonlySet<string> }): void {
  const { choice, marks, last, refusal } = get();
  set({ drawn });
  if (last && (last.mapId !== mapId || !drawn.has(last.target))) set({ last: null });
  if (!choice) return;
  if (choice.mapId !== mapId || !there.has(choice.actorTokenId)) return cancelTargets();
  const left = marks.filter((id) => drawn.has(id));
  // The question "anyway" was about the targets as they were.
  if (left.length < marks.length) set({ marks: left, ...(refusal?.anyway && { refusal: null }) });
}
