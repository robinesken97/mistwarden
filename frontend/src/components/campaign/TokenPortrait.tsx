// Added for Mistwarden on 2027-01-01.
/**
 * A token's picture, large, in the head of its card: the DM's creature block and the token card share it. Two forms to choose from (mock), each lower on a phone:
 *   banner    over the card's full width, its foot fading into the card, name and second line on the fade
 *   portrait  round in the token's ring, name and second line beside it
 * A press shows the whole picture over the map. Without a picture the card keeps its symbol or letter and none of this is drawn.
 *
 * It shows the address it is given and looks nothing up: a player's card gives the picture the map has loaded for them, a masked
 * token none or its stand-in's. Only the DM's block may pass the library creature's own.
 */

import { createContext, useState, type ReactNode } from 'react';
import { Image } from 'lucide-react';
import FramedPicture from '@/components/assets/FramedPicture';
import Modal from '@/components/ui/Modal';
import { tokenKind, tokenRing } from '@/utils/tokenColours';
import { cn } from '@/utils/cn';
import type { Token } from '@/types';

export type PortraitForm = 'banner' | 'portrait';

/** Null: the cards as they are today. The dev pages set it, until one form is chosen. */
export const PortraitFormContext = createContext<PortraitForm | null>(null);

/** The 32 px head buttons keep that box in `finger-controls` too, their hit area overhangs it (hit-44), so the X stands alike at every size. */
const BUTTONS = 'flex gap-2 [&>*]:pointer-events-auto [&>button]:min-h-0! [&>button]:mr-0! [&>button]:min-w-0!';

interface PortraitHeadProps {
  form: PortraitForm;
  src: string;
  name: string;
  token: Pick<Token, 'type' | 'disposition'>;
  /** Pin and Close, in the card's top right corner. */
  buttons?: ReactNode;
  /** Name and second line. */
  children: ReactNode;
}

/** The caller's head pads 16 px at the sides and over it, the banner reaches the card's edge through them. */
export default function PortraitHead({ form, src, name, token, buttons, children }: PortraitHeadProps) {
  const [shown, setShown] = useState(false);
  const ring = tokenRing(tokenKind(token.type, token.disposition));
  const press = {
    type: 'button' as const, onClick: () => setShown(true), 'aria-haspopup': 'dialog' as const,
    'aria-label': `Show the picture of ${name}`, title: 'Show the whole picture.',
  };
  const viewer = <PictureViewer src={shown ? src : null} name={name} onClose={() => setShown(false)} />;

  if (form === 'banner') {
    return (
      <div className="relative -mx-4 -mt-4 px-4 pt-31 max-sm:pt-24">
        <button {...press} className="portrait-banner pointer-events-auto absolute inset-x-0 top-0 h-44 max-sm:h-36 cursor-zoom-in overflow-hidden rounded-t-2xl outline-hidden focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-brand">
          {/* The picture's own colours fill the width beside it: a small crop is never blown up, a tall one never cut at the face. */}
          <img src={src} alt="" aria-hidden="true" className="absolute inset-0 size-full scale-150 object-cover blur-2xl" />
          <span className="portrait-banner-picture absolute top-0 left-1/2 flex h-52 -translate-x-1/2 justify-center max-sm:h-40">
            <FramedPicture src={src} alt="" className="h-full w-auto max-w-none" framedClassName="block h-full aspect-square" />
          </span>
          <span aria-hidden="true" className="absolute inset-0 rounded-t-2xl border-2 border-b-0" style={{ borderColor: ring }} />
        </button>
        {buttons && <div className={cn(BUTTONS, 'portrait-buttons absolute top-2.5 right-2.5')}>{buttons}</div>}
        {/* They begin at one height, so a long name grows down, never up over a face. Not part of the button: the block is dragged by them. */}
        <div className="relative">{children}</div>
        {viewer}
      </div>
    );
  }
  return (
    <div className="relative flex items-center gap-3">
      <button {...press} className="portrait-round pointer-events-auto relative size-24 shrink-0 cursor-zoom-in self-start rounded-full outline-hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand max-sm:size-20">
        <FramedPicture src={src} alt="" className="size-full rounded-full object-cover" />
        {/* Over the picture's edge, so a crop with clear corners or a rim of its own sits in the ring like any other. */}
        <span aria-hidden="true" className="absolute inset-0 rounded-full border-3" style={{ borderColor: ring }} />
      </button>
      {/* 7 px from both edges, which puts the X's ink 16 px from them. */}
      {buttons && <div className={cn(BUTTONS, 'absolute -top-2.25 -right-2.25')}>{buttons}</div>}
      {/* On the picture's middle. The name's first line ends before the buttons (index.css), so a long one never runs under them. */}
      <div className="portrait-name min-w-0 flex-1 py-0.5">{children}</div>
      {viewer}
    </div>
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
