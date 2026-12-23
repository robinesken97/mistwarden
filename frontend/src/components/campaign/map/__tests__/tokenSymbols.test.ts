// Added for Mistwarden on 2026-11-27.
import { describe, it, expect, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { TOKEN_ICONS } from '@/utils/tokenIcons';
import { tokenIcon, tokenIconUrl, tokenLetter, useTokenSymbolSprites } from '../tokenSymbols';

describe('token symbols', () => {
  it('has a file for every symbol a token may name', () => {
    expect(TOKEN_ICONS.filter((icon) => !tokenIconUrl(icon))).toEqual([]);
  });

  it('takes the token\'s own symbol, then its stat block\'s creature type, then its class, then a person', () => {
    const classIcons = { 'char-1': 'rogue' as const };
    expect(tokenIcon({ icon: 'dragon', statBlock: { creatureType: 'Huge beast' } as never, characterId: 'char-1' }, classIcons)).toBe('dragon');
    expect(tokenIcon({ icon: null, statBlock: { creatureType: 'Huge beast' } as never, characterId: 'char-1' }, classIcons)).toBe('beast');
    expect(tokenIcon({ icon: null, statBlock: null, characterId: 'char-1' }, classIcons)).toBe('rogue');
    expect(tokenIcon({ statBlock: null, characterId: null }, classIcons)).toBeNull();
  });
});

describe('a symbol\'s sprite', () => {
  it('is the symbol in the ink on the sketch\'s disc', async () => {
    const fills: string[] = [];
    const ctx = {
      fillStyle: '', globalCompositeOperation: '', beginPath() {}, arc() {}, drawImage() {},
      fill() { fills.push(`disc ${this.fillStyle}`); },
      fillRect() { fills.push(`symbol ${this.fillStyle}`); },
    };
    const context = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never);
    vi.stubGlobal('Image', class {
      onload = () => {};
      set src(_url: string) { queueMicrotask(() => this.onload()); }
    });
    const { result } = renderHook(() => useTokenSymbolSprites(['dragon']));
    await waitFor(() => expect(result.current.has('dragon')).toBe(true));
    expect(fills).toEqual(['disc rgb(32, 32, 30)', 'symbol rgb(236, 235, 232)']);
    context.mockRestore();
    vi.unstubAllGlobals();
  });
});

describe('tokenLetter', () => {
  it('is the first letter of the name as sent, "?" without one', () => {
    expect(tokenLetter('  varnir')).toBe('V');
    expect(tokenLetter('\u{1F409} Wyrm')).toBe('\u{1F409}');
    expect(tokenLetter('')).toBe('?');
    expect(tokenLetter(undefined)).toBe('?');
    expect(tokenLetter('Unknown creature')).toBe('?');
  });
});
