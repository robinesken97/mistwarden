// ============================================
// Rolling at the table from outside the Dice panel
// ============================================

import { useCallback } from 'react';
import { useToast } from '@/contexts/ToastContext';
import { useCombatEvents } from '@/stores/combatEventsStore';
import { useGameStore } from '@/stores/gameStore';
import { diceExpressionProblem } from '@/utils/diceExpression';
import { rollKindLabel, splitReason } from '@/utils/rollKinds';
import type { DiceRollEvent, DiceRolledEvent } from '@/types';
import type socketClient from '@/services/socket';

/**
 * Roll from a sheet, a roll picker or the map's menus: sends the roll and,
 * when the server refuses it or there is no table to roll on, says why in a
 * message where it was made. These places used to send it and forget it.
 * Resolves true when the roll was made, so whatever it pays for (a hit die)
 * is spent only then; `onMade` is given the stored roll's id. `socket` is the page's, or none where there is no
 * table (the Characters page).
 *
 * A roll the dice parser refuses is not sent: the server rolls by the same
 * parser and would refuse it for the same reason, which is said here. A
 * sheet hands it one when its damage is clicked and is not dice.
 *
 * A damage roll, or a die rolled alone for an attack, names the attack roll it
 * belongs to (attackFor), an attack roll the attack whose ammunition it fires
 * (shotOf).
 */
export function useTableRoll(
  socket: typeof socketClient | null | undefined
): (roll: DiceRollEvent, onMade?: (id: string) => void) => Promise<boolean> {
  const { showToast } = useToast();
  return useCallback(async (given: DiceRollEvent, onMade?: (id: string) => void) => {
    // shortcut: kind and label are read off the purpose the sheets and pickers
    // build ("Longsword Attack (Advantage)"); pass them from the RollOption
    // builders if a roll's purpose ever stops naming its kind.
    const roll = given.kind || !given.purpose ? given : withKind(given, given.purpose);
    const problem = diceExpressionProblem(roll.expression);
    const answer = problem !== null
      ? { ok: false as const, error: problem }
      : socket ? await socket.rollDice({ ...roll, ...attackFor(roll), ...shotOf(roll) }) : { ok: false as const, error: 'Not connected to server' };
    if (!answer.ok) showToast(`Roll not made: ${answer.error}`, 'error');
    else {
      rememberAttack(roll, answer.id);
      onMade?.(answer.id);
      if (answer.warning) showToast(answer.warning, 'info');
    }
    return answer.ok;
  }, [socket, showToast]);
}

/** The attack an attack roll fires, for the character's ammunition. A die rolled alone or a second d20 of the attack fires nothing. */
function shotOf(roll: DiceRollEvent): Pick<DiceRollEvent, 'shot'> {
  if (roll.kind !== 'attack' || roll.extraD20 || roll.dieAction || roll.grantedDie?.alone) return {};
  // The map's menus name the token alone.
  const characterId = characterOf(roll) ?? (roll.tokenId ? useGameStore.getState().tokens[roll.tokenId]?.characterId : undefined);
  // A typed total's purpose ends in how it was typed (typedMark), no part of the weapon's name: read the name without it.
  const purpose = roll.purpose?.replace(/ \(typed[^)]*\)$/, '');
  const attack = rolledWith(purpose === roll.purpose ? roll : { ...roll, purpose, label: undefined }).replace(/ \d+$/, '');
  return characterId && attack ? { shot: { characterId, attack } } : {};
}

/** How long after an attack a damage roll still counts as its. */
const ATTACK_KEPT_MS = 10 * 60 * 1000;

/** The attacks made here, newest first, shared by the sheet, the roll menu, the inventory and the creature's card. */
let lastAttacks: Array<{ id: string; roll: DiceRollEvent; at: number; cards: readonly string[] }> = [];

/** The character a roll is made for: a roll that spends something names it only there. */
const characterOf = (roll: DiceRollEvent) =>
  roll.characterId ?? roll.foretold?.characterId ?? roll.dieAction?.characterId ?? roll.extraD20?.characterId ?? roll.grantedDie?.characterId;

/** One creature's rolls do not all carry the same id: judged by the surest one both have, so two goblins stay two. */
function sameCreature(a: DiceRollEvent, b: DiceRollEvent): boolean {
  for (const idOf of [(r: DiceRollEvent) => r.tokenId, characterOf, (r: DiceRollEvent) => r.characterName]) {
    if (idOf(a) && idOf(b)) return idOf(a) === idOf(b);
  }
  return false;
}

/** What a roll is made with: its label, or its purpose's where it has none, without the rules' reason. */
const rolledWith = (roll: DiceRollEvent) => splitReason(roll.label ?? rollKindLabel({ purpose: roll.purpose }).label, roll.purpose).what;

/** A die rolled alone for an attack (Bardic Inspiration's) is not the attack. */
function rememberAttack(roll: DiceRollEvent, id: string): void {
  if (roll.kind !== 'attack' || !/d20(?!\d)/i.test(roll.expression)) return;
  const at = Date.now();
  lastAttacks = [{ id, roll, at, cards: cardAttacks().map((card) => card.id) }, ...lastAttacks.filter((a) => at - a.at <= ATTACK_KEPT_MS)];
}

/** The attack cards this member was sent, shaped as the attacks made here: a card's attack is rolled on the server, so nothing here made it. */
function cardAttacks(): Array<Omit<(typeof lastAttacks)[number], 'cards'>> {
  return Object.values(useCombatEvents.getState().events).flatMap(({ kind, roll, actor, weapon, createdAt }) => (kind === 'attack' && roll?.rollId && actor && 'characterId' in actor
    ? [{ id: roll.rollId, roll: { expression: '', characterId: actor.characterId, tokenId: actor.tokenId, label: weapon?.name }, at: Date.parse(createdAt) }] : []));
}

/**
 * The creature's last attack, for damage of the same weapon or spell: "Longsword", "Longsword (Two-handed)", "Longsword 2". A die
 * rolled alone for an attack (Bardic Inspiration), or added by a feature of one's own, counts on that attack's card, so it takes the cards' attacks too.
 */
function attackFor(roll: DiceRollEvent): Pick<DiceRollEvent, 'attackRollId'> {
  const die = roll.kind === 'attack' && (!!roll.grantedDie?.alone || (!!roll.dieAction && !roll.dieAction.other));
  if (roll.kind !== 'damage' && !die) return {};
  const here = lastAttacks.find((a) => sameCreature(a.roll, roll));
  const card = die ? cardAttacks().sort((a, b) => b.at - a.at).find((a) => sameCreature(a.roll, roll)) : undefined;
  // Newer than the one made here is a card that was not there yet: the server's clock and this one's need not agree.
  const last = card && !here?.cards.includes(card.id) ? card : here;
  if (!last || Date.now() - last.at > ATTACK_KEPT_MS) return {};
  // A repeated attack's number ("Longsword 2") is not the weapon's name.
  const name = rolledWith(last.roll).replace(/ \d+$/, '');
  const label = rolledWith(roll);
  return name && label.startsWith(name) && /^$|^ \(| \d+$/.test(label.slice(name.length)) ? { attackRollId: last.id } : {};
}

function withKind(roll: DiceRollEvent, purpose: string): DiceRollEvent {
  const { kind, label } = rollKindLabel({ purpose });
  return { ...roll, kind: kind ?? 'custom', label: label || undefined };
}

/**
 * The fields that name the token a roll is made for: both or neither, since
 * the server takes a token only with its map (and refuses a null in either).
 */
export function tokenRollFields(tokenId: string | null | undefined, mapId: string | null | undefined): Pick<DiceRollEvent, 'tokenId' | 'mapId'> {
  return tokenId && mapId ? { tokenId, mapId } : {};
}

/** How long a roll's result is waited for after the server took it. */
const TOTAL_WAIT_MS = 3000;

/**
 * Rolls at the table and resolves with the total, or null when the roll was
 * not made or its result did not come back in time (the log then names the
 * dice alone). Added for Mistwarden on 2026-12-11.
 */
export async function rollForTotal(
  socket: Pick<typeof socketClient, 'on' | 'off'>,
  tableRoll: (roll: DiceRollEvent, onMade?: (id: string) => void) => Promise<boolean>,
  roll: DiceRollEvent
): Promise<number | null> {
  return (await rollForResult(socket, tableRoll, roll))?.result ?? null;
}

/**
 * Rolls at the table and resolves with the roll as the server sent it (its
 * dice in `breakdown`), or null as `rollForTotal`. The server answers only
 * with the stored roll's id and sends the result as `dice.rolled`, which may
 * arrive before the answer does, so the page listens from before the roll
 * is sent.
 */
export async function rollForResult(
  socket: Pick<typeof socketClient, 'on' | 'off'>,
  tableRoll: (roll: DiceRollEvent, onMade?: (id: string) => void) => Promise<boolean>,
  roll: DiceRollEvent
): Promise<DiceRolledEvent | null> {
  const heard = new Map<string, DiceRolledEvent>();
  let id: string | null = null;
  let wake: (() => void) | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const on = (event: DiceRolledEvent) => {
    if (!event.id) return;
    heard.set(event.id, event);
    if (event.id === id) wake?.();
  };
  socket.on('dice.rolled', on);
  try {
    const made = await tableRoll(roll, (made) => { id = made; });
    if (!made || id === null) return null;
    // A result that never comes (a dropped event) gives up after TOTAL_WAIT_MS: the cast or the save goes on without the total.
    if (!heard.has(id)) await new Promise<void>((resolve) => { wake = resolve; timer = setTimeout(resolve, TOTAL_WAIT_MS); });
    return heard.get(id) ?? null;
  } catch {
    // The roll was refused or the connection dropped; the roll itself says why where it was made.
    return null;
  } finally {
    clearTimeout(timer);
    socket.off('dice.rolled', on);
  }
}
