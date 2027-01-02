// Added for Mistwarden on 2027-01-02.
/** "Picture in the card" for the picture over a character's sheet, offered only to who may change that picture (the server's `canChange`). */

import { useEffect, useState } from 'react';
import { CardPictureDialog, FramingRows } from '@/components/assets/FramingDialog';
import { framingAssetId } from '@/hooks/useAssetFraming';
import api from '@/services/api';

export default function CardPicture({ src, name }: { src: string | null | undefined; name: string }) {
  const assetId = framingAssetId(src);
  const [mine, setMine] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!assetId) return;
    let gone = false;
    // One the viewer may not read is no picture of theirs either.
    api.getAsset(assetId).then(({ asset }) => { if (!gone && asset.canChange) setMine(assetId); }, () => undefined);
    return () => { gone = true; };
  }, [assetId]);
  if (!src || !assetId || mine !== assetId) return null;
  return (
    <>
      <FramingRows only="card" onOpen={() => setOpen(true)} />
      <CardPictureDialog open={open} onClose={() => setOpen(false)} assetId={assetId} src={src} name={name} />
    </>
  );
}
