// Added for Mistwarden on 2026-12-14.
// ============================================
// Dev only (/dev/blocks?heal, never in a production build): the heal-chip page
// as the approved mock draws it, for ui-check and the side-by-side with the
// mock. The real Spells tab of a Life Domain cleric with its library spells
// seeded into the query cache (no server), Cure Wounds' Cast at block open at
// 2nd level, Sacred Flame's details open; beside it the dice log of the cast.
// Sample names are SRD 5.1 or invented (Ilse, Brann).
// ============================================

import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import DiceResult from '@/components/campaign/DiceResult';
import { SpellcastingBlock } from '@/components/character-sheets/fifth-edition/components/SpellcastingBlock';
import { sheetAccentVariables } from '@/components/character-sheets/fifth-edition/sheetStyle';
import type { SheetLive } from '@/components/character-sheets/fifth-edition/sheetLive';
import { FeedLine, SettingsCard, What, Who } from '@/components/ui';
import { queryKeys } from '@/hooks/queries';
import type { DiceRolledEvent } from '@/types';
import type { SpellSummary } from '@/types/spells';

const CAMPAIGN = 'dev-heal-chip';
// The library rows as saved, and the sheet's rows as synced after that (no "Library changed" notice).
const SAVED = '2026-12-01T00:00:00.000Z';
const SYNCED = { librarySyncedAt: '2026-12-02T00:00:00.000Z' };
const SPELLS = [
  { id: 'cw', updatedAt: SAVED, name: 'Cure Wounds', level: 1, school: 'Evocation', classes: ['Cleric'], castingTime: '1 action', range: 'Touch', duration: 'Instantaneous', healing: '1d8+mod', higherLevel: '1d8' },
  { id: 'hw', updatedAt: SAVED, name: 'Healing Word', level: 1, school: 'Evocation', classes: ['Cleric'], castingTime: '1 bonus action', range: '60 feet', duration: 'Instantaneous', healing: '1d4+mod', higherLevel: '1d4' },
  { id: 'sf', updatedAt: SAVED, name: 'Sacred Flame', level: 0, school: 'Evocation', classes: ['Cleric'], castingTime: '1 action', range: '60 feet', duration: 'Instantaneous', damage: '1d8 radiant', higherLevel: 'cantrip:1d8', saveAbility: 'dexterity' },
] as unknown as SpellSummary[];

const stat = (score: number) => ({ score, modifier: Math.floor((score - 10) / 2) });
const SHEET = {
  characterName: 'Ilse', level: 7, proficiencyBonus: 3, class: 'Cleric', classes: [{ name: 'Cleric', level: 7, subclass: 'Life Domain' }],
  stats: { strength: stat(10), dexterity: stat(12), constitution: stat(14), intelligence: stat(10), wisdom: stat(16), charisma: stat(12) },
  hp: { maximum: 52, current: 40, temporary: 0 },
  featuresAndTraits: [{ name: 'Disciple of Life' }, { name: 'Blessed Healer' }],
  spellcasting: {
    ability: 'Wisdom',
    slots: { 1: { total: 4, expended: 1 }, 2: { total: 3, expended: 1 }, 3: { total: 3, expended: 3 } },
    spells: [
      { name: 'Sacred Flame', level: 0, prepared: true, librarySpellId: 'sf', libraryAppliedId: 'sf', ...SYNCED },
      { name: 'Cure Wounds', level: 1, prepared: true, librarySpellId: 'cw', libraryAppliedId: 'cw', ...SYNCED },
      { name: 'Healing Word', level: 1, prepared: true, librarySpellId: 'hw', libraryAppliedId: 'hw', ...SYNCED },
    ],
  },
};

const noop = () => {};
const LIVE = { cast: noop, slotsOnCast: 'auto', concentrationMode: 'suggest', markSlot: noop, concentrate: noop, setPrepared: noop, endConcentration: noop } as unknown as SheetLive;

const roll = (purpose: string, expression: string, dice: { sides: number; results: number[] } | null, mods: number[], result: number): DiceRolledEvent => ({
  userId: 'u1', userName: 'Robin', characterName: 'Ilse', expression, result, purpose, timestamp: new Date().toISOString(),
  breakdown: {
    expression, total: result, formula: '',
    rolls: [
      ...(dice ? [{ type: 'dice' as const, notation: `${dice.results.length}d${dice.sides}`, sides: dice.sides, count: dice.results.length, results: dice.results }] : []),
      ...mods.map((value) => ({ type: 'modifier' as const, value })),
    ],
  },
});

const click = (selector: string) => (document.querySelector(selector) as HTMLElement | null)?.click();

// /dev/blocks?heal&nine: a 17th-level caster's nine slot levels on one row (they must fit at 360 px).
const NINE = { ...SHEET, level: 17, spellcasting: { ...SHEET.spellcasting, slots: Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8, 9].map((l) => [l, { total: 2, expended: 0 }])) } };

export default function HealChipSample() {
  const sheet = new URLSearchParams(window.location.search).has('nine') ? NINE : SHEET;
  const client = useQueryClient();
  // Seeded before the first render, so the tab reads the library rows at once.
  const [ready] = useState(() => {
    client.setQueryData(queryKeys.campaignSpells(CAMPAIGN), SPELLS);
    client.setQueryData(['campaign-spell', CAMPAIGN, 'sf'], { ...SPELLS[2], description: 'A sample text: radiance falls on one creature in range.' });
    return true;
  });
  // The mock's state: Cure Wounds' Cast at block at 2nd level, Sacred Flame's details open.
  useEffect(() => {
    click('[aria-label="Cast Cure Wounds"]');
    setTimeout(() => { click('[data-cast-picker] [role=radio]:nth-child(2)'); click('[aria-label="Details of Sacred Flame"]'); }, 0);
  }, []);
  return (
    <main className="relative z-10 flex min-h-page flex-col items-center bg-canvas px-4 py-6 text-ink md:px-6">
      <div className="grid w-full max-w-[85rem] items-start gap-6 md:grid-cols-2">
        {/* The tab draws its own "Spells" title. */}
        <section>
          {/* The sheet's root carries its accent (FifthEditionCharacterView); here the default one. */}
          <div style={sheetAccentVariables(undefined)}>
          {ready && <SpellcastingBlock spellcasting={sheet.spellcasting as never} character={sheet} campaignId={CAMPAIGN} live={LIVE} onRollAttack={noop} onRollDamage={noop} />}
          </div>
        </section>
        <SettingsCard title="Dice">
          <div className="flex flex-col gap-2">
            <DiceResult dense isCurrentUser roll={roll('Cure Wounds Healing (2nd level, WIS +3, Disciple of Life +4)', '2d8+3+4', { sides: 8, results: [5, 6] }, [3, 4], 18)} />
            <DiceResult dense isCurrentUser roll={roll('Cure Wounds Healing (2nd level, WIS +3, Disciple of Life +4, Supreme Healing: highest)', '16+3+4', null, [16, 3, 4], 23)} />
          </div>
          <ul className="mt-3">
            <FeedLine><Who>Ilse</Who> regains <What>4 HP</What> (Blessed Healer)</FeedLine>
          </ul>
        </SettingsCard>
      </div>
    </main>
  );
}
