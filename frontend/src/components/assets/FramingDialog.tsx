// ============================================
// FramingDialog — "Adjust framing" for a token picture (Mistwarden, 2026-12-05)
//
// The picture in a circle, as the map draws it: drag it (mouse, finger or
// pen) or use the arrow keys on it to choose the part kept in view, and the
// zoom slider to zoom in. Reset goes back to the whole picture; Save stores
// it on the asset for every table that shows it.
// ============================================

import { useRef, useState } from 'react';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import { Block, Hint } from '@/components/ui/Block';
import FramedPicture from './FramedPicture';
import { api } from '@/services/api';
import { useAssetFraming, rememberFraming } from '@/hooks/useAssetFraming';
import { DEFAULT_FRAMING, tidyFraming, type Framing } from '@/utils/framing';
import { ASSET_LIMITS } from '@/constants/assetLimits';
import { apiErrorMessage } from '@/utils/errors';
import { Crop, ZoomIn, ZoomOut } from 'lucide-react';

/** The preview circle's side, in CSS pixels. */
const PREVIEW = 240;
/** How far one arrow key press moves the picture, as a share of it. */
const KEY_STEP = 0.02;

interface FramingDialogProps {
  open: boolean;
  onClose: () => void;
  assetId: string;
  /** The picture's address. */
  src: string;
  /** The picture's name, for the preview's description. */
  name?: string;
}

export default function FramingDialog({ open, onClose, assetId, src, name }: FramingDialogProps) {
  const saved = useAssetFraming(assetId);
  // Null until the picture is moved, zoomed or reset: until then the saved framing is shown.
  const [edited, setEdited] = useState<Framing | null>(null);
  const draft = edited ?? tidyFraming(saved);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const drag = useRef<{ x: number; y: number; from: Framing } | null>(null);

  const close = () => {
    setEdited(null);
    setError(null);
    onClose();
  };

  /** Move the kept point by a drag or key of (dx, dy) preview pixels, from `from`. */
  const moved = (from: Framing, dx: number, dy: number): Framing => {
    // The picture shown is PREVIEW * zoom wide and can move (zoom - 1) * PREVIEW.
    const travel = PREVIEW * (from.zoom - 1);
    if (travel <= 0) return from;
    return tidyFraming({ ...from, focusX: from.focusX - dx / travel, focusY: from.focusY - dy / travel });
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    drag.current = { x: e.clientX, y: e.clientY, from: draft };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (d) setEdited(moved(d.from, e.clientX - d.x, e.clientY - d.y));
  };
  const endDrag = () => { drag.current = null; };

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step: Record<string, [number, number]> = {
      ArrowLeft: [-KEY_STEP, 0], ArrowRight: [KEY_STEP, 0], ArrowUp: [0, -KEY_STEP], ArrowDown: [0, KEY_STEP],
    };
    const s = step[e.key];
    if (!s) return;
    e.preventDefault();
    // An arrow shows more of the picture on that side, as a drag the other way does.
    setEdited(tidyFraming({ ...draft, focusX: draft.focusX + s[0], focusY: draft.focusY + s[1] }));
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await api.setAssetFraming(assetId, draft);
      rememberFraming(assetId, draft);
      close();
    } catch (err) {
      setError(apiErrorMessage(err) || 'Could not save the framing.');
    } finally {
      setSaving(false);
    }
  };

  const percent = Math.round(draft.zoom * 100);
  return (
    <Modal
      icon={Crop}
      open={open}
      onClose={close}
      title="Adjust framing"
      size="sm"
      closeDisabled={saving}
      footer={
        <>
          <Button type="button" variant="secondary" onClick={close} disabled={saving}>Cancel</Button>
          <Button type="button" onClick={save} loading={saving}>Save</Button>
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
          className="touch-none select-none cursor-grab active:cursor-grabbing rounded-full focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
          style={{ width: PREVIEW, height: PREVIEW }}
        >
          <FramedPicture
            src={src}
            alt=""
            framing={draft}
            draggable={false}
            className="block w-full h-full rounded-full object-cover border-2 border-warm-amber/50"
          />
        </div>
        <div className="flex w-full items-center gap-3">
          <ZoomOut className="size-4.5 shrink-0 text-ink-muted" aria-hidden="true" />
          <input
            type="range"
            aria-label="Zoom"
            min={1}
            max={ASSET_LIMITS.maxFramingZoom}
            step={0.05}
            value={draft.zoom}
            aria-valuetext={`${percent} %`}
            onChange={(e) => setEdited(tidyFraming({ ...draft, zoom: parseFloat(e.target.value) }))}
            className="block h-10 pointer-coarse:h-11 min-w-0 flex-1 accent-moss-green rounded-sm focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand"
          />
          <ZoomIn className="size-4.5 shrink-0 text-ink-muted" aria-hidden="true" />
          <span className="min-w-11 shrink-0 text-center text-sm text-ink-muted">{percent}%</span>
          <Button type="button" variant="soft" onClick={() => setEdited(DEFAULT_FRAMING)}>Reset</Button>
        </div>
        <Hint className="w-full">
          {draft.zoom > 1 ? 'Drag the picture to choose what shows in the circle.' : 'Zoom in to move the picture in the circle.'}
        </Hint>
        {error && <p role="alert" className="w-full text-sm text-danger-ink">{error}</p>}
      </Block>
    </Modal>
  );
}
