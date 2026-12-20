// Added for Mistwarden on 2026-12-18.
// ============================================
// Step 1 of /dev/target-pick: the real Spells tab of Maren, a 7th-level wizard,
// seeded with library rows (no server), her Cast at block open at the 3rd level
// (HealChipSample's pattern). Nothing in the block is new: the cast it leads to
// is what the other steps show. `opened`: the spell's details open instead (its
// description block, SpellDetails), with a description written for the page.
// ============================================

import { useEffect, useMemo, useState, type ComponentProps } from 'react';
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
  { id: 'fball', updatedAt: SAVED, name: 'Fireball', level: 3, school: 'Evocation', classes: ['Wizard'], castingTime: '1 action', range: '150 feet', components: 'V, S, M (a tiny ball of bat guano and sulfur)', duration: 'Instantaneous', damage: '8d6 fire', higherLevel: '1d6', saveAbility: 'dexterity', area: { shape: 'sphere', sizeFt: 20 } },
  { id: 'giv', updatedAt: SAVED, name: 'Polymorph', level: 4, school: 'Transmutation', classes: ['Wizard'], castingTime: '1 action', range: '60 feet', duration: 'Concentration, up to 1 minute', concentration: true },
] as unknown as SpellSummary[];
/** The descriptions the details read from the server, written for this page (not a book's words), in the stored Markdown form. */
const DESCRIPTIONS: Record<string, string> = {
  fball: 'A streak of light leaves your finger and bursts into flame at a point you pick within range. Every creature in a 20-foot-radius sphere around that point makes a Dexterity saving throw: 8d6 fire damage on a fail, half as much on a success.\n\nThe flames bend around corners and set alight burnable objects in the area that no one is wearing or carrying.\n\n**At Higher Levels.** Each slot level above 3rd adds 1d6 fire damage.',
  hp: 'Pick a humanoid you can see within range. It makes a Wisdom saving throw or is paralyzed for the duration. At the end of each of its turns it repeats the save, and a success ends the spell on it.\n\n**At Higher Levels.** With a higher slot you can target one additional humanoid for each slot level above 2nd. The humanoids must be within 30 feet of each other.',
};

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
      { name: 'Polymorph', level: 4, prepared: true, librarySpellId: 'giv', libraryAppliedId: 'giv', ...SYNCED },
    ],
  },
};
const noop = () => {};
const LIVE = { cast: noop, slotsOnCast: 'auto', concentrationMode: 'suggest', markSlot: noop, concentrate: noop, setPrepared: noop, endConcentration: noop } as unknown as SheetLive;
const click = (selector: string) => (document.querySelector(selector) as HTMLElement | null)?.click();

/** `plain` (r14h, ?plain): no spell's block opened, for the level-head pictures; `scroll`: the rail scrolled to the 1st level's head (a phone's short rail), else it stays at its top so a checker reads every box in view. `spent`: levels whose slots are all used (?spent=3,4). */
export default function SheetPanel({ spell, opened = false, plain = false, scroll = false, spent = [], levelHead }: { spell: SpellKey; opened?: boolean; plain?: boolean; scroll?: boolean; spent?: number[]; levelHead?: ComponentProps<typeof SpellcastingBlock>['levelHead'] }) {
  const client = useQueryClient();
  const [ready] = useState(() => {
    client.setQueryData(queryKeys.campaignSpells(SHEET_CAMPAIGN), LIBRARY);
    for (const [id, description] of Object.entries(DESCRIPTIONS)) client.setQueryData(['campaign-spell', SHEET_CAMPAIGN, id], { ...LIBRARY.find((x) => x.id === id), description });
    return true;
  });
  // The mock's state: the spell's Cast at block open, at the 3rd level.
  const spellcasting = useMemo(() => {
    const slots = Object.fromEntries(Object.entries(SHEET.spellcasting.slots).map(([level, slot]) => [level, spent.includes(Number(level)) ? { ...slot, expended: slot.total } : slot]));
    return { ...SHEET.spellcasting, slots };
  }, [spent]);
  useEffect(() => {
    if (plain) {
      if (!scroll) return;
      const box = document.querySelector<HTMLElement>('[data-scroll=sheet]');
      const head = box && [...box.querySelectorAll<HTMLElement>('*')].find((e) => e.childElementCount === 0 && e.textContent?.trim() === '1st level');
      if (box && head) box.scrollTop += head.getBoundingClientRect().top - box.getBoundingClientRect().top - 16;
      return;
    }
    const name = spell === 'fireball' ? 'Fireball' : 'Hold Person';
    if (opened) click(`[aria-label="Details of ${name}"]`);
    else click(`[aria-label="Cast ${name}"]`);
    if (spell === 'hold' && !opened) setTimeout(() => click('[data-cast-picker] [role=radio]:nth-child(2)'), 0);
    // The open block is the picture: scroll the RAIL (not the page) so the spell row is at its top, and outline the Cast button the next step starts from (mock only).
    setTimeout(() => {
      const button = document.querySelector<HTMLElement>(`[aria-label="Cast ${name}"]`);
      const box = button?.closest<HTMLElement>('[data-scroll=sheet]');
      // The level head above the spell's own on top (a whole section, never a head cut by the rail's top); where the rail cannot
      // scroll that far, a spacer under the list makes the room (mock only).
      const above = spell === 'fireball' ? (opened ? '3rd level' : '2nd level') : '1st level'; // opened: the whole description must fit under the frame
      const head = box && [...box.querySelectorAll<HTMLElement>('*')].find((e) => e.childElementCount === 0 && e.textContent?.trim() === above);
      const spacer = document.querySelector<HTMLElement>('[data-mock-spacer]');
      if (box && head && spacer) {
        const y = box.scrollTop + head.getBoundingClientRect().top - box.getBoundingClientRect().top - 16;
        spacer.style.height = `${Math.max(0, y - (box.scrollHeight - box.clientHeight))}px`;
        box.scrollTop = y;
      }
      if (button && !opened) Object.assign(button.style, { outline: '2px dashed rgb(232 156 24)', outlineOffset: '3px' });
    }, 120);
  }, [spell, opened, plain, scroll]);
  return (
    <div style={sheetAccentVariables(undefined)} className="px-4 pb-4 pt-4">
      {ready && <SpellcastingBlock spellcasting={spellcasting as never} character={SHEET} levelHead={levelHead} campaignId={SHEET_CAMPAIGN} live={LIVE} onRollAttack={noop} onRollDamage={noop} />}
      <div data-mock-spacer="" aria-hidden="true" />
    </div>
  );
}
