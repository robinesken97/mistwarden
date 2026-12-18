// Added for Mistwarden on 2026-12-18.
// ============================================
// Step 1 of /dev/target-pick: the real Spells tab of Maren, a 7th-level wizard,
// seeded with library rows (no server), her Cast at block open at the 3rd level
// (HealChipSample's pattern). Nothing in the block is new: the cast it leads to
// is what the other steps show.
// ============================================

import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { SpellcastingBlock } from '@/components/character-sheets/fifth-edition/components/SpellcastingBlock';
import { sheetAccentVariables } from '@/components/character-sheets/fifth-edition/sheetStyle';
import type { SheetLive } from '@/components/character-sheets/fifth-edition/sheetLive';
import { queryKeys } from '@/hooks/queries';
import type { SpellSummary } from '@/types/spells';
import type { SpellKey } from './data';

export const SHEET_CAMPAIGN = 'dev-target-pick';
const SAVED = '2026-12-01T00:00:00.000Z';
const SYNCED = { librarySyncedAt: '2026-12-02T00:00:00.000Z' };
const LIBRARY = [
  { id: 'fb', updatedAt: SAVED, name: 'Fire Bolt', level: 0, school: 'Evocation', classes: ['Wizard'], castingTime: '1 action', range: '120 feet', duration: 'Instantaneous', damage: '1d10 fire', higherLevel: 'cantrip:1d10', attackType: 'ranged' },
  { id: 'mm', updatedAt: SAVED, name: 'Magic Missile', level: 1, school: 'Evocation', classes: ['Wizard'], castingTime: '1 action', range: '120 feet', duration: 'Instantaneous', damage: '3d4+3 force', higherLevel: '1d4+1' },
  { id: 'hp', updatedAt: SAVED, name: 'Hold Person', level: 2, school: 'Enchantment', classes: ['Wizard'], castingTime: '1 action', range: '60 feet', duration: 'Concentration, up to 1 minute', concentration: true, saveAbility: 'wisdom' },
  { id: 'fball', updatedAt: SAVED, name: 'Fireball', level: 3, school: 'Evocation', classes: ['Wizard'], castingTime: '1 action', range: '150 feet', duration: 'Instantaneous', damage: '8d6 fire', higherLevel: '1d6', saveAbility: 'dexterity', area: { shape: 'sphere', sizeFt: 20 } },
] as unknown as SpellSummary[];

const stat = (score: number) => ({ score, modifier: Math.floor((score - 10) / 2) });
const SHEET = {
  characterName: 'Maren', level: 7, proficiencyBonus: 3, class: 'Wizard', classes: [{ name: 'Wizard', level: 7, subclass: 'School of Evocation' }],
  stats: { strength: stat(8), dexterity: stat(14), constitution: stat(14), intelligence: stat(18), wisdom: stat(12), charisma: stat(10) },
  hp: { maximum: 38, current: 38, temporary: 0 },
  featuresAndTraits: [],
  spellcasting: {
    ability: 'Intelligence',
    slots: { 1: { total: 4, expended: 1 }, 2: { total: 3, expended: 0 }, 3: { total: 3, expended: 1 }, 4: { total: 1, expended: 0 } },
    spells: [
      { name: 'Fire Bolt', level: 0, prepared: true, librarySpellId: 'fb', libraryAppliedId: 'fb', ...SYNCED },
      { name: 'Magic Missile', level: 1, prepared: true, librarySpellId: 'mm', libraryAppliedId: 'mm', ...SYNCED },
      { name: 'Hold Person', level: 2, prepared: true, librarySpellId: 'hp', libraryAppliedId: 'hp', ...SYNCED },
      { name: 'Fireball', level: 3, prepared: true, librarySpellId: 'fball', libraryAppliedId: 'fball', ...SYNCED },
    ],
  },
};
const noop = () => {};
const LIVE = { cast: noop, slotsOnCast: 'auto', concentrationMode: 'suggest', markSlot: noop, concentrate: noop, setPrepared: noop, endConcentration: noop } as unknown as SheetLive;
const click = (selector: string) => (document.querySelector(selector) as HTMLElement | null)?.click();

export default function SheetPanel({ spell }: { spell: SpellKey }) {
  const client = useQueryClient();
  const [ready] = useState(() => { client.setQueryData(queryKeys.campaignSpells(SHEET_CAMPAIGN), LIBRARY); return true; });
  // The mock's state: the spell's Cast at block open, at the 3rd level.
  useEffect(() => {
    const name = spell === 'fireball' ? 'Fireball' : 'Hold Person';
    click(`[aria-label="Cast ${name}"]`);
    if (spell === 'hold') setTimeout(() => click('[data-cast-picker] [role=radio]:nth-child(2)'), 0);
    // The open block is the picture: scroll the RAIL (not the page) so the spell row is at its top, and outline the Cast button the next step starts from (mock only).
    setTimeout(() => {
      const button = document.querySelector<HTMLElement>(`[aria-label="Cast ${name}"]`);
      const box = button?.closest<HTMLElement>('[data-scroll=sheet]');
      const row = button?.closest('li, [data-row-item]');
      if (box && row) box.scrollTop += row.getBoundingClientRect().top - box.getBoundingClientRect().top;
      if (button) Object.assign(button.style, { outline: '2px dashed rgb(232 156 24)', outlineOffset: '3px' });
    }, 120);
  }, [spell]);
  return (
    <div style={sheetAccentVariables(undefined)} className="px-4 pb-4 pt-2">
      {ready && <SpellcastingBlock spellcasting={SHEET.spellcasting as never} character={SHEET} campaignId={SHEET_CAMPAIGN} live={LIVE} onRollAttack={noop} onRollDamage={noop} />}
    </div>
  );
}
