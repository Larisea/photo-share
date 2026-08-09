import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const fixturesDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');

export function fixtureHeic() {
  return fs.readFileSync(path.join(fixturesDir, 'rainbow.heic'));
}

export async function fixtureJpeg(withExif = true) {
  const sharp = (await import('sharp')).default;
  const raw = await sharp({
    create: { width: 200, height: 150, channels: 3, background: { r: 255, g: 0, b: 0 } },
  })
    .jpeg()
    .toBuffer();
  if (!withExif) return raw;

  const piexif = (await import('piexifjs')).default;
  const exifObj = {
    '0th': {
      [piexif.ImageIFD.Make]: 'TestCam',
      [piexif.ImageIFD.Model]: 'ModelX',
    },
    Exif: {
      [piexif.ExifIFD.DateTimeOriginal]: '2023:05:01 10:30:00',
    },
  };
  const exifBytes = piexif.dump(exifObj);
  const embedded = piexif.insert(exifBytes, raw.toString('latin1'));
  return Buffer.from(embedded, 'latin1');
}
