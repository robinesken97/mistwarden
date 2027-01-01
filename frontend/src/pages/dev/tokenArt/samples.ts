// Every kind of token picture the banner's cut has to take (campaign/TokenPortrait.tsx): the painted ones of this folder as they
// are, and others made from them in the browser: in a ring, on white, tiny, off centre, with wide clear margins, tall, in a frame.
import { TokenDisposition } from '@/types';
import { SYMBOL_ART, tokenArt } from './captain';

const { HOSTILE, FRIENDLY, NEUTRAL } = TokenDisposition;

type Paint = (ctx: CanvasRenderingContext2D, img: HTMLImageElement, w: number, h: number) => void;

const ring = (colour: string, share: number, zoom = 1, x = 0, y = 0): Paint => (ctx, img, w) => {
  ctx.save();
  ctx.beginPath();
  ctx.arc(w / 2, w / 2, w * 0.47, 0, 7);
  ctx.clip();
  ctx.drawImage(img, x * w, y * w, w * zoom * (img.naturalWidth / img.naturalHeight), w * zoom);
  ctx.restore();
  ctx.lineWidth = w * share;
  ctx.strokeStyle = colour;
  ctx.beginPath();
  ctx.arc(w / 2, w / 2, w * (0.495 - share / 2), 0, 7);
  ctx.stroke();
};
const on = (ground: string | null, x: number, y: number, tall: number): Paint => (ctx, img, w, h) => {
  if (ground) { ctx.fillStyle = ground; ctx.fillRect(0, 0, w, h); }
  ctx.drawImage(img, x * w, y * h, tall * h * (img.naturalWidth / img.naturalHeight), tall * h);
};
const symbol = (colour: string, ground: string | null): Paint => (ctx, img, w, h) => {
  ctx.drawImage(img, w * 0.1, h * 0.1, w * 0.8, h * 0.8);
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = colour;
  ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = 'destination-over';
  if (ground) { ctx.fillStyle = ground; ctx.fillRect(0, 0, w, h); }
};

interface Sample { id: string; name: string; disposition: TokenDisposition; from: string; size?: [number, number]; paint?: Paint }

/** The first twelve are the board of pictures, the rest the harder cases. */
export const SAMPLES: Sample[] = [
  { id: 'figure', name: 'Bandit Captain', disposition: HOSTILE, from: tokenArt('figure') },
  { id: 'round', name: 'Scout', disposition: NEUTRAL, from: tokenArt('round') },
  { id: 'guard', name: 'Guard', disposition: FRIENDLY, from: tokenArt('guard') },
  { id: 'wolf', name: 'Wolf', disposition: HOSTILE, from: tokenArt('wolf') },
  { id: 'goblin', name: 'Goblin', disposition: HOSTILE, from: tokenArt('goblin') },
  { id: 'owl', name: 'Owl', disposition: FRIENDLY, from: tokenArt('owl') },
  { id: 'dragon', name: 'Young Red Dragon', disposition: HOSTILE, from: tokenArt('dragon') },
  { id: 'captain', name: 'Veteran', disposition: NEUTRAL, from: tokenArt('captain') },
  { id: 'spider', name: 'Giant Spider', disposition: HOSTILE, from: tokenArt('spider') },
  { id: 'hooded', name: 'Scout of the Northern Trade Roads', disposition: NEUTRAL, from: tokenArt('hooded') },
  { id: 'chest', name: 'Mimic', disposition: HOSTILE, from: tokenArt('chest') },
  { id: 'shade', name: 'Shadow', disposition: HOSTILE, from: tokenArt('shade') },

  { id: 'beast', name: 'Wide beast on nothing', disposition: HOSTILE, from: tokenArt('beast') },
  { id: 'figure-ring', name: 'Head in a gold ring', disposition: HOSTILE, from: tokenArt('figure'), size: [400, 400], paint: ring('#caa251', 0.07, 2, -0.55, -0.1) },
  { id: 'owl-ring', name: 'Light head in a thick ring', disposition: FRIENDLY, from: tokenArt('owl'), size: [300, 300], paint: ring('#ececec', 0.11) },
  { id: 'dragon-ring', name: 'Dragon in a thin ring', disposition: HOSTILE, from: tokenArt('dragon'), size: [512, 512], paint: ring('#9c2b2b', 0.03, 1, -0.8) },
  { id: 'body-ring', name: 'Whole figure in a ring', disposition: HOSTILE, from: tokenArt('captain'), size: [400, 400], paint: (ctx, img, w, h) => { ctx.fillStyle = '#4b5a4a'; ctx.beginPath(); ctx.arc(w / 2, w / 2, w * 0.47, 0, 7); ctx.fill(); on(null, 0.1, 0.08, 0.84)(ctx, img, w, h); ring('#6b4a2a', 0.06, 0)(ctx, img, w, h); } },
  { id: 'round-white', name: 'Ring on white corners', disposition: NEUTRAL, from: tokenArt('round'), size: [256, 256], paint: on('#ffffff', 0, 0, 1) },
  { id: 'figure-64', name: 'Figure, 64 px', disposition: HOSTILE, from: tokenArt('figure'), size: [64, 64] },
  { id: 'round-64', name: 'Ring, 64 px', disposition: NEUTRAL, from: tokenArt('round'), size: [64, 64] },
  { id: 'captain-64', name: 'Clear, 64 px', disposition: NEUTRAL, from: tokenArt('captain'), size: [64, 64] },
  { id: 'captain-white', name: 'Figure on white', disposition: NEUTRAL, from: tokenArt('captain'), size: [600, 600], paint: on('#ffffff', 0.05, 0.08, 0.9) },
  { id: 'captain-margin', name: 'Wide clear margins', disposition: NEUTRAL, from: tokenArt('captain'), size: [1000, 1000], paint: on(null, 0.3, 0.3, 0.4) },
  { id: 'captain-side', name: 'Figure at the left edge', disposition: NEUTRAL, from: tokenArt('captain'), size: [1200, 600], paint: on('#39424c', -0.02, 0.05, 0.95) },
  { id: 'guard-painted', name: 'Tall painting', disposition: FRIENDLY, from: tokenArt('guard'), size: [600, 1000], paint: (ctx, img, w, h) => { const sky = ctx.createLinearGradient(0, 0, w, h); sky.addColorStop(0, '#d9c9a0'); sky.addColorStop(0.5, '#6b8296'); sky.addColorStop(1, '#22303a'); ctx.fillStyle = sky; ctx.fillRect(0, 0, w, h); on(null, 0.15, 0.06, 0.95)(ctx, img, w, h); } },
  { id: 'owl-wide', name: 'Wide light painting', disposition: FRIENDLY, from: tokenArt('owl'), size: [1280, 720], paint: (ctx, img, w, h) => { on(null, -0.2, -0.3, 2.4)(ctx, img, w, h); on(null, 0.3, 0, 1)(ctx, img, w, h); } },
  { id: 'shade-frame', name: 'Square with a frame', disposition: HOSTILE, from: tokenArt('shade'), size: [512, 512], paint: (ctx, img, w, h) => { ctx.drawImage(img, 0, 0, w, h); ctx.lineWidth = 26; ctx.strokeStyle = '#b08a4a'; ctx.strokeRect(13, 13, w - 26, h - 26); } },
  { id: 'symbol', name: 'Symbol on nothing', disposition: NEUTRAL, from: SYMBOL_ART['choice-wolf-head'], size: [256, 256], paint: symbol('#e8e2d2', null) },
  { id: 'symbol-dark', name: 'Dark symbol on parchment', disposition: NEUTRAL, from: SYMBOL_ART['choice-spiked-dragon-head'], size: [512, 512], paint: symbol('#2b2018', '#d8c49a') },
  { id: 'symbol-thing', name: 'Dark symbol on nothing', disposition: NEUTRAL, from: SYMBOL_ART['choice-tombstone'], size: [200, 200], paint: symbol('#1d1b1a', null) },
];

/** The sample's picture as an address: its file's, or one made here. */
export async function sampleArt({ from, size, paint = (ctx, img, w, h) => ctx.drawImage(img, 0, 0, w, h) }: Sample): Promise<string> {
  if (!size) return from;
  const img = new Image();
  img.src = from;
  await img.decode();
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = size;
  paint(canvas.getContext('2d')!, img, ...size);
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(URL.createObjectURL(blob!)), 'image/png'));
}
