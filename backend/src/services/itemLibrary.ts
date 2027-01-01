/**
 * The Item Library's writes, as spellLibrary.ts does spells: the instance's
 * own items (scope null, an administrator's) and a campaign's (its GM's),
 * each router confined to its scope. An instance item written by hand is
 * `custom`; an imported one (itemImport.ts) or an SRD one (itemSeed.ts)
 * cannot be edited, only imported again. A campaign's rows are all its GM's, overrides of an imported item
 * included: an override keeps its base's source, so the description gate
 * (libraryText.ts) holds for it too.
 *
 * Who sees what, and how a sheet links to an item: itemLinks.ts.
 */

import { Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';
import { z } from 'zod';
import { prisma } from '../config/database';
import { CreateItemSchema, UpdateItemSchema } from '../validators/items';
import { issueMessages } from '../validators/issueMessages';
import { campaignItem } from './itemLinks';
import { dmOnlyRule } from './librarySources';
import { withItemFields } from '../utils/rules/effects/itemFields';
import { withEffectsColumn } from '../utils/prisma-json';

/** A campaign's id, or null for the instance's own items. */
export type ItemScope = string | null;

export interface ItemOutcome {
  status: number;
  body: unknown;
}

/** The most items one scope holds, which is what a campaign archive carries. */
export const MAX_ITEMS_PER_SCOPE = 2000;

export const ITEM_NOT_FOUND = 'Item not found';

const notFound = (): ItemOutcome => ({ status: 404, body: { error: 'Not Found', message: ITEM_NOT_FOUND } });
const refused = (message: string): ItemOutcome => ({ status: 400, body: { error: 'Validation Error', message } });

/** A row this scope may change: any of a campaign's own, or an instance item written by hand. */
async function ownItem(scope: ItemScope, itemId: string) {
  const item = await prisma.itemTemplate.findUnique({ where: { id: itemId } });
  if (!item || item.campaignId !== scope) return null;
  return scope === null && item.source !== 'custom' ? null : item;
}

async function nameTaken(scope: ItemScope, name: string, exceptId?: string): Promise<boolean> {
  const clash = await prisma.itemTemplate.findFirst({
    where: {
      campaignId: scope,
      // The instance's imports may share a name with one written by hand, as spells do.
      ...(scope === null ? { source: 'custom' } : {}),
      name: { equals: name, mode: 'insensitive' },
      ...(exceptId ? { id: { not: exceptId } } : {}),
    },
    select: { id: true },
  });
  return clash !== null;
}

const nameTakenOutcome = (scope: ItemScope): ItemOutcome => ({
  status: 409,
  body: { error: 'Conflict', message: `${scope ? 'This campaign' : 'This server'} has an item of that name already. Give this one another name, or edit that one.` },
});

async function full(scope: ItemScope): Promise<ItemOutcome | null> {
  const own = { campaignId: scope, ...(scope === null ? { source: 'custom' } : {}) };
  if (await prisma.itemTemplate.count({ where: own }) < MAX_ITEMS_PER_SCOPE) return null;
  return refused(`${scope ? 'A campaign' : 'This server'} can hold ${MAX_ITEMS_PER_SCOPE.toLocaleString('en-US')} items of its own. Delete one it no longer uses first.`);
}

export async function createItem(scope: ItemScope, userId: string, input: unknown): Promise<ItemOutcome> {
  const parsed = CreateItemSchema.safeParse(input);
  if (!parsed.success) return refused(issueMessages(parsed.error));
  // Only a campaign's items can be hidden: the instance's are every campaign's.
  const fields = withItemFields(null, parsed.data);
  if (typeof fields === 'string') return refused(fields);
  const data = scope === null ? { ...fields, hidden: false } : fields;
  if (await nameTaken(scope, data.name)) return nameTakenOutcome(scope);
  const tooMany = await full(scope);
  if (tooMany) return tooMany;
  const item = await prisma.itemTemplate.create({
    data: { ...withEffectsColumn(data), id: randomUUID(), source: 'custom', campaignId: scope, createdById: userId },
  });
  return { status: 201, body: item };
}

export async function updateItem(scope: ItemScope, itemId: string, input: unknown): Promise<ItemOutcome> {
  const parsed = UpdateItemSchema.safeParse(input);
  if (!parsed.success) return refused(issueMessages(parsed.error));
  const existing = await ownItem(scope, itemId);
  if (!existing) return notFound();
  const fields = withItemFields(existing, parsed.data);
  if (typeof fields === 'string') return refused(fields);
  const data = scope === null ? { ...fields, hidden: undefined } : fields;
  if (data.name !== undefined && await nameTaken(scope, data.name, itemId)) return nameTakenOutcome(scope);
  const item = await prisma.itemTemplate.update({ where: { id: itemId }, data: withEffectsColumn(data) });
  return { status: 200, body: item };
}

/** Delete a row; a campaign's override of it falls back to a campaign item of its own (baseItemId set null). */
export async function deleteItem(scope: ItemScope, itemId: string): Promise<ItemOutcome> {
  if (!(await ownItem(scope, itemId))) return notFound();
  await prisma.itemTemplate.delete({ where: { id: itemId } });
  return { status: 200, body: { message: 'Item deleted' } };
}

const OverrideSchema = z.object({ hidden: z.boolean().optional() }).optional();

/**
 * Copy an instance item into the campaign as its override, to change there
 * (a price, a description): every field and the source kept, the base named.
 * One of a DM only item starts hidden unless the DM says otherwise.
 */
export async function overrideItem(campaignId: string, userId: string, baseId: string, input: unknown): Promise<ItemOutcome> {
  const parsed = OverrideSchema.safeParse(input ?? undefined);
  if (!parsed.success) return refused(issueMessages(parsed.error));
  const [base, rule] = await Promise.all([
    prisma.itemTemplate.findUnique({ where: { id: baseId }, omit: { dmOnly: false } }),
    dmOnlyRule(campaignId, { userId, isGm: true }),
  ]);
  if (!base || base.campaignId !== null || (!rule.sees && rule.is(base))) return notFound();
  const existing = await prisma.itemTemplate.findUnique({ where: { campaignId_baseItemId: { campaignId, baseItemId: baseId } }, select: { id: true } });
  if (existing) {
    return { status: 409, body: { error: 'Conflict', message: 'This campaign has its own version of that item already. Edit that one.', itemId: existing.id } };
  }
  const tooMany = await full(campaignId);
  if (tooMany) return tooMany;
  const { id: _id, campaignId: _c, createdById: _by, createdAt: _at, updatedAt: _up, baseItemId: _b, hidden: _h, dmOnly: _mark, ...fields } = base;
  try {
    const item = await prisma.itemTemplate.create({
      data: { ...withEffectsColumn(fields), id: randomUUID(), campaignId, createdById: userId, baseItemId: baseId, hidden: parsed.data?.hidden ?? rule.is(base) },
    });
    return { status: 201, body: item };
  } catch (error) {
    // A second override of the same item, made at the same moment (@@unique([campaignId, baseItemId])).
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      return { status: 409, body: { error: 'Conflict', message: 'This campaign has its own version of that item already. Edit that one.' } };
    }
    throw error;
  }
}

/** An item as a campaign's GM sees it, or null: what give-item and the override read. */
export const gmItem = (campaignId: string, itemId: string) => campaignItem(campaignId, { userId: '', isGm: true }, itemId);
