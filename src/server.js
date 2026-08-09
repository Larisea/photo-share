import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cookieParser from 'cookie-parser';
import { loadConfig, ROOT_DIR } from './config.js';
import { initDb } from './db.js';
import { adminAuthRoutes } from './routes/admin-auth.js';
import { adminAlbumRoutes } from './routes/admin-albums.js';
import { adminPhotoRoutes } from './routes/admin-photos.js';
import { adminImportRoutes } from './routes/admin-import.js';
import { publicRoutes } from './routes/public.js';
import { fileRoutes } from './routes/files.js';
import { startImporter } from './services/importer.js';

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
  app.use('/api/admin', adminImportRoutes());
  app.use('/api', publicRoutes());
  app.use('/files', fileRoutes());

  const publicDir = path.join(ROOT_DIR, 'public');
  app.use(express.static(publicDir, { index: false }));

  app.get('/album/:id', (req, res) => {
    res.sendFile(path.join(publicDir, 'album.html'));
  });
  app.get('/admin', (req, res) => {
    res.sendFile(path.join(publicDir, 'admin.html'));
  });
  app.get('/', (req, res) => {
    res.sendFile(path.join(publicDir, 'index.html'));
  });

  app.use('/api', (req, res) => {
    res.status(404).json({ error: 'not found' });
  });

  app.use((req, res) => {
    res.status(404).send('Not Found');
  });

  return app;
}

const isMain =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const config = loadConfig();
  const app = createApp(config);
  app.listen(config.port, () => {
    console.log(`SharePhotos listening on http://0.0.0.0:${config.port}`);
  });
  startImporter({ db: app.locals.db, config });
}
