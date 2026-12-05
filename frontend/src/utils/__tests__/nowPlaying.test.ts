// Added for Mistwarden on 2026-12-05.
import { describe, it, expect } from 'vitest';
import { crossfadeDue, crossfadeLead, formatTime, needsSeek, positionSeconds } from '../nowPlaying';

const base = { startedAt: 1_000_000, pausedAt: null, loop: false };

describe('where the table is in the track', () => {
  it('counts from the start by the server\'s clock, not the device\'s', () => {
    // The device runs 5 s behind the server: its 1 025 000 is the server's 1 030 000.
    expect(positionSeconds(base, 5000, 1_025_000)).toBe(30);
    expect(positionSeconds(base, -5000, 1_035_000)).toBe(30);
  });

  it('stands still while paused', () => {
    expect(positionSeconds({ ...base, pausedAt: 1_012_000 }, 0, 9_999_999)).toBe(12);
  });

  it('wraps a looping track once its length is known', () => {
    expect(positionSeconds({ ...base, loop: true }, 0, 1_250_000, 100)).toBe(50);
    expect(positionSeconds({ ...base, loop: true }, 0, 1_250_000, null)).toBe(250);
  });

  it('never goes before the start, for a device whose clock is ahead', () => {
    expect(positionSeconds(base, 0, 990_000)).toBe(0);
  });

  it('is left alone within a few seconds, and moved beyond', () => {
    expect(needsSeek(30, 32.5)).toBe(false);
    expect(needsSeek(30, 34)).toBe(true);
  });
});

describe('when the crossfade starts', () => {
  const playing = { loop: false, nextAssetId: 'b', assetId: 'a', crossfadeSeconds: 4, pausedAt: null };

  it('starts the crossfade seconds before the end, never for more than half the track', () => {
    expect(crossfadeLead(200, 4)).toBe(4);
    expect(crossfadeLead(6, 4)).toBe(3);
    expect(crossfadeLead(200, 0)).toBe(0);
    expect(crossfadeLead(NaN, 4)).toBe(0);
  });

  it('is due inside the lead and not before', () => {
    expect(crossfadeDue(playing, 195.9, 200)).toBe(false);
    expect(crossfadeDue(playing, 196, 200)).toBe(true);
  });

  it('is never due for a looping track, a paused one, one with no next, or with crossfade off', () => {
    expect(crossfadeDue({ ...playing, loop: true }, 199, 200)).toBe(false);
    expect(crossfadeDue({ ...playing, pausedAt: 5 }, 199, 200)).toBe(false);
    expect(crossfadeDue({ ...playing, nextAssetId: null }, 199, 200)).toBe(false);
    expect(crossfadeDue({ ...playing, nextAssetId: 'a' }, 199, 200)).toBe(false);
    expect(crossfadeDue({ ...playing, crossfadeSeconds: 0 }, 199, 200)).toBe(false);
  });
});

it('writes times as m:ss', () => {
  expect(formatTime(102)).toBe('1:42');
  expect(formatTime(271.9)).toBe('4:31');
  expect(formatTime(5)).toBe('0:05');
});
