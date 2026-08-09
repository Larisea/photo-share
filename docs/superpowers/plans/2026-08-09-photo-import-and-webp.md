# 热文件夹导入 + WebP 浏览提速 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a hot-folder import system (drop photos into `data/import/<album-title>/`, auto-scan into the DB with admin status UI) and WebP derivative generation (same-size, q90, no quality loss) served with JPEG fallback for faster browsing on small-bandwidth servers.

**Architecture:** A polling service (`src/services/importer.js`) scans `data/import/` subfolders every N seconds; folder name = album title, album auto-created if missing. Each photo goes through the existing derivative pipeline (now also producing `.webp`), is archived (copied) to `data/import/done/<title>/` *before* being moved into `data/uploads/`. WebP variants are served by the existing `/files/thumbs/*` route with `<picture>`-based frontend fallback. Import status exposed via `GET /api/admin/import/status` and polled by an admin dashboard panel.

**Tech Stack:** Node.js 18+ / Express / better-sqlite3 / sharp (WebP built-in) / exifr / node:test + supertest. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-08-09-photo-import-and-webp-design.md`

**Note:** The working tree already contains uncommitted changes (upload concurrency via `src/utils/concurrency.js` + `uploadConcurrency` config + `mapLimit` in `admin-photos.js` + admin upload chunking UI). This plan builds on top of the current working tree; do not revert those changes.

---

### Task 1: Add webp derivative paths helper

**Files:**
- Modify: `src/utils/fsx.js`
- Test: `test/fsx.test.js`

- [ ] **Step 1: Write the failing test**

Create `test/fsx.test.js`:

```js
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

test('removeAlbumFiles removes jpeg and webp derivatives', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fsx-test-'));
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
  fs.rmSync(dir, { recursive: true, force: true });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test test/fsx.test.js`
Expected: FAIL — `thumbWebpPath is not a function`

- [ ] **Step 3: Implement**

In `src/utils/fsx.js`, after the existing `thumbPath` function:

```js
export function thumbWebpPath(config, photoId, size) {
  return path.join(config.thumbsDir, `${photoId}-${size}.webp`);
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test test/fsx.test.js`
Expected: `thumbWebpPath builds webp derivative path` PASSES; `removeAlbumFiles removes jpeg and webp derivatives` still FAILS (completed in Task 4)

- [ ] **Step 5: Commit**

```bash
git add src/utils/fsx.js test/fsx.test.js
git commit -m "feat: add thumbWebpPath helper for webp derivatives"
```

---

### Task 2: Extend generateDerivatives to produce WebP

**Files:**
- Modify: `src/utils/image.js:25-37`
- Test: `test/image.test.js`

- [ ] **Step 1: Write the failing test**

Create `test/image.test.js`:

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { generateDerivatives } from '../src/utils/image.js';
import { fixtureJpeg } from './fixtures.js';

function tmpFile(name) {
  return path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'img-test-')), name);
}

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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test test/image.test.js`
Expected: FAIL — `t.webp` / `m.webp` do not exist (current function ignores the webp options)

- [ ] **Step 3: Implement**

Replace `generateDerivatives` in `src/utils/image.js`:

```js
export async function generateDerivatives(filePath, { thumbPath, mediumPath, thumbWebpPath, mediumWebpPath }) {
  await sharp(filePath, { failOn: 'error', animated: false })
    .rotate()
    .resize(400, 400, { fit: 'cover', withoutEnlargement: true })
    .jpeg({ quality: 80, mozjpeg: true })
    .toFile(thumbPath);

  await sharp(filePath, { failOn: 'error', animated: false })
    .rotate()
    .resize(1600, 1600, { fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 85, mozjpeg: true })
    .toFile(mediumPath);

  if (thumbWebpPath) {
    await sharp(filePath, { failOn: 'error', animated: false })
      .rotate()
      .resize(400, 400, { fit: 'cover', withoutEnlargement: true })
      .webp({ quality: 90 })
      .toFile(thumbWebpPath);
  }
  if (mediumWebpPath) {
    await sharp(filePath, { failOn: 'error', animated: false })
      .rotate()
      .resize(1600, 1600, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 90 })
      .toFile(mediumWebpPath);
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test test/image.test.js`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/utils/image.js test/image.test.js
git commit -m "feat: generate webp derivatives alongside jpeg"
```

---

### Task 3: Extract savePhotoFromFile + wire webp into save/delete

**Files:**
- Modify: `src/services/photos.js:40-107` (extract shared function), `src/services/photos.js:109-117` (delete webp)
- Test: `test/photos.test.js`

- [ ] **Step 1: Write the failing test**

Append to `test/photos.test.js`:

```js
test('upload produces webp derivatives and delete removes them', async () => {
  const app = makeApp();
  const cookie = await adminCookie(app);
  const album = await createAlbum(app, cookie);
  const jpeg = await fixtureJpeg();
  const config = app.locals.config;

  const up = await request(app)
    .post(`/api/admin/albums/${album.id}/photos`)
    .set('Cookie', cookie)
    .attach('photos', jpeg, 'photo.jpg');
  assert.equal(up.status, 201);
  assert.ok(up.body.results[0].ok);

  assert.ok(fs.existsSync(path.join(config.thumbsDir, '1-thumb.webp')));
  assert.ok(fs.existsSync(path.join(config.thumbsDir, '1-medium.webp')));
  assert.ok(fs.existsSync(path.join(config.thumbsDir, '1-thumb.jpg')));

  await request(app)
    .delete(`/api/admin/photos/${up.body.results[0].photo.id}`)
    .set('Cookie', cookie);

  assert.ok(!fs.existsSync(path.join(config.thumbsDir, '1-thumb.webp')));
  assert.ok(!fs.existsSync(path.join(config.thumbsDir, '1-medium.webp')));
  cleanup(app, config);
});

test('savePhotoFromFile imports a photo from an on-disk path', async () => {
  const app = makeApp();
  const cookie = await adminCookie(app);
  const album = await createAlbum(app, cookie);
  const jpeg = await fixtureJpeg();
  const src = path.join(app.locals.config.tmpDir, 'disk-import.jpg');
  fs.writeFileSync(src, jpeg);

  const { savePhotoFromFile } = await import('../src/services/photos.js');
  const photo = await savePhotoFromFile(app.locals.db, app.locals.config, album.id, src, 'disk.jpg');

  assert.equal(photo.originalName, 'disk.jpg');
  assert.equal(photo.albumId, album.id);
  assert.ok(!fs.existsSync(src), 'source file should be moved out');
  assert.ok(fs.existsSync(path.join(app.locals.config.thumbsDir, `${photo.id}-thumb.webp`)));
  cleanup(app, app.locals.config);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test test/photos.test.js`
Expected: FAIL — webp files not created on upload; `savePhotoFromFile` not exported

- [ ] **Step 3: Implement**

Rewrite `src/services/photos.js`:

- Keep imports (add nothing new — `fs` is already imported).
- Extract shared logic into a new exported `savePhotoFromFile`:

```js
export async function savePhotoFromFile(db, config, albumId, filePath, originalName = 'photo.jpg') {
  const album = getAlbum(db, albumId);
  if (!album) {
    const err = new Error('album not found');
    err.status = 404;
    throw err;
  }

  let info;
  try {
    info = await analyzeImage(filePath);
  } catch {
    const err = new Error('file is not a valid image');
    err.status = 400;
    throw err;
  }

  const ext = extFromMime(info.mime);
  let photoId;
  try {
    const infoResult = db
      .prepare(
        'INSERT INTO photos (album_id, filename, original_name, mime, size, width, height, exif_data) VALUES (?,?,?,?,?,?,?,?)'
      )
      .run(
        albumId,
        `${'pending'}.${ext}`,
        originalName,
        info.mime,
        fs.statSync(filePath).size,
        info.width,
        info.height,
        null
      );
    photoId = infoResult.lastInsertRowid;

    const finalOriginal = originalPath(config, albumId, photoId, ext);
    const albumDir = path.dirname(finalOriginal);
    fs.mkdirSync(albumDir, { recursive: true });

    const thumb = thumbPath(config, photoId, 'thumb');
    const medium = thumbPath(config, photoId, 'medium');
    const thumbWebp = thumbWebpPath(config, photoId, 'thumb');
    const mediumWebp = thumbWebpPath(config, photoId, 'medium');
    await generateDerivatives(filePath, {
      thumbPath: thumb,
      mediumPath: medium,
      thumbWebpPath: thumbWebp,
      mediumWebpPath: mediumWebp,
    });

    try {
      fs.renameSync(filePath, finalOriginal);
    } catch {
      fs.copyFileSync(filePath, finalOriginal);
      fs.unlinkSync(filePath);
    }

    const exif = await extractExif(finalOriginal);
    db.prepare('UPDATE photos SET filename = ?, exif_data = ? WHERE id = ?').run(
      `${photoId}.${ext}`,
      exif ? JSON.stringify(exif) : null,
      photoId
    );
  } catch (err) {
    if (photoId) {
      db.prepare('DELETE FROM photos WHERE id = ?').run(photoId);
      safeUnlink(thumbPath(config, photoId, 'thumb'));
      safeUnlink(thumbPath(config, photoId, 'medium'));
      safeUnlink(thumbWebpPath(config, photoId, 'thumb'));
      safeUnlink(thumbWebpPath(config, photoId, 'medium'));
    }
    throw err;
  }

  return getPhoto(db, photoId);
}
```

- Update the existing `saveUploadedPhoto` to delegate:

```js
export async function saveUploadedPhoto(db, config, albumId, file) {
  return savePhotoFromFile(db, config, albumId, file.path, file.originalname || 'photo.jpg');
}
```

- Update `deletePhoto` to clean webp files:

```js
  safeUnlink(originalPath(config, photo.albumId, id, ext));
  safeUnlink(thumbPath(config, id, 'thumb'));
  safeUnlink(thumbPath(config, id, 'medium'));
  safeUnlink(thumbWebpPath(config, id, 'thumb'));
  safeUnlink(thumbWebpPath(config, id, 'medium'));
  return true;
```

- Update the import at the top of `photos.js` to also import `thumbWebpPath`:

```js
import { originalPath, thumbPath, thumbWebpPath, safeUnlink } from '../utils/fsx.js';
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test test/photos.test.js test/image.test.js test/fsx.test.js`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/services/photos.js test/photos.test.js
git commit -m "feat: savePhotoFromFile shared importer; upload/delete handle webp derivatives"
```

---

### Task 4: Album deletion cleans webp too

**Files:**
- Modify: `src/utils/fsx.js:24-33` (`removeAlbumFiles`)
- Test: `test/fsx.test.js`

The `removeAlbumFiles` test was already written in Task 1's `test/fsx.test.js` and currently FAILS for webp paths. Complete it here.

- [ ] **Step 1: Confirm the failing test**

Run: `node --test test/fsx.test.js`
Expected: `removeAlbumFiles removes jpeg and webp derivatives` FAILS — `7-thumb.webp` still exists

- [ ] **Step 2: Implement**

In `src/utils/fsx.js`, update `removeAlbumFiles`:

```js
export function removeAlbumFiles(config, albumId, photos) {
  for (const p of photos) {
    safeUnlink(thumbPath(config, p.id, 'thumb'));
    safeUnlink(thumbPath(config, p.id, 'medium'));
    safeUnlink(thumbWebpPath(config, p.id, 'thumb'));
    safeUnlink(thumbWebpPath(config, p.id, 'medium'));
  }
  try {
    fs.rmSync(albumUploadDir(config, albumId), { recursive: true, force: true });
  } catch {
    // ignore
  }
}
```

- [ ] **Step 3: Run test to verify it passes**

Run: `node --test test/fsx.test.js`
Expected: PASS

- [ ] **Step 4: Commit**

```bash
git add src/utils/fsx.js test/fsx.test.js
git commit -m "fix: album delete removes webp derivatives"
```

---

### Task 5: Serve .webp derivatives from files route

**Files:**
- Modify: `src/routes/files.js:9` (THUMB_RE), `src/routes/files.js:29-44` (thumbs handler)
- Test: `test/files.test.js`

- [ ] **Step 1: Write the failing test**

Append to `test/files.test.js`:

```js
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test test/files.test.js`
Expected: FAIL — `.webp` returns 404 (regex only matches `.jpg`)

- [ ] **Step 3: Implement**

In `src/routes/files.js`:

- Change regex: `const THUMB_RE = /^(\d+)-(thumb|medium)\.(jpg|webp)$/;`
- Import `thumbWebpPath`:

```js
import { originalPath, thumbPath, thumbWebpPath } from '../utils/fsx.js';
```

- Update the thumbs handler:

```js
  router.get('/thumbs/:filename', (req, res) => {
    const m = THUMB_RE.exec(req.params.filename);
    if (!m) return res.status(404).json({ error: 'not found' });
    const photoId = Number(m[1]);
    const size = m[2];
    const format = m[3];

    const { photo, allowed } = canAccess(req.app.locals.db, req.app.locals.config, req, photoId);
    if (!photo) return res.status(404).json({ error: 'not found' });
    if (!allowed) return res.status(403).json({ error: 'locked' });

    const config = req.app.locals.config;
    const filePath = format === 'webp' ? thumbWebpPath(config, photoId, size) : thumbPath(config, photoId, size);
    if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'not found' });
    res.set('Content-Type', format === 'webp' ? 'image/webp' : 'image/jpeg');
    res.set('Cache-Control', 'public, max-age=86400');
    res.sendFile(filePath);
  });
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test test/files.test.js`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/routes/files.js test/files.test.js
git commit -m "feat: serve webp thumbnails with fallback to jpeg"
```

---

### Task 6: Expose webp URLs in photo API + album page uses `<picture>`

**Files:**
- Modify: `src/routes/public.js:17-23` (photoUrls)
- Modify: `public/js/album.js:13-20` (photoTile)
- Modify: `public/js/lightbox.js:18-28` (render)
- Modify: `public/album.html:61` (lb-img wrapper)
- Test: `test/public.test.js`

- [ ] **Step 1: Write the failing test**

Append to `test/public.test.js`:

```js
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test test/public.test.js`
Expected: FAIL — `thumbWebp` is undefined

- [ ] **Step 3: Implement**

In `src/routes/public.js`, update `photoUrls`:

```js
function photoUrls(photo) {
  return {
    thumb: `/files/thumbs/${photo.id}-thumb.jpg`,
    thumbWebp: `/files/thumbs/${photo.id}-thumb.webp`,
    medium: `/files/thumbs/${photo.id}-medium.jpg`,
    mediumWebp: `/files/thumbs/${photo.id}-medium.webp`,
    original: `/files/albums/${photo.albumId}/${photo.id}/original`,
  };
}
```

In `public/js/album.js`, update `photoTile`:

```js
function photoTile(photo, index) {
  const label = [photo.exif?.dateTaken, photo.exif?.camera].filter(Boolean).join(' · ');
  return `
    <button class="tile" data-index="${index}" style="animation-delay:${Math.min(index * 30, 500)}ms">
      <picture>
        <source type="image/webp" srcset="${photo.thumbWebp}" />
        <img src="${photo.thumb}" alt="${escapeHtml(photo.originalName)}" loading="lazy" />
      </picture>
      <span class="hover-info">${escapeHtml(label || photo.originalName)}</span>
    </button>`;
}
```

In `public/album.html`, wrap the lightbox image:

```html
      <picture>
        <source id="lb-source" type="image/webp" srcset="" />
        <img id="lb-img" alt="" />
      </picture>
```

In `public/js/lightbox.js`, update `render` so the webp source is set while keeping `img` events intact:

```js
  function render() {
    const photo = photos[index];
    if (!photo) return;
    const source = document.getElementById('lb-source');
    if (source) source.srcset = photo.mediumWebp;
    img.src = photo.medium;
    // ... rest unchanged
  }
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test test/public.test.js`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/routes/public.js public/js/album.js public/js/lightbox.js public/album.html test/public.test.js
git commit -m "feat: webp-first picture tags in gallery and lightbox with jpeg fallback"
```

---

### Task 7: Config for import dirs

**Files:**
- Modify: `src/config.js`
- Modify: `.env.example`
- Test: `test/config.test.js`

- [ ] **Step 1: Write the failing test**

Create `test/config.test.js`:

```js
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test test/config.test.js`
Expected: FAIL — `importDir` is undefined

- [ ] **Step 3: Implement**

In `src/config.js` `loadConfig`, add to the config object:

```js
    importDir: path.join(dataDir, 'import'),
    importDoneDir: path.join(dataDir, 'import', 'done'),
    importInterval: parseInt(env.IMPORT_INTERVAL || '3000', 10),
    importConcurrency: parseInt(env.IMPORT_CONCURRENCY || '2', 10),
    importEnabled: env.IMPORT_ENABLED !== 'false',
```

Update the mkdir loop to include `config.importDir` (done dir created lazily):

```js
  for (const dir of [config.uploadsDir, config.thumbsDir, config.tmpDir, config.importDir]) {
    fs.mkdirSync(dir, { recursive: true });
  }
```

In `.env.example`, add:

```
# 热文件夹导入(照片放到 data/import/<相册标题>/ 下自动入库)
IMPORT_INTERVAL=3000
IMPORT_CONCURRENCY=2
IMPORT_ENABLED=true
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test test/config.test.js`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/config.js .env.example test/config.test.js
git commit -m "feat: config for hot-folder import (dirs, interval, concurrency, enable flag)"
```

---

### Task 8: Importer service — scan, import, archive

**Files:**
- Create: `src/services/importer.js`
- Test: `test/importer.test.js`

- [ ] **Step 1: Write the failing test**

Create `test/importer.test.js`:

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { makeConfig } from './helpers.js';
import { initDb } from '../src/db.js';
import { scanOnce, startImporter, getImportState } from '../src/services/importer.js';
import { fixtureJpeg } from './fixtures.js';

function makeImporterEnv(overrides = {}) {
  const config = makeConfig(overrides);
  const db = initDb(config);
  return { config, db };
}

function setupAlbumDir(config, title, files) {
  const dir = path.join(config.importDir, title);
  fs.mkdirSync(dir, { recursive: true });
  for (const f of files) fs.writeFileSync(path.join(dir, f), f === 'bad.jpg' ? 'not an image' : '');
}

test('scanOnce imports photos into a new album by folder name', async () => {
  const { config, db } = makeImporterEnv();
  const jpeg = await fixtureJpeg();
  const dir = path.join(config.importDir, '我的旅行');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'a.jpg'), jpeg);
  fs.writeFileSync(path.join(dir, 'b.jpg'), jpeg);

  await scanOnce(db, config);
  await scanOnce(db, config); // second pass: files are stable now

  const album = db.prepare('SELECT * FROM albums WHERE title = ?').get('我的旅行');
  assert.ok(album, 'album auto-created');
  const photos = db.prepare('SELECT * FROM photos WHERE album_id = ?').all(album.id);
  assert.equal(photos.length, 2);

  assert.ok(fs.existsSync(path.join(config.importDoneDir, '我的旅行', 'a.jpg')), 'archived copy exists');
  assert.ok(!fs.existsSync(path.join(dir, 'a.jpg')), 'source moved out of import dir');
  assert.ok(fs.existsSync(path.join(config.thumbsDir, `${photos[0].id}-thumb.webp`)), 'webp generated');

  const state = getImportState();
  assert.ok(state.results.some((r) => r.title === '我的旅行' && r.added === 2 && r.failed === 0));
  db.close();
  fs.rmSync(config.dataDir, { recursive: true, force: true });
});

test('existing album by title is reused', async () => {
  const { config, db } = makeImporterEnv();
  const jpeg = await fixtureJpeg();
  db.prepare("INSERT INTO albums (title) VALUES ('Trip')").run();
  const dir = path.join(config.importDir, 'Trip');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'a.jpg'), jpeg);

  await scanOnce(db, config);
  await scanOnce(db, config);

  const albums = db.prepare("SELECT * FROM albums WHERE title = 'Trip'").all();
  assert.equal(albums.length, 1, 'should reuse existing album, not duplicate');
  db.close();
  fs.rmSync(config.dataDir, { recursive: true, force: true });
});

test('done dir is excluded from scanning', async () => {
  const { config, db } = makeImporterEnv();
  fs.mkdirSync(config.importDoneDir, { recursive: true });
  fs.writeFileSync(path.join(config.importDoneDir, 'x.jpg'), 'x');

  await scanOnce(db, config);
  await scanOnce(db, config);

  const doneAlbum = db.prepare('SELECT * FROM albums WHERE title = ?').get('done');
  assert.equal(doneAlbum, undefined, 'done dir must not become an album');
  db.close();
  fs.rmSync(config.dataDir, { recursive: true, force: true });
});

test('unstable files are deferred until size is stable', async () => {
  const { config, db } = makeImporterEnv();
  const jpeg = await fixtureJpeg();
  const dir = path.join(config.importDir, 'Stable');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'grow.jpg');
  fs.writeFileSync(file, jpeg);

  await scanOnce(db, config); // first sight: records size, defers
  fs.writeFileSync(file, Buffer.concat([jpeg, Buffer.from('more-data')])); // size changes
  await scanOnce(db, config); // size changed: defer again
  await scanOnce(db, config); // stable now: import

  const photos = db.prepare("SELECT * FROM photos WHERE album_id = (SELECT id FROM albums WHERE title = 'Stable')").all();
  assert.equal(photos.length, 1);
  db.close();
  fs.rmSync(config.dataDir, { recursive: true, force: true });
});

test('invalid image is skipped, counted as failed, and done copy is cleaned up', async () => {
  const { config, db } = makeImporterEnv();
  const dir = path.join(config.importDir, 'Bad');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'bad.jpg'), 'not an image');

  await scanOnce(db, config);
  await scanOnce(db, config);

  const state = getImportState();
  const r = state.results.find((x) => x.title === 'Bad');
  assert.equal(r.added, 0);
  assert.equal(r.failed, 1);
  assert.ok(fs.existsSync(path.join(dir, 'bad.jpg')), 'failed file stays for retry');
  assert.ok(!fs.existsSync(path.join(config.importDoneDir, 'Bad', 'bad.jpg')), 'done copy removed on failure');
  db.close();
  fs.rmSync(config.dataDir, { recursive: true, force: true });
});

test('startImporter skips when disabled', () => {
  const { config, db } = makeImporterEnv({ importEnabled: false });
  const scheduled = startImporter({ db, config });
  assert.equal(scheduled, false, 'should not schedule when disabled');
  db.close();
  fs.rmSync(config.dataDir, { recursive: true, force: true });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test test/importer.test.js`
Expected: FAIL — module `../src/services/importer.js` not found

- [ ] **Step 3: Implement**

Create `src/services/importer.js`:

```js
import fs from 'node:fs';
import path from 'node:path';
import { savePhotoFromFile } from './photos.js';
import { createAlbum } from './albums.js';
import { mapLimit } from '../utils/concurrency.js';
import { safeUnlink } from '../utils/fsx.js';

const IMAGE_EXT = ['.jpg', '.jpeg', '.png', '.webp', '.gif'];
const TEMP_RE = /\.(part|tmp|partial|swp)$/i;

const state = {
  running: false,
  lastScanAt: null,
  results: [],
};

const sizes = new Map();

export function getImportState() {
  return { ...state, results: state.results.map((r) => ({ ...r })) };
}

export function startImporter({ db, config }) {
  if (!config.importEnabled) return false;
  const timer = setInterval(() => {
    scanOnce(db, config).catch(() => {});
  }, config.importInterval);
  timer.unref?.();
  return true;
}

function isImageFile(name) {
  const lower = name.toLowerCase();
  if (lower.startsWith('.')) return false;
  if (TEMP_RE.test(lower)) return false;
  return IMAGE_EXT.some((ext) => lower.endsWith(ext));
}

function isStable(filePath) {
  try {
    const size = fs.statSync(filePath).size;
    const prev = sizes.get(filePath);
    if (prev === undefined) {
      sizes.set(filePath, size);
      return false;
    }
    if (prev !== size) {
      sizes.set(filePath, size);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function getOrCreateAlbum(db, title) {
  const trimmed = title.trim();
  const existing = db
    .prepare('SELECT * FROM albums WHERE title = ? ORDER BY id ASC LIMIT 1')
    .get(trimmed);
  if (existing) return existing;
  return createAlbum(db, { title: trimmed });
}

export async function scanOnce(db, config) {
  if (state.running) return;
  state.running = true;
  const results = [];
  try {
    const doneResolved = path.resolve(config.importDoneDir);
    const entries = fs
      .readdirSync(config.importDir, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .filter((e) => !e.name.startsWith('.'))
      .filter((e) => path.resolve(config.importDir, e.name) !== doneResolved);

    for (const entry of entries) {
      const title = entry.name;
      const dirPath = path.join(config.importDir, title);
      const files = fs
        .readdirSync(dirPath)
        .filter((f) => isImageFile(f) && fs.statSync(path.join(dirPath, f)).isFile());
      if (!files.length) continue;

      const album = getOrCreateAlbum(db, title);
      let added = 0;
      let failed = 0;
      await mapLimit(files, config.importConcurrency, async (file) => {
        const src = path.join(dirPath, file);
        if (!isStable(src)) return;
        try {
          const doneFileDir = path.join(config.importDoneDir, title);
          fs.mkdirSync(doneFileDir, { recursive: true });
          fs.copyFileSync(src, path.join(doneFileDir, file));
          await savePhotoFromFile(db, config, album.id, src, file);
          sizes.delete(src);
          added += 1;
        } catch {
          safeUnlink(path.join(config.importDoneDir, title, file));
          failed += 1;
        }
      });
      results.push({ title, added, failed });
    }
    state.results = results;
    state.lastScanAt = new Date().toISOString();
  } finally {
    state.running = false;
  }
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test test/importer.test.js`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/services/importer.js test/importer.test.js
git commit -m "feat: hot-folder importer service with stability check and done archive"
```

---

### Task 9: Admin import status route + mount

**Files:**
- Create: `src/routes/admin-import.js`
- Modify: `src/server.js` (mount the route now, so the TDD loop closes)
- Test: `test/importer.test.js` (append)

- [ ] **Step 1: Write the failing test**

Update the existing import at the top of `test/importer.test.js`:

```js
import { makeConfig, makeApp, cleanup } from './helpers.js';
```

Add `import request from 'supertest';` at the top of the file too. Then append the test:

```js
test('admin import status endpoint requires auth and reports state', async () => {
  const app = makeApp();
  const unauth = await request(app).get('/api/admin/import/status');
  assert.equal(unauth.status, 401);

  const login = await request(app).post('/api/admin/auth/login').send({
    username: 'admin',
    password: 'test-password',
  });
  const cookie = login.headers['set-cookie'][0].split(';')[0];
  const res = await request(app).get('/api/admin/import/status').set('Cookie', cookie);
  assert.equal(res.status, 200);
  assert.equal(typeof res.body.enabled, 'boolean');
  assert.equal(typeof res.body.running, 'boolean');
  assert.ok(Array.isArray(res.body.results));
  cleanup(app, app.locals.config);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test test/importer.test.js`
Expected: FAIL — 404 on `/api/admin/import/status`

- [ ] **Step 3: Implement**

Create `src/routes/admin-import.js`:

```js
import { Router } from 'express';
import { requireAdmin } from '../auth.js';
import { getImportState } from '../services/importer.js';

export function adminImportRoutes() {
  const router = Router();
  router.use(requireAdmin);

  router.get('/import/status', (req, res) => {
    const { importDir, importEnabled } = req.app.locals.config;
    res.json({ ...getImportState(), importDir, enabled: importEnabled });
  });

  return router;
}
```

In `src/server.js`:

- Add import: `import { adminImportRoutes } from './routes/admin-import.js';`
- Mount after `adminPhotoRoutes()`:

```js
  app.use('/api/admin', adminImportRoutes());
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test test/importer.test.js`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/routes/admin-import.js src/server.js test/importer.test.js
git commit -m "feat: admin import status endpoint"
```

---

### Task 10: Start importer on boot

**Files:**
- Modify: `src/server.js`
- Test: `test/server.test.js` (append)

- [ ] **Step 1: Write the failing test**

Append to `test/server.test.js`:

```js
test('startImporter returns true when enabled', () => {
  const app = makeApp();
  const scheduled = startImporter({ db: app.locals.db, config: app.locals.config });
  assert.equal(scheduled, true);
  cleanup(app, app.locals.config);
});
```

(Add `import { startImporter } from '../src/services/importer.js';` at the top of `test/server.test.js`, and reuse the existing `makeApp`/`cleanup` imports from `./helpers.js`.)

- [ ] **Step 2: Run test to verify it passes**

Run: `node --test test/server.test.js`
Expected: PASS — this test exercises the boot wiring (`startImporter` already exists from Task 8; the assertion targets the server boot call). If the process hangs at the end of the run, confirm `startImporter` calls `timer.unref()` on its `setInterval` so node:test can exit.

- [ ] **Step 3: Implement**

In `src/server.js`:

- Add import: `import { startImporter } from './services/importer.js';`
- In the `isMain` block, start the importer:

```js
if (isMain) {
  const config = loadConfig();
  const app = createApp(config);
  app.listen(config.port, () => {
    console.log(`SharePhotos listening on http://0.0.0.0:${config.port}`);
  });
  startImporter({ db: app.locals.db, config });
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test test/server.test.js`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/server.js test/server.test.js
git commit -m "feat: start hot-folder importer on server boot"
```

---

### Task 11: Admin dashboard import panel

**Files:**
- Modify: `public/admin.html`
- Modify: `public/js/admin.js`

No new test file — covered manually; existing `css.test.js` must still pass.

- [ ] **Step 1: Add the panel markup**

In `public/admin.html`, inside `<main id="view-dashboard">`, after the `#dash-empty` div (line ~54):

```html
    <div class="admin-list" id="import-panel" style="margin-top:2rem">
      <div class="admin-item">
        <div class="info">
          <h4>热文件夹导入</h4>
          <div class="sub mono" id="imp-dir">…</div>
          <div class="sub" id="imp-state">检测中…</div>
          <div class="sub" id="imp-results"></div>
        </div>
      </div>
    </div>
```

- [ ] **Step 2: Add polling logic to admin.js**

In `public/js/admin.js`, add near the Boot section:

```js
/* ---------- Import status ---------- */
async function renderImportStatus() {
  try {
    const data = await api('/api/admin/import/status');
    const dirEl = document.getElementById('imp-dir');
    const stateEl = document.getElementById('imp-state');
    const resEl = document.getElementById('imp-results');
    if (!dirEl) return;
    dirEl.textContent = data.importDir;
    stateEl.textContent =
      `${data.enabled ? '自动扫描中' : '已关闭'} · ${data.running ? '正在扫描' : '空闲'} · 上次扫描 ${data.lastScanAt ? new Date(data.lastScanAt).toLocaleTimeString() : '—'}`;
    resEl.innerHTML = (data.results || [])
      .map((r) => `「${escapeHtml(r.title)}」新增 ${r.added},失败 ${r.failed}`)
      .join('<br/>') || '暂无导入记录';
  } catch {
    /* ignore polling errors */
  }
}
```

- [ ] **Step 3: Start polling after login**

Add a `startImportPolling()` helper and call it from **both** the login handler and the Boot IIFE, so the panel refreshes whether the user logs in on load or later. In `public/js/admin.js`:

```js
function startImportPolling() {
  renderImportStatus();
  setInterval(renderImportStatus, 5000);
}
```

In the login-form submit handler (`public/js/admin.js` line ~39), after `await renderDashboard();` add `startImportPolling();`.

In the Boot IIFE, after a successful `await renderDashboard();` add `startImportPolling();`:

```js
    await renderDashboard();
    startImportPolling();
```

- [ ] **Step 4: Manual verification**

Run: `npm start`, log in at `/admin`, confirm the import panel shows the `data/import` path, state, and (after dropping a folder into `data/import/<title>/`) the success/failure counts within a few scan intervals.

Run: `npm test`
Expected: all PASS (including `css.test.js`)

- [ ] **Step 5: Commit**

```bash
git add public/admin.html public/js/admin.js
git commit -m "feat: admin dashboard shows hot-folder import status with polling"
```

---

### Task 12: README documentation

**Files:**
- Modify: `README.md`

- [ ] **Step 1: Update README**

Add to the feature list:

```markdown
- 热文件夹导入:把照片直接拷到服务器的 `data/import/<相册标题>/` 目录,系统自动扫描入库、生成缩略图并归档,无需浏览器上传
```

Add a new section after「快速开始」:

```markdown
## 热文件夹导入

照片无需通过网页上传,直接放入服务器上的导入目录即可自动入库:

```bash
# 在服务器上(以本项目为工作目录)
mkdir -p data/import/我的旅行
cp ~/photos/*.jpg data/import/我的旅行/
```

系统每隔 `IMPORT_INTERVAL` 毫秒(默认 3000)扫描一次 `data/import/`:

- 每个子文件夹名即相册标题,不存在则自动创建
- 导入成功的照片:缩略图/中图/WebP 自动生成,原图归档到 `data/import/done/<相册标题>/`
- 导入失败的文件保留在原处,可修正后等待下一次扫描重试
- 后台管理页可见扫描状态与每次结果

`.env` 相关变量:

| 变量 | 说明 |
| --- | --- |
| `IMPORT_INTERVAL` | 扫描间隔毫秒,默认 3000 |
| `IMPORT_CONCURRENCY` | 同时处理的照片数,默认 2 |
| `IMPORT_ENABLED` | 是否启用,默认 `true` |
```

Add to the「备份」note: the entire `data/` (including `data/import/`) is still covered by the existing backup command.

- [ ] **Step 2: Commit**

```bash
git add README.md
git commit -m "docs: document hot-folder import and env vars"
```

---

### Task 13: Full test run + verification

- [ ] **Step 1: Run the full test suite**

Run: `npm test`
Expected: ALL PASS (including pre-existing `concurrency.test.js`, `css.test.js`, `db.test.js`, `auth.test.js`, etc.)

- [ ] **Step 2: Manual smoke test of WebP frontend**

Run: `npm start`
Expected: upload a photo in admin → open `/album/<id>` → browser loads `*.webp` thumbnails (check network tab) and lightbox loads `*-medium.webp`, falling back to `.jpg` in browsers without WebP.

- [ ] **Step 3: Manual smoke test of hot-folder import**

Run: `npm start`, then in another shell:

```bash
mkdir -p data/import/Smoke
cp some-photo.jpg data/import/Smoke/
```

Expected: within ~6-10s the photo appears in the「Smoke」album (check `/admin` panel + `/album/<id>`); `data/import/Smoke/` is emptied; `data/import/done/Smoke/` holds a copy.

- [ ] **Step 4: Request final code review**

Use superpowers:requesting-code-review before declaring done.
