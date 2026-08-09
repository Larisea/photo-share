import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { analyzeImage, generateDerivatives, extFromMime } from '../utils/image.js';
import { extractExif } from '../utils/exif.js';
import { originalPath, thumbPath, thumbWebpPath, safeUnlink } from '../utils/fsx.js';
import { isHeicFile, convertHeicToJpeg } from '../utils/heic.js';
import { getAlbum } from './albums.js';

export function normalizePhotoRow(row) {
  if (!row) return null;
  let exif = null;
  try {
    exif = row.exif_data ? JSON.parse(row.exif_data) : null;
  } catch {
    exif = null;
  }
  return {
    id: row.id,
    albumId: row.album_id,
    originalName: row.original_name,
    mime: row.mime,
    size: row.size,
    width: row.width,
    height: row.height,
    exif,
    createdAt: row.created_at,
  };
}

export function listPhotos(db, albumId) {
  const rows = db
    .prepare('SELECT * FROM photos WHERE album_id = ? ORDER BY id ASC')
    .all(albumId);
  return rows.map(normalizePhotoRow);
}

export function getPhoto(db, id) {
  return normalizePhotoRow(db.prepare('SELECT * FROM photos WHERE id = ?').get(id));
}

export async function savePhotoFromFile(db, config, albumId, filePath, originalName = 'photo.jpg') {
  const album = getAlbum(db, albumId);
  if (!album) {
    const err = new Error('album not found');
    err.status = 404;
    throw err;
  }

  let sourcePath = filePath;
  let workName = originalName;
  let decoded;
  if (isHeicFile(filePath)) {
    decoded = path.join(config.tmpDir, `${crypto.randomUUID()}.jpg`);
    try {
      await convertHeicToJpeg(filePath, decoded);
    } catch (err) {
      if (decoded) safeUnlink(decoded);
      const e = new Error(err?.message || 'file is not a valid image');
      e.status = 400;
      throw e;
    }
    sourcePath = decoded;
    workName = originalName.replace(/\.(heic|heif)$/i, '.jpg');
  }

  let info;
  try {
    info = await analyzeImage(sourcePath);
  } catch {
    if (decoded) safeUnlink(decoded);
    const err = new Error('file is not a valid image');
    err.status = 400;
    throw err;
  }

  const ext = extFromMime(info.mime);
  let photoId;
  let finalOriginal;
  try {
    const infoResult = db
      .prepare(
        'INSERT INTO photos (album_id, filename, original_name, mime, size, width, height, exif_data) VALUES (?,?,?,?,?,?,?,?)'
      )
      .run(
        albumId,
        `${'pending'}.${ext}`,
        workName,
        info.mime,
        fs.statSync(sourcePath).size,
        info.width,
        info.height,
        null
      );
    photoId = infoResult.lastInsertRowid;

    finalOriginal = originalPath(config, albumId, photoId, ext);
    const albumDir = path.dirname(finalOriginal);
    fs.mkdirSync(albumDir, { recursive: true });

    const thumb = thumbPath(config, photoId, 'thumb');
    const medium = thumbPath(config, photoId, 'medium');
    const thumbWebp = thumbWebpPath(config, photoId, 'thumb');
    const mediumWebp = thumbWebpPath(config, photoId, 'medium');
    await generateDerivatives(sourcePath, {
      thumbPath: thumb,
      mediumPath: medium,
      thumbWebpPath: thumbWebp,
      mediumWebpPath: mediumWebp,
    });

    try {
      fs.renameSync(sourcePath, finalOriginal);
    } catch {
      fs.copyFileSync(sourcePath, finalOriginal);
      fs.unlinkSync(sourcePath);
    }

    const exif = await extractExif(finalOriginal);
    db.prepare('UPDATE photos SET filename = ?, exif_data = ? WHERE id = ?').run(
      `${photoId}.${ext}`,
      exif ? JSON.stringify(exif) : null,
      photoId
    );
  } catch (err) {
    if (decoded) safeUnlink(decoded);
    if (photoId) {
      db.prepare('DELETE FROM photos WHERE id = ?').run(photoId);
      safeUnlink(thumbPath(config, photoId, 'thumb'));
      safeUnlink(thumbPath(config, photoId, 'medium'));
      safeUnlink(thumbWebpPath(config, photoId, 'thumb'));
      safeUnlink(thumbWebpPath(config, photoId, 'medium'));
      if (finalOriginal) safeUnlink(finalOriginal);
    }
    throw err;
  }

  if (decoded) safeUnlink(filePath);
  return getPhoto(db, photoId);
}

export async function saveUploadedPhoto(db, config, albumId, file) {
  return savePhotoFromFile(db, config, albumId, file.path, file.originalname || 'photo.jpg');
}

export function deletePhoto(db, config, id) {
  const photo = getPhoto(db, id);
  if (!photo) return false;
  db.prepare('DELETE FROM photos WHERE id = ?').run(id);
  const ext = photo.mime ? extFromMime(photo.mime) : 'jpg';
  safeUnlink(originalPath(config, photo.albumId, id, ext));
  safeUnlink(thumbPath(config, id, 'thumb'));
  safeUnlink(thumbPath(config, id, 'medium'));
  safeUnlink(thumbWebpPath(config, id, 'thumb'));
  safeUnlink(thumbWebpPath(config, id, 'medium'));
  return true;
}
