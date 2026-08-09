import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/server.js';
import { loadConfig } from '../src/config.js';
import { rmSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

export function makeConfig(overrides = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'sharephotos-test-'));
  const config = loadConfig({
    ADMIN_USERNAME: 'admin',
    ADMIN_PASSWORD: 'test-password',
    SESSION_SECRET: 'a-very-long-test-secret-1234567890',
    DATA_DIR: dir,
    PORT: '0',
  });
  return { ...config, ...overrides };
}

export function makeApp(overrides = {}) {
  const config = makeConfig(overrides);
  return createApp(config);
}

export function cleanup(app, config) {
  app.locals.db.close();
  rmSync(config.dataDir, { recursive: true, force: true });
}

test('GET /health returns ok', async () => {
  const app = makeApp();
  const res = await request(app).get('/health');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { ok: true });
  cleanup(app, app.locals.config);
});
