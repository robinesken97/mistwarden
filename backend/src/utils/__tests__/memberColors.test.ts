import { freeColor, PLAYER_COLORS, PLAYER_COLOR_NAMES } from '../memberColors';

describe('freeColor', () => {
  it('gives the first colour nobody holds, whatever case it is stored in', () => {
    expect(freeColor([])).toBe(PLAYER_COLORS[0]);
    expect(freeColor([PLAYER_COLORS[0].toUpperCase(), null, PLAYER_COLORS[2]])).toBe(PLAYER_COLORS[1]);
  });

  it('keeps giving colours of their own past the palette', () => {
    const taken: string[] = [...PLAYER_COLORS];
    for (let i = 0; i < 40; i++) taken.push(freeColor(taken));
    expect(new Set(taken).size).toBe(taken.length);
    for (const colour of taken) expect(colour).toMatch(/^#[0-9a-f]{6}$/);
  });

  it('names every palette colour', () => {
    expect(PLAYER_COLOR_NAMES).toHaveLength(PLAYER_COLORS.length);
  });
});
