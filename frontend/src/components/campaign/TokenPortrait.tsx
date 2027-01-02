// Added for Mistwarden on 2027-01-01.
/**
 * A token's picture as a banner over its card's full width, its foot fading into the card, name and second line on the fade: the
 * DM's creature block and the token card share it. A press shows the whole picture over the map. Without a picture the card keeps
 * its symbol or letter and none of this is drawn, nor with one that does not load (usePortrait).
 *
 * How it is cut, in this order: as the DM set it for the card ("Picture in the card"), round the part the token's own framing
 * shows, else as utils/pictureCut.ts finds the figure.
 *
 * It shows the address it is given and looks nothing up: a player's card gives the picture the map has loaded for them, a masked
 * token none or its stand-in's. Only the DM's block may pass the library creature's own.
 */

import { useLayoutEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { Image } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import { framingAssetId, useAssetFraming, useFramingAsked } from '@/hooks/useAssetFraming';
import { BANNER, pictureCut, SAMPLE, tidyCut, type CardFraming, type NameBox, type Pixels, type PictureCut } from '@/utils/pictureCut';
import { tokenKind, tokenRing } from '@/utils/tokenColours';
import { cn } from '@/utils/cn';
import { isDefaultFraming } from '@/utils/framing';
import type { Token } from '@/types';

/** The 32 px head buttons keep that box in `finger-controls` too, their hit area overhangs it (hit-44), so the X stands alike at every size. */
const BUTTONS = 'flex gap-2 [&>*]:pointer-events-auto [&>button]:min-h-0! [&>button]:mr-0! [&>button]:min-w-0!';

/** A loaded picture's small copy; null where its pixels may not be read. */
function pixelsOf(img: HTMLImageElement): Pixels | null {
  const scale = Math.min(1, SAMPLE / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
  try {
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return ctx.getImageData(0, 0, canvas.width, canvas.height);
  } catch {
    return null;
  }
}

interface Seen { src: string; pixels: Pixels | null; width: number; height: number }
/** The picture looked at last: the same card opened again has it at once, without a fade. */
let last: Seen | null = null;

/** The picture a card's head draws as its banner, and what tells that it does not load: then there is none, and the head has its symbol. */
export function usePortrait<T extends string | null | undefined>(src: T): [T | undefined, () => void] {
  const [broken, setBroken] = useState<T>();
  // Only of this picture: shown again after another it may load.
  if (broken !== undefined && broken !== src) setBroken(undefined);
  return [src === broken ? undefined : src, () => setBroken(src)];
}

/** Where the name, or the heading in what is given, stands in the banner under it: a long name ends further right, and a phone's banner is lower. */
export function useNameBox(words: HTMLElement | null, name: string | undefined): NameBox | undefined {
  const [box, setBox] = useState<NameBox>();
  useLayoutEffect(() => {
    const word = words?.querySelector('h2') ?? words;
    const banner = word?.closest('[data-portrait]')?.querySelector('.portrait-banner');
    if (!word || !banner || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const [frame, lines] = [banner.getBoundingClientRect(), document.createRange()];
      lines.selectNodeContents(word);
      const text = lines.getBoundingClientRect?.();
      if (!frame.height || !text?.width) return;
      const scale = BANNER.height / frame.height;
      // The handle's bar with its ring and 8 px of air, where the head runs up under one.
      const panel = banner.closest('#wide-panel, [role=dialog]');
      const bar = panel?.querySelector('[data-handle-bar]')?.getBoundingClientRect();
      // The bar stays while the banner scrolls away under it, in the panel and not with the page: where the banner begins when nothing is scrolled.
      let begins = frame.top;
      for (let box = banner.parentElement; box && box !== panel; box = box.parentElement) begins += box.scrollTop;
      const next = {
        top: Math.round((word.getBoundingClientRect().top - frame.top) * scale), right: Math.round((text.right - frame.left - frame.width / 2) * scale),
        ...(bar?.height && { under: Math.max(0, Math.round((bar.bottom + 10 - begins) * scale)) }),
      };
      setBox((was) => (was?.top === next.top && was.right === next.right && was.under === next.under ? was : next));
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(banner);
    return () => watch.disconnect();
  }, [words, name]);
  return box;
}

/** The cut of a banner's picture, its shape and what to put on its <img>. Null until the picture is there; `onFail` when it will not be. */
export function usePictureCut(src: string, name?: NameBox, byHand?: CardFraming | null, onFail?: () => void): { cut: PictureCut | null; aspect: number; img: { crossOrigin?: 'anonymous'; onLoad: (e: { currentTarget: HTMLImageElement }) => void; onError: () => void } } {
  const framing = useAssetFraming(src);
  // What the DM's framing leaves out is not drawn for a moment either.
  const asked = useFramingAsked(src);
  const [seen, setSeen] = useState(last);
  // An address on another site that lets nobody read its pixels is loaded plainly.
  const [shut, setShut] = useState<string | null>(null);
  const known = seen?.src === src ? seen : null;
  const set = tidyCut(byHand === undefined ? framing?.card : byHand);
  const found = useMemo(() => known && !asked ? pictureCut(known.pixels, known.width, known.height, framing, name) : null, [known, asked, framing, name]);
  return {
    // The DM's cut for the card shows what it shows, whatever the token's framing.
    cut: found && { ...found, ...(set && { ...set, window: undefined, drop: undefined }) },
    aspect: known ? known.width / known.height : 1,
    img: {
      crossOrigin: shut === src ? undefined : 'anonymous',
      onLoad: ({ currentTarget: img }) => setSeen((last = { src, pixels: pixelsOf(img), width: img.naturalWidth || 1, height: img.naturalHeight || 1 })),
      onError: () => (shut === src ? onFail?.() : setShut(src)),
    },
  };
}

/** Where the face begins at its left, from the banner's middle, as a NameBox counts. */
const FACE_LEFT = -60;

const pct = (share: number) => `${+(share * 100).toFixed(3)}%`;

/** The picture in its banner, which gives the size: the ground behind it, the picture cut, its edges running out into the ground. */
export function BannerPicture({ src, cut, aspect, img }: { src: string } & ReturnType<typeof usePictureCut>) {
  const { kind = 'plain', disc, ground, tone, sideCut = true, rim = 0, focusX = 0.5, focusY = 0, zoom = 1, shift = 0, drop = 0, window } = cut ?? {};
  const { x, y, size, top } = window ?? { x: 0, y: 0, size: 1, top: 0 };
  const soft = window || (sideCut && !disc);
  // A painting whose own top edge lies in the banner, as under a phone's handle.
  const lowered = kind === 'plain' && !ground && !window && focusY * (1 - zoom) + drop > 0.01;
  // How far an edge inside the banner runs out. A picture wider than the banner has none at its sides, whatever the card's width.
  const style: CSSProperties & Record<`--${string}`, string> = {
    height: pct(zoom),
    // The part the DM framed stands on the middle, however near it lies to the picture's side.
    ...(window ? { left: '50%', top: pct(top), translate: `${pct(-x - size / 2)} ${pct(-y)}` } : { left: shift ? `calc(${pct(focusX)} + ${+(shift * 100).toFixed(3)}cqh)` : pct(focusX), top: pct(focusY + drop), translate: `${pct(-focusX)} ${pct(-focusY)}` }),
    // Where the DM's own cut leaves a gap beside the picture, that side runs out as a framed part's does.
    '--side': shift ? `${+Math.min(26, Math.abs(shift) * 300).toFixed(3)}cqh` : soft ? `clamp(0px, (100cqw - ${zoom * aspect * size} * 100cqh) * 99, ${pct(0.26 * size)})` : '0px',
    '--foot': soft && top + zoom * size < 0.999 ? pct(0.2 * size) : '0px',
    '--head': top ? pct(0.12 * size) : lowered ? '20%' : '0px',
    '--l': pct(Math.max(rim, x)), '--r': pct(Math.max(rim, 1 - x - size)), '--t': pct(lowered ? rim * aspect : y), '--b': pct(1 - y - size),
    // To the rim at its top, where the heads are, and softly at its sides.
    ...(disc && { '--disc': `radial-gradient(ellipse ${pct(disc.rx)} ${pct(disc.ry)} at ${pct(disc.x)} ${pct(disc.y)}, #000 88%, transparent 99%), linear-gradient(to right, transparent ${pct(disc.x - disc.rx)}, #000 ${pct(disc.x - disc.rx * 0.6)}, #000 ${pct(disc.x + disc.rx * 0.6)}, transparent ${pct(disc.x + disc.rx)})` }),
  };
  return (
    <span className={cn('portrait-ground absolute inset-0 block overflow-hidden transition-opacity duration-300 motion-reduce:transition-none', !cut && 'opacity-0')} data-cut={kind} data-tone={tone} style={{ backgroundColor: ground }}>
      {/* Its own colours fill the width beside it, strongly behind a painting, faintly behind a figure on nothing, and one even ground simply goes on. */}
      {!ground && (
        <span className="portrait-blur" aria-hidden="true">
          <img src={src} alt="" crossOrigin={img.crossOrigin} style={{ width: pct(1 / size), height: pct(1 / size), left: pct(-x / size), top: pct(-y / size) }} />
        </span>
      )}
      <img key={img.crossOrigin} src={src} alt="" draggable={false} {...img} className="portrait-picture" style={style} />
    </span>
  );
}

interface PortraitHeadProps {
  src: string;
  name: string;
  token: Pick<Token, 'type' | 'disposition'>;
  /** The DM sees the whole picture of any token. A player does where it is known that the DM framed none: what the framing leaves out may be a caption. */
  gmView: boolean;
  /** The picture does not load (usePortrait). */
  onFail: () => void;
  /** Pin and Close, in the card's top right corner. */
  buttons?: ReactNode;
  /** A lower banner: a character's sheet, which needs the height. */
  low?: boolean;
  /** Name and second line. */
  children: ReactNode;
}

/** The caller's head pads 16 px at the sides and over it, the banner reaches the card's edge through them. */
export default function PortraitHead({ src, name, token, gmView, onFail, buttons, low, children }: PortraitHeadProps) {
  const [shown, setShown] = useState(false);
  const [words, setWords] = useState<HTMLElement | null>(null);
  const box = useNameBox(words, name);
  const picture = usePictureCut(src, box, undefined, onFail);
  const framing = useAssetFraming(src);
  const whole = gmView || (framing ? isDefaultFraming(framing) : !framingAssetId(src));
  // The DM framed it while it was open.
  if (shown && !whole) setShown(false);
  // In a phone's sheet it runs up under the handle to the sheet's own corners, 12 px taller for it.
  const banner = cn('portrait-banner absolute inset-x-0 top-0 overflow-hidden rounded-t-2xl in-data-sheet:rounded-none', low ? 'portrait-low h-30 max-sm:h-26' : 'h-44 max-sm:h-36 max-sm:in-data-sheet:h-39');
  // The name ends before the middle, where the face is.
  const free = (box && box.right < FACE_LEFT) || undefined;
  return (
    <>
      <div data-portrait="" className={cn('relative -mx-4 -mt-4 px-4', low ? 'pt-17 [--ring-row:0.25rem] max-sm:pt-13 max-sm:[--ring-row:1.25rem]' : 'pt-31 max-sm:pt-24 max-sm:in-data-sheet:pt-27')}>
        {whole ? (
          <button
            type="button" data-free={free} onClick={() => setShown(true)} aria-haspopup="dialog" aria-label={`Show the picture of ${name}`} title="Show the whole picture."
            className={cn(banner, 'pointer-events-auto cursor-zoom-in outline-hidden focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-brand')}
          >
            <BannerPicture src={src} {...picture} />
          </button>
        ) : <div data-free={free} className={banner}><BannerPicture src={src} {...picture} /></div>}
        {buttons && <div className={cn(BUTTONS, 'portrait-buttons absolute top-4 right-4')}>{buttons}</div>}
        {/* --ring-row: how far under this box's top the middle of the state rings stands (HeadName), 40 px under the buttons'. */}
        {/* They begin at one height, so a long name grows down, never up over a face. Not part of the button: the block is dragged by them, and over the low one a press goes through them. */}
        <div ref={setWords} className={cn('relative', low && 'pointer-events-none [&_:is(button,[tabindex])]:pointer-events-auto')}>{children}</div>
      </div>
      {/* Friend or foe, all round the card, over its grey edge: outside the head's own box, so it takes the card's. A phone's sheet draws it itself. */}
      <span aria-hidden="true" data-side-edge="" className="pointer-events-none absolute -inset-px z-10 rounded-[inherit] border-2 in-data-sheet:hidden" style={{ borderColor: tokenRing(tokenKind(token.type, token.disposition)) }} />
      <PictureViewer src={shown ? src : null} name={name} onClose={() => setShown(false)} />
    </>
  );
}

/** The whole picture, large over the map: the window a shown handout opens in. A press on the picture closes it too. */
function PictureViewer({ src, name, onClose }: { src: string | null; name: string; onClose: () => void }) {
  return (
    <Modal open={src !== null} onClose={onClose} title={name} icon={Image} size="lg" backdropClassName="bg-black/70">
      {src && <img src={src} alt={`${name}, the whole picture`} onClick={onClose} className="mx-auto h-auto max-h-[75vh] w-full cursor-zoom-out rounded-lg object-contain" />}
    </Modal>
  );
}
