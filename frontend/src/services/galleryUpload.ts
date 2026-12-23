import api from './api';
import { AssetScope, AssetType, type GalleryPicture } from '@/types';

/** The file's name without its extension, as a picture's first name. */
const baseName = (file: File) => file.name.replace(/\.[^.]+$/, '').slice(0, 120) || 'Picture';

/** Uploads a file as a map picture of the campaign and files it in the gallery, hidden. */
export async function addPictureFile(campaignId: string, file: File, folder: string): Promise<GalleryPicture> {
  // The type first: the server reads the parts in order (services/drawnPicture.ts).
  const form = new FormData();
  form.append('type', AssetType.MAP);
  form.append('scope', AssetScope.CAMPAIGN);
  form.append('campaignId', campaignId);
  form.append('name', baseName(file));
  form.append('tags', 'gallery');
  form.append('file', file);
  const { asset } = await api.uploadAsset(form);
  return (await api.addGalleryPicture(campaignId, { assetId: asset.id, name: baseName(file), folder })).picture;
}
