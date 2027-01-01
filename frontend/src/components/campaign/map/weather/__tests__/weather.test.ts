import { describe, expect, it } from 'vitest';
import { lightningAt, noisePixels } from '../weatherShader';

describe('lightningAt', () => {
  const step = 0.01;
  const samples = Array.from({ length: 60_000 }, (_, i) => lightningAt(i * step));

  it('stays between dark and full, and is dark most of the time', () => {
    expect(Math.min(...samples)).toBe(0);
    expect(Math.max(...samples)).toBeLessThanOrEqual(1);
    expect(samples.filter((v) => v < 0.05).length / samples.length).toBeGreaterThan(0.8);
  });

  it('never flashes more than twice within one second (photosensitive players)', () => {
    // A flash is a climb of a tenth or more; the times at which one starts.
    const starts = samples.flatMap((v, i) => (i > 0 && v - samples[i - 1] > 0.1 && !(i > 1 && samples[i - 1] - samples[i - 2] > 0.1) ? [i * step] : []));
    expect(starts.length).toBeGreaterThan(60);
    for (let i = 2; i < starts.length; i++) expect(starts[i] - starts[i - 2]).toBeGreaterThan(1);
  });
});

describe('noisePixels', () => {
  const side = 256;
  const pixels = noisePixels();
  const at = (x: number, y: number, channel: number) => pixels[(y * side + x) * 4 + channel];

  it('is the same on every screen, so that all see the same banks', () => {
    expect(noisePixels()).toEqual(pixels);
  });

  it.each([0, 1, 2])('channel %i repeats without a seam and uses its range', (channel) => {
    const steps = { inside: 0, seam: 0 };
    let least = 255, most = 0;
    for (let i = 0; i < side; i++) {
      steps.seam = Math.max(steps.seam, Math.abs(at(side - 1, i, channel) - at(0, i, channel)), Math.abs(at(i, side - 1, channel) - at(i, 0, channel)));
      for (let x = 1; x < side; x++) {
        steps.inside = Math.max(steps.inside, Math.abs(at(x, i, channel) - at(x - 1, i, channel)));
        least = Math.min(least, at(x, i, channel));
        most = Math.max(most, at(x, i, channel));
      }
    }
    expect(steps.seam).toBeLessThanOrEqual(steps.inside);
    expect(least).toBeLessThan(40);
    expect(most).toBeGreaterThan(215);
  });
});
