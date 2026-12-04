// Added for Mistwarden on 2026-11-27. Modified 2026-12-04: the setting and the smaller copies.
import fs from 'fs';
import path from 'path';
import sharp from 'sharp';
import {
  shrinkMapPicture,
  MAP_PICTURE_MAX_SIDE,
  resolveMapPictureMaxSide,
  mapPictureLevel,
  mapPictureVariant,
  mapPictureCacheDirectory,
  removeMapPictureVariants,
} from '../mapPicture';
import { craftedAnimatedWebp } from '../../__tests__/helpers/animatedPictures';

// Large pictures, made and shrunk while other suites run.
jest.setTimeout(30000);

const blank = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: '#557755' } });

describe('MAP_PICTURE_MAX_SIDE', () => {
  it('is 4096 when unset or not a whole number', () => {
    expect(resolveMapPictureMaxSide({})).toBe(4096);
    expect(resolveMapPictureMaxSide({ MAP_PICTURE_MAX_SIDE: '' })).toBe(4096);
    expect(resolveMapPictureMaxSide({ MAP_PICTURE_MAX_SIDE: '8k' })).toBe(4096);
    expect(MAP_PICTURE_MAX_SIDE).toBe(4096);
  });

  it('takes a value within 1024 to 16384', () => {
    expect(resolveMapPictureMaxSide({ MAP_PICTURE_MAX_SIDE: '16384' })).toBe(16384);
    expect(resolveMapPictureMaxSide({ MAP_PICTURE_MAX_SIDE: ' 10000 ' })).toBe(10000);
  });

  it('holds a value outside to the nearer bound', () => {
    expect(resolveMapPictureMaxSide({ MAP_PICTURE_MAX_SIDE: '20000' })).toBe(16384);
    expect(resolveMapPictureMaxSide({ MAP_PICTURE_MAX_SIDE: '512' })).toBe(1024);
  });
});

describe('shrinkMapPicture', () => {
  it.each([
    ['png', () => blank(6000, 3000).png().toBuffer()],
    ['jpeg', () => blank(6000, 3000).jpeg().toBuffer()],
    ['webp', () => blank(6000, 3000).webp().toBuffer()],
  ])('shrinks a large %s to the longest side, in its own format', async (format, make) => {
    const shrunk = await shrinkMapPicture(await make());
    expect(shrunk).not.toBeNull();
    const meta = await sharp(shrunk!).metadata();
    expect(meta.format).toBe(format);
    expect([meta.width, meta.height]).toEqual([MAP_PICTURE_MAX_SIDE, MAP_PICTURE_MAX_SIDE / 2]);
  });

  it('shrinks a tall picture by its height', async () => {
    const shrunk = await shrinkMapPicture(await blank(2000, 8000).png().toBuffer());
    const meta = await sharp(shrunk!).metadata();
    expect([meta.width, meta.height]).toEqual([1024, MAP_PICTURE_MAX_SIDE]);
  });

  it('leaves a picture that fits', async () => {
    expect(await shrinkMapPicture(await blank(MAP_PICTURE_MAX_SIDE, 1000).png().toBuffer())).toBeNull();
  });

  it('leaves an animated picture', async () => {
    const animated = await craftedAnimatedWebp({ width: 5000, height: 5000, frames: 2 });
    expect(await shrinkMapPicture(animated)).toBeNull();
  });
});

describe('mapPictureLevel', () => {
  it('names 4096 and 8192 and nothing else', () => {
    expect(mapPictureLevel('4096')).toBe(4096);
    expect(mapPictureLevel('8192')).toBe(8192);
    for (const other of ['2048', '4096.0', ' 4096', '', 4096, ['4096'], undefined]) expect(mapPictureLevel(other)).toBeNull();
  });
});

describe('a smaller copy of a map picture', () => {
  const stored = (name: string, bytes: Buffer) => {
    const file = path.join(process.env.UPLOAD_DIR!, 'maps', name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, bytes);
    return file;
  };
  let big: string;

  beforeAll(async () => {
    big = stored('big.jpg', await blank(10_000, 5_000).jpeg().toBuffer());
  });

  it.each([[4096, [4096, 2048]], [8192, [8192, 4096]]] as const)('at %i is made once, in the cache folder, in its own format', async (level, size) => {
    const [first, second] = await Promise.all([mapPictureVariant('big', big, level), mapPictureVariant('big', big, level)]);
    expect(first).toBe(path.join(mapPictureCacheDirectory(), `big-${level}.jpg`));
    expect(second).toBe(first);
    const meta = await sharp(first!).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(['jpeg', ...size]);
    const made = fs.statSync(first!).mtimeMs;
    expect(await mapPictureVariant('big', big, level)).toBe(first);
    expect(fs.statSync(first!).mtimeMs).toBe(made);
    expect(fs.readdirSync(mapPictureCacheDirectory()).filter((f) => f.endsWith('.tmp'))).toEqual([]);
  });

  it('is none for a picture that fits the level', async () => {
    const small = stored('small.png', await blank(4096, 1000).png().toBuffer());
    expect(await mapPictureVariant('small', small, 4096)).toBeNull();
    const middle = stored('middle.png', await blank(6000, 1000).png().toBuffer());
    expect(await mapPictureVariant('middle', middle, 8192)).toBeNull();
    expect(fs.existsSync(path.join(mapPictureCacheDirectory(), 'small-4096.png'))).toBe(false);
  });

  it('is none for a file that is not a picture', async () => {
    const pdf = stored('old-map.pdf', Buffer.from('%PDF-1.4\n%%EOF\n'));
    expect(await mapPictureVariant('old-map', pdf, 4096)).toBeNull();
  });

  it('is none for an animated picture', async () => {
    const animated = stored('moving.webp', await craftedAnimatedWebp({ width: 5000, height: 5000, frames: 2 }));
    expect(await mapPictureVariant('moving', animated, 4096)).toBeNull();
  });

  it('goes when its picture does', async () => {
    await mapPictureVariant('big', big, 4096);
    await mapPictureVariant('big', big, 8192);
    await removeMapPictureVariants('big', big);
    expect(fs.readdirSync(mapPictureCacheDirectory()).filter((f) => f.startsWith('big-'))).toEqual([]);
    // Nothing to remove is not an error.
    await removeMapPictureVariants('big', big);
  });
});
