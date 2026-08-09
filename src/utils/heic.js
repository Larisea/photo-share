import fs from 'node:fs';
import convert from 'heic-convert';
import exifr from 'exifr';
import piexif from 'piexifjs';
import libheif from 'libheif-js/wasm-bundle.js';

const HEIC_EXT_RE = /\.(heic|heif)$/i;
const HEIC_BRANDS = new Set(['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1', 'heif']);
const MAX_HEIC_PIXELS = 100_000_000;

export function isHeicFile(filePath) {
  if (HEIC_EXT_RE.test(filePath)) return true;
  try {
    const fd = fs.openSync(filePath, 'r');
    try {
      const buf = Buffer.alloc(12);
      fs.readSync(fd, buf, 0, 12, 0);
      if (buf.toString('ascii', 4, 8) !== 'ftyp') return false;
      return HEIC_BRANDS.has(buf.toString('ascii', 8, 12));
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return false;
  }
}

export async function heicDimensions(buffer) {
  await libheif.ready;
  let decoder;
  let images;
  try {
    decoder = new libheif.HeifDecoder();
    images = decoder.decode(buffer);
    if (!images.length) throw new Error('HEIF image not found');
    return { width: images[0].get_width(), height: images[0].get_height() };
  } finally {
    if (images) for (const img of images) img.free();
    if (decoder) decoder.decoder.delete();
  }
}

export async function convertHeicToJpeg(srcPath, outPath, maxPixels = MAX_HEIC_PIXELS) {
  const input = await fs.promises.readFile(srcPath);
  const { width, height } = await heicDimensions(input);
  if (width * height > maxPixels) {
    throw new Error(`HEIC image too large (${width}x${height})`);
  }
  const output = await convert({ buffer: input, format: 'JPEG', quality: 0.9 });
  let jpeg = Buffer.from(output);
  try {
    const data = await exifr.parse(srcPath, { pick: EXIF_PICK });
    if (data) jpeg = embedExif(jpeg, data);
  } catch {
    // write the jpeg without exif
  }
  await fs.promises.writeFile(outPath, jpeg);
}

const EXIF_PICK = [
  'Make',
  'Model',
  'DateTimeOriginal',
  'ExposureTime',
  'FNumber',
  'FocalLength',
  'ISO',
  'LensMake',
  'LensModel',
  'GPSLatitude',
  'GPSLatitudeRef',
  'GPSLongitude',
  'GPSLongitudeRef',
];

export function embedExif(jpegBuffer, data) {
  if (!data) return jpegBuffer;

  const dict = {};

  const zeroTh = {};
  if (data.Make) zeroTh[piexif.ImageIFD.Make] = data.Make;
  if (data.Model) zeroTh[piexif.ImageIFD.Model] = data.Model;
  if (Object.keys(zeroTh).length) dict['0th'] = zeroTh;

  const exif = {};
  if (data.DateTimeOriginal) exif[piexif.ExifIFD.DateTimeOriginal] = toExifDate(data.DateTimeOriginal);
  if (data.ExposureTime) exif[piexif.ExifIFD.ExposureTime] = toRational(data.ExposureTime);
  if (data.FNumber) exif[piexif.ExifIFD.FNumber] = toRational(data.FNumber);
  if (data.FocalLength) exif[piexif.ExifIFD.FocalLength] = toRational(data.FocalLength);
  if (data.ISO) exif[piexif.ExifIFD.ISOSpeedRatings] = Math.round(data.ISO);
  if (data.LensMake) exif[piexif.ExifIFD.LensMake] = data.LensMake;
  if (data.LensModel) exif[piexif.ExifIFD.LensModel] = data.LensModel;
  if (Object.keys(exif).length) dict['Exif'] = exif;

  if (Array.isArray(data.GPSLatitude) && data.GPSLatitudeRef && Array.isArray(data.GPSLongitude) && data.GPSLongitudeRef) {
    dict['GPS'] = {
      [piexif.GPSIFD.GPSLatitudeRef]: data.GPSLatitudeRef,
      [piexif.GPSIFD.GPSLatitude]: data.GPSLatitude.map(toRational),
      [piexif.GPSIFD.GPSLongitudeRef]: data.GPSLongitudeRef,
      [piexif.GPSIFD.GPSLongitude]: data.GPSLongitude.map(toRational),
    };
  }

  if (!Object.keys(dict).length) return jpegBuffer;

  try {
    const bytes = piexif.dump(dict);
    return Buffer.from(piexif.insert(bytes, jpegBuffer.toString('latin1')), 'latin1');
  } catch {
    return jpegBuffer;
  }
}

function toExifDate(value) {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return undefined;
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}:${pad(d.getMonth() + 1)}:${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function toRational(value) {
  const v = Number(value);
  if (!Number.isFinite(v) || v <= 0) return [1, 1];
  let num = v;
  let den = 1;
  for (let i = 0; i < 6 && Math.round(num) !== num; i++) {
    num *= 10;
    den *= 10;
  }
  return [Math.round(num), den];
}
