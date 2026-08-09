import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import { makeApp, cleanup } from './helpers.js';
import { adminCookie, createAlbum, uploadPhoto } from './utils.js';

test('public album list and detail for open album', async () => {
  const app = makeApp();
  const cookie = await adminCookie(app);
  const album = await createAlbum(app, cookie, { title: 'Public Trip', description: 'Summer' });
  const photo = await uploadPhoto(app, cookie, album.id);

  const list = await request(app).get('/api/albums');
  assert.equal(list.status, 200);
  assert.equal(list.body.albums.length, 1);
  assert.equal(list.body.albums[0].title, 'Public Trip');
  assert.equal(list.body.albums[0].hasPassword, false);

  const detail = await request(app).get(`/api/albums/${album.id}`);
  assert.equal(detail.status, 200);
  assert.equal(detail.body.album.locked, undefined);
  assert.equal(detail.body.album.photoCount, 1);

  const photos = await request(app).get(`/api/albums/${album.id}/photos`);
  assert.equal(photos.status, 200);
  assert.equal(photos.body.photos.length, 1);
  assert.ok(photos.body.photos[0].thumb.startsWith('/files/thumbs/'));
  assert.ok(photos.body.photos[0].original.includes(`/albums/${album.id}/${photo.id}/original`));
  cleanup(app, app.locals.config);
});

test('password album is locked until password provided', async () => {
  const app = makeApp();
  const cookie = await adminCookie(app);
  const album = await createAlbum(app, cookie, { title: 'Private', accessPassword: 'secret' });
  await uploadPhoto(app, cookie, album.id);

  const detail = await request(app).get(`/api/albums/${album.id}`);
  assert.equal(detail.status, 200);
  assert.equal(detail.body.album.hasPassword, true);
  assert.equal(detail.body.album.locked, true);

  const lockedPhotos = await request(app).get(`/api/albums/${album.id}/photos`);
  assert.equal(lockedPhotos.status, 403);

  const wrong = await request(app)
    .post(`/api/albums/${album.id}/auth`)
    .send({ password: 'nope' });
  assert.equal(wrong.status, 401);

  const auth = await request(app)
    .post(`/api/albums/${album.id}/auth`)
    .send({ password: 'secret' });
  assert.equal(auth.status, 200);
  const albumCookie = auth.headers['set-cookie'][0].split(';')[0];
  assert.ok(albumCookie.startsWith(`sp_album_${album.id}=`));

  const unlocked = await request(app)
    .get(`/api/albums/${album.id}/photos`)
    .set('Cookie', albumCookie);
  assert.equal(unlocked.status, 200);
  assert.equal(unlocked.body.photos.length, 1);

  const detail2 = await request(app)
    .get(`/api/albums/${album.id}`)
    .set('Cookie', albumCookie);
  assert.equal(detail2.body.album.locked, false);
  cleanup(app, app.locals.config);
});

test('album cookie from one album does not unlock another', async () => {
  const app = makeApp();
  const cookie = await adminCookie(app);
  const a = await createAlbum(app, cookie, { title: 'A', accessPassword: 'aaa' });
  const b = await createAlbum(app, cookie, { title: 'B', accessPassword: 'bbb' });

  const auth = await request(app).post(`/api/albums/${a.id}/auth`).send({ password: 'aaa' });
  const cookieA = auth.headers['set-cookie'][0].split(';')[0];

  const locked = await request(app).get(`/api/albums/${b.id}/photos`).set('Cookie', cookieA);
  assert.equal(locked.status, 403);
  cleanup(app, app.locals.config);
});

test('nonexistent album returns 404', async () => {
  const app = makeApp();
  const res = await request(app).get('/api/albums/9999');
  assert.equal(res.status, 404);
  cleanup(app, app.locals.config);
});

test('photo list exposes webp derivative urls', async () => {
  const app = makeApp();
  const cookie = await adminCookie(app);
  const album = await createAlbum(app, cookie, { title: 'WebP URLs' });
  const photo = await uploadPhoto(app, cookie, album.id);

  const res = await request(app).get(`/api/albums/${album.id}/photos`);
  const p = res.body.photos[0];
  assert.ok(p.thumbWebp.includes(`/files/thumbs/${photo.id}-thumb.webp`));
  assert.ok(p.mediumWebp.includes(`/files/thumbs/${photo.id}-medium.webp`));
  cleanup(app, app.locals.config);
});

test('photo list omits webp urls when webp derivatives are missing', async () => {
  const app = makeApp();
  const cookie = await adminCookie(app);
  const album = await createAlbum(app, cookie, { title: 'Legacy' });
  const photo = await uploadPhoto(app, cookie, album.id);
  const config = app.locals.config;

  fs.unlinkSync(path.join(config.thumbsDir, `${photo.id}-thumb.webp`));
  fs.unlinkSync(path.join(config.thumbsDir, `${photo.id}-medium.webp`));

  const res = await request(app).get(`/api/albums/${album.id}/photos`);
  const p = res.body.photos[0];
  assert.equal(p.thumbWebp, undefined);
  assert.equal(p.mediumWebp, undefined);
  assert.ok(p.thumb.startsWith('/files/thumbs/'));
  cleanup(app, config);
});
