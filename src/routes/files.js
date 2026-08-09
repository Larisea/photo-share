import { Router } from 'express';
import fs from 'node:fs';
import { getPhoto } from '../services/photos.js';
import { getAlbumRaw } from '../services/albums.js';
import { albumCookieName, verifyAlbumToken } from '../auth.js';
import { originalPath, thumbPath, thumbWebpPath } from '../utils/fsx.js';
import { extFromMime } from '../utils/image.js';

const THUMB_RE = /^(\d+)-(thumb|medium)\.(jpg|webp)$/;

function canAccess(db, config, req, photoId) {
  const photo = getPhoto(db, photoId);
  if (!photo) return { photo: null, allowed: false };
  const album = getAlbumRaw(db, photo.albumId);
  if (album?.access_password_hash) {
    const allowed = verifyAlbumToken(
      req.cookies?.[albumCookieName(photo.albumId)],
      config.sessionSecret,
      photo.albumId
    );
    return { photo, allowed };
  }
  return { photo, allowed: true };
}

export function fileRoutes() {
  const router = Router();

  router.get('/thumbs/:filename', (req, res) => {
    const m = THUMB_RE.exec(req.params.filename);
    if (!m) return res.status(404).json({ error: 'not found' });
    const photoId = Number(m[1]);
    const size = m[2];
    const format = m[3];

    const { photo, allowed } = canAccess(req.app.locals.db, req.app.locals.config, req, photoId);
    if (!photo) return res.status(404).json({ error: 'not found' });
    if (!allowed) return res.status(403).json({ error: 'locked' });

    const config = req.app.locals.config;
    const filePath = format === 'webp' ? thumbWebpPath(config, photoId, size) : thumbPath(config, photoId, size);
    if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'not found' });
    res.set('Content-Type', format === 'webp' ? 'image/webp' : 'image/jpeg');
    res.set('Cache-Control', 'public, max-age=86400');
    res.sendFile(filePath);
  });

  router.get('/albums/:albumId/:photoId/original', (req, res) => {
    const albumId = Number(req.params.albumId);
    const photoId = Number(req.params.photoId);
    if (!Number.isInteger(albumId) || !Number.isInteger(photoId)) {
      return res.status(404).json({ error: 'not found' });
    }

    const db = req.app.locals.db;
    const config = req.app.locals.config;
    const photo = getPhoto(db, photoId);
    if (!photo || photo.albumId !== albumId) return res.status(404).json({ error: 'not found' });

    const { allowed } = canAccess(db, config, req, photoId);
    if (!allowed) return res.status(403).json({ error: 'locked' });

    const ext = extFromMime(photo.mime);
    const filePath = originalPath(config, albumId, photoId, ext);
    if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'not found' });

    const safeName = (photo.originalName || 'photo.jpg').replace(/[^\w.\- ()（）]/g, '_');
    res.set('Content-Type', photo.mime || 'application/octet-stream');
    res.set('Content-Disposition', `attachment; filename="${safeName}"; filename*=UTF-8''${encodeURIComponent(safeName)}`);
    res.sendFile(filePath);
  });

  return router;
}
