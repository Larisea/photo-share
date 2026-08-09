import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { generateDerivatives } from '../src/utils/image.js';
import { fixtureJpeg } from './fixtures.js';

test('generateDerivatives creates jpeg and webp variants', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'img-test-'));
  const jpeg = await fixtureJpeg(false);
  const src = path.join(dir, 'src.jpg');
  fs.writeFileSync(src, jpeg);

  const paths = {
    thumbPath: path.join(dir, 't.jpg'),
    mediumPath: path.join(dir, 'm.jpg'),
    thumbWebpPath: path.join(dir, 't.webp'),
    mediumWebpPath: path.join(dir, 'm.webp'),
  };
  await generateDerivatives(src, paths);

  for (const [key, p] of Object.entries(paths)) {
    assert.ok(fs.existsSync(p), `${key} should exist`);
  }
  fs.rmSync(dir, { recursive: true, force: true });
});

test('generateDerivatives keeps jpeg when webp encode fails', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'img-test-'));
  const jpeg = await fixtureJpeg(false);
  const src = path.join(dir, 'src.jpg');
  fs.writeFileSync(src, jpeg);
  const block = path.join(dir, 'webp-block');
  fs.mkdirSync(block);

  const paths = {
    thumbPath: path.join(dir, 't.jpg'),
    mediumPath: path.join(dir, 'm.jpg'),
    thumbWebpPath: block,
    mediumWebpPath: block,
  };
  await generateDerivatives(src, paths);

  assert.ok(fs.existsSync(paths.thumbPath), 'jpeg thumb still created');
  assert.ok(fs.existsSync(paths.mediumPath), 'jpeg medium still created');
  fs.rmSync(dir, { recursive: true, force: true });
});
