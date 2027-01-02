// Added for Mistwarden on 2027-01-01.
/**
 * A token's picture large in its card's head (TokenPortrait.tsx): only where the card was given a picture, only that picture, and
 * a press opens it whole, for a player not past the DM's own framing.
 */

import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { act, render, renderHook, screen, fireEvent, waitFor } from '@testing-library/react';
import { TokenLayer, TokenType, type Token } from '@/types';
import { rememberFraming, resetFramingsForTests } from '@/hooks/useAssetFraming';
import { api } from '@/services/api';
import { pictureCut } from '@/utils/pictureCut';
import TokenDetailsCard from '../TokenDetailsCard';
import { useNameBox } from '../TokenPortrait';

const owl = {
  id: 'tok-owl', name: 'Owl', imageUrl: '/api/assets/own.webp', position: { x: 4, y: 19 }, size: { width: 1, height: 1 },
  layer: TokenLayer.TOKEN, visible: true, type: TokenType.NPC, conditions: [], rotation: 0, controlledBy: null, characterId: null,
} as unknown as Token;

const card = (props: { imageSrc?: string; onClose?: () => void; gmView?: boolean }) => render(<TokenDetailsCard token={owl} hp={null} mayMove {...props} />);
const portrait = () => screen.queryByRole('button', { name: 'Show the picture of Owl' });

describe('the banner', () => {
  it('shows the picture the map drew and no other', () => {
    const { container } = card({ imageSrc: 'blob:as-drawn', onClose: vi.fn() });

    expect(portrait()).toBeInTheDocument();
    expect([...new Set([...container.querySelectorAll('img')].map((img) => img.getAttribute('src')))]).toEqual(['blob:as-drawn']);
  });

  // A masked token reaches a player without a picture, or its picture has not loaded: the address on the token alone draws nothing large.
  it('keeps the small symbol for a token the map draws without a picture', () => {
    card({ onClose: vi.fn() });

    expect(portrait()).toBeNull();
    expect(screen.getByText('Owl')).toBeInTheDocument();
  });

  it('keeps the card under a hovering mouse small', () => {
    card({ imageSrc: 'blob:as-drawn' });

    expect(portrait()).toBeNull();
  });

  it('opens the whole picture, which a press or Escape closes', async () => {
    const onClose = vi.fn();
    card({ imageSrc: 'blob:as-drawn', onClose });

    fireEvent.click(portrait()!);
    fireEvent.click(await screen.findByRole('img', { name: 'Owl, the whole picture' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    fireEvent.click(portrait()!);
    fireEvent.keyDown(await screen.findByRole('dialog'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(onClose).not.toHaveBeenCalled();
  });
  describe('of a picture the DM framed', () => {
    const ID = '11111111-1111-4111-8111-111111111111';
    beforeEach(() => { vi.spyOn(api, 'getAssetFramings').mockResolvedValue({ framings: {} }); });
    afterEach(() => { resetFramingsForTests(); vi.restoreAllMocks(); });
    const framed = (zoom: number, gmView: boolean) => {
      rememberFraming(ID, { focusX: 0.5, focusY: 0.2, zoom });
      return card({ imageSrc: `/api/assets/${ID}`, onClose: vi.fn(), gmView });
    };

    it('opens the whole of it for the DM alone: the framing may leave a caption out', () => {
      const { container, unmount } = framed(2, false);
      expect(container.querySelector('.portrait-picture')).toBeInTheDocument();
      expect(portrait()).toBeNull();
      unmount();

      framed(2, true);
      expect(portrait()).toBeInTheDocument();
    });

    it('opens the whole of it for a player where the framing shows all', () => {
      framed(1, false);
      expect(portrait()).toBeInTheDocument();
    });

    it('opens it for a player only once the framing is known, and shuts it when the DM frames it', async () => {
      card({ imageSrc: `/api/assets/${ID}`, onClose: vi.fn() });
      expect(portrait()).toBeNull();

      act(() => rememberFraming(ID, { focusX: 0.5, focusY: 0.5, zoom: 1 }));
      fireEvent.click(portrait()!);
      expect(await screen.findByRole('dialog')).toBeInTheDocument();

      act(() => rememberFraming(ID, { focusX: 0.5, focusY: 0.2, zoom: 2 }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(portrait()).toBeNull();
    });

    it('draws the framed part alone, in the blurred ground too, and the DM\'s own cut for the card as it is', () => {
      const { container } = framed(2, false);
      const img = container.querySelector<HTMLImageElement>('.portrait-picture')!;
      Object.defineProperties(img, { naturalWidth: { value: 512 }, naturalHeight: { value: 512 } });
      fireEvent.load(img);
      const edges = () => ['--l', '--r', '--t', '--b'].map((name) => img.style.getPropertyValue(name));
      expect(edges()).toEqual(['25%', '25%', '10%', '40%']);
      expect(container.querySelector<HTMLElement>('.portrait-blur img')!.style).toMatchObject({ width: '200%', height: '200%', left: '-50%', top: '-20%' });

      act(() => rememberFraming(ID, { focusX: 0.5, focusY: 0.2, zoom: 2, card: { focusX: 0.5, focusY: 0, zoom: 1 } }));
      expect(edges()).toEqual(['0%', '0%', '0%', '0%']);

      // One past the picture's side stands there, and that side runs out.
      act(() => rememberFraming(ID, { focusX: 0.5, focusY: 0.2, zoom: 2, card: { focusX: 0, focusY: 0, zoom: 4, shift: 0.5 } }));
      expect(img.style.left).toBe('calc(0% + 50cqh)');
      expect(img.style.getPropertyValue('--side')).toBe('26cqh');
    });

    it('is drawn for a player where the framing could not be asked for, but not opened whole', async () => {
      vi.mocked(api.getAssetFramings).mockRejectedValue(new Error('offline'));
      const { container } = card({ imageSrc: `/api/assets/${ID}`, onClose: vi.fn() });
      const img = container.querySelector<HTMLImageElement>('.portrait-picture')!;
      Object.defineProperties(img, { naturalWidth: { value: 300 }, naturalHeight: { value: 300 } });
      fireEvent.load(img);
      expect(container.querySelector('.portrait-ground')).toHaveClass('opacity-0');
      await waitFor(() => expect(container.querySelector('.portrait-ground')).not.toHaveClass('opacity-0'));
      expect(portrait()).toBeNull();
    });
  });

  describe('of a picture that loads badly', () => {
    const shown = (container: HTMLElement) => container.querySelector<HTMLImageElement>('.portrait-picture')!;
    const load = (img: HTMLImageElement) => {
      Object.defineProperties(img, { naturalWidth: { value: 300 }, naturalHeight: { value: 300 } });
      fireEvent.load(img);
    };

    it('loads one from another site plainly when that site lets nobody read its pixels', () => {
      const { container } = card({ imageSrc: 'https://pictures.test/owl.webp', onClose: vi.fn() });
      expect(shown(container)).toHaveAttribute('crossorigin', 'anonymous');

      fireEvent.error(shown(container));
      expect(shown(container)).not.toHaveAttribute('crossorigin');

      load(shown(container));
      expect(container.querySelector('.portrait-ground')).not.toHaveClass('opacity-0');
    });

    it('cuts one whose pixels may not be read as a painting', () => {
      const drawing = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: vi.fn(), getImageData: () => { throw new DOMException('tainted', 'SecurityError'); } } as unknown as CanvasRenderingContext2D);
      const { container } = card({ imageSrc: 'blob:tainted', onClose: vi.fn() });
      load(shown(container));

      expect(container.querySelector('.portrait-ground')).toHaveAttribute('data-cut', 'plain');
      expect(container.querySelector('.portrait-ground')).not.toHaveClass('opacity-0');
      drawing.mockRestore();
    });

    it('draws a face smaller where the name would run over it, measured in the banner as it stands', () => {
      // All its detail from 20 to 70 % of its height, in its middle.
      const data = Uint8ClampedArray.from({ length: 96 * 96 * 4 }, (_, i) => {
        const [x, y] = [(i >> 2) % 96, Math.floor((i >> 2) / 96)];
        return (x > 33 && x < 63 && y > 19 && y < 67 ? [(x * 97 + y * 57) % 200, 90, 60, 255] : [x * 2, 60 + y, 40, 255])[i % 4];
      });
      const art = { width: 96, height: 96, data };
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: vi.fn(), getImageData: () => art } as unknown as CanvasRenderingContext2D);
      const resized: (() => void)[] = [];
      vi.stubGlobal('ResizeObserver', class { constructor(measure: () => void) { resized.push(measure); } observe = vi.fn(); disconnect = vi.fn(); });
      // A phone's banner, 144 px high where a desktop's is 176.
      const scale = 176 / 144;
      let right = -100;
      const rect = (x: number, y: number, w: number, h: number) => new DOMRect(x, y, w, h);
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
        return this.classList.contains('portrait-banner') ? rect(0, 0, 358, 144) : rect(16, 124 / scale, 326, 24);
      });
      Range.prototype.getBoundingClientRect = () => rect(16, 124 / scale, 179 + right / scale - 16, 24);
      try {
        const { container } = card({ imageSrc: 'blob:face', onClose: vi.fn() });
        const img = shown(container);
        Object.defineProperties(img, { naturalWidth: { value: 512 }, naturalHeight: { value: 512 } });
        fireEvent.load(img);
        const tall = () => parseFloat(img.style.height) / 100;
        const short = pictureCut(art, 512, 512, null, { top: 124, right: -100 }).zoom;
        const long = pictureCut(art, 512, 512, null, { top: 124, right: 120 }).zoom;
        expect(long).toBeLessThan(short);
        expect(tall()).toBeCloseTo(short, 4);

        right = 120;
        act(() => resized.forEach((measure) => measure()));
        expect(tall()).toBeCloseTo(long, 4);
      } finally {
        delete (Range.prototype as Partial<Range>).getBoundingClientRect;
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
      }
    });

    it('goes back to the symbol when it does not load at all, and takes the next picture', () => {
      const { container, rerender } = card({ imageSrc: 'blob:gone', onClose: vi.fn() });
      fireEvent.error(shown(container));
      fireEvent.error(shown(container));

      expect(portrait()).toBeNull();
      expect(container.querySelector('img[src="blob:gone"]')).toBeNull();
      expect(screen.getByText('Owl')).toBeInTheDocument();

      rerender(<TokenDetailsCard token={owl} hp={null} mayMove imageSrc="blob:new" onClose={vi.fn()} />);
      expect(portrait()).toBeInTheDocument();

      // Back at the first, it is tried again.
      rerender(<TokenDetailsCard token={owl} hp={null} mayMove imageSrc="blob:gone" onClose={vi.fn()} />);
      expect(portrait()).toBeInTheDocument();
    });
  });
});

describe('a picture under a phone\'s handle', () => {
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); document.body.replaceChildren(); });

  it('begins under it all the same when it is measured while the sheet is scrolled', () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    document.body.innerHTML = '<div role="dialog"><span data-handle-bar></span><div id="scroller"><div data-portrait><span class="portrait-banner"></span><h2>Owl</h2></div></div></div>';
    const scroller = document.getElementById('scroller')!;
    const page = document.documentElement;
    const rect = (top: number, height: number) => ({ top, bottom: top + height, left: 0, right: 384, width: 384, height }) as DOMRect;
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      return this.matches('[data-handle-bar]') ? rect(108 - page.scrollTop, 6) : rect(100 - page.scrollTop - scroller.scrollTop, this.matches('h2') ? 20 : 176);
    });
    Range.prototype.getBoundingClientRect = () => rect(0, 20);
    const under = () => renderHook(() => useNameBox(document.querySelector('h2'), 'Owl')).result.current?.under;

    try {
      expect(under()).toBe(24);
      scroller.scrollTop = 130;
      expect(under()).toBe(24);
      // The page takes the bar and the banner along.
      page.scrollTop = 50;
      expect(under()).toBe(24);
    } finally {
      page.scrollTop = 0;
      delete (Range.prototype as Partial<Range>).getBoundingClientRect;
    }
  });
});
