// Added for Mistwarden on 2027-01-01.
/**
 * A locked door forced or picked by one press (`door.try`, SRD 5.1):
 *
 * - Force: a Strength check against the door's DC to force it (doorLocks.ts
 *   lockDcOf), and it stands open, a bar or a jam broken with it. A crowbar in
 *   the inventory gives advantage, a portable ram +4 (utils/rules/gearRules.ts).
 * - Pick: a Dexterity check with thieves' tools by who is proficient with them
 *   and carries them, and the lock is open; the door stays shut. A stuck or
 *   barred door is no matter of its lock.
 *
 * The creature is a token the player plays beside the door, the best at it of
 * those. In a fight it takes the action by the rule of the other standard
 * actions. The DC is never said: the roll's label and the answer carry none.
 * Where the DM set no DC, they are told and decide.
 */

import type { Server } from 'socket.io';
import type { WallSegment } from '../types/walls';
import { blocksSight, sightLineBlocked } from '../utils/raycasting';
import { readTokens, toJson } from '../utils/prisma-json';
import { prisma } from '../config/database';
import { withMapsLocked } from '../utils/mapTokens';
import { playsToken } from '../utils/standIns';
import { crowbar, gearKey, portableRam } from '../utils/rules/gearRules';
import { breakdown, fifthEditionCustomSkillBreakdown, readCustomSkills, type Breakdown, type FifthEditionCustomSkill, type RollModeReason } from '../utils/rules/fifthEdition';
import { tokenCentre, type GridFrame } from '../utils/tokenCentre';
import { GRID_FRAME_SELECT } from '../validators/maps';
import type { Token } from '../websocket/shared';
import { getState } from '../websocket/initiativeState';
import { answeredOnce, type Repeated } from './answeredOnce';
import { arcaneLockHolds, freed, isDoor, lockDcOf, storedWalls } from './doorLocks';
import { bestCheck, rollCheck, type BestCheck } from './escape';
import { tellGms } from './falls';
import { resendInitiativeState } from './initiative';
import { campaignSettings, changeEconomy, incapacitatedRefusal, modeOf, spendsSlot, surpriseRefusal, tokenSheet, type EconomyActor, type Outcome } from './turnEconomy';
import { formOf } from './transform';
import type { DoorTry } from '../validators/walls';

const refuse = (error: string) => ({ ok: false as const, error });

export const TOO_FAR = 'Stand next to the door first';
export const NO_LOCK = 'That door is not locked';
export const NOT_PROFICIENT = "Picking a lock takes proficiency with thieves' tools";
export const NO_TOOLS = "You need thieves' tools to pick a lock";
export const NOT_THIS_WAY = 'Picking will not open this door';
export const DM_DECIDES = 'The DM decides this one: they have been told';

export interface DoorTried {
  /** The check met the door's DC. */
  opened: boolean;
  how: DoorTry['how'];
  total: number;
  warning?: string;
}

const THIEVES = /thie(?:f|ves)['’]?s?['’]? tools/i;

type Row = { name?: unknown; quantity?: unknown };
/** Whether the sheet carries a row of this gear. */
const carries = (sheet: unknown, name: string): boolean => {
  const rows = (sheet as { inventory?: unknown } | null)?.inventory;
  return Array.isArray(rows) && rows.some((r: Row) => typeof r?.name === 'string' && gearKey(r.name) === name && r.quantity !== 0);
};

/** The sheet's thieves' tools as a skill: its own entry where it is proficient, else the Tools box or the proficiency lists; null without proficiency. */
export function thievesToolsSkill(sheet: unknown): FifthEditionCustomSkill | null {
  const own = readCustomSkills(sheet).find((s) => THIEVES.test(s.name) && (s.proficient || s.expertise));
  if (own) return { ...own, ability: 'dexterity' };
  const data = sheet as { proficiencies?: unknown; proficienciesAndLanguages?: unknown } | null;
  const boxes = data?.proficiencies;
  const texts = [
    ...(Array.isArray(boxes) ? boxes : [(boxes as { tools?: unknown } | undefined)?.tools]),
    ...(Array.isArray(data?.proficienciesAndLanguages) ? data.proficienciesAndLanguages : []),
  ];
  return texts.some((t) => typeof t === 'string' && THIEVES.test(t)) ? { name: "Thieves' Tools", ability: 'dexterity', proficient: true } : null;
}

/** How near the door a token stands, in squares from its edge; null where it is out of reach or a wall is between. */
export function reachOfDoor(token: Token, door: WallSegment, frame: GridFrame, walls: readonly WallSegment[]): number | null {
  const centre = tokenCentre(token, frame);
  const dx = door.x2 - door.x1;
  const dy = door.y2 - door.y1;
  const along = Math.max(0, Math.min(1, ((centre.x - door.x1) * dx + (centre.y - door.y1) * dy) / (dx * dx + dy * dy || 1)));
  const near = { x: door.x1 + along * dx, y: door.y1 + along * dy };
  const gap = Math.hypot(centre.x - near.x, centre.y - near.y) / frame.gridSize - Math.max(token.size?.width ?? 1, 1) / 2;
  if (gap > 0.55) return null;
  const between = walls.filter((w) => w.id !== door.id && blocksSight(w));
  // A look that ends just short of the door: a wall it joins is not between.
  const short = { x: near.x + (centre.x - near.x) * 0.05, y: near.y + (centre.y - near.y) * 0.05 };
  return sightLineBlocked(centre, short, between) ? null : gap;
}

interface Candidate { token: Token; check: BestCheck; more: RollModeReason[] }

/** What this creature rolls at the door, or why it cannot. */
async function checkFor(campaignId: string, token: Token, how: DoorTry['how']): Promise<Candidate | { refused: string }> {
  const stored = await tokenSheet(campaignId, token);
  // A creature in a form has none of its gear or tools in hand.
  const sheet = stored && !formOf(stored) ? stored : null;
  if (how === 'pick') {
    const skill = sheet ? thievesToolsSkill(sheet) : null;
    if (!skill) return { refused: NOT_PROFICIENT };
    if (!carries(sheet, "thieves' tools")) return { refused: NO_TOOLS };
    const worked: Breakdown = fifthEditionCustomSkillBreakdown(sheet, skill);
    return { token, check: { check: { ability: 'dex' }, bonus: worked.total, terms: worked.terms }, more: [] };
  }
  const own = await bestCheck(campaignId, token, [{ ability: 'str' }], false);
  if (!own) return { refused: 'The server cannot roll this one: ask the DM' };
  const ram = sheet && carries(sheet, 'portable ram') ? portableRam(false).bonus : 0;
  const terms = ram ? breakdown([...own.terms, { label: 'Portable ram', amount: ram }]) : null;
  const more: RollModeReason[] = sheet && carries(sheet, 'crowbar') && crowbar(true).advantage ? [{ label: 'Crowbar', effect: 'adv' }] : [];
  return { token, check: terms ? { check: own.check, bonus: terms.total, terms: terms.terms } : own, more };
}

/** One notice to the DM for a token at a door a minute, however often it is tried. */
const NOTICE_MS = 60_000;
const noticed = new Map<string, number>();
function dmNotYetTold(key: string, now = Date.now()): boolean {
  for (const [k, at] of noticed) if (now - at >= NOTICE_MS) noticed.delete(k);
  if (noticed.has(key)) return false;
  noticed.set(key, now);
  return true;
}

const once = answeredOnce<Outcome<DoorTried>>();

export interface DoorTryContext {
  /** Whether the player sees the door (websocket/handlers/walls.ts). */
  sees: (mapId: string, door: WallSegment) => Promise<boolean>;
  /** Tells the map's readers of the changed door, and sets off what opening it does. */
  changed: (mapId: string, before: WallSegment, after: WallSegment) => Promise<void>;
}

/** `door.try`. Sent again with its `requestId`, the first answer stands: one roll, one action. */
export const tryDoor = (io: Server, actor: EconomyActor, data: DoorTry, context: DoorTryContext): Promise<Outcome<DoorTried> & Repeated> =>
  once(actor, data.requestId, () => tryDoorNow(io, actor, data, context));

async function tryDoorNow(io: Server, actor: EconomyActor, data: DoorTry, context: DoorTryContext): Promise<Outcome<DoorTried>> {
  const { campaignId, userId } = actor;
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMapId: true } });
  const mapId = campaign?.currentMapId;
  const map = mapId ? await prisma.map.findFirst({ where: { id: mapId, campaignId }, select: { ...GRID_FRAME_SELECT, wallSegments: true, tokens: true } }) : null;
  if (!mapId || !map) return refuse('Map not found');
  const walls = storedWalls(map.wallSegments);
  const door = walls.find((w) => w.id === data.doorId);
  // A secret door that is shut is the wall it is to them, and one they do not see says nothing of itself.
  if (!door || !isDoor(door) || (door.secret && door.type !== 'door-open') || !(await context.sees(mapId, door))) return refuse('You cannot see that door');
  if (door.type === 'door-open') return refuse('That door is open');

  const near = readTokens(map.tokens).filter((t) => t.type !== 'object' && playsToken(userId, t))
    .flatMap((token) => (reachOfDoor(token, door, map, walls) === null ? [] : [token]));
  if (near.length === 0) return refuse(TOO_FAR);
  if (door.type !== 'door-locked') return refuse(NO_LOCK);
  if (data.how === 'pick' && door.stuck) return refuse(NOT_THIS_WAY);

  const checked = await Promise.all(near.map((token) => checkFor(campaignId, token, data.how)));
  const able = checked.filter((c): c is Candidate => !('refused' in c)).sort((a, b) => b.check.bonus - a.check.bonus);
  const chosen = able[0];
  if (!chosen) return refuse((checked[0] as { refused: string }).refused);
  const { token } = chosen;

  const { automation, rules } = await campaignSettings(campaignId);
  const state = getState(campaignId);
  const combatant = state.active ? state.combatants.find((c) => c.tokenId === token.id) : undefined;
  const surprised = surpriseRefusal(combatant, rules, 'act');
  if (surprised) return refuse(surprised);
  const { refusal, warning } = await incapacitatedRefusal(campaignId, actor.role, token);
  if (refusal) return refuse(refusal);

  const dc = lockDcOf(door, data.how);
  if (dc === null) {
    if (dmNotYetTold(JSON.stringify([campaignId, token.id, door.id]))) {
      await tellGms(campaignId, 'Locked door', `${token.name} tries to ${data.how} a locked door that has no DC. Open it in the Walls tools if it gives.`);
    }
    return refuse(DM_DECIDES);
  }

  const spend = !!combatant && spendsSlot(modeOf(automation, 'standardActions'), undefined);
  const used = 'The action is used this turn.';
  if (combatant) {
    const changed = changeEconomy(campaignId, token.id, (e) => (!spend ? null : e.action ? used : { ...e, action: true }));
    if (!changed.ok) return changed;
    if (spend) await resendInitiativeState(io, campaignId);
  }
  const purpose = data.how === 'force' ? 'Force a door (Strength)' : "Pick a lock (Thieves' Tools)";
  const rolled = await rollCheck(io, campaignId, actor, { token, mapId }, chosen.check, { purpose }, false, undefined, chosen.more);
  if (!rolled.ok) {
    if (spend && changeEconomy(campaignId, token.id, (e) => ({ ...e, action: false })).ok) await resendInitiativeState(io, campaignId);
    return rolled;
  }
  const opened = rolled.total >= dc;
  const tried = { ok: true as const, opened, how: data.how, total: rolled.total, ...(warning && { warning: `${warning}.` }) };
  // The action and the roll stand; the door is as it was until it is written below.
  once.acted({ ...tried, opened: false });
  if (opened) {
    const change = await withMapsLocked([mapId], async (tx) => {
      const fresh = await tx.map.findUnique({ where: { id: mapId }, select: { wallSegments: true } });
      const now = storedWalls(fresh?.wallSegments);
      const idx = now.findIndex((w) => w.id === door.id);
      // Opened or unlocked by another while the dice fell: nothing to change.
      if (idx === -1 || now[idx].type !== 'door-locked') return null;
      const before = now[idx];
      // Forced, an Arcane Lock's door stands open too; picked, the lock under the spell stays the spell's.
      const after = freed<WallSegment>({ ...before, type: data.how === 'force' || arcaneLockHolds(before) ? 'door-open' : 'door-closed' });
      now[idx] = after;
      await tx.map.update({ where: { id: mapId }, data: { wallSegments: toJson(now) } });
      return { before, after };
    });
    once.acted(tried);
    if (change) await context.changed(mapId, change.before, change.after);
  }
  return tried;
}
