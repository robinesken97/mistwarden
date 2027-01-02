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
import type { ContextToken } from '@/utils/rules/targetContext';
import type { CombatAttackRequest, CombatDartsRequest, CombatEventSent } from '@/utils/rules/effects/combatEvent';
import { useCombatEvents } from './combatEventsStore';
import { useGameStore } from './gameStore';
import type { SpellArea } from '@/types/spells';

/** `area`: its shape and size, for the map's area tool. */
export type TargetNeed = { kind: 'one'; /** The actor itself: nothing to choose, it is sent at once (Shapechange). */ own?: true } | { kind: 'several'; max: number; /** At least so many, where one is too few (Twinned Spell); 0 where nobody is an answer too. */ min?: number; /** Only these, which the bar lists: the creatures in an area just placed (Sculpt Spells). */ of?: readonly string[] } | { kind: 'rays'; count: number; /** They are darts that hit by themselves (Magic Missile). */ darts?: true } | { kind: 'area'; area: SpellArea };

/** How a choice is sent besides its targets. `mode`: picked by hand. `anyway`: the server's refusal that allows it was answered with yes. */
export interface SendHow { mode?: RollMode; anyway?: true; /** The refusal about the spell's range (`range`) was answered with yes. */ beyondRange?: true }

/** What came of sending. `anyway`: the same may be sent again with it. `plain`: no event can say it for this target, today's plain roll takes its place. `lost`: no answer came, so the server may have taken it. */
/** `ask`: part of it was taken, and the server asks about the rest; `send` with the yes sends that rest alone. */
export type Sent = { ok: true; eventIds: string[]; warning?: string; ask?: { text: string; range?: true; send: (how: SendHow) => Promise<Sent> } } | { ok: false; error: string; anyway?: true; range?: true; plain?: true; lost?: true; /** Refused here, before anything went to the server: a lost answer stays lost. */ unsent?: true; /** The player left the question for their dice: nothing was sent, the choice stands. */ cancelled?: true };

export interface TargetChoice {
  mapId: string;
  actorTokenId: string;
  secret: boolean;
  /** `key` marks the pressed row. `ask`: what is still to be asked once it has hit (Divine Smite). `sheet`: whose bar asks it, a character's id or, for a creature without a sheet, its token's. */
  source: { key: string; name: string; symbol: ReactNode; /** The ring's classes: what a spell does (SheetRow RING_TONE). */ ring?: string; ask?: HitAsk; sheet?: string };
  need: TargetNeed;
  /** The bar's words in place of the need's: a step before the targets ("Choose up to 3 creatures to spare."), and its button for several. */
  words?: { line: string; done: string; /** The button's word while nobody is marked, where that is an answer. */ none?: string };
  /** The slot levels it may be cast at, where the level says how many it takes; `to` is the choice at another one. */
  levels?: { at: number; of: readonly number[]; to: (level: number) => Pick<TargetChoice, 'need' | 'send' | 'without' | 'levels'> };
  /** Null: no reach is judged. */
  reachFt: { near: number; far?: number } | null;
  /** Measured from these in place of the actor, the nearest counting: a lasting spell's thing on the map. */
  reachFrom?: readonly ContextToken[];
  /** The own token may be pressed. */
  self: boolean;
  /** Whom it is for, where that is one side alone: the bar says so, and the others are dimmed like what is out of reach. */
  side?: 'ally' | 'foe';
  /** What the button after a refusal that allows it says; a spell's by default. */
  anywayWord?: string;
  /** What the button that leaves the choice says; "Without target" by default. */
  withoutWord?: string;
  /** Only where a d20 is rolled: the mode the segments start at. */
  mode?: RollMode;
  send: (targets: string[], area?: AreaSpec, how?: SendHow) => Promise<Sent>;
  /** Today's plain roll; null where there is none. */
  without: (() => void) | null;
  /** The choice ended and nothing of it was taken. `lost`: no answer came to it, so the server may have taken it after all. */
  dropped?: (lost: boolean) => void;
  /** Part of it was taken and the rest is asked about: what is shown of the part when the choice is left. */
  held?: TargetResult;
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
  refusal: { text: string; anyway: boolean; sheet?: string; /** What the yes sends: this question's answer and those given before it. */ how?: SendHow } | null;
  /** With real dice: the attacks whose d20s are asked for before they are sent, and where what was typed goes (null: nothing is sent). */
  throwing: { attacks: readonly Pick<CombatAttackRequest, 'roll'>[]; /** In place of attacks: the damage of darts that hit by themselves, one roll for all of them. */ darts?: CombatDartsRequest['damage']; answer: (faces: number[] | null) => void } | null;
  result: TargetResult | null;
  /** A lasting area just cast (Web), not on the map yet: the bar offers `place`. */
  offer: (TargetChoice['source'] & { holds?: { id?: string | null; name: string }; place: (held: boolean) => void }) | null;
  /** The one target of the last action sent, for "again". */
  last: { mapId: string; actorTokenId: string; key: string; target: string } | null;
  /** The last action no answer came for: until one does, or its turn is over, it is not rolled without a target too. */
  lost: { key: string; actorTokenId: string; aimed: string; turn: string; at: number } | null;
  /** The tokens drawn for this viewer (tableSeen); null until the map has said. No other can be marked, from whatever list. */
  drawn: ReadonlySet<string> | null;
  /** What was sent from here, by event id: a hit that waits for its damage is asked again from it, whatever happened to the bar. */
  sent: Readonly<Record<string, TargetChoice['source']>>;
  /** Open hits put away by hand, until the bar opens next. */
  aside: readonly string[];
}

const EMPTY = { choice: null, marks: [], area: null, picked: null, sending: false, refusal: null, throwing: null } satisfies Partial<TargetState>;

export const useTargets = create<TargetState>(() => ({ ...EMPTY, result: null, offer: null, last: null, lost: null, drawn: null, sent: {}, aside: [] }));

const { getState: get, setState: set } = useTargets;

/** Said after an action whose plain roll was made in place of an event. */
export const WITHOUT_TARGET = 'Rolled without a target.';
/** Said after a spell that deals damage was cast that way: the sheet rolls none of it with the cast. */
export const CAST_UNROLLED = 'Cast without a target. Its damage is not rolled yet: open the spell and press the dice.';

export const MAY_BE_CAST = 'No answer came, so it may have counted. Send it at the same target again, it counts once.';
/** As long as the server knows a request again by its id (backend services/combatEvents.ts ANSWER_TTL_MS). */
export const LOST_MS = 10 * 60 * 1000;
const turnNow = () => { const { active, round, currentTokenId } = useGameStore.getState().combat; return active ? `${round}:${currentTokenId}` : ''; };
const isLost = (choice: TargetChoice): boolean => {
  const { lost } = get();
  return lost?.key === choice.source.key && lost.actorTokenId === choice.actorTokenId && lost.turn === turnNow() && Date.now() - lost.at < LOST_MS;
};

/** Ask in the bar what the d20s of these attacks showed, in the order of the attacks, or the dice of one dart; null where the player leaves the question. */
export const askThrow = (attacks: readonly Pick<CombatAttackRequest, 'roll'>[], darts?: CombatDartsRequest['damage']): Promise<number[] | null> => new Promise((resolve) => {
  get().throwing?.answer(null);
  set({ throwing: { attacks, ...(darts && { darts }), answer: (faces) => { set({ throwing: null }); resolve(faces); } } });
});

/** An action was pressed: it replaces the choice and puts the last result away. The same row pressed again ends its choice, but for its `next` step. */
export function chooseTargets(choice: TargetChoice, next = false): void {
  const { choice: now, sending, throwing } = get();
  if (!next && now?.source.key === choice.source.key && now.actorTokenId === choice.actorTokenId) return cancelTargets();
  set({ ...EMPTY, choice, result: null, offer: null, aside: [] });
  throwing?.answer(null);
  // A further step of the same action hands its `dropped` on: nothing is dropped then.
  if (!sending && now && now.dropped !== choice.dropped) now.dropped?.(isLost(now));
  if (choice.need.kind === 'one' && choice.need.own) pressTarget(choice.actorTokenId);
}

/** Whose bar speaks (TargetChoice source.sheet); undefined for none and for a note any sheet shows. */
export const barOf = ({ choice, result, offer, refusal }: Pick<TargetState, 'choice' | 'result' | 'offer' | 'refusal'>): string | undefined =>
  choice?.source.sheet ?? result?.source.sheet ?? offer?.sheet ?? refusal?.sheet;

/** End the choice, nothing sent or spent (X, Escape). One sent already goes on. */
export const cancelTargets = (): void => {
  const { choice, sending, throwing } = get();
  // What was taken of it (`held`) is shown all the same.
  set({ ...EMPTY, ...(choice?.held && !sending && { result: choice.held }) });
  throwing?.answer(null);
  if (!sending && choice) choice.dropped?.(isLost(choice));
};

/** A hit whose damage this viewer still has to roll, or a cast whose new form they still have to choose (Polymorph). */
export const isOpenHit = (event: CombatEventSent | undefined): event is CombatEventSent => !!event && ((!!event.awaitsDamage && !!event.damageQuestion) || !!event.awaitsForm?.length);

/** The turn, the map or the connection has gone on: the result and what was said go, but a hit that still waits for its damage stays. */
export const clearTargetResult = (): void => set(({ result }) => ({
  refusal: null, offer: null, result: result?.eventIds.some((id) => isOpenHit(useCombatEvents.getState().events[id])) ? result : null,
}));

/** Put away by hand (X, Escape): an open hit too, which comes back when the bar opens next. */
export const closeTargetResult = (): void => set(({ result, aside }) => ({ result: null, offer: null, refusal: null, aside: [...aside, ...(result?.eventIds ?? [])] }));

/** Who attacked, where this viewer may know it. */
export const actorOf = ({ actor }: CombatEventSent) => (actor && !('masked' in actor) ? actor : null);

/** Ask again for the damage of an open hit. `source` where it was not sent from here (a reload, a player's hit for the DM). It takes the place of a choice. */
export const raiseHit = (event: CombatEventSent, source: TargetChoice['source']): void => {
  const { sent, aside, throwing } = get();
  const from = sent[event.id] ?? source;
  set({
    ...EMPTY, sent: { ...sent, [event.id]: from }, aside: aside.filter((id) => id !== event.id),
    result: { source: from, actorTokenId: actorOf(event)?.tokenId ?? '', targets: [], eventIds: [event.id] },
  });
  throwing?.answer(null);
};

/** Said under the result: what an answer to it left to be done by hand. */
export const warnResult = (warning: string): void => set(({ result }) => (result ? { result: { ...result, warning } } : {}));

/** The mode picked in the segments; null gives it back to the app. */
export const pickTargetMode = (picked: RollMode | null): void => set({ picked });

/** Whether the choice can be sent as it stands. */
export function targetsComplete({ choice, marks, area }: Pick<TargetState, 'choice' | 'marks' | 'area'>): boolean {
  switch (choice?.need.kind) {
    case 'one': return marks.length === 1;
    case 'several': return marks.length >= (choice.need.min ?? 1);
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
  if (need.kind === 'several' && need.of && !need.of.includes(tokenId)) return;
  if (need.kind === 'one') {
    set({ marks: [tokenId], refusal: null });
    void sendTargets();
  } else if (need.kind === 'several') {
    const on = marks.includes(tokenId);
    if (on || marks.length < need.max) set({ marks: on ? marks.filter((id) => id !== tokenId) : [...marks, tokenId], refusal: null });
  } else if (need.kind === 'rays' && marks.length < need.count) set({ marks: [...marks, tokenId], refusal: null });
}

/** "ray" or "dart", for so many of them. */
export const rayWord = (need: TargetNeed, n: number): string => `${need.kind === 'rays' && need.darts ? 'dart' : 'ray'}${n === 1 ? '' : 's'}`;

/** Whether a press on a creature takes it now: an open choice of creatures, not of an area. */
export const takesCreatures = ({ choice }: Pick<TargetState, 'choice'>): boolean => choice !== null && choice.need.kind !== 'area';

/** Escape: the question or the result goes first, then the marks, then the choice. False when there was nothing to let go. */
export function escapeTargets(): boolean {
  const { choice, marks, sending, refusal, result, offer } = get();
  if (refusal || result || offer) closeTargetResult();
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

/** Another slot level was picked in the bar: marks past what it takes go. */
export function pickTargetLevel(level: number): void {
  const { choice, marks, sending } = get();
  if (!choice?.levels || sending || !choice.levels.of.includes(level)) return;
  const at = { ...choice, ...choice.levels.to(level) };
  const count = at.need.kind === 'several' ? at.need.max : at.need.kind === 'rays' ? at.need.count : 1;
  set({ choice: at, marks: marks.slice(0, count), refusal: null });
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
  const answered: SendHow = anyway ? get().refusal?.how ?? { anyway } : {};
  // Kept only where a plain `anyway` would not say it.
  const yes = (range: boolean | undefined): { how?: SendHow } => {
    const how: SendHow = { ...answered, ...(range ? { beyondRange: true } : { anyway: true }) };
    return how.beyondRange ? { how } : {};
  };
  set({ sending: true, refusal: null });
  const sent = await choice.send([...marks], area ?? undefined, { ...(picked && { mode: picked }), ...answered })
    .catch((error: unknown): Sent => ({ ok: false, error: error instanceof Error ? error.message : 'It could not be sent.' }));
  const aimed = JSON.stringify([marks, area]);
  if (!sent.ok && sent.lost) set({ lost: { key: choice.source.key, actorTokenId: choice.actorTokenId, aimed, turn: turnNow(), at: Date.now() } });
  // Taken, or refused where it was lost: it counted once or not at all.
  else if (isLost(choice) && (sent.ok || (!sent.plain && !sent.unsent && get().lost?.aimed === aimed))) set({ lost: null });
  const now = get().choice;
  // A slot picked meanwhile is refused above, so another object is another choice.
  const open = now === choice;
  if (sent.ok) {
    set({ sent: { ...get().sent, ...Object.fromEntries(sent.eventIds.map((id) => [id, choice.source])) } });
    const eventIds = [...(choice.held?.eventIds ?? []), ...sent.eventIds];
    const warning = [choice.held?.warning, sent.warning].filter(Boolean).join(' ');
    const result: TargetResult | null = eventIds.length || warning ? { source: choice.source, actorTokenId: choice.actorTokenId, targets: marks, eventIds, ...(warning && { warning }) } : null;
    const { ask } = sent;
    if (ask && open) {
      const rest: TargetChoice = { ...choice, levels: undefined, without: null, dropped: undefined, ...(result && { held: result }), send: (_targets, _area, how) => ask.send(how ?? {}) };
      set({ sending: false, choice: rest, refusal: { text: ask.text, anyway: true, sheet: choice.source.sheet, ...yes(ask.range) } });
      return;
    }
    // Not where the target left the viewer's sight, or the choice ended, while it was under way.
    if (choice.need.kind === 'one' && !choice.words && get().marks.includes(marks[0])) set({ last: { mapId: choice.mapId, actorTokenId: choice.actorTokenId, key: choice.source.key, target: marks[0] } });
    // Another action was pressed meanwhile: the bar is its.
    // What makes no combat event (healing by a feature, an item used on somebody) is said where it was done: nothing to wait for.
    if (open || !now) set({ ...EMPTY, result });
    return;
  }
  const { sheet } = choice.source;
  // Back from the dice: the target is chosen anew where it is one, several stay marked.
  if (sent.cancelled && open) return set({ sending: false, ...(choice.need.kind === 'one' && { marks: [] }) });
  // Refused after the choice had gone: nothing will send it again.
  if (!open && !sent.lost) choice.dropped?.(isLost(choice));
  if (sent.cancelled) return;
  if (sent.plain && choice.without && open && !isLost(choice)) {
    set({ ...EMPTY, refusal: { text: WITHOUT_TARGET, anyway: false, sheet } });
    choice.without();
    return;
  }
  // Nobody else says it: also where the choice has ended meanwhile, unless another stands in the bar.
  if (open || !now) set({ sending: false, refusal: { text: sent.plain && isLost(choice) ? MAY_BE_CAST : sent.error, anyway: open && sent.anyway === true && get().marks.length === marks.length, sheet, ...(sent.anyway && yes(sent.range)) } });
  // Another row was pressed meanwhile: the first one's refusal is still said, under its name, and nothing of it can be cast anyway.
  else set({ refusal: { text: `${choice.source.name}: ${sent.error}`, anyway: false, sheet: now.source.sheet } });
}

/** "Without target": today's plain roll, and the choice is over. */
export function rollWithoutTarget(): void {
  const { choice, sending } = get();
  if (!choice?.without || sending) return;
  if (isLost(choice)) return set({ refusal: { text: MAY_BE_CAST, anyway: false } });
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
