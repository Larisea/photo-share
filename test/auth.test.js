import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { makeApp, cleanup } from './helpers.js';
import { createSessionToken, verifySessionToken } from '../src/auth.js';

async function login(app, username = 'admin', password = 'test-password') {
  return request(app).post('/api/admin/auth/login').send({ username, password });
}

test('login with correct credentials returns cookie', async () => {
  const app = makeApp();
  const res = await login(app);
  assert.equal(res.status, 200);
  assert.ok(res.headers['set-cookie'][0].startsWith('sp_session='));
  cleanup(app, app.locals.config);
});

test('login with wrong password returns 401', async () => {
  const app = makeApp();
  const res = await login(app, 'admin', 'wrong');
  assert.equal(res.status, 401);
  cleanup(app, app.locals.config);
});

test('login is rate limited after 10 attempts', async () => {
  const app = makeApp();
  let status = 0;
  for (let i = 0; i < 12; i++) {
    const res = await login(app, 'admin', 'wrong');
    status = res.status;
  }
  assert.equal(status, 429);
  cleanup(app, app.locals.config);
});

test('authenticated /me works, unauthenticated /me returns 401', async () => {
  const app = makeApp();
  const unauth = await request(app).get('/api/admin/auth/me');
  assert.equal(unauth.status, 401);

  const loginRes = await login(app);
  const cookie = loginRes.headers['set-cookie'][0].split(';')[0];
  const me = await request(app).get('/api/admin/auth/me').set('Cookie', cookie);
  assert.equal(me.status, 200);
  assert.equal(me.body.username, 'admin');
  cleanup(app, app.locals.config);
});

test('tampered session token is rejected', async () => {
  const app = makeApp();
  const token = createSessionToken('a-very-long-test-secret-1234567890');
  assert.equal(
    verifySessionToken(token + 'x', 'a-very-long-test-secret-1234567890'),
    false
  );
  assert.equal(verifySessionToken('bogus.token', 'a-very-long-test-secret-1234567890'), false);
  assert.equal(verifySessionToken('', 'a-very-long-test-secret-1234567890'), false);

  const expired = Buffer.from(JSON.stringify({ exp: Date.now() - 1000 })).toString('base64url');
  assert.equal(
    verifySessionToken(`${expired}.x`, 'a-very-long-test-secret-1234567890'),
    false
  );
  cleanup(app, app.locals.config);
});

test('logout clears session cookie', async () => {
  const app = makeApp();
  const loginRes = await login(app);
  const cookie = loginRes.headers['set-cookie'][0].split(';')[0];
  const logout = await request(app).post('/api/admin/auth/logout').set('Cookie', cookie);
  assert.equal(logout.status, 200);
  assert.ok(/sp_session=;/.test(logout.headers['set-cookie'][0]));
  cleanup(app, app.locals.config);
});
