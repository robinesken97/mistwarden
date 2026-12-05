// Added for Mistwarden on 2026-12-05.
// The moods every campaign starts with, kept apart from routes/campaignMoods.ts
// so the starter music import (scripts/import-starter-music.ts) can seed them
// without loading the routes.

import type { PrismaClient } from '@prisma/client';
import { ATMOSPHERE_EFFECTS } from './atmosphereAudio';

/** The moods every campaign starts with; their playlists are the GM's to pick. */
export const STARTER_MOODS: ReadonlyArray<{ name: string; hue: string; effect: (typeof ATMOSPHERE_EFFECTS)[number] | null }> = [
  { name: 'Crypt', hue: '#3b2a5e', effect: 'mist' },
  { name: 'Misty Forest', hue: '#2f4a3a', effect: 'mist' },
  { name: 'Haunted House', hue: '#5a1f2a', effect: 'mist' },
  { name: 'Thunderstorm', hue: '#2b3550', effect: 'rain' },
  { name: 'Tavern', hue: '#7a4a1e', effect: null },
  { name: 'Campfire', hue: '#9a4d16', effect: 'sparkles' },
];

/** Add the starter moods to a campaign that never had them; claimed in the same transaction, so twice at once adds them once. */
export async function seedStarterMoods(db: PrismaClient, campaignId: string): Promise<void> {
  await db.$transaction(async (tx) => {
    const { count } = await tx.campaign.updateMany({ where: { id: campaignId, moodsSeeded: false }, data: { moodsSeeded: true } });
    if (count === 1) {
      await tx.atmosphereMood.createMany({ data: STARTER_MOODS.map((m, position) => ({ ...m, campaignId, position })) });
    }
  });
}
