-- What a library item does while in use (validators/items.ts). Additive: an existing item has none.
ALTER TABLE "ItemTemplate" ADD COLUMN     "effects" JSONB;
