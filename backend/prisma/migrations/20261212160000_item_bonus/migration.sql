-- A magic item's bonus ("+1 Longsword"), -5 to +5; null for none (validators/items.ts).
ALTER TABLE "ItemTemplate" ADD COLUMN "bonus" INTEGER;
