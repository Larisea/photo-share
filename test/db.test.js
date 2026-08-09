import test from 'node:test';
import assert from 'node:assert/strict';
import { makeApp, cleanup } from './helpers.js';

test('db creates albums and photos tables', () => {
  const app = makeApp();
  const db = app.locals.db;
  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('albums','photos')")
    .all()
    .map((r) => r.name)
    .sort();
  assert.deepEqual(tables, ['albums', 'photos']);
  cleanup(app, app.locals.config);
});

test('deleting an album cascades to its photos', () => {
  const app = makeApp();
  const db = app.locals.db;

  const albumId = db
    .prepare('INSERT INTO albums (title) VALUES (?)')
    .run('Trip')
    .lastInsertRowid;
  db.prepare(
    'INSERT INTO photos (album_id, filename, original_name, mime, size) VALUES (?,?,?,?,?)'
  ).run(albumId, '1.jpg', 'a.jpg', 'image/jpeg', 100);

  assert.equal(
    db.prepare('SELECT COUNT(*) AS c FROM photos WHERE album_id = ?').get(albumId).c,
    1
  );

  db.prepare('DELETE FROM albums WHERE id = ?').run(albumId);

  assert.equal(
    db.prepare('SELECT COUNT(*) AS c FROM photos WHERE album_id = ?').get(albumId).c,
    0
  );
  cleanup(app, app.locals.config);
});
