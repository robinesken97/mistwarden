// ============================================
// FramingDialog — "Adjust framing" for a token picture (Mistwarden, 2026-12-05)
//
// The picture in a circle, as the map draws it: drag it (mouse, finger or
// pen) or use the arrow keys on it to choose the part kept in view, and the
// zoom slider to zoom in. Reset goes back to the whole picture; Save stores
// it on the asset for every table that shows it.
//
// CardPictureDialog, "Picture in the card", is the same window for the
// banner in the head of the token's card (campaign/TokenPortrait.tsx).
// ============================================

import { useRef, useState, type ReactNode } from 'react';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import IconButton from '@/components/ui/IconButton';
import { Block, Hint } from '@/components/ui/Block';
import { Row, RowGroup } from '@/components/ui/Row';
import { ROW_CHEVRON_FLUSH } from '@/components/common/OpenRow';
import { RingSymbol } from '@/components/common/ChangeList';
import { BannerPicture, useNameBox, usePictureCut } from '@/components/campaign/TokenPortrait';
import { INK } from '@/components/sheet-head/types';
import FramedPicture from './FramedPicture';
import { api } from '@/services/api';
import { useAssetFraming, rememberFraming } from '@/hooks/useAssetFraming';
import { DEFAULT_FRAMING, tidyFraming, type Framing } from '@/utils/framing';
import { MIN_CUT_ZOOM, movedCut, type CardFraming } from '@/utils/pictureCut';
import { cn } from '@/utils/cn';
import { ASSET_LIMITS } from '@/constants/assetLimits';
import { apiErrorMessage } from '@/utils/errors';
import { Crop, Image, RotateCcw, ZoomIn, ZoomOut, type LucideIcon } from 'lucide-react';

/** The preview circle's side, in CSS pixels. */
const PREVIEW = 240;
/** How far one arrow key press moves the picture, as a share of it. */
const KEY_STEP = 0.02;

/** How far one moves the picture in the card, in CSS pixels. */
const CARD_STEP = 8;

interface FramingDialogProps {
  open: boolean;
  onClose: () => void;
  assetId: string;
  /** The picture's address. */
  src: string;
  /** The picture's name, for the preview's description. */
  name?: string;
}

/** The window both share: the picture moved by a drag or the arrow keys, the zoom under it, Cancel and Save. */
function PictureFrame<Draft extends Framing>({ open, close, icon, title, wide, name, draft, move, step, zoom, minZoom, save, failed, reset, hint, back, frame, children }: {
  open: boolean;
  close: () => void;
  icon: LucideIcon;
  title: string;
  wide?: boolean;
  name?: string;
  draft: Draft;
  /** The picture moved by (dx, dy) pixels of its frame, from `from`. */
  move: (from: Draft, dx: number, dy: number, frame: HTMLElement) => void;
  /** An arrow key: (x, y) each -1, 0 or 1, towards what comes into view. */
  step: (x: number, y: number, frame: HTMLElement) => void;
  zoom: (zoom: number) => void;
  minZoom: number;
  /** Stores it; what it throws is shown. */
  save: () => Promise<unknown>;
  /** What is said where the server gives no reason. */
  failed: string;
  reset: ReactNode;
  hint: string;
  /** A second line of it that never goes, so that nothing moves under the finger. */
  back?: string;
  /** The look of the frame. */
  frame: string;
  children: ReactNode;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const drag = useRef<{ x: number; y: number; from: Draft } | null>(null);

  const leave = () => {
    setError(null);
    close();
  };
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    drag.current = { x: e.clientX, y: e.clientY, from: draft };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (d) move(d.from, e.clientX - d.x, e.clientY - d.y, e.currentTarget);
  };
  const endDrag = () => { drag.current = null; };

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const s = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[e.key];
    if (!s) return;
    e.preventDefault();
    step(...s, e.currentTarget);
  };

  const store = async () => {
    setSaving(true);
    setError(null);
    try {
      await save();
      leave();
    } catch (err) {
      setError(apiErrorMessage(err) || failed);
    } finally {
      setSaving(false);
    }
  };

  const percent = Math.round(draft.zoom * 100);
  return (
    <Modal
      icon={icon}
      open={open}
      onClose={leave}
      title={title}
      size={wide ? 'md' : 'sm'}
      closeDisabled={saving}
      footer={
        <>
          <Button type="button" variant="secondary" onClick={leave} disabled={saving}>Cancel</Button>
          <Button type="button" onClick={store} loading={saving}>Save</Button>
        </>
      }
    >
      <Block className="items-center">
        <div
          role="group"
          tabIndex={0}
          aria-label={`Picture position${name ? ` of ${name}` : ''}: drag, or use the arrow keys, to choose the part in view`}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onKeyDown={onKeyDown}
          // touch-none: a finger moves the picture, not the page.
          className={cn('touch-none select-none cursor-grab active:cursor-grabbing focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2', frame)}
        >
          {children}
        </div>
        <div className="flex w-full items-center gap-3">
          <ZoomOut className="size-4.5 shrink-0 text-ink-muted" aria-hidden="true" />
          <input
            type="range"
            aria-label="Zoom"
            min={minZoom}
            max={ASSET_LIMITS.maxFramingZoom}
            step={0.05}
            value={draft.zoom}
            aria-valuetext={`${percent} %`}
            onChange={(e) => zoom(parseFloat(e.target.value))}
            className="block h-10 pointer-coarse:h-11 min-w-0 flex-1 accent-moss-green rounded-sm focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand"
          />
          <ZoomIn className="size-4.5 shrink-0 text-ink-muted" aria-hidden="true" />
          <span className="min-w-11 shrink-0 text-center text-sm text-ink-muted">{percent}%</span>
          {reset}
        </div>
        {/* 12 px under the slider's thumb, not under the 40 or 44 px it is pressed in. */}
        <Hint className="-mt-3 w-full pointer-coarse:-mt-3.5">{hint}</Hint>
        {back && <Hint className="w-full">{back}</Hint>}
        {error && <p role="alert" className="w-full text-sm text-danger-ink">{error}</p>}
      </Block>
    </Modal>
  );
}

export default function FramingDialog({ open, onClose, assetId, src, name }: FramingDialogProps) {
  const saved = useAssetFraming(assetId);
  // Null until the picture is moved, zoomed or reset: until then the saved framing is shown.
  const [edited, setEdited] = useState<Framing | null>(null);
  const draft = edited ?? tidyFraming(saved);
  return (
    <PictureFrame
      open={open}
      close={() => { setEdited(null); onClose(); }}
      icon={Crop}
      title="Adjust framing"
      name={name}
      draft={draft}
      move={(from, dx, dy) => {
        // The picture shown is PREVIEW * zoom wide and can move (zoom - 1) * PREVIEW.
        const travel = PREVIEW * (from.zoom - 1);
        setEdited(travel <= 0 ? from : tidyFraming({ ...from, focusX: from.focusX - dx / travel, focusY: from.focusY - dy / travel }));
      }}
      // An arrow shows more of the picture on that side, as a drag the other way does.
      step={(x, y) => setEdited(tidyFraming({ ...draft, focusX: draft.focusX + x * KEY_STEP, focusY: draft.focusY + y * KEY_STEP }))}
      zoom={(zoom) => setEdited(tidyFraming({ ...draft, zoom }))}
      minZoom={1}
      save={async () => {
        await api.setAssetFraming(assetId, draft);
        rememberFraming(assetId, draft);
      }}
      failed="Could not save the framing."
      reset={<Button type="button" variant="soft" onClick={() => setEdited(DEFAULT_FRAMING)}>Reset</Button>}
      hint={draft.zoom > 1 ? 'Drag the picture to choose what shows in the circle.' : 'Zoom in to move the picture in the circle.'}
      frame="size-60 rounded-full"
    >
      <FramedPicture
        src={src}
        alt=""
        framing={draft}
        draggable={false}
        className="block w-full h-full rounded-full object-cover border-2 border-warm-amber/50"
      />
    </PictureFrame>
  );
}

/** How the picture is cut in the head of its card, by hand. Without one the card finds the figure itself (utils/pictureCut.ts). */
export function CardPictureDialog({ open, onClose, assetId, src, name }: FramingDialogProps) {
  const framing = useAssetFraming(assetId);
  // Undefined until something is changed, null for the automatic cut.
  const [edited, setEdited] = useState<CardFraming | null>();
  const [word, setWord] = useState<HTMLElement | null>(null);
  const picture = usePictureCut(src, useNameBox(word, name), edited === undefined ? framing?.card : edited);
  const byHand = !!(edited === undefined ? framing?.card : edited);
  const draft: Parameters<typeof movedCut>[0] = picture.cut ?? { ...DEFAULT_FRAMING, focusY: 0 };
  const size = useRef({ width: 384, height: 176 });
  const change = (from: typeof draft, by: Parameters<typeof movedCut>[3], frame?: HTMLElement) => {
    if (frame?.clientWidth) size.current = { width: frame.clientWidth, height: frame.clientHeight };
    if (picture.cut) setEdited(movedCut(from, picture.aspect, size.current, by));
  };
  return (
    <PictureFrame
      open={open}
      close={() => { setEdited(undefined); onClose(); }}
      icon={Image}
      title="Picture in the card"
      wide
      name={name}
      draft={draft}
      move={(from, dx, dy, frame) => change(from, { dx, dy }, frame)}
      step={(x, y, frame) => change(draft, { dx: -x * CARD_STEP, dy: -y * CARD_STEP }, frame)}
      zoom={(next) => change(draft, { zoom: next })}
      minZoom={MIN_CUT_ZOOM}
      save={async () => {
        if (edited === undefined) return;
        await api.setAssetFraming(assetId, { card: edited });
        rememberFraming(assetId, { ...tidyFraming(framing), card: edited });
      }}
      failed="Could not save the picture in the card."
      // Its slot stays, so the slider keeps its width under the finger.
      reset={<span className="-mr-2 flex size-8 shrink-0">{byHand && <IconButton ghost size="hit" icon={RotateCcw} label="Back to automatic" title="Back to the automatic cut." onClick={() => setEdited(null)} />}</span>}
      hint="Drag the picture until the face stands over the name."
      back={byHand ? 'The arrow brings back the automatic cut.' : 'This is the automatic cut.'}
      // The card's head at its own size: the picture fades to its foot, the name stands where it does there.
      frame="relative h-44 max-sm:h-36 w-full max-w-96 overflow-hidden rounded-2xl border border-hairline"
    >
      <span data-portrait="" className="absolute inset-0 block">
        <span className="portrait-banner absolute inset-0 block"><BannerPicture src={src} {...picture} /></span>
        <span ref={setWord} aria-hidden="true" className={cn('absolute inset-x-4 top-31 max-sm:top-24 break-words text-xl leading-6 font-bold text-ink', INK)}>{name}</span>
      </span>
    </PictureFrame>
  );
}

/** The way into both windows, each with what it changes, as their names alone do not tell them apart. */
export function FramingRows({ onOpen, only }: { onOpen: (window: 'circle' | 'card') => void; only?: 'card' }) {
  return (
    <RowGroup title="Framing">
      {([['circle', Crop, 'Adjust framing', 'The round token on the map.'], ['card', Image, 'Picture in the card', 'The picture at the top of the card and the sheet.']] as const).filter(([window]) => !only || window === only).map(([window, Icon, title, line]) => (
        <Row key={window} as="button" className="w-full text-left" onClick={() => onOpen(window)} lead={<RingSymbol><Icon aria-hidden="true" /></RingSymbol>}
          title={title} line={line} trailing={ROW_CHEVRON_FLUSH} />
      ))}
    </RowGroup>
  );
}
