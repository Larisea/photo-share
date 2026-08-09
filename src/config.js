import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import dotenv from 'dotenv';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '..');

dotenv.config({ path: path.join(ROOT_DIR, '.env') });

export function loadConfig(env = process.env) {
  const dataDir = path.resolve(ROOT_DIR, env.DATA_DIR || 'data');

  const config = {
    port: parseInt(env.PORT || '3000', 10),
    adminUsername: env.ADMIN_USERNAME || 'admin',
    adminPassword: env.ADMIN_PASSWORD || '',
    sessionSecret: env.SESSION_SECRET || '',
    dataDir,
    uploadsDir: path.join(dataDir, 'uploads'),
    thumbsDir: path.join(dataDir, 'thumbs'),
    tmpDir: path.join(dataDir, 'tmp'),
    dbPath: path.join(dataDir, 'app.db'),
    uploadConcurrency: parseInt(env.UPLOAD_CONCURRENCY || '2', 10),
    importDir: path.join(dataDir, 'import'),
    importDoneDir: path.join(dataDir, 'import', 'done'),
    importInterval: parseInt(env.IMPORT_INTERVAL || '3000', 10),
    importConcurrency: parseInt(env.IMPORT_CONCURRENCY || '2', 10),
    importEnabled: env.IMPORT_ENABLED !== 'false',
  };

  if (!config.adminPassword) {
    throw new Error('ADMIN_PASSWORD is required in environment');
  }
  if (!config.sessionSecret || config.sessionSecret.length < 16) {
    throw new Error('SESSION_SECRET is required and must be at least 16 characters');
  }

  for (const dir of [config.uploadsDir, config.thumbsDir, config.tmpDir, config.importDir]) {
    fs.mkdirSync(dir, { recursive: true });
  }

  return config;
}
