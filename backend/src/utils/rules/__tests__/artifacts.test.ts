// Added for Mistwarden on 2027-01-02.
import { artifactEffects } from '../effects/artifacts';

it('reads a broken row as no effects', () => {
  expect(artifactEffects(null)).toEqual([]);
  expect(artifactEffects({ name: 'Orb', artifact: [null, { text: 'x' }, { modifiers: 'x' }] })).toEqual([]);
});
