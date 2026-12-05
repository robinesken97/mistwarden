// ============================================
// FramedPicture — a token picture cut as its framing says (utils/framing.ts)
//
// Takes the place of an <img>: `className` is the picture's box (size,
// rounding, border). With the whole picture shown it is that <img>, as
// before; framed, the box is a clipping frame and the same picture sits in it
// zoomed and moved, as the map draws it.
// ============================================

import type { ImgHTMLAttributes } from 'react';
import { useAssetFraming } from '@/hooks/useAssetFraming';
import { framingStyle, isDefaultFraming, type Framing } from '@/utils/framing';
import { cn } from '@/utils/cn';

interface FramedPictureProps extends ImgHTMLAttributes<HTMLImageElement> {
  src: string;
  /**
   * The picture whose framing to use, by id or address; the `src` itself by
   * default. Null for a picture that has none (a map's thumbnail, say).
   */
  framingOf?: string | null;
  /** A framing to show instead of the picture's own (the Adjust framing preview). */
  framing?: Framing;
  /**
   * The frame's classes once framed, where `className` is not a square: the
   * crop is a square of the picture, and a frame of another shape would cut
   * it again.
   */
  framedClassName?: string;
}

export default function FramedPicture({ src, framingOf, framing, className, framedClassName, alt, ...img }: FramedPictureProps) {
  const known = useAssetFraming(framing ? null : framingOf === undefined ? src : framingOf);
  const shown = framing ?? known;
  if (isDefaultFraming(shown)) return <img src={src} alt={alt} className={className} {...img} />;
  const fit = className?.includes('object-contain') ? 'object-contain' : 'object-cover';
  return (
    <span className={cn('relative overflow-hidden', framedClassName ?? cn('inline-block', className))}>
      <img {...img} src={src} alt={alt} className={fit} style={framingStyle(shown)} />
    </span>
  );
}
