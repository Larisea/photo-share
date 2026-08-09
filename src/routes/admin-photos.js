import { Router } from 'express';
import crypto from 'node:crypto';
import multer from 'multer';
import path from 'node:path';
import { requireAdmin } from '../auth.js';
import { saveUploadedPhoto, deletePhoto } from '../services/photos.js';
import { getAlbum } from '../services/albums.js';
import { safeUnlink } from '../utils/fsx.js';
import { mapLimit } from '../utils/concurrency.js';

const MAX_FILE_SIZE = 200 * 1024 * 1024;

function makeStorage(config) {
  return multer.diskStorage({
    destination: (req, file, cb) => cb(null, config.tmpDir),
    filename: (req, file, cb) =>
      cb(null, `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${path.extname(file.originalname || '')}`),
  });
}

export function adminPhotoRoutes() {
  const router = Router();
  router.use(requireAdmin);

  const upload = (config) =>
    multer({ storage: makeStorage(config), limits: { fileSize: MAX_FILE_SIZE } });

  router.post('/albums/:id/photos', (req, res) => {
    const albumId = Number(req.params.id);
    if (!Number.isInteger(albumId)) return res.status(404).json({ error: 'not found' });
    if (!getAlbum(req.app.locals.db, albumId)) {
      return res.status(404).json({ error: 'album not found' });
    }
    const config = req.app.locals.config;
    upload(config).array('photos', 50)(req, res, async (err) => {
      if (err) {
        return res.status(400).json({ error: `upload failed: ${err.message}` });
      }
      const files = req.files || [];
      const { db, config: cfg } = req.app.locals;
      const results = await mapLimit(files, cfg.uploadConcurrency, async (file) => {
        try {
          const photo = await saveUploadedPhoto(db, cfg, albumId, file);
          return { ok: true, photo };
        } catch (e) {
          safeUnlink(file.path);
          return { ok: false, error: e.message || 'failed' };
        }
      });
      const failed = results.filter((r) => !r.ok).length;
      if (failed && failed === results.length) {
        return res.status(400).json({ results });
      }
      res.status(failed ? 207 : 201).json({ results });
    });
  });

  router.delete('/photos/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(404).json({ error: 'not found' });
    const ok = deletePhoto(req.app.locals.db, req.app.locals.config, id);
    if (!ok) return res.status(404).json({ error: 'not found' });
    res.json({ ok: true });
  });

  return router;
}
