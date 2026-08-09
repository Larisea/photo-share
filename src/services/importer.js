import fs from 'node:fs';
import path from 'node:path';
import { savePhotoFromFile } from './photos.js';
import { createAlbum } from './albums.js';
import { mapLimit } from '../utils/concurrency.js';
import { safeUnlink } from '../utils/fsx.js';

const IMAGE_EXT = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.heic', '.heif'];
const TEMP_RE = /\.(part|tmp|partial|swp)$/i;

const state = {
  running: false,
  lastScanAt: null,
  lastError: null,
  results: [],
};

const sizes = new Map();

export function getImportState() {
  return { ...state, results: state.results.map((r) => ({ ...r })) };
}

export function startImporter({ db, config }) {
  if (!config.importEnabled) return false;
  const timer = setInterval(() => {
    scanOnce(db, config).catch((err) => {
      state.lastError = err?.message || String(err);
      console.error('[importer] scan failed:', err);
    });
  }, config.importInterval);
  timer.unref?.();
  return true;
}

function mergeResults(history, round) {
  const byTitle = new Map(history.map((r) => [r.title, { ...r }]));
  for (const r of round) {
    const prev = byTitle.get(r.title);
    if (prev) {
      prev.added += r.added;
      prev.failed += r.failed;
    } else {
      byTitle.set(r.title, { ...r });
    }
  }
  return [...byTitle.values()];
}

function isImageFile(name) {
  const lower = name.toLowerCase();
  if (lower.startsWith('.')) return false;
  if (TEMP_RE.test(lower)) return false;
  return IMAGE_EXT.some((ext) => lower.endsWith(ext));
}

function isStable(filePath) {
  try {
    const size = fs.statSync(filePath).size;
    const prev = sizes.get(filePath);
    if (prev === undefined) {
      sizes.set(filePath, size);
      return false;
    }
    if (prev !== size) {
      sizes.set(filePath, size);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function getOrCreateAlbum(db, title) {
  const trimmed = title.trim();
  const existing = db
    .prepare('SELECT * FROM albums WHERE title = ? ORDER BY id ASC LIMIT 1')
    .get(trimmed);
  if (existing) return existing;
  return createAlbum(db, { title: trimmed });
}

export async function scanOnce(db, config) {
  if (state.running) return;
  state.running = true;
  try {
    state.lastError = null;
    const results = [];
    const doneResolved = path.resolve(config.importDoneDir);
    const entries = fs
      .readdirSync(config.importDir, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .filter((e) => !e.name.startsWith('.'))
      .filter((e) => path.resolve(config.importDir, e.name) !== doneResolved);

    for (const entry of entries) {
      const title = entry.name;
      const dirPath = path.join(config.importDir, title);
      const files = fs
        .readdirSync(dirPath)
        .filter((f) => isImageFile(f) && fs.statSync(path.join(dirPath, f)).isFile());
      if (!files.length) continue;

      const album = getOrCreateAlbum(db, title);
      let added = 0;
      let failed = 0;
      await mapLimit(files, config.importConcurrency, async (file) => {
        const src = path.join(dirPath, file);
        if (!isStable(src)) return;
        try {
          const doneFileDir = path.join(config.importDoneDir, title);
          fs.mkdirSync(doneFileDir, { recursive: true });
          fs.copyFileSync(src, path.join(doneFileDir, file));
          await savePhotoFromFile(db, config, album.id, src, file);
          sizes.delete(src);
          added += 1;
        } catch {
          safeUnlink(path.join(config.importDoneDir, title, file));
          failed += 1;
        }
      });
      results.push({ title, added, failed });
    }
    state.results = mergeResults(state.results, results);
    state.lastScanAt = new Date().toISOString();
  } catch (err) {
    state.lastError = err?.message || String(err);
    console.error('[importer] scan failed:', err);
  } finally {
    state.running = false;
  }
}
