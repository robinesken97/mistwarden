import { describe, expect, it } from 'vitest';
import { periodPicture, pictureOnScreen } from '../periodPicture';

const periods = [
  { name: 'day', hue: '#FFFFFF', filter: '' },
  { name: 'Night', hue: '#1A1A2E', filter: '' },
  { name: 'moonlit', hue: '#334455', filter: '', picture: 'night' as const },
  { name: 'night', hue: '#1A1A2E', filter: '', picture: 'day' as const },
];
const map = { imageUrl: '/api/assets/maps/day', nightImageUrl: '/api/assets/maps/night' };

describe('periodPicture', () => {
  it('reads a period stored without a picture by its name', () => {
    expect(periodPicture({ name: ' NIGHT ' })).toBe('night');
    expect(periodPicture({ name: 'dusk' })).toBe('day');
  });
  it('takes a stored picture over the name', () => {
    expect(periodPicture({ name: 'night', picture: 'day' })).toBe('day');
    expect(periodPicture({ name: 'moonlit', picture: 'night' })).toBe('night');
  });
});

describe('pictureOnScreen', () => {
  const at = (currentVibe: string | null) => pictureOnScreen(map, { vibeSettings: { periods }, currentVibe });
  it('is the night picture while a night period is in force', () => {
    expect(at('Night')).toBe(map.nightImageUrl);
    expect(at('moonlit')).toBe(map.nightImageUrl);
  });
  it('is the day picture by day, with no period, and for a period that says day', () => {
    expect(at('day')).toBe(map.imageUrl);
    expect(at(null)).toBe(map.imageUrl);
    expect(at('night')).toBe(map.imageUrl);
  });
  it('is the day picture at night on a map without a night picture', () => {
    expect(pictureOnScreen({ imageUrl: map.imageUrl, nightImageUrl: null }, { vibeSettings: { periods }, currentVibe: 'Night' })).toBe(map.imageUrl);
  });
  it('is nothing until both the map and the campaign are known', () => {
    expect(pictureOnScreen(map, null)).toBeUndefined();
    expect(pictureOnScreen(null, { vibeSettings: { periods }, currentVibe: 'Night' })).toBeUndefined();
  });
});
