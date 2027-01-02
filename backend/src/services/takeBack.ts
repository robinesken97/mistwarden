// Added for Mistwarden on 2027-01-02.
/**
 * The DM's Undo of an applied combat event (`combat.undo`), for one target or for all, and the same again the other way round.
 *
 * It works off what applying the event wrote (services/appliedChanges.ts), so it gives back that and nothing else. Hit points go by their
 * chain (utils/takeBack.ts replay): the order in which hits are taken back does not matter. Any other value gets what stood before it only where it
 * still is as the event left it. What somebody changed since stays, and the DM is told it with what it would be (`leftAsIs`); a second press
 * takes that back too (`changedToo`). Hit points count as changed where they moved by anything that is no applied event: a
 * number typed in, a potion, a rest.
 *
 * Where something came between that cannot be told apart any more (another shape, a maximum changed beside an effect that raises it, two casts of one
 * spell out of order, a ward made anew), nothing is changed and the DM is told in a sentence what to do by hand (`Told`).
 *
 * A concentration that its hit ended, at 0 hit points or by the save it asked for, however late that was answered (services/concentrationHits.ts), goes
 * back with all it held, unless the caster concentrates on something else by now or another hit that stands ended it too.
 *
 * What ran on from it and is not the event's own (experience given, what a card set) stays, and is said in a line (`ranOn`).
 *
 * All that is stored goes in one transaction, under the locks of the maps, then the campaign's effects (services/effects.ts applyEffect), the sheets, the
 * effects and areas themselves and the event; two DMs, or an event applied at the same moment, wait for each other there. Conditions follow the effects that gave them (services/effectConditions.ts).
 * The event stays `applied` and as old as it was: its targets say `takenBack`. It, the map, the effects, the order, the sheets and the areas go again to
 * the members whose own copy changed and to the GMs, so that nobody can tell that something they are not shown was taken back (websocket/changedOnly.ts).
 * shortcut: kept a day (KEPT_MS): purged as the next event is taken back; give it a clock of its own once a campaign piles up more than that.
 */

import { Prisma, type ActiveEffect, type AppliedChange, type Character } from '@prisma/client';
import type { Server } from 'socket.io';
import { prisma } from '../config/database';
import { sameConcentration, type PendingConcentrationSave } from '../utils/concentrationSaves';
import { withMapsLocked } from '../utils/mapTokens';
import { untangleMounts } from '../utils/mounts';
import { holdOwnerCreates } from '../utils/ownerLimit';
import { readTokens, toJson } from '../utils/prisma-json';
import { readEffects, type Effect } from '../utils/rules/effects/model';
import { deathSavesMode, effectiveMaxHitPoints } from '../utils/rules/hitPoints';
import type { CombatEvent, CombatLeftAsIs, CombatTarget } from '../utils/rules/effects/combatEvent';
import { differences, replay, savesOwed, turnBack, withEarlier, type Difference, type HpLink, type Link, type Pools, type WardLeft } from '../utils/takeBack';
import type { WallSegment } from '../types/walls';
import { CombatEventSchema, type CombatUndo } from '../validators/combatEvent';
import type { ChangedOnly } from '../websocket/changedOnly';
import { getState } from '../websocket/initiativeState';
import type { Token } from '../websocket/shared';
import { bestEffort, emitCharacterUpdated } from '../websocket/utils';
import { markUndoable, poolWards, savesOf, sheetPools, tokenPools, type Change } from './appliedChanges';
import { syncZones } from './areaZones';
import { settleHitPoints } from './bindingConditions';
import { oneAtATime, readEvent, sendCombatEvent, type CombatMember, type CombatOutcomeOf } from './combatEvents';
import { afterMaps, clearEffectConditions, setEffectConditions, type EndedRow } from './effectConditions';
import { changesSize } from './effectSize';
import { endRows, inForce, resendEffects, sameSpellRows, startAuras } from './effects';
import { announceWalls, storedWalls } from './doorLocks';
import { resendInitiativeState } from './initiative';
import { resendAreas } from './mapAreas';
import { fromTakenBack } from './moments';
import { rowTime, wardOf } from './pointWards';
import { endedConcentration } from './concentrationHits';
import { emitHitPoints, hpMaxBonuses } from './sheetHp';
import { dropStrikes, wallGivenBack, wallHitAgain } from './structures';
import { endSummonsOfCast } from './summons';
import { changeEconomy } from './turnEconomy';
import { viewsBefore } from './turnUndead';

type Plain = Record<string, unknown>;
type Tx = Prisma.TransactionClient;
type Differing = { differences: Difference[]; kept?: Difference[] };
type Whole = { was: Plain | null; is: Plain | null; round?: number };

const refuse = (error: string) => ({ ok: false as const, error });
export const OVER = 'That event is over';
export const NOTHING = 'Nothing of that can be taken back';
export const TAKEN_BACK = 'That is taken back already';
/** What is told instead of worked out: thrown in the transaction, so nothing of the press is stored. */
class Told extends Error {}
/** A link of the chain as it is stored, without whose it is. */
const linkOf = (change: unknown): HpLink => { const { of: _of, ...link } = change as HpLink & { of: string }; return link; };
const chained = ({ id, undone, eventId, change }: Pick<AppliedChange, 'id' | 'undone' | 'eventId' | 'change'>): Link => ({ ...linkOf(change), id, undone, eventId });
/** How long what an event changed is kept. */
const KEPT_MS = 24 * 3600_000;

const nameOf = (t: CombatTarget) => t.creature.realName ?? t.creature.name;

/** The targets a press is for: the one named, with the other tokens of its sheet among them, whose hit points and effects are the same; or all. */
function scopeOf(event: CombatEvent, tokenId: string | undefined): CombatTarget[] {
  const named = event.targets.find((t) => t.creature.tokenId === tokenId)?.creature;
  return tokenId === undefined ? event.targets : event.targets.filter((t) => t.creature.tokenId === tokenId || (!!named?.characterId && t.creature.characterId === named.characterId));
}

/** Whom what the event did is on. */
const changedOf = (eventId: string) => prisma.appliedChange.findMany({ where: { eventId, spent: false }, select: { targetId: true }, distinct: ['targetId'] });
/** The targets there is something to take back of. A miss, a passed save: nothing of the event is on those. What only came of the whole is said at each. */
function markedOf(event: CombatEvent, changes: ReadonlyArray<{ targetId: string | null }>): CombatTarget[] {
  const on = (t: CombatTarget) => scopeOf(event, t.creature.tokenId).some((s) => changes.some((c) => c.targetId === s.creature.tokenId));
  return event.targets.some(on) ? event.targets.filter(on) : event.targets;
}

/** `closed`: the server's own, for an event that was closed before all of it was applied (services/siege.ts): what of it had landed goes back. */
export async function undoEvent(io: Server, member: CombatMember, { eventId, targetTokenId, ...how }: CombatUndo, closed = false): Promise<CombatOutcomeOf> {
  if (member.role !== 'GM') return refuse('Only the DM can take back an event');
  const { campaignId } = member;
  const [again, changedToo] = [how.again === true, how.changedToo === true];
  return oneAtATime(eventId, async () => {
    const event = closed ? await closedEvent(campaignId, eventId) : await readEvent(campaignId, eventId);
    if (!event) return refuse(OVER);
    if (event.stage !== 'applied' && !closed) return refuse('That event is not applied yet');
    const changes = await changedOf(eventId);
    const marked = markedOf(event, changes);
    const scope = scopeOf(event, targetTokenId).filter((t) => marked.includes(t)).filter((t) => (again ? t.takenBack === true : changedToo ? t.leftAsIs !== undefined : !t.takenBack));
    if (changes.length === 0) return refuse(NOTHING);
    if (scope.length === 0) return refuse(again ? 'That is applied as it is' : changedToo ? 'Nothing was left as it is' : TAKEN_BACK);
    await prisma.appliedChange.deleteMany({ where: { campaignId, eventId: { not: eventId }, createdAt: { lt: new Date(Date.now() - KEPT_MS) } } });
    const was = JSON.parse(JSON.stringify(event)) as CombatEvent;
    const told = await copiesBefore(io, campaignId, eventId, member.userId);
    return told.during(async () => {
      const done = await new Turn(campaignId, event, marked, scope, again, changedToo).run().catch((err: unknown) => { if (err instanceof Told) return err.message; throw err; });
      if (typeof done === 'string') return refuse(done);
      if (!done) return refuse(NOTHING);
      await done.tell(io, member.userId);
      // Nothing of it may land on a wall any more either (services/structures.ts).
      if (!again && marked.every((t) => t.takenBack)) dropStrikes(campaignId, eventId);
      // A closed one was told as closed: sent again, it would look open.
      if (!closed) await sendCombatEvent(io, campaignId, event, false, false, was);
      return { ok: true as const };
    });
  });
}

/** A sheet's spell slots, as `differences` reads them. */
const slotsOf = (sheet: unknown) => { const { slots, pactSlots } = (sheet as { spellcasting?: Plain } | null)?.spellcasting ?? {}; return { spellcasting: { slots, pactSlots } }; };
const slotChanges = (was: unknown, is: unknown, by: 1 | -1): Difference[] =>
  differences(slotsOf(was), slotsOf(is)).filter((d) => d.path.at(-1) === 'expended' && 'is' in d && Math.sign(Number(d.is) - Number(d.was ?? 0)) === by);

/**
 * The caster's own slot, which the sheet spends once the server took the cast (frontend utils/combatCast.ts): kept with the event as a whole, so it
 * goes back with the last target and is spent again with the first. Of a cast at targets alone, as no other has an Undo.
 * True where the cast is taken back already: the slot this save has just spent is free again on the stored sheet.
 */
export async function noteCastSlot(io: Server, campaignId: string, eventId: string, characterId: string, was: unknown, is: unknown): Promise<boolean> {
  const spent = slotChanges(was, is, 1);
  if (spent.length === 0) return false;
  return oneAtATime(eventId, async () => {
    const event = await readEvent(campaignId, eventId);
    if (event?.actor?.characterId !== characterId || event.targets.length === 0) return false;
    if (markedOf(event, await changedOf(eventId)).every((t) => t.takenBack)) {
      await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${characterId} FOR UPDATE`;
        const { data } = await tx.character.findUniqueOrThrow({ where: { id: characterId }, select: { data: true } });
        const sheet = JSON.parse(JSON.stringify(data)) as Plain;
        turnBack(sheet, spent);
        await tx.character.update({ where: { id: characterId }, data: { data: toJson(sheet) } });
        await tx.appliedChange.create({ data: { campaignId, eventId, kind: 'sheet', rowId: characterId, change: toJson({ differences: spent }), undone: true } });
      });
      return true;
    }
    const before = JSON.parse(JSON.stringify(event)) as CombatEvent;
    await prisma.appliedChange.create({ data: { campaignId, eventId, kind: 'sheet', rowId: characterId, change: toJson({ differences: spent }) } });
    // Of a cast that changed nobody, its slot is all there is to take back: the DM's card says so only now.
    if (event.stage !== 'applied' || event.undoable) return false;
    await markUndoable(event);
    await sendCombatEvent(io, campaignId, event, false, false, before);
    return false;
  });
}

/** Slots a rest gave back are nobody's to give back again. */
export async function forgetRestedSlots(campaignId: string, characterId: string, was: unknown, is: unknown): Promise<void> {
  const back = new Set(slotChanges(was, is, -1).map((d) => JSON.stringify(d.path)));
  if (back.size === 0) return;
  const rows = await prisma.appliedChange.findMany({ where: { campaignId, kind: 'sheet', rowId: characterId, undone: false }, select: { id: true, change: true } });
  const ids = rows.filter((r) => (r.change as unknown as Partial<Differing>).differences?.every((d) => back.has(JSON.stringify(d.path)))).map((r) => r.id);
  await prisma.appliedChange.deleteMany({ where: { id: { in: ids } } });
}

/** What every member is sent now of all that taking this event back may send again. */
async function copiesBefore(io: Server, campaignId: string, eventId: string, userId: string): Promise<ChangedOnly> {
  const rows = await prisma.appliedChange.findMany({ where: { eventId }, select: { kind: true, rowId: true, mapId: true, change: true } });
  const told = await viewsBefore(io, campaignId);
  const on = ({ was, is }: Partial<Whole>) => { const id = (was ?? is)?.targetCharacterId; return typeof id === 'string' ? [id] : []; };
  const sheets = new Set(rows.flatMap((r) => (r.kind === 'effect' ? on(r.change as unknown as Partial<Whole>) : r.kind === 'sheet' || r.kind === 'hitPoints' ? [r.rowId] : [])));
  const maps = new Set(rows.flatMap((r) => (r.kind === 'area' && r.mapId ? [r.mapId] : [])));
  await primeCopies(io, told, campaignId, userId, sheets, maps);
  return told;
}

/** Besides the map, the order and the effects (viewsBefore): every member's copies of these sheets and of the areas of these maps. */
export async function primeCopies(io: Server, told: ChangedOnly, campaignId: string, userId: string, sheets: ReadonlySet<string>, maps: ReadonlySet<string>): Promise<void> {
  await told.during(() => told.prime(async () => {
    for (const row of await prisma.character.findMany({ where: { campaignId, id: { in: [...sheets] } } })) {
      await emitCharacterUpdated(campaignId, row, { characterId: row.id, userId, tokensChanged: false });
      await emitHitPoints(io, campaignId, row.id);
    }
    for (const mapId of maps) await resendAreas(campaignId, mapId);
  }));
}

/** Whether this change of a sheet or token is one of its concentration. */
const holdsConcentration = (c: AppliedChange): boolean => ((c.change as unknown as Partial<Differing>).differences ?? []).some((d) => d.path.includes('concentration'));

/** An event as stored, closed or not. */
async function closedEvent(campaignId: string, id: string): Promise<CombatEvent | null> {
  const row = await prisma.combatEvent.findFirst({ where: { id, campaignId }, select: { data: true } });
  const read = row && CombatEventSchema.safeParse(row.data);
  return read?.success ? read.data : null;
}

/** Whether the effect row `now` takes the place of `old`: by name, kind, user and creature (services/moments.ts put). */
function inPlace(now: Plain, old: Plain | null): boolean {
  const key = (row: Plain) => { const effect = row.effect as Partial<Effect> | null; return JSON.stringify([effect?.name, effect?.source?.kind, row.targetCharacterId, row.targetTokenId, row.sourceCharacterId, row.sourceTokenId]); };
  return !!old && now.id !== old.id && key(now) === key(old);
}

/** One press of Undo, or of the same again. */
class Turn {
  private readonly sheets = new Map<string, { row: Character; data: Plain; stood: number | null }>();
  private readonly tokens = new Map<string, Token[]>();
  private readonly touchedMaps = new Set<string>();
  /** The walls of the maps whose walls it hit, as they stood and as they are. */
  private readonly walls = new Map<string, { stood: WallSegment[]; now: WallSegment[] }>();
  private readonly areasOf = new Set<string>();
  private readonly ended: EndedRow[] = [];
  private readonly back: string[] = [];
  /** Who is on a mount again by this press, by token id. */
  private readonly seated = new Map<string, AppliedChange>();
  /** How high each token was before it. */
  private heights: ReadonlyMap<string, Token['elevation']> = new Map();
  private effects = false;
  private effectSizes = false;
  private readonly reactions: Array<{ tokenId: string; turnsBegun: number }> = [];
  private readonly left = new Map<CombatTarget, CombatLeftAsIs[]>();
  private readonly ranOn = new Map<CombatTarget, Set<string>>();
  /** Who no longer concentrates on what the event ended, by sheet or token: what that held does not come back. */
  private readonly lost = new Set<string>();
  /** Whose concentration another hit that stands ended too, or only held a spell for its casting: that is theirs to give back, or nobody's. */
  private readonly stillEnded = new Set<string>();
  /** The casts this press ended for the one it gave back: whose, and when. */
  private readonly endedCasts: Array<{ holder: string; castAt: string | null }> = [];
  private turning: readonly AppliedChange[] = [];
  private stood: ReadonlyMap<string, Pools | null> = new Map();

  constructor(private readonly campaignId: string, private readonly event: CombatEvent, /** The targets something of it is on. */ private readonly marked: CombatTarget[], private readonly scope: CombatTarget[], private readonly again: boolean, private readonly changedToo: boolean) {}

  async run(): Promise<this | null> {
    const ids = new Set(this.scope.map((t) => t.creature.tokenId));
    // What came of the event as a whole goes with its last target, and is back with the first.
    const whole = this.again || this.marked.every((t) => t.takenBack || ids.has(t.creature.tokenId));
    const all = await prisma.appliedChange.findMany({ where: { eventId: this.event.id }, orderBy: { id: 'asc' } });
    const mine = all.filter((c) => (c.targetId === null ? whole : ids.has(c.targetId)));
    if (!mine.some((c) => !c.spent)) return null;
    // An effect that changes a size settles it as it comes and goes (services/effectSize.ts); any other size is a form's, and goes back by itself.
    this.effectSizes = mine.some((c) => c.kind === 'effect' && [(c.change as unknown as Whole).was, (c.change as unknown as Whole).is].some((r) => !!r && changesSize(r as unknown as ActiveEffect)));
    const turned = mine.filter((c) => (this.again ? c.undone : !c.undone || (this.changedToo && !!(c.change as unknown as Differing).kept?.length)));
    const maps = await prisma.map.findMany({ where: { campaignId: this.campaignId }, select: { id: true, tokens: true } });
    const onMap = new Map(maps.flatMap((m) => readTokens(m.tokens).map((t) => [t.id, m.id] as const)));
    const mapIds = [...new Set(turned.flatMap((c) => (onMap.get(c.rowId) ?? c.mapId) ?? []))].filter((id) => maps.some((m) => m.id === id));
    await withMapsLocked(mapIds, async (tx) => {
      for (const m of await tx.map.findMany({ where: { id: { in: mapIds } }, select: { id: true, tokens: true } })) this.tokens.set(m.id, readTokens(m.tokens));
      // One writer of effects at a time, as where they are put on.
      await holdOwnerCreates(tx, 'activeEffect', this.campaignId);
      const sheetIds = [...new Set(turned.flatMap((c) => (c.kind === 'sheet' || (c.kind === 'hitPoints' && (c.change as unknown as { of: string }).of === 'sheet') ? [c.rowId] : [])))].sort();
      for (const id of sheetIds) {
        await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${id} FOR UPDATE`;
        const row = await tx.character.findFirst({ where: { id, campaignId: this.campaignId } });
        const data = JSON.parse(JSON.stringify(row?.data ?? null)) as Plain | null;
        if (row && data) this.sheets.set(id, { row, data, stood: sheetPools(row.gameSystem, data)?.current ?? null });
      }
      // The turn clock and a moved mark change a row without the lock above: read here, they wait until this is written.
      const ids = (kind: string) => turned.filter((c) => c.kind === kind).map((c) => c.rowId);
      await tx.$queryRaw`SELECT id FROM "ActiveEffect" WHERE id = ANY(${ids('effect')}) ORDER BY id FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM "MapArea" WHERE id = ANY(${ids('area')}) ORDER BY id FOR UPDATE`;
      await this.turn(tx, this.again ? turned : [...turned].reverse());
      for (const [id, { data }] of this.sheets) await tx.character.update({ where: { id }, data: { data: toJson(data) } });
      await this.unseat(tx);
      for (const id of this.touchedMaps) await tx.map.update({ where: { id }, data: { tokens: toJson(this.tokens.get(id)!) } });
      this.mark();
      // Without `updatedAt`, which says when it was applied: what outlives "Clear history" goes by it.
      await tx.$executeRaw`UPDATE "CombatEvent" SET "data" = ${JSON.stringify(this.event)}::jsonb WHERE id = ${this.event.id}`;
    });
    return this;
  }

  /**
   * The sheets and tokens first: whether a concentration is back says what becomes of the effects it held. The hit points last, as the maximum is what
   * the effects that stand then make it; how they stood is read before any of it.
   */
  private async turn(tx: Tx, changes: readonly AppliedChange[]): Promise<void> {
    const numbers = changes.filter((c) => c.kind === 'hitPoints');
    const stood = new Map<string, Pools | null>();
    for (const c of numbers) if (!stood.has(c.rowId)) stood.set(c.rowId, await this.pools(tx, c));
    [this.turning, this.stood] = [changes, stood];
    this.heights = new Map([...this.tokens.values()].flat().map((t) => [t.id, t.elevation]));
    const values = changes.filter((c) => c.kind === 'sheet' || c.kind === 'token');
    // Of a creature a concentration held, whether that is back is asked first.
    for (const c of [...values.filter(holdsConcentration), ...values.filter((c) => !holdsConcentration(c))]) await this.values(tx, c);
    for (const c of changes.filter((c) => c.kind === 'effect' || c.kind === 'area')) await this.row(tx, c);
    await this.hitPoints(tx, numbers, stood);
    await this.stays(tx, changes.filter((c) => c.kind === 'ranOn'));
    for (const c of changes.filter((c) => c.kind === 'wall')) await this.wall(tx, c);
    for (const c of changes.filter((c) => c.kind === 'reaction')) {
      this.reactions.push({ tokenId: c.rowId, turnsBegun: (c.change as unknown as { turnsBegun: number }).turnsBegun });
      await this.store(tx, c, c.change as unknown as Change);
    }
  }

  /** What was answered on a card, or rolled as a save of its own, is nobody's to turn: told in one line. */
  private async stays(tx: Tx, changes: readonly AppliedChange[]): Promise<void> {
    const named = new Set([...changes].sort((a, b) => a.id - b.id).map((c) => (c.change as unknown as { says: string }).says));
    if (named.size > 0 && !this.again) this.say({ targetId: null }, `Answered on a card or rolled as a save of its own, so it stays: ${[...named].join(', ')}. Take it back by hand.`);
    for (const c of changes) await this.store(tx, c, c.change as unknown as Change);
  }

  private async store(tx: Tx, { id }: Pick<AppliedChange, 'id'>, change: Change, undone = !this.again): Promise<void> {
    await tx.appliedChange.update({ where: { id }, data: { change: toJson(change), undone } });
  }

  /** The target a change came of; the whole event's is said at the first. */
  private targetOf = (c: Pick<AppliedChange, 'targetId'>): CombatTarget => this.scope.find((t) => t.creature.tokenId === c.targetId) ?? this.scope[0];
  private say(c: Pick<AppliedChange, 'targetId'>, line: string): void {
    const target = this.targetOf(c);
    this.ranOn.set(target, (this.ranOn.get(target) ?? new Set()).add(line));
  }
  private leave(c: Pick<AppliedChange, 'targetId'>, left: CombatLeftAsIs): void {
    const target = this.targetOf(c);
    this.left.set(target, [...(this.left.get(target) ?? []), left]);
  }
  private tokenNow(id: string): { mapId: string; at: number; token: Token } | null {
    for (const [mapId, list] of this.tokens) {
      const at = list.findIndex((t) => t.id === id);
      if (at !== -1) return { mapId, at, token: list[at] };
    }
    return null;
  }
  /** Whose row it is, for a line about somebody who is not the target itself. */
  private nameOfRow(c: AppliedChange): string {
    const target = this.targetOf(c);
    if (c.rowId === target.creature.tokenId || c.rowId === target.creature.characterId) return nameOf(target);
    return this.sheets.get(c.rowId)?.row.name ?? this.tokenNow(c.rowId)?.token.name ?? nameOf(target);
  }

  // ── Walls ──

  /** What a door or wall piece lost to it, by its hit points as they are now: a later hit stands, and none of it goes above the maximum. */
  private async wall(tx: Tx, c: AppliedChange): Promise<void> {
    const change = c.change as unknown as { lost: number; before: WallSegment };
    if (!this.walls.has(c.mapId!)) {
      const map = await tx.map.findFirst({ where: { id: c.mapId!, campaignId: this.campaignId }, select: { wallSegments: true } });
      const stood = storedWalls(map?.wallSegments);
      this.walls.set(c.mapId!, { stood, now: [...stood] });
    }
    const { now } = this.walls.get(c.mapId!)!;
    const at = now.findIndex((w) => w.id === c.rowId);
    if (at === -1) this.say(c, 'A wall it hit is no longer there.');
    else {
      now[at] = this.again ? wallHitAgain(now[at], change) : wallGivenBack(now[at], change);
      await tx.map.update({ where: { id: c.mapId! }, data: { wallSegments: toJson(now) } });
    }
    return this.store(tx, c, change);
  }

  /**
   * A rider and its mount that are not in one place any more, or a mount that is gone, are not put together again: a move would drag the two along apart.
   * The two together are at one height (5E), the mount's: where the fall of one alone is taken back, and where that of the mount is after the rider's.
   */
  private async unseat(tx: Tx): Promise<void> {
    const lifted = (t: Token) => (this.heights.get(t.id) ?? 0) !== (t.elevation ?? 0);
    // Who sat on a creature that is gone again sits on nothing, whoever else was seated or lifted.
    for (const [mapId, list] of this.tokens) this.tokens.set(mapId, untangleMounts(list));
    if (this.seated.size === 0 && ![...this.tokens.values()].flat().some(lifted)) return;
    const fifth = ((await tx.campaign.findUniqueOrThrow({ where: { id: this.campaignId }, select: { gameSystem: true } })).gameSystem ?? 'FIFTH_EDITION') === 'FIFTH_EDITION';
    for (const [mapId, list] of this.tokens) {
      const next: Token[] = [];
      for (const t of list) {
        const seat = this.seated.get(t.id);
        const mounted = t.mountedOn ? list.find((m) => m.id === t.mountedOn) : undefined;
        if (seat && !(mounted && mounted.position.x === t.position.x && mounted.position.y === t.position.y)) {
          // The height it would be back at was its mount's: it stays at the one it has, and the other is not offered.
          this.say(seat, `${this.nameOfRow(seat)} is not on its mount again: the two are apart now. It stays at a height of ${this.heights.get(t.id) ?? 0} ft.`);
          await this.offerNoHeight(tx, seat);
          next.push({ ...t, mountedOn: null, elevation: this.heights.get(t.id) });
        } else if (fifth && mounted && (seat || lifted(mounted)) && (mounted.elevation ?? 0) !== (t.elevation ?? 0)) {
          if (seat) await this.offerNoHeight(tx, seat);
          next.push({ ...t, elevation: mounted.elevation });
          this.touchedMaps.add(mapId);
        } else next.push(t);
      }
      this.tokens.set(mapId, next);
    }
  }
  /** The height that somebody changed since is not for the DM to take back too. */
  private async offerNoHeight(tx: Tx, c: AppliedChange): Promise<void> {
    const ids = this.turning.filter((t) => t.kind === 'token' && t.rowId === c.rowId).map((t) => t.id);
    for (const row of await tx.appliedChange.findMany({ where: { id: { in: ids } } })) {
      const { differences, kept } = row.change as unknown as Partial<Differing>;
      if (!differences || !kept?.some((d) => d.path[0] === 'elevation')) continue;
      const others = kept.filter((d) => d.path[0] !== 'elevation');
      await this.store(tx, row, { differences, ...(others.length > 0 && { kept: others }) });
    }
    const what = `${this.nameOfRow(c)}: elevation`;
    const target = this.targetOf(c);
    this.left.set(target, (this.left.get(target) ?? []).filter((l) => l.what !== what));
  }

  // ── Values of a sheet or a token ──

  private async values(tx: Tx, c: AppliedChange): Promise<void> {
    const change = c.change as unknown as Differing | Whole;
    if (!('differences' in change)) return this.token(tx, c, change);
    const found = c.kind === 'token' ? this.tokenNow(c.rowId) : null;
    const root = c.kind === 'sheet' ? this.sheets.get(c.rowId)?.data : found && (JSON.parse(JSON.stringify(found.token)) as Plain);
    if (!root) {
      this.say(c, `${this.nameOfRow(c)} is no longer there.`);
      return this.store(tx, c, change);
    }
    const list = this.again ? change.differences.filter((d) => !change.kept?.some((k) => JSON.stringify(k) === JSON.stringify(d))) : c.undone ? change.kept ?? [] : change.differences;
    const summon = c.kind === 'token' ? (root.summon ?? null) as Plain | null : null;
    const freed = !this.again && list.some((d) => d.path[0] === 'summon') ? String(summon?.casterCharacterId) : null;
    if (freed && this.lost.has(freed)) return this.say(c, `${this.nameOfRow(c)} hung on a concentration that is not back.`);
    if (freed && this.stillEnded.has(freed)) return this.store(tx, c, change);
    const all = c.kind === 'token' && this.effectSizes ? list.filter((d) => d.path[0] !== 'size') : list;
    const over = endedConcentration({ differences: all });
    const holder = () => (c.kind === 'sheet' ? root : (root.creatureState ?? {}) as Plain);
    if (over && this.again && holder().concentration && sameConcentration(holder().concentration, over.was)) over.was = holder().concentration as Plain;
    // Where it concentrates on something by now, that is left alone below, as any other value.
    const free = over && !this.again && !holder().concentration;
    if (over && (free || this.changedToo) && !this.again && (await this.staysEnded(tx, c, over.was))) return this.store(tx, c, change);
    // Its time is up: neither back nor offered, and what the caster holds by now is left alone.
    if (over && !this.again && !this.anyRuns(c)) {
      this.stillEnded.add(c.rowId);
      this.say(c, `${String(over.was.spell)} would be over by now.`);
      return this.store(tx, c, change);
    }
    // Nobody at 0 hit points concentrates: for the DM to take back too, once it stands again.
    const down = free && (await this.staysDown(tx, c)) ? all.filter((d) => d === over || d.path[0] === 'activeEffects') : [];
    if (down.length > 0) {
      this.lost.add(c.rowId);
      this.leave(c, { what: `${this.nameOfRow(c)}: concentration`, now: 'none at 0 hit points', back: String(over!.was.spell) });
    }
    // The DM takes that back too: what it concentrates on by now ends with all it holds, as for any new concentration.
    if (over && this.changedToo && holder().concentration && !sameConcentration(holder().concentration, over.was)) await this.endHeld(tx, c, holder().concentration as Plain);
    const own = all.filter((d) => !down.includes(d));
    const earlier = this.again || !own.some((d) => 'gone' in d && d.gone.length > 0) ? []
      : (await tx.appliedChange.findMany({ where: { campaignId: this.campaignId, kind: c.kind, rowId: c.rowId, undone: true, id: { lt: c.id } }, select: { change: true } }))
        .flatMap(({ change: e }) => ('differences' in (e as object) ? (e as unknown as Differing).differences : []));
    const left = turnBack(root, withEarlier(own, earlier), this.again, this.changedToo);
    if (found) {
      this.tokens.get(found.mapId)![found.at] = root as unknown as Token;
      if (root.mountedOn && root.mountedOn !== found.token.mountedOn) this.seated.set(c.rowId, c);
      this.touchedMaps.add(found.mapId);
    }
    // A save offered went with a concentration that a hit that stands ended: put right there.
    if (!holder().concentration) for (const d of left.filter((d) => d.path.at(-1) === 'pendingSaves')) if (await this.intoEndOfHeld(tx, c, d)) left.splice(left.indexOf(d), 1);
    const kept = this.again ? [] : [...down, ...left.filter((d) => this.judge(c, d, root))];
    await this.store(tx, c, { differences: change.differences, ...(kept.length > 0 && { kept }) });
  }

  /** Whether anything this concentration held, as the event ended it, would still be there; so too where it held nothing. */
  private anyRuns(c: AppliedChange): boolean {
    const mine = (summon: unknown) => (summon as { casterCharacterId?: string } | null | undefined)?.casterCharacterId === c.rowId;
    const held = this.turning.flatMap((e): boolean[] => {
      const change = e.change as unknown as Partial<Whole & Differing>;
      if (e.kind === 'token' && change.differences) return change.differences.some((d) => d.path[0] === 'summon') && mine(this.tokenNow(e.rowId)?.token.summon) ? [true] : [];
      if (!change.was || change.is) return [];
      if (e.kind === 'token' && mine(change.was.summon)) {
        const clock = this.turning.find((o) => o.kind === 'effect' && o.rowId === (change.was!.summon as Plain).effectId)?.change as unknown as Whole | undefined;
        return [!clock?.was || this.runsOn(clock.was, clock.round) !== null];
      }
      return (e.kind === 'effect' || e.kind === 'area') && change.was.concentrationOf === c.rowId ? [this.runsOn(change.was, change.round) !== null] : [];
    });
    return held.length === 0 || held.includes(true);
  }

  /** What this creature's concentration holds ends; the creatures it summoned once this is stored (`tell`). */
  private async endHeld(tx: Tx, c: AppliedChange, { spell, startedAt }: Plain): Promise<void> {
    if ((await endRows(tx, { campaignId: this.campaignId, concentrationOf: c.rowId }, this.ended)) > 0) this.effects = true;
    const areas = await tx.mapArea.findMany({ where: { concentrationOf: c.rowId, map: { campaignId: this.campaignId } }, select: { id: true, mapId: true } });
    await tx.mapArea.deleteMany({ where: { id: { in: areas.map((a) => a.id) } } });
    for (const { mapId } of areas) this.areasOf.add(mapId);
    if (c.kind === 'sheet') this.endedCasts.push({ holder: c.rowId, castAt: typeof startedAt === 'string' ? startedAt : null });
    this.say(c, `${this.nameOfRow(c)} no longer concentrates on ${String(spell)}: what that held is over.`);
  }

  /** The end of this creature's concentration by a later change that stands, rewritten by `work`; false where there is none. */
  private async endOfHeld(tx: Tx, c: AppliedChange, work: (was: Plain & { pendingSaves?: PendingConcentrationSave[] }) => void): Promise<boolean> {
    const end = (await tx.appliedChange.findMany({ where: { campaignId: this.campaignId, rowId: c.rowId, kind: { in: ['sheet', 'token'] }, undone: false, id: { gt: c.id } }, orderBy: { id: 'desc' } })).find((e) => endedConcentration(e.change));
    if (!end) return false;
    const change = JSON.parse(JSON.stringify(end.change)) as Differing;
    work(endedConcentration(change)!.was);
    await tx.appliedChange.update({ where: { id: end.id }, data: { change: toJson(change) } });
    return true;
  }
  private intoEndOfHeld = (tx: Tx, c: AppliedChange, d: Difference) => this.endOfHeld(tx, c, (was) => { turnBack(was, [{ ...d, path: ['pendingSaves'] }], this.again); });

  /** Whether this concentration stays over although the change that ended it is taken back: another that stands ended it too, or what it held ready is gone. */
  private async staysEnded(tx: Tx, c: AppliedChange, was: Plain): Promise<boolean> {
    const others = await tx.appliedChange.findMany({ where: { campaignId: this.campaignId, rowId: c.rowId, kind: c.kind, undone: false, eventId: { not: this.event.id } }, select: { change: true } });
    const too = others.some(({ change }) => sameConcentration(endedConcentration(change)?.was, was));
    if (!too && !was.holding) return false;
    this.stillEnded.add(c.rowId);
    this.say(c, too ? `${this.nameOfRow(c)} lost its concentration on ${String(was.spell)} to another hit too.` : `${this.nameOfRow(c)} no longer holds ${String(was.spell)} ready: cast it again by hand.`);
    return true;
  }

  /** Whether its creature is at 0 hit points once this press is done: another hit took it there. */
  private async staysDown(tx: Tx, c: AppliedChange): Promise<boolean> {
    const live = this.stood.get(c.rowId) ?? (await this.pools(tx, { ...c, change: { of: c.kind } }));
    if (!live) return false;
    const rows = await tx.appliedChange.findMany({ where: { campaignId: this.campaignId, kind: 'hitPoints', rowId: c.rowId }, orderBy: { id: 'asc' } });
    const turned = new Set(this.turning.filter((t) => t.kind === 'hitPoints' && t.rowId === c.rowId).map((t) => t.id));
    const { now, elsewhere } = replay(rows.map(chained), turned, live);
    const then = elsewhere && !this.changedToo ? live : now;
    return (then.form ?? then.current) <= 0;
  }

  /** What was left alone, told to the DM: true for a value they may still take back. What only keeps the books is said to nobody. */
  private judge(c: AppliedChange, d: Difference, root: Plain): boolean {
    const keys = d.path.map((k) => (typeof k === 'string' ? k : k.named));
    const at = keys.indexOf('concentration');
    if (at !== -1) {
      const holder = at === 0 ? root : (root.creatureState ?? {}) as Plain;
      const spell = (v: unknown) => { const name = (v as { spell?: unknown } | null | undefined)?.spell; return typeof name === 'string' ? name : null; };
      const now = spell(holder.concentration);
      if (keys.at(-1) !== 'concentration') {
        if (!now) this.say(c, `${this.nameOfRow(c)} lost its concentration since: set it again by hand.`);
        return false;
      }
      if ('gone' in d || !spell(d.was)) return false;
      this.lost.add(c.rowId);
      this.leave(c, { what: `${this.nameOfRow(c)}: concentration`, now: now ?? 'none', back: spell(d.was)! });
      return true;
    }
    if ('gone' in d || keys[0] === 'creatureState' || keys[0] === 'metadata') return false;
    const [now, back] = [d.path.reduce<unknown>((v, k) => (typeof k === 'string' ? (v as Plain | undefined)?.[k] : undefined), root), d.was];
    const words = (v: unknown): string | null => (typeof v === 'number' || typeof v === 'string' ? String(v) : typeof v === 'boolean' ? (v ? 'yes' : 'no') : v === undefined || v === null ? 'none' : null);
    const [nowWords, backWords] = [words(now), words(back)];
    if (nowWords === null || backWords === null) return false;
    const what = keys.slice(-2).join(' ').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
    this.leave(c, { what: `${this.nameOfRow(c)}: ${what}`.slice(0, 300), now: nowWords.slice(0, 300), back: backWords.slice(0, 300) });
    return true;
  }

  /** A token that came (a summoned creature) or went with the event. */
  private async token(tx: Tx, c: AppliedChange, change: Whole): Promise<void> {
    const now = this.tokenNow(c.rowId);
    const wanted = this.again ? change.is : change.was;
    if (now && !wanted) {
      this.tokens.get(now.mapId)!.splice(now.at, 1);
      this.touchedMaps.add(now.mapId);
      return this.store(tx, c, this.again ? { ...change, was: now.token as unknown as Plain } : { ...change, is: now.token as unknown as Plain });
    }
    if (!now && wanted && !this.again) {
      const summon = wanted.summon as { casterCharacterId: string; concentration?: boolean; effectId?: string | null } | null | undefined;
      if (summon?.concentration && this.lost.has(summon.casterCharacterId)) return this.say(c, `${String(wanted.name)} hung on a concentration that is not back.`);
      if (!(await this.standsNow(tx, c)) || (summon?.concentration && this.stillEnded.has(summon.casterCharacterId))) return this.store(tx, c, change);
      const clock = summon?.effectId ? this.turning.find((e) => e.kind === 'effect' && e.rowId === summon.effectId)?.change as unknown as Whole | undefined : undefined;
      if (clock?.was && !this.stillRuns({ ...c, kind: 'effect' }, clock.was, clock.round)) return this.store(tx, c, change);
    }
    if (!now && wanted && c.mapId && this.tokens.has(c.mapId)) {
      this.tokens.get(c.mapId)!.push(wanted as unknown as Token);
      this.touchedMaps.add(c.mapId);
      if (getState(this.campaignId).active) this.say(c, `${String(wanted.name)} is back on the map, not in the initiative.`);
    }
    return this.store(tx, c, change);
  }

  // ── Hit points ──

  /** The effects in force that are wards on this creature, the oldest first. */
  private wardRows = async (tx: Tx, of: 'sheet' | 'token', id: string) => (await tx.activeEffect.findMany({ where: { ...inForce(this.campaignId), ...(of === 'sheet' ? { targetCharacterId: id } : { targetTokenId: id }) }, orderBy: { createdAt: 'asc' } }))
    .flatMap((row) => { const ward = wardOf(row); return ward ? [{ row, ward }] : []; });

  /** The maximum of a sheet as the effects that stand make it (Aid, exhaustion). */
  private async maximumOf(tx: Tx, { row, data }: { row: Character; data: Plain }): Promise<number | null> {
    const stored = (data.hp as Plain | undefined)?.maximum;
    if (typeof stored !== 'number') return null;
    return effectiveMaxHitPoints(stored, (await hpMaxBonuses(tx, this.campaignId, [{ id: row.id, gameSystem: row.gameSystem, data }])).get(row.id)?.all ?? 0);
  }

  /** Everything the chain of this creature counts, as it stands. */
  private async pools(tx: Tx, c: AppliedChange): Promise<Pools | null> {
    const { of } = c.change as unknown as { of: 'sheet' | 'token' };
    const sheet = of === 'sheet' ? this.sheets.get(c.rowId) : undefined;
    const pools = sheet ? sheetPools(sheet.row.gameSystem, sheet.data) : of === 'token' ? tokenPools(this.tokenNow(c.rowId)?.token) : null;
    if (!pools) return null;
    const wards = (await this.wardRows(tx, of, c.rowId)).map((w) => w.ward);
    if (!sheet) return { ...pools, wards };
    const { automation } = await tx.campaign.findUniqueOrThrow({ where: { id: this.campaignId }, select: { automation: true } });
    const max = await this.maximumOf(tx, sheet);
    return { ...pools, current: Math.min(pools.current, max ?? Infinity), max, wards: [...wards, ...poolWards(sheet.data)], saves: sheet.row.gameSystem === 'FIFTH_EDITION' && deathSavesMode(automation) === 'auto' ? savesOf(sheet.data) : null };
  }

  private async hitPoints(tx: Tx, changes: readonly AppliedChange[], stood: ReadonlyMap<string, Pools | null>): Promise<void> {
    for (const rowId of new Set(changes.map((c) => c.rowId))) {
      const turned = changes.filter((c) => c.rowId === rowId);
      const { of } = turned[0].change as unknown as { of: 'sheet' | 'token' };
      const sheet = of === 'sheet' ? this.sheets.get(rowId) : undefined;
      const found = of === 'token' ? this.tokenNow(rowId) : null;
      const live = stood.get(rowId);
      if (!live || (!sheet && !found)) {
        this.say(turned[0], `${this.nameOfRow(turned[0])} is no longer there.`);
        for (const c of turned) await this.store(tx, c, c.change as unknown as Change);
        continue;
      }
      // Of every event on this creature, under its lock: an older one may have been applied meanwhile.
      const rows = await tx.appliedChange.findMany({ where: { campaignId: this.campaignId, kind: 'hitPoints', rowId }, orderBy: { id: 'asc' } });
      const links = rows.map(chained);
      const { now, links: played, elsewhere, told } = replay(links, new Set(turned.map((c) => c.id)), live);
      const who = this.nameOfRow(turned[0]);
      if (told === 'maximum') throw new Told(`The hit point maximum of ${who} has changed since. Set the hit points and the maximum by hand.`);
      // A form comes and goes with the change that is turned, never with a later one.
      if (told === 'shape' || (sheet && (now.form === null) !== !(sheet.data.hp as Plain).form)) throw new Told(`${who} has changed shape since. Set the hit points by hand.`);
      // Nobody stands above the maximum there is now: after a full rest, or once an Aid is over, there is nothing to ask.
      const max = sheet ? await this.maximumOf(tx, sheet) : found!.token.hp!.max;
      const capped = (pools: Pools): Pools => (max === null ? pools : { ...pools, current: Math.min(pools.current, max) });
      const wanted = capped(now);
      if (elsewhere && !this.again && !this.changedToo) {
        const [nowIs, backIs] = [inPlay(capped(live)), inPlay(wanted)];
        if (nowIs !== backIs) {
          this.leave(turned[0], { what: `${this.nameOfRow(turned[0])}: hit points`, now: nowIs, back: backIs });
          continue;
        }
      }
      const token = found && { ...found.token };
      await this.savesOwed(tx, turned[0], sheet?.data ?? (token?.creatureState as Plain | undefined), links.slice(-played.length), played);
      // Put on again after a rest or a potion, what those would have given then cannot be told: the number is for the DM to look at.
      if (elsewhere && this.again) this.say(turned[0], `${who}: the hit points changed since by something else. Check them: ${inPlay(wanted)} now.`);
      for (const { id, undone, eventId: _event, ...link } of played) await this.store(tx, { id }, { of, ...link }, undone);
      if ((live.form ?? live.current) <= 0 && (wanted.form ?? wanted.current) > 0) await this.fellByAnother(tx, turned[0], sheet?.data ?? (token?.creatureState as Plain | undefined), rows);
      if (sheet) await this.intoSheet(tx, sheet.data, wanted);
      else if (found) {
        this.tokens.get(found.mapId)![found.at] = { ...token!, hp: { ...found.token.hp!, current: wanted.current, temp: wanted.temp } };
        this.touchedMaps.add(found.mapId);
      }
      await this.wards(tx, of, turned[0], wanted.wards, links);
    }
  }

  /** Another hit, which stands, brought it to 0 and would not have without this one: the concentration that ended then is that hit's to give back, so the DM is told. */
  private async fellByAnother(tx: Tx, c: AppliedChange, holder: Plain | undefined, rows: readonly AppliedChange[]): Promise<void> {
    if (this.again || holder?.concentration) return;
    const felled = rows.flatMap(({ eventId, change }) => { const { after } = change as unknown as HpLink; return after && (after.form ?? after.current) <= 0 ? [eventId] : []; });
    const others = await tx.appliedChange.findMany({ where: { campaignId: this.campaignId, rowId: c.rowId, kind: { in: ['sheet', 'token'] }, undone: false, eventId: { in: felled, not: this.event.id } }, orderBy: { id: 'desc' } });
    const ended = others.flatMap(({ change }) => (change as unknown as Partial<Differing>).differences ?? []).find((d) => d.path.at(-1) === 'concentration' && !('gone' in d) && !!d.was && !d.is);
    const spell = ended && !('gone' in ended) ? (ended.was as { spell?: unknown }).spell : undefined;
    if (typeof spell === 'string') this.say(c, `${this.nameOfRow(c)} would not have dropped to 0 and still concentrate on ${spell}: set it again by hand.`);
  }

  /** The concentration saves its hits owe, by what of them reaches it now. `holder`: the sheet, or the token's state (changed in place). */
  private async savesOwed(tx: Tx, c: AppliedChange, holder: Plain | undefined, were: readonly Link[], are: readonly Link[]): Promise<void> {
    /** A save asked for again, or only now, is for what is held now. */
    const castOf = ({ spell, startedAt }: Plain) => { for (const l of are) if (l.owed && !l.undone && !l.cast) l.cast = { spell, startedAt }; };
    const held = holder?.concentration as (Plain & { pendingSaves?: PendingConcentrationSave[] }) | null | undefined;
    if (!held || typeof held.spell !== 'string') {
      // Ended since by a hit that stands: what was owed then is put right, for when that is taken back.
      if (await this.endOfHeld(tx, c, (was) => { was.pendingSaves = savesOwed(was.pendingSaves ?? [], were, are); castOf(was); })) return;
      if (!this.again && !this.stillEnded.has(c.rowId) && are.some((l, i) => l.undone && !were[i].undone && l.owed && !l.taken?.held)) this.say(c, `${this.nameOfRow(c)} lost its concentration since: set it again by hand.`);
      return;
    }
    const saves = savesOwed(held.pendingSaves ?? [], were, are);
    castOf(held);
    if (saves.length > 0 || held.pendingSaves) holder!.concentration = { ...held, pendingSaves: saves };
  }

  /** The wards of a creature, each with what the chain leaves of it: a row that hits used up is made again, one they use up now ends. */
  private async wards(tx: Tx, of: 'sheet' | 'token', c: AppliedChange, wanted: readonly WardLeft[] | null, links: readonly HpLink[]): Promise<void> {
    if (!wanted) return;
    const data = of === 'sheet' ? this.sheets.get(c.rowId)?.data : undefined;
    for (const { id, left } of data ? poolWards(data) : []) {
      const back = wanted.find((w) => w.id === id);
      const entry = (data!.featuresAndTraits as Plain[]).find((f) => `pool:${String(f.name)}` === id)!;
      if (back && back.left !== left) entry.pool = { ...(entry.pool as Plain), used: Math.max(0, (Number((entry.pool as Plain).used) || 0) + left - back.left) };
    }
    const standing = await this.wardRows(tx, of, c.rowId);
    const rowsWanted = wanted.filter((w) => !w.id.startsWith('pool:'));
    for (const { id, left, max, stays } of rowsWanted.filter((w) => w.left > 0 || w.stays)) {
      const row = standing.find((s) => s.ward.id === id)?.row;
      const made = row ? null : await tx.appliedChange.findFirst({ where: { campaignId: this.campaignId, kind: 'ward', rowId: id }, orderBy: { id: 'desc' } });
      if (!row && !made) continue;
      const name = made && this.labelOf({ kind: 'effect', change: null }, (made.change as unknown as Whole).was);
      if (name && standing.some((s) => readEffects([s.row.effect])?.[0]?.name === name)) throw new Told(`${name} was made anew on ${this.nameOfRow(c)} since. Set what is left of it and the hit points by hand.`);
      const { was, round } = made ? made.change as unknown as Whole : { was: null, round: undefined };
      const source = row ? (JSON.parse(JSON.stringify(row)) as Plain) : this.stillRuns(c, was!, round, 'effect');
      if (!source || (left <= 0 && !stays)) continue;
      const { absorbed: _old, ...effect } = source.effect as Plain;
      const next = { ...source, effect: { ...effect, ...(max > left && { absorbed: max - left }) } };
      if (row) await this.rewrite(tx, { kind: 'effect', rowId: id }, next, [{ path: ['effect'] }]);
      else if (await this.hasPlace(tx, { kind: 'effect' }, next)) { await this.write(tx, { kind: 'effect', rowId: id }, { ...next, setConditions: [] }); this.back.push(id); }
      this.effects = true;
    }
    const ofChain = new Set(links.flatMap((l) => [...(l.before?.wards ?? []), ...(l.after?.wards ?? [])].map((w) => w.id).concat('effect' in l.did && l.did.ward ? [l.did.ward.id] : [])));
    for (const { row, ward } of standing.filter((s) => ofChain.has(s.ward.id) && !rowsWanted.some((w) => w.id === s.ward.id))) {
      const fight = getState(this.campaignId);
      await tx.appliedChange.create({ data: { campaignId: this.campaignId, eventId: this.event.id, targetId: c.targetId, kind: 'ward', rowId: ward.id, change: toJson({ was: row, is: null, ...(fight.active && { round: fight.round }) }) } });
      await endRows(tx, { id: ward.id, campaignId: this.campaignId }, this.ended);
      this.effects = true;
    }
  }

  private async intoSheet(tx: Tx, data: Plain, pools: Pools): Promise<void> {
    const { form, ...hp } = data.hp as Plain;
    const formIs = form as Plain | undefined;
    data.hp = { ...hp, current: pools.current, ...((pools.temp > 0 || hp.temporary !== undefined) && { temporary: pools.temp }), ...(formIs && { form: { ...formIs, current: pools.form } }) };
    if (pools.temp === 0) delete (data.hp as Plain).temporaryFrom;
    if (pools.saves && (data.deathSaves || pools.saves.successes || pools.saves.failures)) data.deathSaves = { ...(data.deathSaves as object | undefined), ...pools.saves };
    // Above 0 hit points nobody is dying (SRD 5.1, Death Saving Throws): a save an other hit cost it there is not owed either.
    const saves = data.deathSaves as { successes?: number; failures?: number } | undefined;
    const { automation } = await tx.campaign.findUniqueOrThrow({ where: { id: this.campaignId }, select: { automation: true } });
    if (pools.current > 0 && (saves?.failures || saves?.successes) && deathSavesMode(automation) !== 'manual') data.deathSaves = { ...saves, successes: 0, failures: 0 };
  }

  // ── Effects and areas ──

  /** `seen`: the changes of other events this one was reached by, as what comes or goes in their stead. Each is turned once. */
  private async row(tx: Tx, c: AppliedChange, seen: Set<number> = new Set()): Promise<void> {
    const inStead = seen.size > 0;
    seen.add(c.id);
    const change = c.change as unknown as Differing | Whole;
    const isEffect = c.kind === 'effect';
    const live = isEffect ? await tx.activeEffect.findFirst({ where: { id: c.rowId, campaignId: this.campaignId } }) : await tx.mapArea.findFirst({ where: { id: c.rowId, map: { campaignId: this.campaignId } } });
    if (isEffect) this.effects = true;
    if ('differences' in change) {
      const root = live && (JSON.parse(JSON.stringify(live)) as Plain);
      if (root) {
        this.sayLeft(c, root, turnBack(root, change.differences, this.again));
        await this.rewrite(tx, c, root, change.differences);
      } else if (!(await this.intoEnd(tx, c, change.differences))) this.say(c, `${this.labelOf(c, await this.asItWas(tx, c))} is over since: what this changed of it stays.`);
      return this.store(tx, c, change);
    }
    const wanted = this.again ? change.is : change.was;
    if (isEffect && change.is === null) {
      // Its own moment ended it, and the use of the turn behind that was taken back (services/moments.ts): this one stands, applied again or not.
      if (this.again && !inStead && (await this.endedForNothing(tx, c, change.was!))) return;
      // It came with a hit or cast whose use was taken back, and is over with it: what it took the place of comes and goes in its stead.
      const event = await fromTakenBack(tx, this.campaignId, change.was!.effect);
      if (event) {
        for (const e of await this.changesOf(tx, event)) if (!seen.has(e.id) && (e.change as unknown as Whole).is === null && inPlace(change.was!, (e.change as unknown as Whole).was)) await this.row(tx, e, seen);
        return this.store(tx, c, change);
      }
    }
    if (isEffect && !inStead) await this.inOrder(tx, c, change);
    if (live && !wanted) {
      // As it is now: that is what comes back with the next press.
      const now = JSON.parse(JSON.stringify(live)) as Plain;
      if (isEffect) await endRows(tx, { id: c.rowId, campaignId: this.campaignId }, this.ended);
      else { await tx.mapArea.delete({ where: { id: c.rowId } }); this.areasOf.add(String(now.mapId)); }
      const fight = getState(this.campaignId);
      return this.store(tx, c, { ...(this.again ? { ...change, was: now } : { ...change, is: now }), ...(fight.active && { round: fight.round }) });
    }
    if (!live && wanted && !(isEffect && (await fromTakenBack(tx, this.campaignId, wanted.effect))) && (await this.standsNow(tx, c))) {
      if (!this.again && typeof wanted.concentrationOf === 'string' && this.lost.has(wanted.concentrationOf)) {
        // Not turned: it comes with the concentration, where the DM takes that back too.
        return this.say(c, `${this.labelOf(c, wanted)} hung on a concentration that is not back.`);
      }
      if (!this.again && typeof wanted.concentrationOf === 'string' && this.stillEnded.has(wanted.concentrationOf)) return this.store(tx, c, change);
      const row = this.stillRuns(c, wanted, change.round);
      if (row && (await this.hasPlace(tx, c, row))) {
        await this.write(tx, c, isEffect ? { ...row, setConditions: [] } : row);
        if (isEffect) this.back.push(c.rowId);
      }
    }
    return this.store(tx, c, change);
  }

  /** The effects that came, went or went on with that event. */
  private changesOf = (tx: Tx, eventId: string) => tx.appliedChange.findMany({ where: { campaignId: this.campaignId, eventId, kind: 'effect' }, orderBy: { id: 'asc' } });
  /** Whether what took the place of this row in the event came with a use of the turn that was taken back: that end counts no more. */
  private async endedForNothing(tx: Tx, c: Pick<AppliedChange, 'eventId'>, was: Plain): Promise<boolean> {
    for (const { change } of await this.changesOf(tx, c.eventId)) {
      const { was: before, is } = change as unknown as Partial<Whole>;
      if (before === null && is && inPlace(is, was) && (await fromTakenBack(tx, this.campaignId, is.effect))) return true;
    }
    return false;
  }

  /**
   * Whether an effect or area is there by all that events did to it, with this change turned: put on by none of them or by one that stands, and ended
   * by none that stands after that. One whose cast is taken back does not return with the hit that had broken the concentration on it.
   */
  private async standsNow(tx: Tx, c: AppliedChange): Promise<boolean> {
    const all: Array<{ came: boolean; went: boolean; undone: boolean }> = [];
    for (const e of await tx.appliedChange.findMany({ where: { campaignId: this.campaignId, rowId: c.rowId, kind: c.kind }, orderBy: { id: 'asc' } })) {
      const { was, is } = e.change as unknown as Partial<Whole>;
      if (was === undefined) continue;
      const over = e.id !== c.id && c.kind === 'effect' && !!was && !is && (await this.endedForNothing(tx, e, was));
      all.push({ came: !was, went: !is, undone: over || (e.id === c.id ? !this.again : e.undone) });
    }
    return all.reduce((there, { came, went, undone }) => (undone ? there : came ? true : went ? false : there), !all.some((a) => a.came));
  }

  /**
   * Two casts of one spell on one creature: the later took the earlier one's place, or found the effect there and added none (services/effects.ts
   * applyEffect, the same request again). They go back from the last to the first, and on from the first to the last; anything else is told.
   */
  private async inOrder(tx: Tx, c: AppliedChange, change: Whole): Promise<void> {
    const name = this.labelOf(c, change.is ?? change.was);
    const on = nameOf(this.targetOf(c));
    const later = `${name} was cast on ${on} again since. Undo the later cast first.`;
    const recorded = async (where: Prisma.AppliedChangeWhereInput) => (await tx.appliedChange.findMany({ where: { campaignId: this.campaignId, kind: 'effect', ...where } }))
      .map((e) => ({ eventId: e.eventId, ...(e.change as unknown as Partial<Whole>) }));
    /** Whether that event puts this very spell on. */
    const casts = async (eventId: string) => (await recorded({ eventId })).some((e) => e.was === null && this.labelOf(c, e.is ?? null) === name);
    if (change.was === null && !this.again) {
      for (const { eventId, is } of await recorded({ rowId: c.rowId, undone: false, eventId: { not: this.event.id } })) if (is === null && (await casts(eventId)) && !(await this.endedForNothing(tx, { eventId }, change.is!))) throw new Told(later);
      const events = await tx.combatEvent.findMany({ where: { campaignId: this.campaignId, id: { not: this.event.id }, createdAt: { gte: new Date(Date.now() - KEPT_MS) }, data: { path: ['stage'], equals: 'applied' } }, select: { data: true } });
      if (events.some(({ data }) => (data as unknown as CombatEvent).targets.some((t) => !t.takenBack && t.consequences?.some((q) => q.effectId === c.rowId)))) throw new Told(`${name} on ${on} comes from another cast too. End it by hand.`);
    }
    if (change.was === null && this.again) {
      const old = change.is as unknown as ActiveEffect;
      const effect = readEffects([old.effect])?.[0];
      const same = effect ? await sameSpellRows(tx, this.campaignId, old, effect, [{ targetCharacterId: old.targetCharacterId, targetTokenId: old.targetTokenId }]) : [];
      // What a feature sets at a moment is no cast of a spell: the later one of it took this one's place (services/moments.ts).
      const standing = await tx.activeEffect.findMany({ where: { ...inForce(this.campaignId), targetCharacterId: old.targetCharacterId, targetTokenId: old.targetTokenId } });
      const placed = standing.filter((r) => inPlace(r as unknown as Plain, change.is));
      if ([...same, ...placed].some((r) => r.id !== old.id && r.createdAt.getTime() > rowTime(old.createdAt))) throw new Told(later);
    }
    if (change.is === null && this.again && (await casts(this.event.id)) && (await recorded({ rowId: c.rowId, undone: true, eventId: { not: this.event.id } })).some((e) => e.was === null)) {
      throw new Told(`The earlier cast of ${name} on ${on} is taken back. Apply that one again first.`);
    }
  }

  /** An effect or area that a later event ended: what it was then is put right, for when that end is taken back. False where no event ended it. */
  private async intoEnd(tx: Tx, c: AppliedChange, list: readonly Difference[]): Promise<boolean> {
    const end = (await tx.appliedChange.findMany({ where: { campaignId: this.campaignId, rowId: c.rowId, kind: { in: [c.kind, 'ward'] }, id: { gt: c.id }, undone: false }, orderBy: { id: 'desc' } }))
      .find((e) => { const change = e.change as unknown as Partial<Whole>; return !!change.was && change.is === null; });
    if (!end) return false;
    const change = JSON.parse(JSON.stringify(end.change)) as Whole;
    this.sayLeft(c, change.was!, turnBack(change.was!, list, this.again));
    await tx.appliedChange.update({ where: { id: end.id }, data: { change: toJson(change) } });
    return true;
  }

  /** An effect or area that is gone, as any record has it: for its name. */
  private async asItWas(tx: Tx, c: AppliedChange): Promise<Plain | null> {
    const all = await tx.appliedChange.findMany({ where: { campaignId: this.campaignId, rowId: c.rowId }, select: { change: true } });
    return all.flatMap(({ change }) => { const { was, is } = change as unknown as Partial<Whole>; const row = was ?? is; return row ? [row] : []; })[0] ?? null;
  }

  /** What was left alone in an effect or area is told, never asked: another value stands there, and nothing says which of the two should. */
  private sayLeft(c: AppliedChange, row: Plain, left: readonly Difference[]): void {
    for (const d of left) this.say(c, `${this.labelOf(c, row)}: ${d.path.map((k) => (typeof k === 'string' ? k : k.named)).slice(-1).join(' ').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()} changed since and stays.`);
  }

  /** The row as it would be now, fewer the rounds gone by; null where it would be over. */
  private stillRuns(c: AppliedChange, row: Plain, round: number | undefined, kind = c.kind): Plain | null {
    const runs = this.runsOn(row, round);
    if (!runs) this.say(c, `${this.labelOf({ kind, change: null }, row)} would be over by now.`);
    return runs;
  }
  private runsOn(row: Plain, round: number | undefined): Plain | null {
    const fight = getState(this.campaignId);
    const gone = fight.active && round !== undefined ? Math.max(0, fight.round - round) : 0;
    if (typeof row.remainingRounds !== 'number' || gone === 0) return row;
    return row.remainingRounds <= gone ? null : { ...row, remainingRounds: row.remainingRounds - gone };
  }

  private labelOf = (c: Pick<AppliedChange, 'kind'> & { change: unknown }, row: Plain | null): string =>
    (c.kind === 'area' ? (typeof row?.label === 'string' && row.label ? row.label : 'An area') : readEffects([row?.effect])?.[0]?.name ?? 'An effect');

  private async hasPlace(tx: Tx, c: Pick<AppliedChange, 'kind'>, row: Plain): Promise<boolean> {
    if (c.kind === 'area') return (await tx.map.count({ where: { id: String(row.mapId), campaignId: this.campaignId } })) > 0;
    if (typeof row.targetCharacterId === 'string') return (await tx.character.count({ where: { id: row.targetCharacterId, campaignId: this.campaignId } })) > 0;
    return (await tx.map.findMany({ where: { campaignId: this.campaignId }, select: { tokens: true } })).some((m) => readTokens(m.tokens).some((t) => t.id === row.targetTokenId))
      || this.tokenNow(String(row.targetTokenId)) !== null;
  }

  /** A row that stands, its changed columns alone and in its place: a writer that waits for it still finds it. */
  private async rewrite(tx: Tx, c: Pick<AppliedChange, 'kind' | 'rowId'>, row: Plain, changed: ReadonlyArray<Pick<Difference, 'path'>>): Promise<void> {
    const table = Prisma.raw(c.kind === 'effect' ? '"ActiveEffect"' : '"MapArea"');
    const columns = [...new Set(changed.map((d) => String(d.path[0])))].filter((name) => /^\w+$/.test(name));
    if (columns.length === 0) return;
    const set = Prisma.raw(columns.map((name) => `"${name}" = n."${name}"`).join(', '));
    await tx.$executeRaw`UPDATE ${table} t SET ${set} FROM jsonb_populate_record(NULL::${table}, ${JSON.stringify(row)}::jsonb) n WHERE t.id = ${c.rowId}`;
    if (c.kind === 'area') this.areasOf.add(String(row.mapId));
  }

  /** A row that is gone, back. */
  private async write(tx: Tx, c: Pick<AppliedChange, 'kind' | 'rowId'>, row: Plain): Promise<void> {
    const table = Prisma.raw(c.kind === 'effect' ? '"ActiveEffect"' : '"MapArea"');
    await tx.$executeRaw`INSERT INTO ${table} SELECT * FROM jsonb_populate_record(NULL::${table}, ${JSON.stringify(row)}::jsonb)`;
    if (c.kind === 'area') this.areasOf.add(String(row.mapId));
  }

  // ── The event, and who hears of it ──

  private mark(): void {
    for (const target of this.scope) {
      delete target.leftAsIs;
      delete target.ranOn;
      const said = [...(this.ranOn.get(target) ?? [])];
      if (this.again) {
        delete target.takenBack;
        if (said.length > 0) target.ranOn = said.slice(0, 50).map((l) => l.slice(0, 500));
        continue;
      }
      target.takenBack = true;
      const token = this.tokenNow(target.creature.tokenId)?.token as (Token & { xpPaid?: unknown }) | undefined;
      const lines = [...said,
        ...(token?.xpPaid && target.consequences?.some((c) => c.kind === 'killed') ? [`Experience was given for ${nameOf(target)} and stays.`] : []),
        ...(target.consequences?.some((c) => c.kind === 'transformed') ? [`${nameOf(target)} keeps its new form: end it by hand.`] : [])];
      const left = this.left.get(target) ?? [];
      if (left.length > 0) target.leftAsIs = left.slice(0, 50);
      if (lines.length > 0) target.ranOn = lines.slice(0, 50).map((l) => l.slice(0, 500));
    }
  }

  /** What changed, to everyone who may read it, by the paths that send it always. */
  async tell(io: Server, userId: string): Promise<void> {
    const { campaignId } = this;
    if (this.effects) {
      await resendEffects(campaignId, io);
      await bestEffort('undo.conditions', async () => {
        if (this.ended.length > 0) await clearEffectConditions(this.ended, { endHooks: false, concentration: false, undone: true });
        await setEffectConditions(io, campaignId, this.back);
        await startAuras(io, campaignId, this.back);
      });
    }
    for (const { holder, castAt } of this.endedCasts) await endSummonsOfCast(campaignId, holder, castAt);
    for (const [id, { stood }] of this.sheets) {
      await bestEffort('undo.sheet', async () => {
        const row = await prisma.character.findUnique({ where: { id } });
        if (!row) return;
        await emitCharacterUpdated(campaignId, row, { characterId: id, userId, tokensChanged: false });
        await emitHitPoints(io, campaignId, id);
        await settleHitPoints(campaignId, id, stood);
      });
    }
    for (const [mapId, { stood, now }] of this.walls) await bestEffort('undo.walls', () => announceWalls(io, campaignId, mapId, stood, now));
    await bestEffort('undo.maps', () => afterMaps(campaignId, [...this.touchedMaps]));
    for (const mapId of this.areasOf) await resendAreas(campaignId, mapId);
    for (const mapId of new Set([...this.touchedMaps, ...this.areasOf])) await bestEffort('undo.zones', async () => { await syncZones(io, campaignId, mapId); });
    for (const { tokenId, turnsBegun } of this.reactions) {
      // One of an earlier turn is fresh again by itself.
      if ((getState(campaignId).turnsBegun?.[tokenId] ?? 0) === turnsBegun) changeEconomy(campaignId, tokenId, (e) => ({ ...e, reaction: this.again }));
    }
    if (this.reactions.length > 0 || this.sheets.size > 0) await resendInitiativeState(io, campaignId);
  }
}

/** Hit points in a few words: "12", "12 and 5 temporary", "12 in its form". */
function inPlay({ current, temp, form }: Pools): string {
  return `${form ?? current}${form === null ? '' : ' in its form'}${temp > 0 ? ` and ${temp} temporary` : ''}`;
}
