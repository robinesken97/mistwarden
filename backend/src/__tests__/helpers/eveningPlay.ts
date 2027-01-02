// Added for Mistwarden on 2027-01-01.
/**
 * What the tests that play an evening do again and again, each as the front end does it: a token dragged, an attack
 * pressed, dice typed, a turn passed, a sheet saved. `playing(table)` gives them for one table (helpers/eveningTable.ts).
 */

import { randomUUID } from 'crypto';
import sharp from 'sharp';
import { prisma } from '../../config/database';
import type { WallSegment } from '../../types/walls';
import { readTokens } from '../../utils/prisma-json';
import { until, type Seat, type Table } from './eveningTable';

export type SheetData = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any -- a sheet is read field by field
export interface MapToken { id: string; name: string; position: { x: number; y: number }; hp: { current: number; max: number; temp: number } | null; conditions: string[]; visible: boolean }
export type PlayersMap = { map: { tokens: MapToken[]; wallSegments: WallSegment[] | null; lights: unknown } };
export type Fight = { active: boolean; round: number; currentTokenId: string | null; turnId?: string; combatants: Array<{ tokenId: string; name: string; initiative: number | null; economy?: { movementFt: number } }> };
export type Event = { id: string; stage: string; against?: unknown; roll?: { total: number; face: number | null }; targets: Array<{ creature?: { name: string }; outcome?: string | null; critical?: true; damage?: { amount: number; applied: boolean }; roll?: { total: number } }>; damage?: { total: number } };
export interface Offer { id: string; kind?: string; tokenId: string; name: string }

/** The maps of these tests are drawn on squares of 50 pixels, 16 rows high. */
export const SQUARE = 50;
export const wall = (x1: number, y1: number, x2: number, y2: number, more: Partial<WallSegment> = {}) => ({ x1: x1 * SQUARE, y1: y1 * SQUARE, x2: x2 * SQUARE, y2: y2 * SQUARE, type: 'wall' as const, ...more });
const ROWS = 16;
/** A square by its column and its row from the top, as the walls count; tokens count their rows from the bottom of the map. */
export const at = (column: number, row: number) => ({ x: column, y: ROWS - 1 - row });
/** What the server told this page no to, in words. */
export const refusals = (seat: Seat) => seat.of<{ message?: string }>('error').map((e) => e.message);

/** The features with this many uses of one spent. */
export const withUses = (data: SheetData, name: string, used: number) => data.featuresAndTraits.map((f: { name: string; uses?: object }) => (f.name === name ? { ...f, uses: { ...f.uses, used } } : f));
/** The slots with this many more (or fewer) of a level spent. */
export const withSlots = (data: SheetData, change: Record<number, number>) => ({ ...data.spellcasting, slots: Object.fromEntries(Object.entries(data.spellcasting.slots as Record<string, { total: number; expended: number }>)
  .map(([level, slot]) => [level, { ...slot, expended: Math.max(0, slot.expended + (change[Number(level)] ?? 0)) }])) });

export function playing(table: Table) {
  const mapOf = (seat: Seat, mapId = table.mapId) => seat.campaign<PlayersMap>('get', `/maps/${mapId}`).then((r) => r.map);
  /** The names of the tokens a member's page is sent, in order. */
  const sees = async (seat: Seat) => (await mapOf(seat)).tokens.map((t) => t.name).sort();
  const stored = async (id: string) => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: table.mapId } })).tokens).find((t) => t.id === id)!;
  const sheet = async (seat: Seat) => (await seat.http<{ character: { data: SheetData; updatedAt: string } }>('get', `/api/characters/${seat.characterId}`)).character;
  /** A drag as the map sends it: picked up, dragged square by square, put down. */
  function move(seat: Seat, tokenId: string, ...way: Array<[column: number, row: number]>): void {
    const token = { tokenId, mapId: table.mapId };
    const squares = way.map(([column, row]) => at(column, row));
    seat.say('token.move.start', token);
    for (const square of squares) seat.say('token.move', { ...token, ...square });
    seat.say('token.move.end', { ...token, ...squares.at(-1)! });
  }
  const standsAt = (id: string, column: number, row: number) => until(async () => {
    const { position } = await stored(id);
    return position.x === at(column, row).x && position.y === at(column, row).y;
  }, `a token to stand in column ${column}, row ${row}`);
  /** Waits for this creature's turn and answers the turn. */
  const turnOf = (tokenId: string) => table.gm.hears<Fight>('initiative.state', (s) => s.active && s.currentTokenId === tokenId && s === table.gm.last('initiative.state'), `with the turn of ${tokenId}`);
  async function endTurn(seat: Seat, tokenId: string): Promise<void> {
    const { turnId } = table.gm.last<Fight>('initiative.state')!;
    if (seat.role === 'GM') await seat.must('initiative.next', { turnId });
    else await seat.must('initiative.endTurn', { tokenId, turnId });
  }
  const eventOf = (seat: Seat, id: string) => seat.last<Event>('combat.event', (e) => e.id === id);
  const hitPointsAre = (seat: Seat, current: number) => until(async () => (await sheet(seat)).data.hp.current === current, `${seat.name} to have ${current} hit points`);
  /** An attack as the sheet or the stat block sends it. */
  const attackOf = (actorTokenId: string, targetTokenId: string, toHit: number, name: string, dice: string, type: string, more: object = {}) => ({
    kind: 'attack', mapId: table.mapId, actorTokenId, targetTokenId, requestId: randomUUID(), roll: { expression: `1d20+${toHit}` }, damage: { expression: dice, parts: [{ expression: dice, type }], weapon: true }, weapon: { name }, weaponAttack: { range: 5 }, ...more,
  });
  /** A save of the sheet, on the version the page has. */
  async function saveSheet(seat: Seat, change: (data: SheetData) => SheetData, more: object = {}): Promise<void> {
    const { data, updatedAt } = await sheet(seat);
    await seat.http('put', `/api/characters/${seat.characterId}`, { ...more, updatedAt, data: { ...data, ...change(data) } });
  }
  /** What the sheet writes as a spell is cast from it: the slot, and the concentration it begins. */
  async function spendSlot(seat: Seat, level: number, concentration?: { spell: string; duration: string }): Promise<void> {
    await saveSheet(seat, (data) => ({ spellcasting: withSlots(data, { [level]: 1 }), ...(concentration && { concentration: { ...concentration, startedAt: new Date().toISOString() } }) }));
  }
  /** The DM accepts what an event deals. */
  async function accept(eventId: string): Promise<void> {
    await table.gm.must('combat.apply', { eventId });
    await table.gm.hears<Event>('combat.event', (e) => e.id === eventId && e.stage === 'applied');
  }
  /** An attack with real dice: what the d20 showed, and after a hit what the damage dice showed, each typed as the page asks for it. */
  async function throws(seat: Seat, attack: object, d20: number[], damage: number[], additions: object[] = []): Promise<string> {
    const { eventId } = await seat.must('combat.request', { ...attack, typed: d20, stopAfterHit: true });
    await seat.hears<Event & { awaitsDamage?: true }>('combat.event', (e) => e.id === eventId && !!e.awaitsDamage);
    const asked = await seat.must('combat.damage', { eventId, additions, ask: true });
    expect(asked.parts).toHaveLength(damage.length);
    await seat.must('combat.damage', { eventId, additions, typed: damage });
    await table.gm.hears<Event>('combat.event', (e) => e.id === eventId && e.stage === 'resolved');
    return eventId!;
  }
  /** A stat block's attack on one creature, as the DM presses it. */
  async function creatureAttack(actorTokenId: string, targetTokenId: string, toHit: number, name: string, dice: string, type: string, more: object = {}): Promise<Event> {
    const { eventId } = await table.gm.must('combat.request', attackOf(actorTokenId, targetTokenId, toHit, name, dice, type, more));
    return until(() => { const e = eventOf(table.gm, eventId!); return e && e.stage !== 'rolling' ? e : null; }, `${name} to be resolved`);
  }
  /** A picture uploaded as the campaign's, as the asset window does. */
  async function upload(type: 'MAP' | 'TOKEN', name: string): Promise<string> {
    const png = await sharp({ create: { width: 60, height: 40, channels: 3, background: '#333333' } }).png().toBuffer();
    const res = await table.gm.agent.post('/api/assets/upload').field({ type, scope: 'CAMPAIGN', campaignId: table.campaignId, name }).attach('file', png, `${name}.png`);
    expect({ status: res.status, text: res.status === 201 ? '' : res.text }).toEqual({ status: 201, text: '' });
    return res.body.asset.id;
  }
  async function place(name: string, position: { x: number; y: number }, more: object): Promise<string> {
    const { token } = await table.gm.campaign<{ token: { id: string } }>('post', `/maps/${table.mapId}/tokens`, { name, imageUrl: '', position, size: { width: 1, height: 1 }, conditions: [], notes: '', initiative: null, ...more });
    return token.id;
  }
  /** As CreatureLibrary places one: a hostile creature hidden while the Hidden switch is on. */
  const placeCreature = (templateId: string, statBlock: { hpMax: number }, name: string, position: { x: number; y: number }, visible: boolean) =>
    place(name, position, { type: 'npc', displayMode: 'pog', disposition: 'hostile', hp: { current: statBlock.hpMax, max: statBlock.hpMax, temp: 0 }, showHpBar: false, visible, controlledBy: null, statBlock, creatureTemplateId: templateId });

  return { mapOf, sees, stored, sheet, move, standsAt, turnOf, endTurn, eventOf, hitPointsAre, attackOf, saveSheet, spendSlot, accept, throws, creatureAttack, upload, place, placeCreature };
}
