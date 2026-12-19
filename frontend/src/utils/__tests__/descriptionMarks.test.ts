// Added for Mistwarden on 2026-12-18 (R9, hand-checked element marks for descriptions).
/**
 * Holds the data in backend/src/data/descriptionMarks/ to the icons the app has. Offline: it reads the JSON files from the repository (import.meta.glob). Per source file:
 *  - every mark's `ref` exists in the icon map of its kind (a kind with no glyph map of its own has a fixed list below, with where its symbol lives);
 *  - no two marks overlap, they are in order, and text.slice(start, end) is the mark's `word`;
 *  - every entry's `hash` is the sha256 of its `text` (a changed text invalidates its marks: the renderer applies a mark set only when this holds);
 *  - for the spells: the text agrees with the SRD sentences the backend's own fixture keeps (what the seed stored when that fixture was read).
 */
import { describe, expect, it } from 'vitest';
import { DAMAGE_TYPES } from '@/utils/rules/effects/model';
import { DAMAGE_GLYPHS } from '@/components/ui/DamageTypeIcon';
import { STATE_ICON_GLYPHS } from '@/components/campaign/map/stateIconData';
import { ACTION_ICON_GLYPHS } from '@/components/campaign/map/actionIconData';
import { DIE_GLYPHS } from '@/components/ui/DieButton';
import { SAVE_ICON, SKILL_ICONS } from '@/components/character-sheets/fifth-edition/components/skillIcons';
import type { Ability } from '@/utils/levelUp';

// The data lives in the backend folder; Vite reads it at test time, so no copy can drift. (vitest.config.ts lets the dev server see backend/src/data.)
const dataFiles = import.meta.glob('../../../../backend/src/data/descriptionMarks/*.json', { eager: true, import: 'default' }) as Record<string, unknown>;
const fixtureFiles = import.meta.glob('../../../../backend/src/services/__tests__/fixtures/open5eSrdSpells.json', { eager: true, import: 'default' }) as Record<string, unknown>;

const sha256 = async (text: string) => Array.from(new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))).map((b) => b.toString(16).padStart(2, '0')).join('');

interface Mark { start: number; end: number; kind: string; ref: string; word: string }
interface Entry { name: string; hash: string; text: string; marks: Mark[] }
interface Source { version: number; source: string; count: number; uncertain: Array<{ spell: string; word: string }>; entries: Entry[] }

const ABILITIES = ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'] satisfies Ability[];
const CONDITIONS = ['blinded', 'charmed', 'deafened', 'exhausted', 'frightened', 'grappled', 'incapacitated', 'invisible', 'paralyzed', 'petrified', 'poisoned', 'prone', 'restrained', 'stunned', 'unconscious'];
const spellKey = (name: string) => name.toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** The refs each kind may have. `distance`, `area`, `hitPoints` ... have no glyph map in the app yet (their symbols are single lucide glyphs placed by the renderer), so their refs are fixed here. */
function refsOf(source: Source): Record<string, ReadonlySet<string>> {
  return {
    damageType: new Set(DAMAGE_TYPES.filter((t) => t in DAMAGE_GLYPHS)),
    condition: new Set(CONDITIONS.filter((c) => c in STATE_ICON_GLYPHS)),
    state: new Set(['concentrating'].filter((s) => s in STATE_ICON_GLYPHS)),
    ability: new Set(ABILITIES),
    skill: new Set(Object.keys(SKILL_ICONS)),
    savingThrow: new Set(SAVE_ICON === undefined ? [] : [...ABILITIES, 'any']),
    die: new Set(Object.keys(DIE_GLYPHS).map((face) => `d${face}`)),
    action: new Set(Object.keys(ACTION_ICON_GLYPHS)),
    distance: new Set(['distance']),
    area: new Set(['sphere', 'hemisphere', 'cone', 'cube', 'cylinder', 'line', 'circle', 'square']),
    hitPoints: new Set(['hitPoints']),
    armorClass: new Set(['armorClass']),
    advantage: new Set(['advantage', 'disadvantage']),
    speed: new Set(['speed']),
    proficiency: new Set(['proficiency']),
    // A spell is named by its key; it must be a spell of the same source.
    spell: new Set(source.entries.map((e) => spellKey(e.name))),
  };
}

const sources = Object.entries(dataFiles).map(([file, data]) => ({ file: file.slice(file.lastIndexOf('/') + 1), data: data as Source }));

describe('description marks', () => {
  it('has at least the SRD spells', () => {
    expect(sources.map((s) => s.data.source)).toContain('srd-spells');
  });

  describe.each(sources)('$file', ({ data }) => {
    const refs = refsOf(data);

    it('is versioned and counts its entries', () => {
      expect(data.version).toBeGreaterThanOrEqual(1);
      expect(data.entries).toHaveLength(data.count);
      expect(new Set(data.entries.map((e) => e.name)).size).toBe(data.entries.length);
    });

    it('has the sha256 of every text, so a changed text drops its marks', async () => {
      for (const e of data.entries) expect(await sha256(e.text), e.name).toBe(e.hash);
    });

    it('marks only words the text has, in order, without overlap', () => {
      for (const e of data.entries) {
        let end = 0;
        for (const m of e.marks) {
          expect(m.start, `${e.name} "${m.word}" overlaps the mark before`).toBeGreaterThanOrEqual(end);
          expect(m.end, `${e.name} "${m.word}"`).toBeGreaterThan(m.start);
          expect(e.text.slice(m.start, m.end), `${e.name} [${m.start},${m.end})`).toBe(m.word);
          end = m.end;
        }
      }
    });

    it('gives every mark a kind the app has an icon for and a ref in that kind\'s icon map', () => {
      for (const e of data.entries) {
        for (const m of e.marks) {
          expect(refs[m.kind], `${e.name} "${m.word}": unknown kind ${m.kind}`).toBeDefined();
          expect(refs[m.kind].has(m.ref), `${e.name} "${m.word}": ${m.kind}:${m.ref} is in no icon map`).toBe(true);
        }
      }
    });

    it('lists uncertain cases only for spells of the source', () => {
      const names = new Set(data.entries.map((e) => e.name));
      for (const u of data.uncertain) expect(names.has(u.spell), u.spell).toBe(true);
    });
  });

  it('keeps the SRD spell texts the seed stores: every sentence of the backend fixture is in them', () => {
    const spells = sources.find((s) => s.data.source === 'srd-spells')!.data;
    const fixture = Object.values(fixtureFiles)[0] as { spells: Array<{ name: string; desc: string }> };
    const byName = new Map(spells.entries.map((e) => [e.name, e]));
    for (const s of fixture.spells) {
      const entry = byName.get(s.name);
      expect(entry, s.name).toBeDefined();
      for (const sentence of s.desc.split(/(?<=[.!?]) (?=[A-Z])/)) expect(entry!.text, s.name).toContain(sentence);
    }
  });
});
