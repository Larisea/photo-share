import { Router } from 'express';
import bcrypt from 'bcryptjs';
import fs from 'node:fs';
import { listAlbums, getAlbum, getAlbumRaw } from '../services/albums.js';
import { listPhotos, normalizePhotoRow } from '../services/photos.js';
import { thumbWebpPath } from '../utils/fsx.js';
import {
  albumCookieName,
  albumCookieOptions,
  createAlbumToken,
  verifyAlbumToken,
} from '../auth.js';

function coverUrl(album) {
  if (!album.coverPhotoId) return null;
  return `/files/thumbs/${album.coverPhotoId}-thumb.jpg`;
}

function photoUrls(photo, config) {
  const thumbWebpExists = fs.existsSync(thumbWebpPath(config, photo.id, 'thumb'));
  const mediumWebpExists = fs.existsSync(thumbWebpPath(config, photo.id, 'medium'));
  return {
    thumb: `/files/thumbs/${photo.id}-thumb.jpg`,
    thumbWebp: thumbWebpExists ? `/files/thumbs/${photo.id}-thumb.webp` : undefined,
    medium: `/files/thumbs/${photo.id}-medium.jpg`,
    mediumWebp: mediumWebpExists ? `/files/thumbs/${photo.id}-medium.webp` : undefined,
    original: `/files/albums/${photo.albumId}/${photo.id}/original`,
  };
}

function albumToJson(album) {
  return {
    id: album.id,
    title: album.title,
    description: album.description,
    cover: coverUrl(album),
    hasPassword: album.hasPassword,
    photoCount: album.photoCount,
    createdAt: album.createdAt,
  };
}

export function publicRoutes() {
  const router = Router();

  router.get('/albums', (req, res) => {
    const albums = listAlbums(req.app.locals.db).map(albumToJson);
    res.json({ albums });
  });

  router.get('/albums/:id', (req, res) => {
    const id = Number(req.params.id);
    const album = getAlbum(req.app.locals.db, id);
    if (!album) return res.status(404).json({ error: 'not found' });

    const json = albumToJson(album);
    if (album.hasPassword) {
      const { sessionSecret } = req.app.locals.config;
      const authed = verifyAlbumToken(
        req.cookies?.[albumCookieName(id)],
        sessionSecret,
        id
      );
      json.locked = !authed;
    }
    res.json({ album: json });
  });

  router.post('/albums/:id/auth', (req, res) => {
    const id = Number(req.params.id);
    const album = getAlbum(req.app.locals.db, id);
    if (!album) return res.status(404).json({ error: 'not found' });
    const raw = getAlbumRaw(req.app.locals.db, id);
    if (!raw.access_password_hash) {
      return res.status(400).json({ error: 'album has no password' });
    }
    const { password } = req.body || {};
    if (typeof password !== 'string' || !bcrypt.compareSync(password, raw.access_password_hash)) {
      return res.status(401).json({ error: 'wrong password' });
    }
    res.cookie(
      albumCookieName(id),
      createAlbumToken(req.app.locals.config.sessionSecret, id),
      albumCookieOptions()
    );
    res.json({ ok: true });
  });

  router.get('/albums/:id/photos', (req, res) => {
    const id = Number(req.params.id);
    const album = getAlbum(req.app.locals.db, id);
    if (!album) return res.status(404).json({ error: 'not found' });

    if (album.hasPassword) {
      const { sessionSecret } = req.app.locals.config;
      const authed = verifyAlbumToken(req.cookies?.[albumCookieName(id)], sessionSecret, id);
      if (!authed) return res.status(403).json({ error: 'album is locked' });
    }

    const config = req.app.locals.config;
    const photos = listPhotos(req.app.locals.db, id).map((p) => ({ ...p, ...photoUrls(p, config) }));
    res.json({ photos });
  });

  return router;
}
