// Added for Mistwarden on 2027-01-02.
/**
 * Sentient items and artifacts on a 5E character's sheet (SRD 5.1, Sentient Magic Items and Artifacts; the rules are in
 * utils/rules/itemLore.ts, an artifact's properties in utils/rules/effects/artifacts.ts).
 *
 * The whole mind, and all the properties of an artifact, lie in an ItemSecret of the kind `lore`, for the DM alone, one to an item: found by its row's name and library
 * link, as a curse is, whether or not the item is identified, and moved with a name that Identify or the DM changes (`followLore`).
 * Nothing on the sheet says it is there. What its owner knows the DM shows, field by field (`showLore`): the row's `mind`,
 * which everyone who reads the sheet sees, and which the DM may take back in the same way. Setting or changing the DM's copy
 * writes nothing to the character, so no save of its player's answers 409 for it; the shown part is then shown again by hand.
 * A property its owner does not know does not count: its modifiers count once the row shows it, while the item is in use.
 *
 * Thwarted, the item and its owner contest with Charisma checks (`contestMind`); what follows is the DM's to say. Refused, it may
 * try once until the next dawn to take control (`controlOwner`): a Charisma save, and on a failure the owner is charmed for 1d12 hours.
 * By the campaign's `automation.effects`: `auto` rolls and puts the charm on, `suggest` rolls and answers what it would be, `manual`
 * rolls nothing and says the numbers. In every mode the DM may send totals or a result of their own. The item's rolls are
 * secret; the owner's are secret too, and the charm hidden, while the row shows nothing of a mind, as either would tell of it.
 */

import { randomUUID } from 'crypto';
import type { Character, ItemSecret, Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { sheetAsRead } from '../legacy/sheetConversion';
import { rollDice } from '../utils/dice-parser';
import { toJson } from '../utils/prisma-json';
import { heldEffectsOn, immuneConditions } from '../utils/sheetConditions';
import { ABILITY_LABELS, formatModifier } from '../utils/rules/fifthEdition';
import type { Effect } from '../utils/rules/effects/model';
import type { ArtifactProperty } from '../utils/rules/effects/artifacts';
import { LORE_FIELDS, MIND_ABILITIES, contestWinner, controlDc, loreOn, mindModifier, shownMind, type KeptMind } from '../utils/rules/itemLore';
import { itemKey } from '../utils/rules/itemUse';
import { MindContestSchema, MindControlSchema, SetLoreSchema, ShowLoreSchema, type SentMind } from '../validators/itemSecrets';
import { issueMessages } from '../validators/issueMessages';
import { getSocketInstance, bestEffort } from '../websocket/utils';
import { gmRoller, rollForMember } from './dice';
import { rollRowSave, saveTags, skillCheck, d20Ruling } from './effectClock';
import { applyEffect, campaignEffectsMode, endEffect, endRows, resendEffects } from './effects';
import { clearEffectConditions, type EndedRow } from './effectConditions';
import { tellGms } from './falls';
import { changeInventory, characterRefusal, outcome, sheetInventory } from './itemGive';
import { checkBonus, askRoll } from './rollRequests';
import { sheetReadByAll } from './sheetHp';
import { throwsRealDice } from './realDice';
import { typedExpression, typedWords } from './typedRolls';
import { firstDieIs } from '../utils/foretold';

type Row = Record<string, unknown>;
type Tx = Prisma.TransactionClient;
const rec = (v: unknown): Row => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Row) : {});
const invalid = (error: Parameters<typeof issueMessages>[0]) => outcome(400, 'Validation Error', issueMessages(error));

export const LORE_NOT_FOUND = 'No such entry on this character';
export const ROW_MOVED = 'The inventory changed: the row at that place is another item now. Load the list again.';
export const NO_MIND = 'This item has no mind';
export const NOT_CARRIED = 'The character has no such item any more';
export const CONTROL_USED = 'It has tried that already: again after the next dawn';
export const NOT_CONTROLLED = 'This item does not control its owner now';

// ── An entry ──

const keyOf = (row: Row): string => itemKey(String(row.name), row.libraryItemId);
const entryKey = (secret: ItemSecret): string => itemKey(secret.visibleName, rec(secret.trueRow).libraryItemId);
const means = (secret: ItemSecret, row: Row): boolean => typeof row.name === 'string' && entryKey(secret) === keyOf(row);
const mindOf = (secret: ItemSecret): KeptMind | undefined => rec(secret.trueRow).mind as KeptMind | undefined;
const propertiesOf = (secret: ItemSecret | undefined): ArtifactProperty[] => { const { artifact } = rec(secret?.trueRow); return Array.isArray(artifact) ? artifact as ArtifactProperty[] : []; };
const theirs = (campaignId: string, characterId: string) => ({ campaignId, characterId, kind: 'lore' });
const link = (row: Row) => (typeof row.libraryItemId === 'string' ? { libraryItemId: row.libraryItemId } : {});

/** An entry as the DM reads it, with the rows it is about now and what each shows. */
export function loreView(secret: ItemSecret, inventory: readonly Row[]) {
  const mind = mindOf(secret);
  return {
    id: secret.id, visibleName: secret.visibleName,
    ...(mind && { mind, controlDc: controlDc(mind) }),
    ...(propertiesOf(secret).length > 0 && { artifact: propertiesOf(secret) }),
    rows: inventory.flatMap((row, inventoryIndex) => (means(secret, rec(row)) ? [{ inventoryIndex, quantity: rec(row).quantity ?? null, ...loreOn(row) }] : [])),
  };
}

/** `change` writes the row at `index` under another name or link: the entry of `row` goes with it, unless another row still is that item. */
export async function followLore(tx: Tx, campaignId: string, characterId: string, inventory: Row[], row: Row, index: number, change: () => void): Promise<void> {
  const entries = await tx.itemSecret.findMany({ where: theirs(campaignId, characterId), orderBy: { createdAt: 'asc' } });
  // A row that is gone is known by the name alone.
  const entry = inventory[index] ? entries.find((s) => means(s, row)) : entries.find((s) => itemKey(s.visibleName, undefined) === itemKey(String(row.name), undefined));
  change();
  const now = rec(inventory[index]);
  if (!entry || means(entry, now) || inventory.some((r) => means(entry, rec(r)))) return;
  const { libraryItemId: _old, ...lore } = rec(entry.trueRow);
  await tx.itemSecret.update({ where: { id: entry.id }, data: { visibleName: String(now.name), trueRow: toJson({ ...lore, ...link(now) }) } });
}

/** The mind as it is kept: scores the server rolls where asked, 4d6 without the lowest for each (SRD 5.1). */
function kept({ scores, ...mind }: SentMind): KeptMind {
  const rolled = scores === 'roll' ? Object.fromEntries(MIND_ABILITIES.map((a) => [a, rollDice('4d6kh3').total])) as KeptMind['scores'] : scores;
  return { ...(rolled && { scores: rolled }), ...mind };
}

/**
 * What the DM keeps of the item `ref` names, as `change` makes it: with the character's row held and nothing written to it. An
 * entry with nothing left in it goes.
 */
async function changeLore(campaignId: string, characterId: string, ref: { secretId: string } | { inventoryIndex: number; expectedName: string }, change: (entry: ItemSecret | undefined) => Row) {
  const refusal = await characterRefusal(campaignId, characterId);
  if (refusal) return refusal;
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${characterId} FOR UPDATE`;
    const { inventory } = sheetInventory((await tx.character.findUniqueOrThrow({ where: { id: characterId }, select: { data: true } })).data);
    const entries = await tx.itemSecret.findMany({ where: theirs(campaignId, characterId), orderBy: { createdAt: 'asc' } });
    const row = 'secretId' in ref ? null : rec(inventory[ref.inventoryIndex]);
    if (row && row.name !== (ref as { expectedName: string }).expectedName) return outcome(409, 'Conflict', ROW_MOVED);
    const entry = 'secretId' in ref ? entries.find((s) => s.id === ref.secretId) : entries.find((s) => means(s, row!));
    const lore = entry || row ? change(entry) : {};
    const empty = !LORE_FIELDS.some((f) => lore[f] !== undefined);
    if (!entry && (!row || empty)) return outcome(404, 'Not Found', LORE_NOT_FOUND);
    if (empty) {
      await tx.itemSecret.delete({ where: { id: entry!.id } });
      return { status: 200, body: { message: 'Lore removed' } } as const;
    }
    const { controlTry } = rec(entry?.trueRow);
    const trueRow = toJson({ ...(entry ? link(rec(entry.trueRow)) : link(row!)), ...(controlTry !== undefined && { controlTry }), ...lore });
    const saved = entry
      ? await tx.itemSecret.update({ where: { id: entry.id }, data: { trueRow } })
      : await tx.itemSecret.create({ data: { ...theirs(campaignId, characterId), visibleName: String(row!.name), trueRow } });
    return { status: 200, body: { message: 'Lore kept', lore: loreView(saved, inventory) } } as const;
  });
}
const loreWith = (mind: KeptMind | undefined, artifact: ArtifactProperty[]): Row => ({ ...(mind && { mind }), ...(artifact.length > 0 && { artifact }) });

/** Set, change or take away what the DM keeps of an item; what is left out stays. */
export async function setLore(campaignId: string, characterId: string, input: unknown) {
  const parsed = SetLoreSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const { mind, artifact, ...ref } = parsed.data;
  return changeLore(campaignId, characterId, ref, (entry) => loreWith(
    mind === undefined ? entry && mindOf(entry) : mind ? kept(mind) : undefined,
    artifact === undefined ? propertiesOf(entry) : (artifact ?? []).map(({ id, ...p }) => ({ id: id ?? randomUUID(), ...p })),
  ));
}

/** What the row at a place shows of it from now on, and no more: an empty list takes all of it back. */
export async function showLore(campaignId: string, characterId: string, input: unknown) {
  const parsed = ShowLoreSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const refusal = await characterRefusal(campaignId, characterId);
  if (refusal) return refusal;
  const { secretId, inventoryIndex, expectedName, mind: fields, artifact: ids } = parsed.data;
  return changeInventory(campaignId, characterId, async (inventory, tx) => {
    const secret = await tx.itemSecret.findFirst({ where: { id: secretId, ...theirs(campaignId, characterId) } });
    if (!secret) return outcome(404, 'Not Found', LORE_NOT_FOUND);
    const { mind: shown, artifact: known, ...row } = rec(inventory[inventoryIndex]);
    if (row.name !== expectedName || !means(secret, row)) return outcome(409, 'Conflict', ROW_MOVED);
    const mind = fields ? shownMind(mindOf(secret), fields) : shown;
    const artifact = ids ? propertiesOf(secret).filter((p) => ids.includes(p.id)) : known;
    inventory[inventoryIndex] = { ...row, ...(mind !== undefined && { mind }), ...(Array.isArray(artifact) && artifact.length > 0 && { artifact }) };
    return { body: { message: 'Lore shown', inventoryIndex, lore: loreView(secret, inventory) } };
  });
}

// ── The contest ──

interface Bearer { character: Character; sheet: unknown; secret: ItemSecret; mind: KeptMind; /** Nobody but the DM knows that it has a mind. */ hidden: boolean }

async function bearerOf(campaignId: string, characterId: string, secretId: string): Promise<Bearer | ReturnType<typeof outcome>> {
  const refusal = await characterRefusal(campaignId, characterId);
  if (refusal) return refusal;
  const secret = await prisma.itemSecret.findFirst({ where: { id: secretId, ...theirs(campaignId, characterId) } });
  if (!secret) return outcome(404, 'Not Found', LORE_NOT_FOUND);
  const mind = mindOf(secret);
  if (!mind) return outcome(409, 'Conflict', NO_MIND);
  const character = await prisma.character.findUniqueOrThrow({ where: { id: characterId } });
  const rows = sheetInventory(character.data).inventory.map(rec).filter((row) => means(secret, row));
  if (rows.length === 0) return outcome(409, 'Conflict', NOT_CARRIED);
  return { character, sheet: sheetAsRead(character.gameSystem, character.data), secret, mind, hidden: rows.every((row) => row.mind === undefined) };
}

/** An item whose owner acts against its will: both roll a Charisma check. The DMs are told who won, and what it asks for where it did. */
export async function contestMind(campaignId: string, characterId: string, input: unknown) {
  const parsed = MindContestSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const found = await bearerOf(campaignId, characterId, parsed.data.secretId);
  if ('status' in found) return found;
  const { character, sheet, secret, mind, hidden } = found;
  const { typed } = parsed.data;
  const name = secret.visibleName;
  const row = { targetCharacterId: character.id, targetTokenId: null };
  const worked = await checkBonus(campaignId, sheet, null, row, { kind: 'ability', ability: 'cha' }, hidden);
  const bonus = { item: mindModifier(mind, 'cha'), owner: worked ? worked.total : null };
  let totals = typed ?? null;
  if (!totals && (await campaignEffectsMode(campaignId)) !== 'manual' && bonus.owner !== null) {
    const gm = await gmRoller(campaignId);
    if (!gm) return outcome(409, 'Conflict', 'No DM can roll this');
    const io = getSocketInstance();
    const check = await skillCheck(campaignId, { id: '', characterId: character.id, conditions: [], hiddenConditions: [] }, '', 'cha', `1d20${formatModifier(bonus.owner)}`, hidden);
    const shown = !hidden && (await sheetReadByAll(campaignId, character));
    if (shown && (await throwsRealDice(campaignId, { targetCharacterId: character.id }))) {
      // The owner's number is theirs to throw; with it the contest is settled as with typed totals.
      const d20 = d20Ruling(check.ruled);
      void bestEffort('lore.contest', async () => {
        const made = await askRoll(io, campaignId, { characterId: character.id, tokenId: null, name: character.name, check: { kind: 'ability', ability: 'cha' }, label: `Charisma Check (${name})`, dc: null, showDc: false, ...(d20 && { d20 }) }, async (by, { typed: thrown, face }) => {
          const rolled = await rollForMember(io, by.role === 'PLAYER' ? { campaignId, userId: by.userId, role: 'PLAYER' } : gm, {
            expression: thrown ? typedExpression(thrown) : face !== undefined ? check.expression.replace(/^2d20k[hl]1/, '1d20') : check.expression,
            characterName: character.name, purpose: `Charisma Check${thrown ? typedWords(thrown) : ''}`, kind: 'check', label: `Against the will of ${name}`,
          }, undefined, face !== undefined ? firstDieIs(face) : undefined, undefined, undefined, check.floor);
          return rolled.ok ? { total: rolled.roll.result, passed: null, rollId: rolled.roll.id } : null;
        });
        if (!made || made.total === null) return tellGms(campaignId, name, `${name} against ${character.name}: the check was not made. Settle it by hand.`);
        const item = await rollForMember(io, gm, { expression: `1d20${formatModifier(bonus.item)}`, characterName: name, purpose: 'Charisma Check', kind: 'check', label: `The will of ${name}`, secret: true });
        if (item.ok) await contestMind(campaignId, characterId, { ...parsed.data, typed: { item: item.roll.result, owner: made.total } });
      });
      return { status: 200, body: { rolled: false, asked: true, bonus } } as const;
    }
    const owners = await rollForMember(io, gm, {
      expression: check.expression, characterName: character.name, purpose: 'Charisma Check', kind: 'check', label: hidden ? 'Charisma' : `Against the will of ${name}`,
      ...(!shown && { secret: true }),
    }, undefined, undefined, undefined, undefined, check.floor);
    const items = await rollForMember(io, gm, { expression: `1d20${formatModifier(bonus.item)}`, characterName: name, purpose: 'Charisma Check', kind: 'check', label: `The will of ${name}`, secret: true });
    if (!owners.ok || !items.ok) return outcome(409, 'Conflict', 'The checks could not be rolled: send the totals in typed');
    totals = { item: items.roll.result, owner: owners.roll.result };
  }
  const { demand } = parsed.data;
  if (!totals) {
    const owner = bonus.owner === null ? 'a Charisma check' : formatModifier(bonus.owner);
    await tellGms(campaignId, name, `${name} against ${character.name}: both make a Charisma check, ${formatModifier(bonus.item)} against ${owner}. Roll them by hand.`);
    return { status: 200, body: { rolled: false, bonus } } as const;
  }
  const winner = contestWinner(totals.item, totals.owner);
  const won = winner === 'item' ? `${name} wins. ${demand || 'It makes a demand.'} Refused, it may try to take control.` : winner === 'owner' ? `${character.name} wins.` : 'A tie: nothing changes.';
  await tellGms(campaignId, name, `${name} ${totals.item}, ${character.name} ${totals.owner}: ${won}`);
  return { status: 200, body: { rolled: !typed, bonus, totals, winner, ...(winner === 'item' && demand && { demand }) } } as const;
}

/** What marks the charms of an entry's item, in their effect's source: followed by the try each came of (`controlTry` of the entry, a new one after each dawn). */
const controlId = (secret: Pick<ItemSecret, 'id'>): string => `mind:${secret.id}:`;
const charm = (secret: ItemSecret, hours: number, tryId: string): Effect => ({
  name: `Controlled by ${secret.visibleName}`.slice(0, 200), source: { kind: 'item', name: secret.visibleName, id: controlId(secret) + tryId }, tone: 'harmful',
  modifiers: [{ kind: 'condition', condition: 'charmed' }], duration: { rounds: hours * 600 },
});

/** Write that it has tried: the try's id, and whether it is a new one and not one already made. */
async function spendControl(secretId: string): Promise<{ id: string; fresh: boolean }> {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "ItemSecret" WHERE id = ${secretId} FOR UPDATE`;
    const secret = await tx.itemSecret.findUnique({ where: { id: secretId } });
    const mind = secret && mindOf(secret);
    const { controlTry } = rec(secret?.trueRow);
    const fresh = !!mind && !mind.controlUsed;
    if (!secret || !mind || (!fresh && typeof controlTry === 'string')) return { id: String(controlTry ?? ''), fresh: false };
    const id = randomUUID();
    await tx.itemSecret.update({ where: { id: secretId }, data: { trueRow: toJson({ ...rec(secret.trueRow), controlTry: id, mind: { ...mind, controlUsed: true } }) } });
    return { id, fresh };
  });
}

/** The item tries to take control of its owner, or (`repeat`) the owner, hurt while charmed, tries to shake it off. */
export async function controlOwner(campaignId: string, characterId: string, input: unknown) {
  const parsed = MindControlSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const found = await bearerOf(campaignId, characterId, parsed.data.secretId);
  if ('status' in found) return found;
  const { character, sheet, secret, mind, hidden } = found;
  const { repeat, result } = parsed.data;
  const [io, mode, gm] = [getSocketInstance(), await campaignEffectsMode(campaignId), await gmRoller(campaignId)];
  if (!gm) return outcome(409, 'Conflict', 'No DM can roll this');
  const dc = controlDc(mind);
  const name = secret.visibleName;
  const tell = (text: string) => tellGms(campaignId, name, `${name}: ${text}`);
  // One with no rounds left is over, where the round clock by hand leaves it there.
  const standing = (tryId = '') => prisma.activeEffect.findFirst({ where: { campaignId, targetCharacterId: character.id, pending: false, remainingRounds: { gt: 0 }, effect: { path: ['source', 'id'], string_starts_with: controlId(secret) + tryId } }, orderBy: { createdAt: 'desc' } });
  const held = repeat ? await standing() : null;
  if (repeat && !held) return outcome(409, 'Conflict', NOT_CONTROLLED);
  if (!repeat) {
    const immune = immuneConditions(['charmed'], { sheet, applied: await heldEffectsOn(prisma, campaignId, { characterId }) });
    if (immune.length > 0) {
      await tell(`${character.name} cannot be charmed (${immune[0].sources.join(', ')}).`);
      return { status: 200, body: { dc, immune: true } } as const;
    }
  }
  if (!result && mode === 'manual') {
    await tell(`${character.name} makes a ${ABILITY_LABELS.cha} save, DC ${dc}. ${repeat ? 'A success ends the control.' : 'A failure charms for 1d12 hours.'} Roll it by hand.`);
    return { status: 200, body: { dc, rolled: false } } as const;
  }
  // A result by hand follows a save the item has been charged for already, or the DM's own word.
  const tried = repeat ? null : await spendControl(secret.id);
  if (tried && !tried.fresh && !result) return outcome(409, 'Conflict', CONTROL_USED);
  // The same try again: what stands of it is the answer, corrected where the DM corrects the die. Never a second charm.
  const stands = tried && !tried.fresh && result ? await standing(tried.id) : null;
  if (stands && result!.passed) {
    const ends = (await endEffect(io, { ...gm, role: 'GM' }, stands.id)).ok;
    await tell(`${character.name} resists after all${ends ? ': the control ends' : ': end the effect'}. It can try again after the next dawn.`);
    return { status: 200, body: { dc, rolled: false, total: null, passed: true, ended: ends } } as const;
  }
  if (stands) {
    const { duration } = stands.effect as unknown as Effect;
    const was = duration && 'rounds' in duration ? duration.rounds : stands.remainingRounds!;
    const now = (result!.hours ?? was / 600) * 600;
    if (now !== was) {
      // Other hours: the new ones count from when the charm began.
      await prisma.activeEffect.updateMany({ where: { id: stands.id, campaignId }, data: { remainingRounds: Math.max(1, stands.remainingRounds! + now - was), effect: toJson({ ...(stands.effect as object), duration: { rounds: now } }) } });
      await resendEffects(campaignId, io);
      await tell(`${character.name} is charmed for ${now / 600} hours, not ${was / 600}.`);
    }
    return { status: 200, body: { dc, rolled: false, total: null, passed: false, hours: now / 600, applied: true, effectId: stands.id } } as const;
  }
  let passed = result?.passed;
  let total: number | null = null;
  if (passed === undefined && !hidden && (await throwsRealDice(campaignId, { targetCharacterId: character.id }))) {
    void bestEffort('lore.control', async () => {
      const made = await rollRowSave(io, campaignId, { targetCharacterId: character.id, targetTokenId: null, hidden }, 'cha', name, dc, undefined, { tags: saveTags({ magic: true, effect: charm(secret, 1, '') }), mayAsk: true });
      if (!made || made.passed === null) return tell(`${character.name}'s Charisma save, DC ${dc}, was not made: send its result.`);
      const text = made.total === null ? '' : ` (${made.total} against DC ${dc})`;
      // On suggest the DM sends the result, as of a save the app rolled.
      if (mode === 'auto') await controlOwner(campaignId, characterId, { ...parsed.data, result: { passed: made.passed } });
      else await tell(`${character.name} ${made.passed ? 'makes' : 'fails'} the save${text}.`);
    });
    return { status: 200, body: { dc, rolled: false, asked: true } } as const;
  }
  if (passed === undefined) {
    const saved = await rollRowSave(io, campaignId, { targetCharacterId: character.id, targetTokenId: null, hidden }, 'cha', name, dc, undefined, { tags: saveTags({ magic: true, effect: charm(secret, 1, '') }) });
    if (!saved || saved.passed === null) return outcome(409, 'Conflict', 'The save could not be rolled: send its result');
    ({ passed, total } = saved as { passed: boolean; total: number | null });
  }
  const said = { dc, rolled: !result, total, passed };
  const rolledText = total === null ? '' : ` (${total} against DC ${dc})`;
  // On suggest what was rolled waits for the DM, who sends it back as a result.
  const puts = mode === 'auto' || !!result;
  if (repeat) {
    const ends = passed && puts && (await endEffect(io, { ...gm, role: 'GM' }, held!.id)).ok;
    await tell(passed ? `${character.name} shakes off the control${rolledText}${ends ? '' : ': end the effect'}.` : `${character.name} stays charmed${rolledText}.`);
    return { status: 200, body: { ...said, ended: ends } } as const;
  }
  if (passed) {
    await tell(`${character.name} resists${rolledText}. It can try again after the next dawn.`);
    return { status: 200, body: said } as const;
  }
  const hours = result?.hours ?? rollDice('1d12').total;
  if (!puts) {
    await tell(`${character.name} fails the save${rolledText} and would be charmed for ${hours} hours.`);
    return { status: 200, body: { ...said, hours, applied: false } } as const;
  }
  // One charm of an item at a time: the new one takes the place of an older try's, and of one that is over.
  const ended: EndedRow[] = [];
  await prisma.$transaction((tx) => endRows(tx, { campaignId, targetCharacterId: character.id, effect: { path: ['source', 'id'], string_starts_with: controlId(secret) } }, ended));
  await clearEffectConditions(ended, { endHooks: false });
  const put = await applyEffect(io, { ...gm, role: 'GM' }, { targets: [{ characterId: character.id }], effect: charm(secret, hours, tried!.id), ...(hidden && { hidden: true }) });
  await tell(`${character.name} ${rolledText ? `fails the save${rolledText} and ` : ''}is charmed for ${hours} hours${put.ok ? '' : ` (${put.error}: put it on by hand)`}.`);
  return { status: 200, body: { ...said, hours, applied: put.ok, ...(put.ok && put.applied[0] && { effectId: put.applied[0] }) } } as const;
}

/** The dawn after a long rest: every item may try again. */
export async function restMinds(campaignId: string): Promise<void> {
  for (const { id, trueRow } of await prisma.itemSecret.findMany({ where: { campaignId, kind: 'lore', trueRow: { path: ['mind', 'controlUsed'], equals: true } } })) {
    const { controlUsed: _used, ...mind } = rec(rec(trueRow).mind);
    const { controlTry: _try, ...kept } = rec(trueRow);
    await prisma.itemSecret.update({ where: { id }, data: { trueRow: toJson({ ...kept, mind }) } });
  }
}
