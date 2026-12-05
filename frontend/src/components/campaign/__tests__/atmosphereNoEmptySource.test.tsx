/**
 * The ambient audio player is emptied without pointing it at the page.
 *
 * Stopping, and the player's first moment on the campaign page with nothing
 * playing, set the audio element's address to an empty string, which a
 * browser reads as the page's own address and tries to play: Firefox logged
 * "Invalid URI. Load of media resource failed" on every campaign page load.
 * The address is now removed instead.
 */

import { it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';

class RecordingAudio {
  loop = true;
  volume = 0;
  preload = '';
  paused = true;
  currentTime = 0;
  assigned: string[] = [];
  removed = 0;
  private current: string | null = null;
  get src() { return this.current ?? ''; }
  set src(value: string) { this.assigned.push(value); this.current = value; }
  getAttribute(name: string) { return name === 'src' ? this.current : null; }
  removeAttribute(name: string) { if (name === 'src') { this.removed += 1; this.current = null; } }
  addEventListener() {}
  removeEventListener() {}
  pause() { this.paused = true; }
  load() {}
  play() { this.paused = false; return Promise.resolve(); }
}
const created: RecordingAudio[] = [];
vi.stubGlobal('Audio', class extends RecordingAudio { constructor() { super(); created.push(this); } });

vi.mock('@/contexts/CampaignContext', () => ({
  useCampaign: () => ({ userRole: 'PLAYER', updateAtmosphereEffect: vi.fn() }),
}));
vi.mock('@/contexts/WebSocketContext', () => ({
  useWebSocket: () => ({
    socket: {
      onAtmosphereState: vi.fn(), onAtmosphereListeners: vi.fn(), onAtmosphereEffectUpdated: vi.fn(), off: vi.fn(),
      emitAtmosphereStateRequest: vi.fn(), emitAtmosphereListening: vi.fn(), emitAtmosphereTrackEnded: vi.fn(),
    },
    joinedEpoch: 1,
  }),
}));

import AtmospherePlayer from '../AtmospherePlayer';

it('never sets an empty address, on the page or when it leaves', () => {
  const { unmount } = render(<AtmospherePlayer />);
  unmount();

  expect(created.length).toBeGreaterThan(0);
  for (const audio of created) {
    expect(audio.assigned).not.toContain('');
    expect(audio.removed).toBeGreaterThan(0);
  }
});
