import { Router } from 'express';
import { requireAdmin } from '../auth.js';
import {
  createAlbum,
  getAlbum,
  listAlbums,
  updateAlbum,
  setAlbumCover,
  deleteAlbum,
} from '../services/albums.js';
import { removeAlbumFiles } from '../utils/fsx.js';

export function adminAlbumRoutes() {
  const router = Router();
  router.use(requireAdmin);

  router.get('/', (req, res) => {
    res.json({ albums: listAlbums(req.app.locals.db) });
  });

  router.post('/', (req, res) => {
    const { title, description, accessPassword } = req.body || {};
    if (!title || typeof title !== 'string' || !title.trim()) {
      return res.status(400).json({ error: 'title is required' });
    }
    const album = createAlbum(req.app.locals.db, {
      title: title.trim(),
      description: (description || '').trim(),
      accessPassword: accessPassword || null,
    });
    res.status(201).json({ album });
  });

  router.put('/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(404).json({ error: 'not found' });
    const { title, description, accessPassword } = req.body || {};
    if (title !== undefined && (typeof title !== 'string' || !title.trim())) {
      return res.status(400).json({ error: 'title cannot be empty' });
    }
    const album = updateAlbum(req.app.locals.db, id, {
      title: title?.trim(),
      description: description === undefined ? undefined : description.trim(),
      accessPassword,
    });
    if (!album) return res.status(404).json({ error: 'not found' });
    res.json({ album });
  });

  router.delete('/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(404).json({ error: 'not found' });
    const photos = deleteAlbum(req.app.locals.db, req.app.locals.config, id);
    if (!photos) return res.status(404).json({ error: 'not found' });
    removeAlbumFiles(req.app.locals.config, id, photos);
    res.json({ ok: true });
  });

  router.put('/:id/cover', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(404).json({ error: 'not found' });
    const photoId = req.body?.photoId ?? null;
    try {
      const album = setAlbumCover(req.app.locals.db, id, photoId);
      if (!album) return res.status(404).json({ error: 'not found' });
      res.json({ album });
    } catch (err) {
      res.status(err.status || 400).json({ error: err.message });
    }
  });

  router.get('/:id', (req, res) => {
    const id = Number(req.params.id);
    const album = getAlbum(req.app.locals.db, id);
    if (!album) return res.status(404).json({ error: 'not found' });
    res.json({ album });
  });

  return router;
}
