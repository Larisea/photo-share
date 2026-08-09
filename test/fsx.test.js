import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { thumbWebpPath, removeAlbumFiles } from '../src/utils/fsx.js';

test('thumbWebpPath builds webp derivative path', () => {
  const config = { thumbsDir: '/data/thumbs' };
  assert.equal(thumbWebpPath(config, 7, 'medium'), path.join('/data/thumbs', '7-medium.webp'));
  assert.equal(thumbWebpPath(config, 7, 'thumb'), path.join('/data/thumbs', '7-thumb.webp'));
});

test('removeAlbumFiles removes jpeg and webp derivatives', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fsx-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const thumbs = path.join(dir, 'thumbs');
  const albumDir = path.join(dir, 'uploads', '3');
  fs.mkdirSync(thumbs, { recursive: true });
  fs.mkdirSync(albumDir, { recursive: true });
  const config = { uploadsDir: path.join(dir, 'uploads'), thumbsDir: thumbs };

  for (const n of ['7-thumb.jpg', '7-medium.jpg', '7-thumb.webp', '7-medium.webp']) {
    fs.writeFileSync(path.join(thumbs, n), 'x');
  }

  removeAlbumFiles(config, 3, [{ id: 7 }]);

  for (const n of ['7-thumb.jpg', '7-medium.jpg', '7-thumb.webp', '7-medium.webp']) {
    assert.ok(!fs.existsSync(path.join(thumbs, n)), `${n} should be removed`);
  }
  assert.ok(!fs.existsSync(albumDir), 'album dir removed');
});
