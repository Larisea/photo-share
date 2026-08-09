import express from 'express';
import cookieParser from 'cookie-parser';
import { loadConfig } from './config.js';
import { initDb } from './db.js';
import { adminAuthRoutes } from './routes/admin-auth.js';
import { adminAlbumRoutes } from './routes/admin-albums.js';
import { adminPhotoRoutes } from './routes/admin-photos.js';
import { publicRoutes } from './routes/public.js';
import { fileRoutes } from './routes/files.js';

export function createApp(config = loadConfig()) {
  const app = express();
  app.locals.config = config;
  app.locals.db = initDb(config);

  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));
  app.use(cookieParser());

  app.get('/health', (req, res) => {
    res.json({ ok: true });
  });

  app.use('/api/admin/auth', adminAuthRoutes());
  app.use('/api/admin/albums', adminAlbumRoutes());
  app.use('/api/admin', adminPhotoRoutes());
  app.use('/api', publicRoutes());
  app.use('/files', fileRoutes());

  app.use('/api', (req, res) => {
    res.status(404).json({ error: 'not found' });
  });

  return app;
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('src/server.js')) {
  const config = loadConfig();
  const app = createApp(config);
  app.listen(config.port, () => {
    console.log(`SharePhotos listening on http://0.0.0.0:${config.port}`);
  });
}
