import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import fs from 'node:fs';
import path from 'node:path';
import { makeApp, cleanup } from './helpers.js';
import { fixtureJpeg, fixtureHeic } from './fixtures.js';

async function adminCookie(app) {
  const res = await request(app).post('/api/admin/auth/login').send({
    username: 'admin',
    password: 'test-password',
  });
  return res.headers['set-cookie'][0].split(';')[0];
}

async function createAlbum(app, cookie, title = 'Album') {
  const res = await request(app)
    .post('/api/admin/albums')
    .set('Cookie', cookie)
    .send({ title });
  return res.body.album;
}

test('upload photos to an album', async () => {
  const app = makeApp();
  const cookie = await adminCookie(app);
  const album = await createAlbum(app, cookie);
  const jpeg = await fixtureJpeg();

  const res = await request(app)
    .post(`/api/admin/albums/${album.id}/photos`)
    .set('Cookie', cookie)
    .attach('photos', jpeg, 'photo.jpg')
    .attach('photos', jpeg, 'photo2.jpg');

  assert.equal(res.status, 201);
  assert.equal(res.body.results.length, 2);
  assert.ok(res.body.results.every((r) => r.ok));
  assert.equal(res.body.results[0].photo.width, 200);
  assert.equal(res.body.results[0].photo.height, 150);

  const photos = app.locals.db
    .prepare('SELECT * FROM photos WHERE album_id = ?')
    .all(album.id);
  assert.equal(photos.length, 2);
  assert.equal(photos[0].filename, '1.jpg');

  const config = app.locals.config;
  assert.ok(fs.existsSync(path.join(config.uploadsDir, String(album.id), '1.jpg')));
  assert.ok(fs.existsSync(path.join(config.thumbsDir, '1-thumb.jpg')));
  assert.ok(fs.existsSync(path.join(config.thumbsDir, '1-medium.jpg')));
  cleanup(app, config);
});

test('upload stores EXIF metadata', async () => {
  const app = makeApp();
  const cookie = await adminCookie(app);
  const album = await createAlbum(app, cookie);
  const jpeg = await fixtureJpeg();

  const res = await request(app)
    .post(`/api/admin/albums/${album.id}/photos`)
    .set('Cookie', cookie)
    .attach('photos', jpeg, 'photo.jpg');

  const photo = res.body.results[0].photo;
  assert.ok(photo.exif, 'expected exif data');
  assert.ok(photo.exif.camera.includes('TestCam'));
  assert.ok(photo.exif.camera.includes('ModelX'));
  assert.ok(photo.exif.dateTaken);
  cleanup(app, app.locals.config);
});

test('non-image upload is rejected', async () => {
  const app = makeApp();
  const cookie = await adminCookie(app);
  const album = await createAlbum(app, cookie);

  const res = await request(app)
    .post(`/api/admin/albums/${album.id}/photos`)
    .set('Cookie', cookie)
    .attach('photos', Buffer.from('not an image'), 'fake.jpg');
  assert.equal(res.status, 400);
  assert.equal(res.body.results[0].ok, false);
  cleanup(app, app.locals.config);
});

test('upload to nonexistent album returns 404', async () => {
  const app = makeApp();
  const cookie = await adminCookie(app);
  const jpeg = await fixtureJpeg();
  const res = await request(app)
    .post('/api/admin/albums/9999/photos')
    .set('Cookie', cookie)
    .attach('photos', jpeg, 'p.jpg');
  assert.equal(res.status, 404);
  cleanup(app, app.locals.config);
});

test('delete photo removes files and db row', async () => {
  const app = makeApp();
  const cookie = await adminCookie(app);
  const album = await createAlbum(app, cookie);
  const jpeg = await fixtureJpeg();
  const up = await request(app)
    .post(`/api/admin/albums/${album.id}/photos`)
    .set('Cookie', cookie)
    .attach('photos', jpeg, 'photo.jpg');
  const photo = up.body.results[0].photo;
  const config = app.locals.config;

  const del = await request(app)
    .delete(`/api/admin/photos/${photo.id}`)
    .set('Cookie', cookie);
  assert.equal(del.status, 200);

  const row = app.locals.db.prepare('SELECT * FROM photos WHERE id = ?').get(photo.id);
  assert.equal(row, undefined);
  assert.ok(!fs.existsSync(path.join(config.uploadsDir, String(album.id), '1.jpg')));
  assert.ok(!fs.existsSync(path.join(config.thumbsDir, '1-thumb.jpg')));
  cleanup(app, config);
});

test('upload produces webp derivatives and delete removes them', async () => {
  const app = makeApp();
  const cookie = await adminCookie(app);
  const album = await createAlbum(app, cookie);
  const jpeg = await fixtureJpeg();
  const config = app.locals.config;

  const up = await request(app)
    .post(`/api/admin/albums/${album.id}/photos`)
    .set('Cookie', cookie)
    .attach('photos', jpeg, 'photo.jpg');
  assert.equal(up.status, 201);
  assert.ok(up.body.results[0].ok);

  assert.ok(fs.existsSync(path.join(config.thumbsDir, '1-thumb.webp')));
  assert.ok(fs.existsSync(path.join(config.thumbsDir, '1-medium.webp')));
  assert.ok(fs.existsSync(path.join(config.thumbsDir, '1-thumb.jpg')));

  await request(app)
    .delete(`/api/admin/photos/${up.body.results[0].photo.id}`)
    .set('Cookie', cookie);

  assert.ok(!fs.existsSync(path.join(config.thumbsDir, '1-thumb.webp')));
  assert.ok(!fs.existsSync(path.join(config.thumbsDir, '1-medium.webp')));
  cleanup(app, config);
});

test('savePhotoFromFile imports a photo from an on-disk path', async () => {
  const app = makeApp();
  const cookie = await adminCookie(app);
  const album = await createAlbum(app, cookie);
  const jpeg = await fixtureJpeg();
  const src = path.join(app.locals.config.tmpDir, 'disk-import.jpg');
  fs.writeFileSync(src, jpeg);

  const { savePhotoFromFile } = await import('../src/services/photos.js');
  const photo = await savePhotoFromFile(app.locals.db, app.locals.config, album.id, src, 'disk.jpg');

  assert.equal(photo.originalName, 'disk.jpg');
  assert.equal(photo.albumId, album.id);
  assert.ok(!fs.existsSync(src), 'source file should be moved out');
  assert.ok(fs.existsSync(path.join(app.locals.config.thumbsDir, `${photo.id}-thumb.webp`)));
  cleanup(app, app.locals.config);
});

test('upload of a heic file converts to a jpeg original with derivatives', async () => {
  const app = makeApp();
  const cookie = await adminCookie(app);
  const album = await createAlbum(app, cookie, 'HEIC Album');
  const config = app.locals.config;

  const up = await request(app)
    .post(`/api/admin/albums/${album.id}/photos`)
    .set('Cookie', cookie)
    .attach('photos', fixtureHeic(), 'photo.heic');
  assert.equal(up.status, 201);
  assert.ok(up.body.results[0].ok);

  const photo = up.body.results[0].photo;
  assert.equal(photo.mime, 'image/jpeg');
  assert.equal(photo.originalName, 'photo.jpg');
  assert.ok(!photo.exif, 'fixture has no exif');

  assert.ok(fs.existsSync(path.join(config.thumbsDir, `${photo.id}-thumb.jpg`)));
  assert.ok(fs.existsSync(path.join(config.thumbsDir, `${photo.id}-thumb.webp`)));
  assert.ok(fs.existsSync(path.join(config.thumbsDir, `${photo.id}-medium.jpg`)));
  assert.ok(
    fs.existsSync(path.join(config.uploadsDir, String(album.id), `${photo.id}.jpg`)),
    'jpeg original stored'
  );
  cleanup(app, config);
});
