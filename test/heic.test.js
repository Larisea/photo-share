import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isHeicFile, convertHeicToJpeg, embedExif } from '../src/utils/heic.js';
import { fixtureHeic } from './fixtures.js';

function tmp(name) {
  return path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'heic-test-')), name);
}

test('isHeicFile detects heic by extension and magic bytes', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'heic-detect-'));

  const heic = path.join(dir, 'photo.heic');
  fs.writeFileSync(heic, fixtureHeic());
  assert.equal(isHeicFile(heic), true);

  assert.equal(isHeicFile(path.join(dir, 'x.HEIC')), true);
  assert.equal(isHeicFile(path.join(dir, 'x.heif')), true);

  const noExt = path.join(dir, 'mystery.bin');
  fs.writeFileSync(noExt, fixtureHeic());
  assert.equal(isHeicFile(noExt), true, 'ftyp magic bytes fallback');

  const jpg = path.join(dir, 'p.jpg');
  fs.writeFileSync(jpg, Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]));
  assert.equal(isHeicFile(jpg), false);

  assert.equal(isHeicFile(path.join(dir, 'missing.bin')), false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('convertHeicToJpeg decodes a HEIC to a JPEG file', async () => {
  const src = tmp('in.heic');
  const out = tmp('out.jpg');
  fs.writeFileSync(src, fixtureHeic());

  await convertHeicToJpeg(src, out);

  assert.ok(fs.existsSync(out));
  const sharp = (await import('sharp')).default;
  const meta = await sharp(out).metadata();
  assert.equal(meta.format, 'jpeg');
  assert.equal(meta.width, 451);
  assert.equal(meta.height, 461);
  fs.rmSync(path.dirname(src), { recursive: true, force: true });
});

test('convertHeicToJpeg rejects corrupt or non-heic content', async () => {
  const src = tmp('bad.heic');
  fs.writeFileSync(src, 'not a real heic');
  await assert.rejects(convertHeicToJpeg(src, tmp('out.jpg')));
  fs.rmSync(path.dirname(src), { recursive: true, force: true });
});

test('convertHeicToJpeg rejects heic beyond the pixel budget', async () => {
  const src = tmp('big.heic');
  fs.writeFileSync(src, fixtureHeic()); // 451x461
  await assert.rejects(convertHeicToJpeg(src, tmp('out.jpg'), 1000));
  fs.rmSync(path.dirname(src), { recursive: true, force: true });
});

test('embedExif writes exifr-parseable metadata into a jpeg', async () => {
  const sharp = (await import('sharp')).default;
  const piexif = (await import('piexifjs')).default;
  const exifr = (await import('exifr')).default;
  const plain = await sharp({
    create: { width: 32, height: 24, channels: 3, background: { r: 0, g: 128, b: 255 } },
  })
    .jpeg()
    .toBuffer();

  const exifObj = {
    '0th': {
      [piexif.ImageIFD.Make]: 'Apple',
      [piexif.ImageIFD.Model]: 'iPhone 15',
    },
    Exif: {
      [piexif.ExifIFD.DateTimeOriginal]: '2026:01:02 03:04:05',
      [piexif.ExifIFD.FNumber]: [18, 10],
      [piexif.ExifIFD.ISOSpeedRatings]: 100,
    },
    GPS: {
      [piexif.GPSIFD.GPSLatitudeRef]: 'N',
      [piexif.GPSIFD.GPSLatitude]: [[48, 1], [51, 1], [32, 10]],
      [piexif.GPSIFD.GPSLongitudeRef]: 'E',
      [piexif.GPSIFD.GPSLongitude]: [[2, 1], [17, 1], [10, 10]],
    },
  };
  const bytes = piexif.dump(exifObj);
  const withExif = Buffer.from(piexif.insert(bytes, plain.toString('latin1')), 'latin1');

  const pick = [
    'Make',
    'Model',
    'DateTimeOriginal',
    'FNumber',
    'ISO',
    'GPSLatitude',
    'GPSLatitudeRef',
    'GPSLongitude',
    'GPSLongitudeRef',
  ];
  const data = await exifr.parse(withExif, { pick });
  assert.ok(data, 'source has exif');

  const embedded = embedExif(plain, data);
  const back = await exifr.parse(embedded, { pick });
  assert.ok(back, 'embedded jpeg has exif');
  assert.equal(back.Make, 'Apple');
  assert.equal(back.Model, 'iPhone 15');
  assert.equal(back.ISO, 100);
  assert.equal(back.FNumber, 1.8);
  assert.equal(back.GPSLatitudeRef, 'N');
  assert.deepEqual(back.GPSLatitude, [48, 51, 3.2]);
});

test('embedExif returns the jpeg unchanged when there is no exif', async () => {
  const sharp = (await import('sharp')).default;
  const plain = await sharp({
    create: { width: 16, height: 16, channels: 3, background: { r: 1, g: 2, b: 3 } },
  })
    .jpeg()
    .toBuffer();

  assert.deepEqual(embedExif(plain, null), plain);
  assert.deepEqual(embedExif(plain, {}), plain);
});
