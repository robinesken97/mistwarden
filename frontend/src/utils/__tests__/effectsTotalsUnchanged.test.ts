// Added for Mistwarden on 2026-12-12.
/**
 * The effect core (rules/effects) moved Unarmored Defense, Fast Movement and
 * Unarmored Movement from code into the SRD mapping table. The snapshot was
 * written by the code before that move; every breakdown here, its terms and
 * total, must come out the same after it: the stored-sheet fixtures and a
 * grid of class, level, armor and effect shapes. Changed once since, on 2026-12-25: a barbarian with monk levels no longer
 * gains the second Unarmored Defense (SRD 5.1, Multiclassing).
 */
import { describe, expect, it } from 'vitest';
import {
  FIFTH_EDITION_ABILITY_NAMES,
  FIFTH_EDITION_SKILLS,
  fifthEditionArmorClass,
  fifthEditionArmorClassBreakdown,
  fifthEditionSaveBreakdown,
  fifthEditionSkillBreakdown,
  fifthEditionSpeed,
  fifthEditionSpeedBreakdown,
  fifthEditionSpellAttackBreakdown,
  fifthEditionSpellSaveDCBreakdown,
} from '../rules/fifthEdition';
import fifth from '../../components/character-sheets/__tests__/storedSheets/5e.json';
import unchanged from '../../components/character-sheets/__tests__/storedSheets/saved/5e-unchanged.json';
import renamed from '../../components/character-sheets/__tests__/storedSheets/saved/5e-renamed.json';
import minimal from '../../components/character-sheets/__tests__/storedSheets/minimal/5e.json';
import savedMinimal from '../../components/character-sheets/__tests__/storedSheets/saved/5e-minimal.json';

/** Terms as the snapshot was written: their words and amounts (a term's display `kind` and `key` came later and move no number). */
const plain = <T,>(value: T): T => JSON.parse(JSON.stringify(value, (_key, v) => (v && typeof v === 'object' && 'label' in v && 'amount' in v ? { label: v.label, amount: v.amount } : v)));

/** Every derived number of a sheet, with its terms. */
function sheetNumbers(data: unknown) {
  return plain({
    ac: fifthEditionArmorClassBreakdown(data),
    acShown: fifthEditionArmorClass(data),
    speed: fifthEditionSpeedBreakdown(data),
    speed2014: fifthEditionSpeedBreakdown(data, '2014-levels'),
    speed2024: fifthEditionSpeedBreakdown(data, '2024-stacking'),
    speedShown: fifthEditionSpeed(data),
    saves: Object.fromEntries(FIFTH_EDITION_ABILITY_NAMES.map((a) => [a, fifthEditionSaveBreakdown(data, a)])),
    skills: Object.fromEntries(FIFTH_EDITION_SKILLS.map((s) => [s.key, fifthEditionSkillBreakdown(data, s.key)])),
    spellDC: fifthEditionSpellSaveDCBreakdown(data),
    spellAttack: fifthEditionSpellAttackBreakdown(data),
  });
}

const stored: Record<string, unknown> = { '5e.json': fifth, 'saved/5e-unchanged.json': unchanged, 'saved/5e-renamed.json': renamed, 'minimal/5e.json': minimal, 'saved/5e-minimal.json': savedMinimal };

const stat = (score: number) => ({ score, modifier: Math.floor((score - 10) / 2) });
const stats = (con: number, wis: number) => ({
  strength: stat(12), dexterity: stat(16), constitution: stat(con), intelligence: stat(10), wisdom: stat(wis), charisma: stat(8),
});
const worn = (name: string, armor: Record<string, unknown>) => ({ name, equipped: true, armor });
const ARMOR: Record<string, unknown[]> = {
  none: [],
  light: [worn('Leather', { kind: 'light', base: 11 })],
  medium: [worn('Scale mail', { kind: 'medium', base: 14 })],
  heavy: [worn('Chain mail', { kind: 'heavy', base: 16, strengthReq: 13 })],
  shield: [worn('Shield', { kind: 'shield', base: 2 })],
  lightShield: [worn('Leather', { kind: 'light', base: 11 }), worn('Shield', { kind: 'shield', base: 2 })],
};
const CLASSES: Record<string, Record<string, unknown>> = {
  barbarianNoLevel: { class: 'Barbarian' },
  monkNoLevel: { classes: [{ name: 'Monk' }] },
  line: { class: 'Barbarian 5 / Monk 2', level: 7 },
  fighter: { class: 'Fighter', level: 5 },
  ...Object.fromEntries([1, 2, 5, 6, 10, 14, 18, 20].flatMap((level) => [
    [`barbarian${level}`, { class: 'Barbarian', level }],
    [`monk${level}`, { classes: [{ name: 'Monk', level }], level }],
    [`both${level}`, { classes: [{ name: 'Barbarian', level }, { name: 'Monk', level }], level: level * 2 }],
  ])),
};
const EFFECTS: Record<string, unknown[]> = {
  none: [],
  mageArmor: [{ id: 'a', name: 'Mage Armor', acBase: 13 }],
  shieldOfFaith: [{ id: 'b', name: 'Shield of Faith', acBonus: 2 }],
  both: [{ id: 'a', name: 'Mage Armor', acBase: 13 }, { id: 'b', name: 'Shield of Faith', acBonus: 2 }],
};

describe('totals unchanged by the effect core', () => {
  it.each(Object.keys(stored))('stored sheet %s', (file) => {
    expect(sheetNumbers(stored[file])).toMatchSnapshot();
  });

  // One line per case, "total = label amount, ...", so the snapshot stays small and a diff names the term.
  const line = (b: { total: number; terms: Array<{ label: string; amount: number }> } | null) => (b ? `${b.total} = ${b.terms.map((t) => `${t.label} ${t.amount}`).join(', ')}` : 'null');
  const AC_CLASSES = ['barbarianNoLevel', 'monkNoLevel', 'line', 'fighter', 'barbarian5', 'monk5', 'both5'];

  it('Armor Class over class shapes, armor, Constitution and Wisdom, and effects', () => {
    const out: string[] = [];
    for (const c of AC_CLASSES) {
      for (const [a, inventory] of Object.entries(ARMOR)) {
        for (const [e, activeEffects] of Object.entries(EFFECTS)) {
          for (const [con, wis] of [[16, 14], [8, 6], [10, 18]]) {
            out.push(`${c}|${a}|${e}|${con}/${wis}: ${line(fifthEditionArmorClassBreakdown({ stats: stats(con, wis), inventory, activeEffects, ...CLASSES[c] }))}`);
          }
        }
      }
    }
    expect(out.join('\n')).toMatchSnapshot();
  });

  it('speed over class shapes and levels, armor and exhaustion by either rule', () => {
    const out: string[] = [];
    for (const [c, classData] of Object.entries(CLASSES)) {
      for (const [a, inventory] of Object.entries(ARMOR)) {
        for (const exhaustionLevel of [0, 2, 5]) {
          const data = { baseSpeed: 30, stats: stats(10, 10), inventory, exhaustionLevel, ...classData };
          out.push(`${c}|${a}|ex${exhaustionLevel}: ${line(fifthEditionSpeedBreakdown(data))} / ${line(fifthEditionSpeedBreakdown(data, '2014-levels'))} / ${line(fifthEditionSpeedBreakdown(data, '2024-stacking'))}`);
        }
      }
    }
    expect(out.join('\n')).toMatchSnapshot();
  });
});
