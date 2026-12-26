// Added for Mistwarden on 2026-12-14 (terrain mock 12 to 15).
// ============================================
// Inventory items that make an area on the map, by their SRD 5.1 name: a
// wand that casts an area spell (Wand of Web casts Web), or gear spread over
// the ground (Caltrops, Ball Bearings). Their open row's Place area opens the
// Spell area card filled from the item (utils/spells.ts requestSpellArea).
// Caltrops and ball bearings are no difficult terrain in the SRD: a creature
// entering makes a Dexterity save, so their area starts with it off.
// ============================================

import type { SpellSummary } from '@/types/spells';
import { SPREAD_GEAR, type SpreadGear } from './rules/gearRules';
import { resolveSpellByName, spellAoE, type SpellAoE } from './spells';

type ItemArea =
  | { spell: string; dc: number }
  | { sizeFt: number; dc: number; label: string };

/** By the item's name in lower case, without a "(bag of 20)". */
const ITEM_AREAS: Record<string, ItemArea> = {
  'wand of web': { spell: 'Web', dc: 15 },
  'wand of fireballs': { spell: 'Fireball', dc: 15 },
  'wand of lightning bolts': { spell: 'Lightning Bolt', dc: 15 },
  ...Object.fromEntries(Object.entries<SpreadGear>(SPREAD_GEAR).map(([name, gear]) => [name, { sizeFt: gear.sideFt, dc: gear.save.dc, label: gear.label }])),
};

const areaOf = (name: string): ItemArea | undefined => ITEM_AREAS[name.replace(/\s*\(.*\)\s*$/, '').trim().toLowerCase()];

/** Whether the item makes an area, so its row may offer Place area once the spells are read. */
export const makesArea = (name: string): boolean => !!areaOf(name);

/**
 * The Spell area card's settings for the item: its spell's, or its own square, with From item naming it; null
 * for an item that makes none, or a wand whose spell the campaign's library does not have.
 */
export function itemAreaAoE(name: string, spells: readonly SpellSummary[], symbol: { src: string; ring: string }): { aoe: SpellAoE; hint: string } | null {
  const area = areaOf(name);
  if (!area) return null;
  if ('spell' in area) {
    const spell = resolveSpellByName(spells, area.spell);
    const aoe = spell ? spellAoE(spell) : null;
    if (!spell || !aoe) return null;
    return {
      aoe: { ...aoe, ...(aoe.zone && { zone: { ...aoe.zone, saveDc: area.dc } }), fromItem: { name, parts: ['1 charge', spell.name, `DC ${area.dc}`], symbol, hint: "The wand's spell fills shape, size, label, duration and what the area does." } },
      hint: `1 charge casts ${spell.name}, save DC ${area.dc}. Opens Spell area with ${spell.name} filled in.`,
    };
  }
  return {
    aoe: {
      config: { shape: 'cube', sizeFt: area.sizeFt },
      element: 'none',
      label: area.label,
      spellId: null,
      difficult: false,
      zone: { rounds: null, damage: null, damageType: null, saveAbility: null },
      fromItem: { name, parts: [`${area.sizeFt} ft square`, `DC ${area.dc} Dex`], symbol, hint: `The item fills shape, size and label. A creature entering it makes a DC ${area.dc} Dexterity save.` },
    },
    hint: `Covers a ${area.sizeFt} ft square. Opens Spell area with ${area.label} filled in.`,
  };
}
