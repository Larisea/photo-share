import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { makeApp, cleanup } from './helpers.js';

async function adminCookie(app) {
  const res = await request(app).post('/api/admin/auth/login').send({
    username: 'admin',
    password: 'test-password',
  });
  return res.headers['set-cookie'][0].split(';')[0];
}

test('admin album CRUD requires auth', async () => {
  const app = makeApp();
  const res = await request(app).post('/api/admin/albums').send({ title: 'X' });
  assert.equal(res.status, 401);
  cleanup(app, app.locals.config);
});

test('create, update, delete album', async () => {
  const app = makeApp();
  const cookie = await adminCookie(app);

  const create = await request(app)
    .post('/api/admin/albums')
    .set('Cookie', cookie)
    .send({ title: 'Wedding', description: 'Big day', accessPassword: 'secret123' });
  assert.equal(create.status, 201);
  const album = create.body.album;
  assert.equal(album.title, 'Wedding');
  assert.equal(album.hasPassword, true);
  assert.equal(album.photoCount, 0);

  const update = await request(app)
    .put(`/api/admin/albums/${album.id}`)
    .set('Cookie', cookie)
    .send({ title: 'Wedding 2026', description: 'Updated' });
  assert.equal(update.body.album.title, 'Wedding 2026');
  assert.equal(update.body.album.hasPassword, true);

  const clearPw = await request(app)
    .put(`/api/admin/albums/${album.id}`)
    .set('Cookie', cookie)
    .send({ accessPassword: '' });
  assert.equal(clearPw.body.album.hasPassword, false);

  const del = await request(app)
    .delete(`/api/admin/albums/${album.id}`)
    .set('Cookie', cookie);
  assert.equal(del.status, 200);
  assert.equal(del.body.ok, true);

  const gone = await request(app).get(`/api/admin/albums/${album.id}`).set('Cookie', cookie);
  assert.equal(gone.status, 404);
  cleanup(app, app.locals.config);
});

test('create album requires non-empty title', async () => {
  const app = makeApp();
  const cookie = await adminCookie(app);
  const res = await request(app)
    .post('/api/admin/albums')
    .set('Cookie', cookie)
    .send({ title: '  ' });
  assert.equal(res.status, 400);
  cleanup(app, app.locals.config);
});

test('password is stored hashed, not plaintext', async () => {
  const app = makeApp();
  const cookie = await adminCookie(app);
  const create = await request(app)
    .post('/api/admin/albums')
    .set('Cookie', cookie)
    .send({ title: 'Private', accessPassword: 's3cret' });
  const id = create.body.album.id;
  const row = app.locals.db.prepare('SELECT access_password_hash FROM albums WHERE id = ?').get(id);
  assert.ok(row.access_password_hash);
  assert.notEqual(row.access_password_hash, 's3cret');
  assert.ok(row.access_password_hash.startsWith('$2'));
  cleanup(app, app.locals.config);
});

test('list albums returns all with counts', async () => {
  const app = makeApp();
  const cookie = await adminCookie(app);
  await request(app)
    .post('/api/admin/albums')
    .set('Cookie', cookie)
    .send({ title: 'One' });
  await request(app)
    .post('/api/admin/albums')
    .set('Cookie', cookie)
    .send({ title: 'Two' });

  const res = await request(app).get('/api/admin/albums').set('Cookie', cookie);
  assert.equal(res.body.albums.length, 2);
  cleanup(app, app.locals.config);
});
