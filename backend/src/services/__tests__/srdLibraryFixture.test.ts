// Added for Mistwarden on 2026-12-26.
/**
 * The frontend's copy of the SRD library (frontend/src/utils/__tests__/fixtures/srdLibrary.json), which its net test over
 * the builder and the level-up reads, is what the seeds make of the whole SRD data Open5e serves
 * (fixtures/open5eSrdLibrary.json, CC BY 4.0: GAME_CONTENT_NOTICES.md). Where a seed changes, write it again with
 * `UPDATE_SRD_FIXTURE=1 npx jest src/services/__tests__/srdLibraryFixture.test.ts`.
 */

import { readFileSync, writeFileSync } from 'fs';
import path from 'path';
import source from './fixtures/open5eSrdLibrary.json';
import { transformClass, transformSubclasses, type Open5eClass } from '../classSeed';
import { transformBackground, transformSpecies, type Open5eBackground, type Open5eRace } from '../characterOptionSeed';

const COPY = path.join(__dirname, '../../../../frontend/src/utils/__tests__/fixtures/srdLibrary.json');

function library() {
  const classes = (source.classes as Open5eClass[]).map((c) => transformClass(c));
  const subclasses = (source.classes as Open5eClass[]).flatMap((c, i) => transformSubclasses(c, classes[i].progression.subclassLevel));
  return JSON.parse(JSON.stringify({
    classes, subclasses,
    species: (source.races as unknown as Open5eRace[]).map(transformSpecies),
    backgrounds: (source.backgrounds as unknown as Open5eBackground[]).map(transformBackground),
  }));
}

it("is what the seeds make of the SRD's data", () => {
  if (process.env.UPDATE_SRD_FIXTURE) writeFileSync(COPY, `${JSON.stringify(library(), null, 1)}\n`);
  expect(JSON.parse(readFileSync(COPY, 'utf8'))).toEqual(library());
});
