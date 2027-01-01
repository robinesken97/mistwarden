// Added for Mistwarden on 2026-12-25.
// ============================================
// Placing the creatures of a summoning or raising spell (drawing
// /dev/flows?f=summon): the cast whose window is open, the creature chosen
// there, and the squares pressed on the map one after the other. The squares
// stay on this page until Done, which sends all of them in one request
// (POST .../maps/:id/summons): Undo last takes one back, Escape drops the
// choice, and nothing is kept anywhere of a cast that was not sent.
//
// The server judges the request. It takes a square out of the spell's range,
// behind a wall or under another token, so the map only marks one of those
// (`spotProblem`); a square off the map and one chosen already are not taken.
//
// An answer that never came may still stand for creatures that did: before
// the same choice is sent again the map is read, and creatures of this cast
// that were not there before the first try count as placed. That is kept when
// the choice is dropped, so the same cast opened again places nothing twice.
// DM only.
// ============================================

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '@/services/api';
import { useGameStore } from '@/stores/gameStore';
import { markSummonPlaced } from '@/stores/summonStore';
import { TokenLayer, TokenType, type Campaign, type CampaignMap, type CreateTokenRequest, type CreatureTemplate, type Token } from '@/types';
import type { WallSegment } from '@/types/walls';
import { apiErrorMessage, apiErrorStatus } from '@/utils/errors';
import { asSentence } from '@/utils/format';
import { gridFeet, type Cell } from '@/utils/movementCost';
import { sightLineBlocked } from '@/utils/raycasting';
import { spellKey } from '@/utils/rules/effects/summons';
import { summonSpell, type SummonCast } from '@/utils/summoning';
import { cellOnMap, hexDistance, isHexGrid, tokenCentre } from '@/utils/tokenCentre';
import { clampTokenPosition, copyController } from '@/utils/tokenCopy';
import { showHpBarByDefault } from '@/utils/tokenFlags';
import { pageSides } from '@/utils/tokenSides';
import { sizeOnMap } from '@/utils/tokenSize';
import type { SummonOverlayState } from './layers/drawSummon';
import { gridFrame } from './layers/types';
import { isArrowKey } from './selection';
import type { MapTool } from './tools/types';

/** What the window settles: the spell and its slot, the choice's place in the spell's list, how many it brings at most, and the creature. */
export interface SummonPick { spell: string; slotLevel: number; option: number; count: number; creature: CreatureTemplate }

/** A try nobody answered: the tokens there were before it, what it asked for, from which line of the log, and in which choice. */
interface Unanswered { before: ReadonlySet<string>; creatureId: string; logKey?: string; round: number }

export type SpotProblem = 'Out of range' | 'No line of sight' | 'Occupied';

type Size = { width: number; height: number };
type SummonMap = Pick<CampaignMap, 'id' | 'width' | 'height'> & Partial<Pick<CampaignMap, 'gridSize' | 'feetPerSquare' | 'diagonalRule' | 'gridType' | 'gridOffsetX' | 'gridOffsetY'>>;

const ONE: Size = { width: 1, height: 1 };
const ALREADY = 'The creatures of this cast stand on the map already. Nothing new was placed.';
const NO_ANSWER = 'No answer from the server. Press Done again. Nothing is placed twice.';

/** Whether two footprints share ground; on a hex map a token of any size stands on one hex. */
const overlap = (a: Cell, as: Size, b: Cell, bs: Size, hex: boolean): boolean => (hex
  ? a.x === b.x && a.y === b.y
  : a.x < b.x + bs.width && b.x < a.x + as.width && a.y < b.y + bs.height && b.y < a.y + as.height);

/** What speaks against a square by the spell's text. The distance and the line of sight are measured as the server measures a teleport's. */
export function spotProblem(spot: Cell, size: Size, { caster, rangeFt, tokens, walls, map }: { caster: Token | null; rangeFt: number; tokens: readonly Token[]; walls: readonly WallSegment[]; map: SummonMap }): SpotProblem | null {
  const frame = gridFrame(map);
  const hex = isHexGrid(frame);
  const layer = caster?.layer ?? TokenLayer.TOKEN;
  if (tokens.some((t) => t.layer === layer && overlap(spot, size, t.position, t.size ?? ONE, hex))) return 'Occupied';
  if (!caster) return null;
  const feet = map.feetPerSquare || 5;
  const away = hex ? hexDistance(caster.position, spot, frame) * feet : gridFeet(caster.position, spot, feet, map.diagonalRule === 'alternating' ? 'alternating' : 'flat');
  if (away > rangeFt) return 'Out of range';
  return sightLineBlocked(tokenCentre(caster, frame), tokenCentre({ position: spot, size }, frame), walls) ? 'No line of sight' : null;
}

export function useSummon({ campaign, map, isGM, shown, walls, say }: {
  campaign: Pick<Campaign, 'id' | 'memberships' | 'characters' | 'useCreatureSize' | 'currentMapId'> | null | undefined;
  map: SummonMap | null | undefined;
  isGM: boolean;
  /** False while the DM looks through a player's eyes: the choice waits. */
  shown: boolean;
  walls: readonly WallSegment[];
  say: (message: string, type: 'success' | 'error') => void;
}) {
  const mapId = map?.id ?? null;
  const [cast, setCast] = useState<SummonCast | null>(null);
  const [pick, setPick] = useState<SummonPick | null>(null);
  const [spots, setSpots] = useState<readonly Cell[]>([]);
  /** The square the arrow keys stand on; null until one is pressed. */
  const [cursor, setCursor] = useState<Cell | null>(null);
  const [busy, setBusy] = useState(false);
  /** The tries whose answer did not come, by map, caster and spell. Closing keeps them. */
  const unanswered = useRef(new Map<string, Unanswered>());
  /** Moves on when the choice is dropped: an answer to it changes no later one. */
  const round = useRef(0);

  const close = useCallback(() => {
    round.current++;
    setCast(null);
    setPick(null);
    setSpots([]);
    setCursor(null);
    setBusy(false);
  }, []);
  // Another map, or no DM any more: the squares were this one's.
  useEffect(() => { close(); }, [mapId, isGM, close]);

  const open = useCallback((next: SummonCast) => {
    if (!isGM) return;
    if (!mapId) {
      say('No scene is open.', 'error');
      return;
    }
    close();
    const { tokens } = useGameStore.getState();
    const own = next.casterTokenId ?? Object.values(tokens).find((t) => t.characterId === next.casterCharacterId)?.id ?? null;
    setCast({ ...next, casterTokenId: own });
  }, [isGM, mapId, close, say]);

  // The caster's token taken off the map: the server would refuse the cast that names it.
  const casterToken = useGameStore((s) => (cast?.casterTokenId ? s.tokens[cast.casterTokenId] : undefined)) ?? null;
  const gone = !!cast?.casterTokenId && !casterToken;
  useEffect(() => { if (gone) close(); }, [gone, close]);

  const placing = isGM && cast !== null && pick !== null && !!map;
  const active = placing && shown;
  const own = campaign?.useCreatureSize ? pick?.creature.size : undefined;
  const size = useMemo<Size>(() => (own ? sizeOnMap(own, map?.feetPerSquare) : ONE), [own, map?.feetPerSquare]);
  const count = pick?.count ?? 0;

  const add = (cell: Cell) => {
    if (!map || busy || !cellOnMap(cell, gridFrame(map))) return;
    const at = clampTokenPosition(cell, size, map);
    const hex = isHexGrid(gridFrame(map));
    // Read from the state as it is then: two presses at once never take one square or a square too many.
    setSpots((was) => (was.length >= count || was.some((s) => overlap(at, size, s, size, hex)) ? was : [...was, at]));
  };
  const undo = () => { if (!busy) setSpots((was) => was.slice(0, -1)); };

  const send = async () => {
    if (!campaign || !map || !cast || !pick || busy || spots.length === 0) return;
    const mine = round.current;
    const { creature } = pick;
    const hp = creature.statBlock?.hpMax ?? 10;
    // Its caster's side, as the server settles it; the hit point bar follows it.
    const caster = casterToken ?? ({ id: 'caster', type: TokenType.PLAYER, characterId: cast.casterCharacterId } as Token);
    const side = pageSides([caster], campaign, true).get(caster.id);
    const disposition = side === 'party' || !side ? 'friendly' : side;
    const token = (position: Cell): CreateTokenRequest => ({
      name: creature.name, imageUrl: creature.imageUrl || '', position, size, type: TokenType.NPC,
      displayMode: creature.displayMode || 'pog', disposition: disposition as CreateTokenRequest['disposition'],
      hp: { current: hp, max: hp, temp: 0 }, showHpBar: showHpBarByDefault(disposition),
      // Its caster's side: the same player, plane and secrecy.
      controlledBy: copyController(casterToken?.controlledBy, campaign.memberships),
      layer: casterToken?.layer ?? TokenLayer.TOKEN, visible: casterToken?.visible ?? true,
      statBlock: creature.statBlock, creatureTemplateId: creature.id,
    });
    const done = async () => {
      if (cast.logKey) markSummonPlaced(cast.logKey);
      // The server sends the table's map again by itself; another one the DM prepares is read.
      if (campaign.currentMapId !== map.id) await read().catch(() => undefined);
      if (mine === round.current) close();
    };
    const read = async () => {
      const { tokens } = (await api.getMap(campaign.id, map.id)).map;
      const store = useGameStore.getState();
      if (store.tokensMapId === map.id) for (const t of tokens ?? []) if (!store.tokens[t.id]) store.addToken(t, map.id);
      return tokens ?? [];
    };

    const tries = unanswered.current;
    const which = [map.id, cast.casterCharacterId, spellKey(pick.spell)].join('|');
    const lost = tries.get(which);
    // Another line of the log is another cast: the lost one is not its business.
    const earlier = lost && !(lost.logKey && cast.logKey && lost.logKey !== cast.logKey) ? lost : undefined;
    setBusy(true);
    let asked = false;
    try {
      if (earlier) {
        const came = (await read()).some((t) => !earlier.before.has(t.id) && t.creatureTemplateId === earlier.creatureId
          && t.summon?.casterCharacterId === cast.casterCharacterId && spellKey(t.summon.spell) === spellKey(pick.spell));
        if (mine !== round.current) return;
        if (came) {
          tries.delete(which);
          // The line of the lost try is answered too, from wherever it was opened again.
          if (earlier.logKey) markSummonPlaced(earlier.logKey);
          // Squares chosen anew are not sent: say why.
          if (earlier.round !== mine) say(ALREADY, 'success');
          await done();
          return;
        }
      }
      tries.set(which, { before: earlier?.before ?? new Set(Object.keys(useGameStore.getState().tokens)), creatureId: creature.id, logKey: cast.logKey, round: mine });
      asked = true;
      await api.placeSummons(campaign.id, map.id, {
        casterCharacterId: cast.casterCharacterId, casterTokenId: cast.casterTokenId ?? null,
        spell: pick.spell, slotLevel: pick.slotLevel, option: pick.option, tokens: spots.map(token),
      });
      tries.delete(which);
      await done();
    } catch (err) {
      const status = apiErrorStatus(err);
      // A refusal placed nothing. Without an answer, or with one from between here and the server, nobody knows.
      const refused = asked && status !== undefined && status < 500;
      if (refused) tries.delete(which);
      if (mine !== round.current) return;
      say(refused ? asSentence(apiErrorMessage(err) || 'The creatures could not be placed') : NO_ANSWER, 'error');
    } finally {
      if (mine === round.current) setBusy(false);
    }
  };

  /** While squares are chosen, a press on the map (not a drag, which pans) takes one. Escape drops the choice. */
  const tool: MapTool = {
    down({ via, gridCoords }) {
      if (!active || via === 'drag') return false;
      add({ x: gridCoords.x, y: gridCoords.y });
      return true;
    },
    escape() {
      if (!active) return false;
      // Sent already: the answer decides.
      if (!busy) close();
      return true;
    },
  };

  /** The map's keys while squares are chosen: the arrows move a square, Enter and Space take it. */
  const key = (e: KeyboardEvent, mine: boolean): boolean => {
    if (!active || !mine || !map || e.ctrlKey || e.metaKey || e.altKey) return false;
    const from = cursor ?? casterToken?.position ?? { x: Math.floor(map.width / 2), y: Math.floor(map.height / 2) };
    if (isArrowKey(e.key)) {
      const to = {
        x: Math.round(from.x) + (e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0),
        y: Math.round(from.y) + (e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0),
      };
      if (cellOnMap(to, gridFrame(map))) setCursor(to);
    } else if (e.key === 'Enter' || e.key === ' ') {
      if (cursor && !e.repeat) add(cursor);
    } else return false;
    e.preventDefault();
    return true;
  };

  const rangeFt = (pick && summonSpell(pick.spell)?.rangeFt) ?? Infinity;
  const tokens = useGameStore((s) => s.tokens);
  /** What the map draws of the choice; null while there is none to show. */
  const overlay = useMemo((): SummonOverlayState | null => (active && map ? {
    caster: casterToken, rangeFt: casterToken ? rangeFt : null, size, cursor, feetPerSquare: map.feetPerSquare ?? 5,
    spots: spots.map((at) => ({ at, problem: spotProblem(at, size, { caster: casterToken, rangeFt, tokens: Object.values(tokens), walls, map }) })),
  } : null), [active, map, casterToken, rangeFt, size, cursor, spots, tokens, walls]);
  return {
    cast, pick, spots, count, busy, casterToken, active, overlay,
    /** The window is open: nothing is chosen yet. */
    choosing: isGM && cast !== null && pick === null,
    open, choose: setPick, close, undo, send, tool, key,
  };
}

export type Summon = ReturnType<typeof useSummon>;
