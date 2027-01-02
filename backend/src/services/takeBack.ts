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
 * What ran on from it and is not the event's own (a concentration save rolled since, experience given) stays, and is said in a line (`ranOn`).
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
import { withMapsLocked } from '../utils/mapTokens';
import { holdOwnerCreates } from '../utils/ownerLimit';
import { readTokens, toJson } from '../utils/prisma-json';
import { readEffects } from '../utils/rules/effects/model';
import { deathSavesMode } from '../utils/rules/hitPoints';
import type { CombatEvent, CombatLeftAsIs, CombatTarget } from '../utils/rules/effects/combatEvent';
import { replay, turnBack, type Difference, type HpLink, type Pools } from '../utils/takeBack';
import type { CombatUndo } from '../validators/combatEvent';
import type { ChangedOnly } from '../websocket/changedOnly';
import { getState } from '../websocket/initiativeState';
import type { Token } from '../websocket/shared';
import { bestEffort, emitCharacterUpdated } from '../websocket/utils';
import { sheetPools, tokenPools, type Change } from './appliedChanges';
import { syncZones } from './areaZones';
import { settleHitPoints } from './bindingConditions';
import { oneAtATime, readEvent, sendCombatEvent, type CombatMember, type CombatOutcomeOf } from './combatEvents';
import { afterMaps, clearEffectConditions, setEffectConditions, type EndedRow } from './effectConditions';
import { changesSize } from './effectSize';
import { endRows, resendEffects, startAuras } from './effects';
import { resendInitiativeState } from './initiative';
import { resendAreas } from './mapAreas';
import { emitHitPoints } from './sheetHp';
import { changeEconomy } from './turnEconomy';
import { viewsBefore } from './turnUndead';

type Plain = Record<string, unknown>;
type Tx = Prisma.TransactionClient;
type Differing = { differences: Difference[]; kept?: Difference[] };
type Whole = { was: Plain | null; is: Plain | null; round?: number };

const refuse = (error: string) => ({ ok: false as const, error });
const NOTHING = 'Nothing of that can be taken back';
/** How long what an event changed is kept. */
const KEPT_MS = 24 * 3600_000;

const nameOf = (t: CombatTarget) => t.creature.realName ?? t.creature.name;

/** The targets a press is for: the one named, with the other tokens of its sheet among them, whose hit points and effects are the same; or all. */
function scopeOf(event: CombatEvent, tokenId: string | undefined): CombatTarget[] {
  const named = event.targets.find((t) => t.creature.tokenId === tokenId)?.creature;
  return tokenId === undefined ? event.targets : event.targets.filter((t) => t.creature.tokenId === tokenId || (!!named?.characterId && t.creature.characterId === named.characterId));
}

export async function undoEvent(io: Server, member: CombatMember, { eventId, targetTokenId, ...how }: CombatUndo): Promise<CombatOutcomeOf> {
  if (member.role !== 'GM') return refuse('Only the DM can take back an event');
  const { campaignId } = member;
  const [again, changedToo] = [how.again === true, how.changedToo === true];
  return oneAtATime(eventId, async () => {
    const event = await readEvent(campaignId, eventId);
    if (!event) return refuse('That event is over');
    if (event.stage !== 'applied') return refuse('That event is not applied yet');
    const changes = await prisma.appliedChange.findMany({ where: { eventId, spent: false }, select: { targetId: true }, distinct: ['targetId'] });
    // A miss, a passed save: nothing of the event is on those, so nothing is taken back there. What only came of the whole is said at each.
    const on = (t: CombatTarget) => scopeOf(event, t.creature.tokenId).some((s) => changes.some((c) => c.targetId === s.creature.tokenId));
    const marked = event.targets.some(on) ? event.targets.filter(on) : event.targets;
    const scope = scopeOf(event, targetTokenId).filter((t) => marked.includes(t)).filter((t) => (again ? t.takenBack === true : changedToo ? t.leftAsIs !== undefined : !t.takenBack));
    if (changes.length === 0) return refuse(NOTHING);
    if (scope.length === 0) return refuse(again ? 'That is applied as it is' : changedToo ? 'Nothing was left as it is' : 'That is taken back already');
    await prisma.appliedChange.deleteMany({ where: { campaignId, eventId: { not: eventId }, createdAt: { lt: new Date(Date.now() - KEPT_MS) } } });
    const was = JSON.parse(JSON.stringify(event)) as CombatEvent;
    const told = await copiesBefore(io, campaignId, eventId, member.userId);
    return told.during(async () => {
      const done = await new Turn(campaignId, event, marked, scope, again, changedToo).run();
      if (!done) return refuse(NOTHING);
      await done.tell(io, member.userId);
      await sendCombatEvent(io, campaignId, event, false, false, was);
      return { ok: true as const };
    });
  });
}

/** What every member is sent now of all that taking this event back may send again. */
async function copiesBefore(io: Server, campaignId: string, eventId: string, userId: string): Promise<ChangedOnly> {
  const rows = await prisma.appliedChange.findMany({ where: { eventId }, select: { kind: true, rowId: true, mapId: true, change: true } });
  const told = await viewsBefore(io, campaignId);
  const on = ({ was, is }: Partial<Whole>) => { const id = (was ?? is)?.targetCharacterId; return typeof id === 'string' ? [id] : []; };
  const sheets = new Set(rows.flatMap((r) => (r.kind === 'effect' ? on(r.change as unknown as Partial<Whole>) : r.kind === 'sheet' || r.kind === 'hitPoints' ? [r.rowId] : [])));
  const maps = new Set(rows.flatMap((r) => (r.kind === 'area' && r.mapId ? [r.mapId] : [])));
  await told.during(() => told.prime(async () => {
    for (const row of await prisma.character.findMany({ where: { campaignId, id: { in: [...sheets] } } })) {
      await emitCharacterUpdated(campaignId, row, { characterId: row.id, userId, tokensChanged: false });
      await emitHitPoints(io, campaignId, row.id);
    }
    for (const mapId of maps) await resendAreas(campaignId, mapId);
  }));
  return told;
}

/** One press of Undo, or of the same again. */
class Turn {
  private readonly sheets = new Map<string, { row: Character; data: Plain; stood: number | null }>();
  private readonly tokens = new Map<string, Token[]>();
  private readonly touchedMaps = new Set<string>();
  private readonly areasOf = new Set<string>();
  private readonly ended: EndedRow[] = [];
  private readonly back: string[] = [];
  private effects = false;
  private effectSizes = false;
  private readonly reactions: Array<{ tokenId: string; turnsBegun: number }> = [];
  private readonly left = new Map<CombatTarget, CombatLeftAsIs[]>();
  private readonly ranOn = new Map<CombatTarget, Set<string>>();
  /** Who no longer concentrates on what the event ended, by sheet or token: what that held does not come back. */
  private readonly lost = new Set<string>();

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
      for (const id of this.touchedMaps) await tx.map.update({ where: { id }, data: { tokens: toJson(this.tokens.get(id)!) } });
      this.mark();
      // Without `updatedAt`, which says when it was applied: what outlives "Clear history" goes by it.
      await tx.$executeRaw`UPDATE "CombatEvent" SET "data" = ${JSON.stringify(this.event)}::jsonb WHERE id = ${this.event.id}`;
    });
    return this;
  }

  /** The sheets and tokens first: whether a concentration is back says what becomes of the effects it held. */
  private async turn(tx: Tx, changes: readonly AppliedChange[]): Promise<void> {
    for (const c of changes.filter((c) => c.kind === 'sheet' || c.kind === 'token')) await this.values(tx, c);
    await this.hitPoints(tx, changes.filter((c) => c.kind === 'hitPoints'));
    for (const c of changes.filter((c) => c.kind === 'effect' || c.kind === 'area')) await this.row(tx, c);
    for (const c of changes.filter((c) => c.kind === 'reaction')) {
      this.reactions.push({ tokenId: c.rowId, turnsBegun: (c.change as unknown as { turnsBegun: number }).turnsBegun });
      await this.store(tx, c, c.change as unknown as Change);
    }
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
    const left = turnBack(root, c.kind === 'token' && this.effectSizes ? list.filter((d) => d.path[0] !== 'size') : list, this.again, this.changedToo);
    if (found) {
      this.tokens.get(found.mapId)![found.at] = root as unknown as Token;
      this.touchedMaps.add(found.mapId);
    }
    const kept = this.again ? [] : left.filter((d) => this.judge(c, d, root));
    await this.store(tx, c, { differences: change.differences, ...(kept.length > 0 && { kept }) });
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
    if (!now && wanted && c.mapId && this.tokens.has(c.mapId)) {
      this.tokens.get(c.mapId)!.push(wanted as unknown as Token);
      this.touchedMaps.add(c.mapId);
      if (getState(this.campaignId).active) this.say(c, `${String(wanted.name)} is back on the map, not in the initiative.`);
    }
    return this.store(tx, c, change);
  }

  // ── Hit points ──

  private async hitPoints(tx: Tx, changes: readonly AppliedChange[]): Promise<void> {
    for (const rowId of new Set(changes.map((c) => c.rowId))) {
      const turned = changes.filter((c) => c.rowId === rowId);
      const of = (turned[0].change as unknown as { of: 'sheet' | 'token' }).of;
      const sheet = of === 'sheet' ? this.sheets.get(rowId) : undefined;
      const found = of === 'token' ? this.tokenNow(rowId) : null;
      const live = sheet ? sheetPools(sheet.row.gameSystem, sheet.data) : found && tokenPools(found.token);
      if (!live) {
        this.say(turned[0], `${this.nameOfRow(turned[0])} is no longer there.`);
        for (const c of turned) await this.store(tx, c, c.change as unknown as Change);
        continue;
      }
      // Of every event on this creature, under its lock: an older one may have been applied meanwhile.
      const rows = await tx.appliedChange.findMany({ where: { campaignId: this.campaignId, kind: 'hitPoints', rowId, id: { gte: Math.min(...turned.map((c) => c.id)) } }, orderBy: { id: 'asc' } });
      const links = rows.map(({ id, undone, change }) => ({ ...(change as unknown as HpLink), id, undone }));
      const before = sheet && this.formCameBack(sheet.data, live, links.at(-1)!);
      const { now, links: played, elsewhere } = replay(links, new Set(turned.map((c) => c.id)), before ?? live);
      const wanted = this.withinMaximum(now, found?.token);
      if (elsewhere && !this.again && !this.changedToo) {
        const [nowIs, backIs] = [inPlay(live), inPlay(wanted)];
        if (nowIs !== backIs) {
          this.leave(turned[0], { what: `${this.nameOfRow(turned[0])}: hit points`, now: nowIs, back: backIs });
          continue;
        }
      }
      for (const { id, undone, before, after, did } of played) await this.store(tx, { id }, { of, before, after, did }, undone);
      if (sheet) await this.intoSheet(tx, sheet.data, wanted, turned[0]);
      else if (found) {
        this.tokens.get(found.mapId)![found.at] = { ...found.token, hp: { ...found.token.hp!, current: wanted.current, temp: wanted.temp } };
        this.touchedMaps.add(found.mapId);
      }
    }
  }

  /** The form that ended with the last link and was just put back on the sheet is not one somebody else gave it: the chain still counts it as gone. And the other way round. */
  private formCameBack(sheet: Plain, live: Pools, last: HpLink): Pools {
    const form = (sheet.hp as Plain | undefined)?.form;
    return (live.form === null) !== (last.after.form === null) && (this.again ? !form : !!form) ? { ...live, form: last.after.form } : live;
  }

  private withinMaximum(pools: Pools, token: Token | undefined): Pools {
    return token?.hp ? { ...pools, current: Math.min(pools.current, Math.max(token.hp.max, token.hp.current)) } : pools;
  }

  private async intoSheet(tx: Tx, data: Plain, pools: Pools, c: AppliedChange): Promise<void> {
    const { form, ...hp } = data.hp as Plain;
    // A form whose hit points would be gone by now ends by its own rules (services/transform.ts), so that is left to the DM.
    const formIs = form as Plain | undefined;
    if (formIs && pools.form === null) this.say(c, `${this.nameOfRow(c)}: the form would have ended by now. End it by hand.`);
    if (!formIs && pools.form !== null) this.say(c, `${this.nameOfRow(c)}: the form that ended is not back. Start it again by hand.`);
    data.hp = { ...hp, current: pools.current, ...((pools.temp > 0 || hp.temporary !== undefined) && { temporary: pools.temp }), ...(formIs && { form: { ...formIs, current: pools.form ?? 1 } }) };
    if (pools.temp === 0) delete (data.hp as Plain).temporaryFrom;
    // Above 0 hit points nobody is dying (SRD 5.1, Death Saving Throws): a save an other hit cost it there is not owed either.
    const saves = data.deathSaves as { successes?: number; failures?: number } | undefined;
    const { automation } = await tx.campaign.findUniqueOrThrow({ where: { id: this.campaignId }, select: { automation: true } });
    if (pools.current > 0 && (saves?.failures || saves?.successes) && deathSavesMode(automation) !== 'manual') data.deathSaves = { ...saves, successes: 0, failures: 0 };
  }

  // ── Effects and areas ──

  private async row(tx: Tx, c: AppliedChange): Promise<void> {
    const change = c.change as unknown as Differing | Whole;
    const isEffect = c.kind === 'effect';
    const live = isEffect ? await tx.activeEffect.findFirst({ where: { id: c.rowId, campaignId: this.campaignId } }) : await tx.mapArea.findFirst({ where: { id: c.rowId, map: { campaignId: this.campaignId } } });
    if (isEffect) this.effects = true;
    if ('differences' in change) {
      const root = live && (JSON.parse(JSON.stringify(live)) as Plain);
      if (root) {
        turnBack(root, change.differences, this.again);
        await this.rewrite(tx, c, root, change.differences);
      }
      return this.store(tx, c, change);
    }
    const wanted = this.again ? change.is : change.was;
    if (live && !wanted) {
      // As it is now: that is what comes back with the next press.
      const now = JSON.parse(JSON.stringify(live)) as Plain;
      if (isEffect) await endRows(tx, { id: c.rowId, campaignId: this.campaignId }, this.ended);
      else { await tx.mapArea.delete({ where: { id: c.rowId } }); this.areasOf.add(String(now.mapId)); }
      const fight = getState(this.campaignId);
      return this.store(tx, c, { ...(this.again ? { ...change, was: now } : { ...change, is: now }), ...(fight.active && { round: fight.round }) });
    }
    if (!live && wanted) {
      if (!this.again && typeof wanted.concentrationOf === 'string' && this.lost.has(wanted.concentrationOf)) {
        // Not turned: it comes with the concentration, where the DM takes that back too.
        return this.say(c, `${this.labelOf(c, wanted)} hung on a concentration that is not back.`);
      }
      const row = this.stillRuns(c, wanted, change.round);
      if (row && (await this.hasPlace(tx, c, row))) {
        await this.write(tx, c, isEffect ? { ...row, setConditions: [] } : row);
        if (isEffect) this.back.push(c.rowId);
      }
    }
    return this.store(tx, c, change);
  }

  /** The row as it would be now, fewer the rounds gone by; null where it would be over. */
  private stillRuns(c: AppliedChange, row: Plain, round: number | undefined): Plain | null {
    const fight = getState(this.campaignId);
    const gone = fight.active && round !== undefined ? Math.max(0, fight.round - round) : 0;
    if (typeof row.remainingRounds !== 'number' || gone === 0) return row;
    if (row.remainingRounds <= gone) {
      this.say(c, `${this.labelOf(c, row)} would be over by now.`);
      return null;
    }
    return { ...row, remainingRounds: row.remainingRounds - gone };
  }

  private labelOf = (c: AppliedChange, row: Plain): string =>
    (c.kind === 'effect' ? readEffects([row.effect])?.[0]?.name ?? 'An effect' : typeof row.label === 'string' && row.label ? row.label : 'An area');

  private async hasPlace(tx: Tx, c: AppliedChange, row: Plain): Promise<boolean> {
    if (c.kind === 'area') return (await tx.map.count({ where: { id: String(row.mapId), campaignId: this.campaignId } })) > 0;
    if (typeof row.targetCharacterId === 'string') return (await tx.character.count({ where: { id: row.targetCharacterId, campaignId: this.campaignId } })) > 0;
    return (await tx.map.findMany({ where: { campaignId: this.campaignId }, select: { tokens: true } })).some((m) => readTokens(m.tokens).some((t) => t.id === row.targetTokenId))
      || this.tokenNow(String(row.targetTokenId)) !== null;
  }

  /** A row that stands, its changed columns alone and in its place: a writer that waits for it still finds it. */
  private async rewrite(tx: Tx, c: AppliedChange, row: Plain, changed: readonly Difference[]): Promise<void> {
    const table = Prisma.raw(c.kind === 'effect' ? '"ActiveEffect"' : '"MapArea"');
    const columns = [...new Set(changed.map((d) => String(d.path[0])))].filter((name) => /^\w+$/.test(name));
    if (columns.length === 0) return;
    const set = Prisma.raw(columns.map((name) => `"${name}" = n."${name}"`).join(', '));
    await tx.$executeRaw`UPDATE ${table} t SET ${set} FROM jsonb_populate_record(NULL::${table}, ${JSON.stringify(row)}::jsonb) n WHERE t.id = ${c.rowId}`;
    if (c.kind === 'area') this.areasOf.add(String(row.mapId));
  }

  /** A row that is gone, back. */
  private async write(tx: Tx, c: AppliedChange, row: Plain): Promise<void> {
    const table = Prisma.raw(c.kind === 'effect' ? '"ActiveEffect"' : '"MapArea"');
    await tx.$executeRaw`INSERT INTO ${table} SELECT * FROM jsonb_populate_record(NULL::${table}, ${JSON.stringify(row)}::jsonb)`;
    if (c.kind === 'area') this.areasOf.add(String(row.mapId));
  }

  // ── The event, and who hears of it ──

  private mark(): void {
    for (const target of this.scope) {
      delete target.leftAsIs;
      delete target.ranOn;
      if (this.again) { delete target.takenBack; continue; }
      target.takenBack = true;
      const token = this.tokenNow(target.creature.tokenId)?.token as (Token & { xpPaid?: unknown }) | undefined;
      const lines = [...(this.ranOn.get(target) ?? []),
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
        if (this.ended.length > 0) await clearEffectConditions(this.ended, { endHooks: false, concentration: false });
        await setEffectConditions(io, campaignId, this.back);
        await startAuras(io, campaignId, this.back);
      });
    }
    for (const [id, { stood }] of this.sheets) {
      await bestEffort('undo.sheet', async () => {
        const row = await prisma.character.findUnique({ where: { id } });
        if (!row) return;
        await emitCharacterUpdated(campaignId, row, { characterId: id, userId, tokensChanged: false });
        await emitHitPoints(io, campaignId, id);
        await settleHitPoints(campaignId, id, stood);
      });
    }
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
