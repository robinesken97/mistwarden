-- A spell glyph cast with a slot above 3rd holds a spell up to that level (Glyph of Warding, At Higher Levels).
ALTER TABLE "MapArea" ADD COLUMN     "glyphSlotLevel" INTEGER;
