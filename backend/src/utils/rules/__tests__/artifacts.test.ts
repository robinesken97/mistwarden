// Added for Mistwarden on 2027-01-02.
import { modifierSchema } from '../../../validators/effects';
import { ARTIFACT_KINDS, ARTIFACT_TABLES, artifactEffects, drawProperties } from '../effects/artifacts';
import { FIFTH_EDITION_SKILLS } from '../fifthEdition';

it('has ten lines for each kind, each text once, with modifiers the validator takes', () => {
  const lines = ARTIFACT_KINDS.flatMap((kind) => { expect(ARTIFACT_TABLES[kind]).toHaveLength(10); return ARTIFACT_TABLES[kind]; });
  expect(new Set(lines.map((l) => l.text)).size).toBe(40);
  for (const m of lines.flatMap((l) => l.modifiers ?? [])) expect(modifierSchema.safeParse(m).success).toBe(true);
});

it('names only skills the sheet has', () => {
  const named = [...JSON.stringify(ARTIFACT_TABLES).matchAll(/"skill\.(\w+)"|"skill":"([^"]+)"/g)].map((m) => m[1] ?? m[2]);
  expect(named.length).toBeGreaterThan(0);
  for (const skill of named) expect(FIFTH_EDITION_SKILLS.map((s) => s.key)).toContain(skill);
});

it('draws each line once and none the item has', () => {
  const [first] = ARTIFACT_TABLES.minorBad;
  expect(drawProperties('minorBad', 20, new Set([first.text]), () => 0).map((l) => l.text)).toEqual(ARTIFACT_TABLES.minorBad.slice(1).map((l) => l.text));
  expect(drawProperties('majorGood', 1, new Set(), () => 0.999)).toEqual([ARTIFACT_TABLES.majorGood[9]]);
});

it('reads a broken row as no effects', () => {
  expect(artifactEffects(null)).toEqual([]);
  expect(artifactEffects({ name: 'Orb', artifact: [null, { text: 'x' }, { modifiers: 'x' }] })).toEqual([]);
});
