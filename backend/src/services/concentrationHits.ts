// Added for Mistwarden on 2027-01-02.
/**
 * Which hit a concentration save belongs to, so that the DM's Undo of that hit (services/takeBack.ts) gives back the concentration its failure ended.
 *
 * A save owed stands on the sheet or the token with its DC and damage alone (utils/concentrationSaves.ts): an id there would be sent to whoever reads
 * it. The hit is found from the other side: each recorded change of hit points knows whether a save was noted with it (`owed`), and says once that save
 * was taken off to be answered (`taken`). What its failure ends then is kept as the hit's own (services/appliedChanges.ts recordLater).
 *
 * The end is often a step of its own: pressed on the card, or saved with the sheet where real dice were rolled. By hand it is taken for the end of the
 * failed save that stands offered, else of the one still owed, else of the last one that was put aside or answered elsewhere (ASIDE_MS).
 * shortcut: by the numbers of the save, the newest matched first; damage typed by hand of just the size of an open hit's may be taken for that hit's.
 */

import type { Prisma } from '@prisma/client';
import { isDeepStrictEqual } from 'util';
import { prisma } from '../config/database';
import { sameConcentration, type PendingConcentrationSave } from '../utils/concentrationSaves';
import type { CombatEvent } from '../utils/rules/effects/combatEvent';
import { owes, type Difference, type HpLink } from '../utils/takeBack';
import { recordLater } from './appliedChanges';

type Db = Prisma.TransactionClient | typeof prisma;
type Plain = Record<string, unknown>;
/** The hit of a save: its change of hit points (an AppliedChange), its event and the target there. */
export interface SaveHit { changeId: number; eventId: string; targetId: string | null }

/** How long after a save was put aside an end by hand still counts as its failure: nobody tells the server how it went. */
const ASIDE_MS = 10 * 60_000;

type Row = SaveHit & { link: HpLink };
const spellHeld = (v: unknown): boolean => typeof (v as Plain | null | undefined)?.spell === 'string';
/** Whether this change ended a concentration, or put another in its place. */
export const endedConcentration = (change: unknown): Difference & { was: Plain } | undefined =>
  ((change as { differences?: Difference[] }).differences ?? []).find((d): d is Difference & { was: Plain } => d.path.at(-1) === 'concentration' && 'was' in d && spellHeld(d.was));

type Held = { spell?: unknown; startedAt?: unknown; pendingSaves?: PendingConcentrationSave[] } | null | undefined;

/** Of these, the ones not taken back. One whose hit points were left as somebody changed them is, although its change still counts there. */
async function standing<T extends SaveHit>(db: Db, hits: readonly T[]): Promise<T[]> {
  const events = hits.length > 0 ? await db.combatEvent.findMany({ where: { id: { in: hits.map((h) => h.eventId) } }, select: { id: true, data: true } }) : [];
  const targets = new Map(events.map(({ id, data }) => [id, (data as unknown as CombatEvent).targets]));
  return hits.filter(({ eventId, targetId }) => !targets.get(eventId)?.some((t) => t.takenBack && t.creature.tokenId === targetId));
}

/** The standing hits on this sheet or token that noted a save for the concentration it holds, oldest first. */
async function hitsOn(db: Db, campaignId: string, rowId: string, held: Held): Promise<Row[]> {
  const rows = await db.appliedChange.findMany({ where: { campaignId, rowId, undone: false, kind: 'hitPoints' }, orderBy: { id: 'asc' } });
  return standing(db, rows.flatMap((r) => {
    const link = r.change as unknown as HpLink;
    return link.owed && link.cast && sameConcentration(link.cast, held) ? [{ changeId: r.id, eventId: r.eventId, targetId: r.targetId, link }] : [];
  }));
}

type Numbers = Pick<PendingConcentrationSave, 'dc' | 'damage'>;
const alike = (a: Numbers | null | undefined, b: Numbers): boolean => a?.dc === b.dc && a.damage === b.damage;
const asHit = (row: Row | undefined): SaveHit | null => (row ? { changeId: row.changeId, eventId: row.eventId, targetId: row.targetId } : null);

/** The hit `saves[at]` came with. */
function hitOf(hits: readonly Row[], saves: readonly PendingConcentrationSave[], at: number): Row | undefined {
  const save = saves[at];
  // The last one offered stands first on the creature, and is the first to be answered.
  if (save.total !== undefined) return hits.filter(({ link }) => link.taken?.offer && alike(link.taken, save)).at(-1);
  const open = hits.filter(({ link }) => !link.taken && !link.answered);
  for (let i = saves.length - 1; i >= at; i--) {
    if (saves[i].total !== undefined) continue;
    const found = open.map(({ link }) => alike(owes({ ...link, id: 0, undone: false }), saves[i])).lastIndexOf(true);
    if (i === at) return open[found];
    if (found !== -1) open.splice(found);
  }
  return undefined;
}

const mark = (db: Db, { changeId }: SaveHit, taken: HpLink['taken'] | null) => (taken
  ? db.$executeRaw`UPDATE "AppliedChange" SET "change" = jsonb_set("change", '{taken}', ${JSON.stringify(taken)}::jsonb) WHERE id = ${changeId}`
  : db.$executeRaw`UPDATE "AppliedChange" SET "change" = "change" - 'taken' WHERE id = ${changeId}`);
const takenNow = ({ dc, damage }: Numbers) => ({ at: new Date().toISOString(), dc, damage });

/** The save `save` of this concentration is taken off to be answered, in the transaction that does so: the hit it belongs to, or null for damage of no event. */
export async function saveTakenOff(tx: Db, campaignId: string, rowId: string, held: Held, save: PendingConcentrationSave): Promise<SaveHit | null> {
  const saves = held?.pendingSaves ?? [];
  const hit = asHit(hitOf(await hitsOn(tx, campaignId, rowId, held), saves, saves.indexOf(save)));
  if (hit) await mark(tx, hit, takenNow(save));
  return hit;
}

/** That save is back on the creature, in the transaction that puts it there: not rolled after all, or failed and offered. */
export async function saveBack(tx: Db, hit: SaveHit | null, save: PendingConcentrationSave): Promise<void> {
  if (hit) await mark(tx, hit, save.total === undefined ? null : { ...takenNow(save), offer: true });
}

/** That save was made. */
export async function saveHeld(hit: SaveHit | null, save: PendingConcentrationSave): Promise<void> {
  if (hit) await mark(prisma, hit, { ...takenNow(save), held: true });
}

/** Whether the hit still stands: of one taken back while its save was rolled nothing is ended any more. */
export const hitStands = async (hit: SaveHit | null): Promise<boolean> => !hit
  || ((await prisma.appliedChange.count({ where: { id: hit.changeId, undone: true } })) === 0 && (await standing(prisma, [hit])).length > 0);

/** The hit whose failed save is the reason where somebody ends this concentration by hand, or null. `knows`: the saves who ends it was sent (openSave). */
export async function hitOfEnd(campaignId: string, rowId: string, held: Held, knows: (save: PendingConcentrationSave) => boolean = () => true): Promise<SaveHit | null> {
  const saves = held?.pendingSaves ?? [];
  const hits = await hitsOn(prisma, campaignId, rowId, held);
  if (hits.length === 0) return null;
  const known = saves.filter(knows);
  const meant = known.find((save) => save.total !== undefined) ?? known.at(0);
  if (meant) return asHit(hitOf(hits, saves, saves.indexOf(meant)));
  return asHit(hits.filter(({ link: { taken } }) => taken && !taken.held && !taken.offer && Date.parse(taken.at) > Date.now() - ASIDE_MS).sort((a, b) => a.link.taken!.at.localeCompare(b.link.taken!.at)).at(-1));
}

/** Do what the save's answer brings, kept as its hit's own; with no hit it is only done. */
export const forHit = <T>(campaignId: string, hit: SaveHit | null, work: () => Promise<T>, concentrationOnly = false): Promise<T> =>
  (hit ? recordLater(campaignId, hit, work, concentrationOnly) : work());

const heldOn = (sheet: unknown): Held => (sheet as { concentration?: Held } | null)?.concentration;

/** The hit behind the concentration that a save of the whole sheet ends (real dice, End), asked before it is written; null where it ends none. */
export const hitOfSavedEnd = async (campaignId: string, characterId: string, stored: unknown, next: unknown, knows: (save: PendingConcentrationSave) => boolean): Promise<SaveHit | null> =>
  (heldOn(stored) && !heldOn(next) ? hitOfEnd(campaignId, characterId, heldOn(stored), knows) : null);

/** A sheet was written with a concentration save answered and no end (frontend sheetMechanics.ts dropConcentrationSave): how it went is not said. */
export async function savedPutAside(campaignId: string, characterId: string, stored: unknown, next: unknown): Promise<void> {
  const [was, is] = [heldOn(stored), heldOn(next)];
  if (!was || !is || !sameConcentration(was, is)) return;
  const [before, after] = [was.pendingSaves ?? [], [...(is.pendingSaves ?? [])]];
  if (before.length !== after.length + 1) return;
  const gone = before.find((save) => { const i = after.findIndex((s) => isDeepStrictEqual(s, save)); if (i !== -1) after.splice(i, 1); return i === -1; });
  if (gone) await saveTakenOff(prisma, campaignId, characterId, was, gone);
}
