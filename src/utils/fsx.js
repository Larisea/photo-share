import fs from 'node:fs';
import path from 'node:path';

export function albumUploadDir(config, albumId) {
  return path.join(config.uploadsDir, String(albumId));
}

export function originalPath(config, albumId, photoId, ext) {
  return path.join(albumUploadDir(config, albumId), `${photoId}.${ext}`);
}

export function thumbPath(config, photoId, size) {
  return path.join(config.thumbsDir, `${photoId}-${size}.jpg`);
}

export function thumbWebpPath(config, photoId, size) {
  return path.join(config.thumbsDir, `${photoId}-${size}.webp`);
}

export function safeUnlink(filePath) {
  try {
    fs.unlinkSync(filePath);
  } catch {
    // ignore missing files
  }
}

export function removeAlbumFiles(config, albumId, photos) {
  for (const p of photos) {
    safeUnlink(thumbPath(config, p.id, 'thumb'));
    safeUnlink(thumbPath(config, p.id, 'medium'));
    safeUnlink(thumbWebpPath(config, p.id, 'thumb'));
    safeUnlink(thumbWebpPath(config, p.id, 'medium'));
  }
  try {
    fs.rmSync(albumUploadDir(config, albumId), { recursive: true, force: true });
  } catch {
    // ignore
  }
}
