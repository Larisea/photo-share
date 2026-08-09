import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { makeApp, cleanup } from './helpers.js';
import { adminCookie, createAlbum, uploadPhoto } from './utils.js';

test('thumbnails and original download for open album', async () => {
  const app = makeApp();
  const cookie = await adminCookie(app);
  const album = await createAlbum(app, cookie, { title: 'Open' });
  const photo = await uploadPhoto(app, cookie, album.id, 'my photo.jpg');

  const thumb = await request(app).get(`/files/thumbs/${photo.id}-thumb.jpg`);
  assert.equal(thumb.status, 200);
  assert.equal(thumb.headers['content-type'], 'image/jpeg');

  const medium = await request(app).get(`/files/thumbs/${photo.id}-medium.jpg`);
  assert.equal(medium.status, 200);

  const orig = await request(app).get(`/files/albums/${album.id}/${photo.id}/original`);
  assert.equal(orig.status, 200);
  assert.ok(orig.headers['content-disposition'].includes('attachment'));
  assert.ok(orig.headers['content-disposition'].includes('my photo.jpg'));
  cleanup(app, app.locals.config);
});

test('path traversal and bad filenames are rejected', async () => {
  const app = makeApp();
  const bad = await request(app).get('/files/thumbs/..%2f..%2fapp.db');
  assert.equal(bad.status, 404);
  const notMatch = await request(app).get('/files/thumbs/abc-thumb.jpg');
  assert.equal(notMatch.status, 404);
  const missing = await request(app).get('/files/thumbs/999-thumb.jpg');
  assert.equal(missing.status, 404);
  cleanup(app, app.locals.config);
});

test('password album files are protected', async () => {
  const app = makeApp();
  const cookie = await adminCookie(app);
  const album = await createAlbum(app, cookie, { title: 'Private', accessPassword: 'pw' });
  const photo = await uploadPhoto(app, cookie, album.id);

  const thumb = await request(app).get(`/files/thumbs/${photo.id}-thumb.jpg`);
  assert.equal(thumb.status, 403);

  const orig = await request(app).get(`/files/albums/${album.id}/${photo.id}/original`);
  assert.equal(orig.status, 403);

  const auth = await request(app).post(`/api/albums/${album.id}/auth`).send({ password: 'pw' });
  const albumCookie = auth.headers['set-cookie'][0].split(';')[0];

  const thumbOk = await request(app)
    .get(`/files/thumbs/${photo.id}-thumb.jpg`)
    .set('Cookie', albumCookie);
  assert.equal(thumbOk.status, 200);

  const origOk = await request(app)
    .get(`/files/albums/${album.id}/${photo.id}/original`)
    .set('Cookie', albumCookie);
  assert.equal(origOk.status, 200);
  cleanup(app, app.locals.config);
});

test('webp thumbnails are served with correct content type', async () => {
  const app = makeApp();
  const cookie = await adminCookie(app);
  const album = await createAlbum(app, cookie, { title: 'WebP' });
  const photo = await uploadPhoto(app, cookie, album.id);

  const thumbWebp = await request(app).get(`/files/thumbs/${photo.id}-thumb.webp`);
  assert.equal(thumbWebp.status, 200);
  assert.equal(thumbWebp.headers['content-type'], 'image/webp');

  const mediumWebp = await request(app).get(`/files/thumbs/${photo.id}-medium.webp`);
  assert.equal(mediumWebp.status, 200);
  assert.equal(mediumWebp.headers['content-type'], 'image/webp');

  const stillJpg = await request(app).get(`/files/thumbs/${photo.id}-thumb.jpg`);
  assert.equal(stillJpg.status, 200);
  assert.equal(stillJpg.headers['content-type'], 'image/jpeg');
  cleanup(app, app.locals.config);
});
