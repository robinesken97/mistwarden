// Added for Mistwarden on 2026-12-20.
/**
 * Whether a map's picture is a light one, so what is drawn over it in light colours (the lit squares of an area) is drawn dark instead.
 * The picture's mean brightness over an 8 x 8 copy, taken once per picture, each pixel weighed by its alpha (a transparent pixel reads
 * as black on the canvas, not as the map's ground). A picture the browser will not let a script read, or with nothing opaque, counts as dark.
 */
const SAMPLE = 8;
/** Mean luma (0 to 255) above which a picture is light: a parchment map is about 200, a stone floor under 110. */
const LIGHT_ABOVE = 140;

const known = new WeakMap<object, boolean>();

export function isLightPicture(image: CanvasImageSource | null): boolean {
  if (!image || typeof document === 'undefined') return false;
  const had = known.get(image);
  if (had !== undefined) return had;
  const light = sampleLight(image);
  known.set(image, light);
  return light;
}

function sampleLight(image: CanvasImageSource): boolean {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = SAMPLE;
    canvas.height = SAMPLE;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return false;
    ctx.drawImage(image, 0, 0, SAMPLE, SAMPLE);
    const { data } = ctx.getImageData(0, 0, SAMPLE, SAMPLE);
    let sum = 0;
    let weight = 0;
    for (let i = 0; i < data.length; i += 4) {
      sum += (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) * data[i + 3];
      weight += data[i + 3];
    }
    return weight > 0 && sum / weight > LIGHT_ABOVE;
  } catch {
    return false;
  }
}
