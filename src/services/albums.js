import bcrypt from 'bcryptjs';

function normalizeRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    coverPhotoId: row.cover_photo_id,
    hasPassword: !!row.access_password_hash,
    photoCount: row.photo_count ?? 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function createAlbum(db, { title, description = '', accessPassword = null }) {
  const accessPasswordHash = accessPassword ? bcrypt.hashSync(accessPassword, 10) : null;
  const info = db
    .prepare('INSERT INTO albums (title, description, access_password_hash) VALUES (?,?,?)')
    .run(title, description, accessPasswordHash);
  return getAlbum(db, info.lastInsertRowid);
}

export function getAlbum(db, id) {
  const row = db
    .prepare(
      `SELECT a.*, (SELECT COUNT(*) FROM photos p WHERE p.album_id = a.id) AS photo_count
       FROM albums a WHERE a.id = ?`
    )
    .get(id);
  return normalizeRow(row);
}

export function getAlbumRaw(db, id) {
  return db.prepare('SELECT * FROM albums WHERE id = ?').get(id);
}

export function listAlbums(db) {
  const rows = db
    .prepare(
      `SELECT a.*, (SELECT COUNT(*) FROM photos p WHERE p.album_id = a.id) AS photo_count
       FROM albums a ORDER BY a.created_at DESC`
    )
    .all();
  return rows.map(normalizeRow);
}

export function updateAlbum(db, id, { title, description, accessPassword } = {}) {
  const album = getAlbum(db, id);
  if (!album) return null;

  const raw = getAlbumRaw(db, id);
  const newTitle = title ?? album.title;
  const newDescription = description ?? album.description;
  let passwordHash;
  if (accessPassword === '') {
    passwordHash = null;
  } else if (accessPassword) {
    passwordHash = bcrypt.hashSync(accessPassword, 10);
  } else {
    passwordHash = raw.access_password_hash;
  }

  db.prepare(
    "UPDATE albums SET title = ?, description = ?, access_password_hash = ?, updated_at = datetime('now') WHERE id = ?"
  ).run(newTitle, newDescription, passwordHash, id);
  return getAlbum(db, id);
}

export function setAlbumCover(db, id, photoId) {
  const album = getAlbum(db, id);
  if (!album) return null;
  if (photoId === null) {
    db.prepare('UPDATE albums SET cover_photo_id = NULL WHERE id = ?').run(id);
    return getAlbum(db, id);
  }
  const photo = db
    .prepare('SELECT id FROM photos WHERE id = ? AND album_id = ?')
    .get(photoId, id);
  if (!photo) {
    const err = new Error('photo not found in album');
    err.status = 404;
    throw err;
  }
  db.prepare('UPDATE albums SET cover_photo_id = ?, updated_at = datetime(\'now\') WHERE id = ?').run(
    photoId,
    id
  );
  return getAlbum(db, id);
}

export function deleteAlbum(db, config, id) {
  const album = getAlbum(db, id);
  if (!album) return false;

  const photos = db
    .prepare('SELECT id, filename FROM photos WHERE album_id = ?')
    .all(id);
  db.prepare('DELETE FROM albums WHERE id = ?').run(id);

  return photos;
}
