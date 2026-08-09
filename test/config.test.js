import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../src/config.js';

function cfg(overrides = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sharephotos-config-'));
  const config = loadConfig({
    ADMIN_USERNAME: 'admin',
    ADMIN_PASSWORD: 'pw',
    SESSION_SECRET: 'a-very-long-test-secret-1234567890',
    DATA_DIR: dir,
    ...overrides,
  });
  return { config, dir };
}

test('import config defaults', () => {
  const { config, dir } = cfg();
  assert.ok(config.importDir.endsWith(path.join('import')));
  assert.ok(config.importDoneDir.endsWith(path.join('import', 'done')));
  assert.equal(config.importInterval, 3000);
  assert.equal(config.importConcurrency, 2);
  assert.equal(config.importEnabled, true);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('import config honors env overrides', () => {
  const { config, dir } = cfg({
    IMPORT_INTERVAL: '1000',
    IMPORT_CONCURRENCY: '4',
    IMPORT_ENABLED: 'false',
  });
  assert.equal(config.importInterval, 1000);
  assert.equal(config.importConcurrency, 4);
  assert.equal(config.importEnabled, false);
  fs.rmSync(dir, { recursive: true, force: true });
});
