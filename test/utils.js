import request from 'supertest';

export async function adminCookie(app) {
  const res = await request(app).post('/api/admin/auth/login').send({
    username: 'admin',
    password: 'test-password',
  });
  return res.headers['set-cookie'][0].split(';')[0];
}

export async function createAlbum(app, cookie, fields = {}) {
  const res = await request(app)
    .post('/api/admin/albums')
    .set('Cookie', cookie)
    .send({ title: 'Album', ...fields });
  return res.body.album;
}

export async function uploadPhoto(app, cookie, albumId, name = 'photo.jpg') {
  const { fixtureJpeg } = await import('./fixtures.js');
  const jpeg = await fixtureJpeg();
  const res = await request(app)
    .post(`/api/admin/albums/${albumId}/photos`)
    .set('Cookie', cookie)
    .attach('photos', jpeg, name);
  return res.body.results[0].photo;
}
