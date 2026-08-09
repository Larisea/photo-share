import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { makeApp, cleanup } from './helpers.js';

test('GET /health returns ok', async () => {
  const app = makeApp();
  const res = await request(app).get('/health');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { ok: true });
  cleanup(app, app.locals.config);
});

test('serves the frontend pages', async () => {
  const app = makeApp();
  for (const path of ['/', '/admin', '/album/1']) {
    const res = await request(app).get(path);
    assert.equal(res.status, 200, `expected 200 for ${path}`);
    assert.match(res.headers['content-type'], /text\/html/);
  }
  cleanup(app, app.locals.config);
});
