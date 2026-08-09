import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import { makeConfig, makeApp, cleanup } from './helpers.js';
import { initDb } from '../src/db.js';
import { scanOnce, startImporter, getImportState } from '../src/services/importer.js';
import { fixtureJpeg, fixtureHeic } from './fixtures.js';

function makeImporterEnv(overrides = {}) {
  const config = makeConfig(overrides);
  const db = initDb(config);
  return { config, db };
}

function setupAlbumDir(config, title, files) {
  const dir = path.join(config.importDir, title);
  fs.mkdirSync(dir, { recursive: true });
  for (const f of files) fs.writeFileSync(path.join(dir, f), f === 'bad.jpg' ? 'not an image' : '');
}

test('scanOnce imports photos into a new album by folder name', async () => {
  const { config, db } = makeImporterEnv();
  const jpeg = await fixtureJpeg();
  const dir = path.join(config.importDir, '我的旅行');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'a.jpg'), jpeg);
  fs.writeFileSync(path.join(dir, 'b.jpg'), jpeg);

  await scanOnce(db, config);
  await scanOnce(db, config); // second pass: files are stable now

  const album = db.prepare('SELECT * FROM albums WHERE title = ?').get('我的旅行');
  assert.ok(album, 'album auto-created');
  const photos = db.prepare('SELECT * FROM photos WHERE album_id = ?').all(album.id);
  assert.equal(photos.length, 2);

  assert.ok(fs.existsSync(path.join(config.importDoneDir, '我的旅行', 'a.jpg')), 'archived copy exists');
  assert.ok(!fs.existsSync(path.join(dir, 'a.jpg')), 'source moved out of import dir');
  assert.ok(fs.existsSync(path.join(config.thumbsDir, `${photos[0].id}-thumb.webp`)), 'webp generated');

  const state = getImportState();
  assert.ok(state.results.some((r) => r.title === '我的旅行' && r.added === 2 && r.failed === 0));
  db.close();
  fs.rmSync(config.dataDir, { recursive: true, force: true });
});

test('existing album by title is reused', async () => {
  const { config, db } = makeImporterEnv();
  const jpeg = await fixtureJpeg();
  db.prepare("INSERT INTO albums (title) VALUES ('Trip')").run();
  const dir = path.join(config.importDir, 'Trip');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'a.jpg'), jpeg);

  await scanOnce(db, config);
  await scanOnce(db, config);

  const albums = db.prepare("SELECT * FROM albums WHERE title = 'Trip'").all();
  assert.equal(albums.length, 1, 'should reuse existing album, not duplicate');
  db.close();
  fs.rmSync(config.dataDir, { recursive: true, force: true });
});

test('done dir is excluded from scanning', async () => {
  const { config, db } = makeImporterEnv();
  fs.mkdirSync(config.importDoneDir, { recursive: true });
  fs.writeFileSync(path.join(config.importDoneDir, 'x.jpg'), 'x');

  await scanOnce(db, config);
  await scanOnce(db, config);

  const doneAlbum = db.prepare('SELECT * FROM albums WHERE title = ?').get('done');
  assert.equal(doneAlbum, undefined, 'done dir must not become an album');
  db.close();
  fs.rmSync(config.dataDir, { recursive: true, force: true });
});

test('unstable files are deferred until size is stable', async () => {
  const { config, db } = makeImporterEnv();
  const jpeg = await fixtureJpeg();
  const dir = path.join(config.importDir, 'Stable');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'grow.jpg');
  fs.writeFileSync(file, jpeg);

  await scanOnce(db, config); // first sight: records size, defers
  fs.writeFileSync(file, Buffer.concat([jpeg, Buffer.from('more-data')])); // size changes
  await scanOnce(db, config); // size changed: defer again
  await scanOnce(db, config); // stable now: import

  const photos = db.prepare("SELECT * FROM photos WHERE album_id = (SELECT id FROM albums WHERE title = 'Stable')").all();
  assert.equal(photos.length, 1);
  db.close();
  fs.rmSync(config.dataDir, { recursive: true, force: true });
});

test('invalid image is skipped, counted as failed, and done copy is cleaned up', async () => {
  const { config, db } = makeImporterEnv();
  const dir = path.join(config.importDir, 'Bad');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'bad.jpg'), 'not an image');

  await scanOnce(db, config);
  await scanOnce(db, config);

  const state = getImportState();
  const r = state.results.find((x) => x.title === 'Bad');
  assert.equal(r.added, 0);
  assert.equal(r.failed, 1);
  assert.ok(fs.existsSync(path.join(dir, 'bad.jpg')), 'failed file stays for retry');
  assert.ok(!fs.existsSync(path.join(config.importDoneDir, 'Bad', 'bad.jpg')), 'done copy removed on failure');
  db.close();
  fs.rmSync(config.dataDir, { recursive: true, force: true });
});

test('startImporter skips when disabled', () => {
  const { config, db } = makeImporterEnv({ importEnabled: false });
  const scheduled = startImporter({ db, config });
  assert.equal(scheduled, false, 'should not schedule when disabled');
  db.close();
  fs.rmSync(config.dataDir, { recursive: true, force: true });
});

test('admin import status endpoint requires auth and reports state', async () => {
  const app = makeApp();
  const unauth = await request(app).get('/api/admin/import/status');
  assert.equal(unauth.status, 401);

  const login = await request(app).post('/api/admin/auth/login').send({
    username: 'admin',
    password: 'test-password',
  });
  const cookie = login.headers['set-cookie'][0].split(';')[0];
  const res = await request(app).get('/api/admin/import/status').set('Cookie', cookie);
  assert.equal(res.status, 200);
  assert.equal(typeof res.body.enabled, 'boolean');
  assert.equal(typeof res.body.running, 'boolean');
  assert.ok(Array.isArray(res.body.results));
  cleanup(app, app.locals.config);
});

test('import results persist across an idle scan', async () => {
  const { config, db } = makeImporterEnv();
  const jpeg = await fixtureJpeg();
  const dir = path.join(config.importDir, 'Keep');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'a.jpg'), jpeg);

  await scanOnce(db, config);
  await scanOnce(db, config); // import completes, folder emptied
  await scanOnce(db, config); // idle scan, no folders left

  const state = getImportState();
  const r = state.results.find((x) => x.title === 'Keep');
  assert.ok(r, 'history survives idle scans');
  assert.equal(r.added, 1);
  db.close();
  fs.rmSync(config.dataDir, { recursive: true, force: true });
});

test('scanOnce records an error when the import dir is unreadable', async () => {
  const { config, db } = makeImporterEnv();
  fs.rmSync(config.importDir, { recursive: true, force: true });
  fs.writeFileSync(config.importDir, 'not a directory');

  await scanOnce(db, config);

  const state = getImportState();
  assert.ok(state.lastError, 'scan error is recorded');
  db.close();
  fs.rmSync(config.dataDir, { recursive: true, force: true });
});

test('scanOnce imports heic files and archives the original', async () => {
  const { config, db } = makeImporterEnv();
  const dir = path.join(config.importDir, 'HeicAlbum');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'a.heic'), fixtureHeic());

  await scanOnce(db, config);
  await scanOnce(db, config);

  const album = db.prepare("SELECT * FROM albums WHERE title = 'HeicAlbum'").get();
  assert.ok(album, 'album auto-created');
  const photos = db.prepare('SELECT * FROM photos WHERE album_id = ?').all(album.id);
  assert.equal(photos.length, 1);
  assert.equal(photos[0].mime, 'image/jpeg');

  assert.ok(fs.existsSync(path.join(config.importDoneDir, 'HeicAlbum', 'a.heic')), 'heic archived');
  assert.ok(!fs.existsSync(path.join(dir, 'a.heic')), 'heic source consumed');
  assert.ok(fs.existsSync(path.join(config.thumbsDir, `${photos[0].id}-thumb.webp`)), 'webp generated');
  assert.ok(
    fs.existsSync(path.join(config.uploadsDir, String(album.id), `${photos[0].id}.jpg`)),
    'jpeg original stored'
  );
  db.close();
  fs.rmSync(config.dataDir, { recursive: true, force: true });
});
