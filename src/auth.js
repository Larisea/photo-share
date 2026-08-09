import crypto from 'node:crypto';

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const ALBUM_TTL_MS = 24 * 60 * 60 * 1000;
const COOKIE_NAME = 'sp_session';
const LOGIN_LIMIT = 10;
const LOGIN_WINDOW_MS = 60 * 1000;

export function albumCookieName(albumId) {
  return `sp_album_${albumId}`;
}

function sign(payload, secret) {
  return crypto.createHmac('sha256', secret).update(payload).digest('base64url');
}

export function createSessionToken(secret) {
  const payload = Buffer.from(
    JSON.stringify({ exp: Date.now() + SESSION_TTL_MS })
  ).toString('base64url');
  return `${payload}.${sign(payload, secret)}`;
}

export function verifySessionToken(token, secret) {
  if (!token) return false;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return false;
  const expected = sign(payload, secret);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
    if (typeof data.exp !== 'number' || data.exp < Date.now()) return false;
  } catch {
    return false;
  }
  return true;
}

export function sessionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_TTL_MS,
    secure: false,
  };
}

export function albumCookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: ALBUM_TTL_MS,
    secure: false,
  };
}

export function createAlbumToken(secret, albumId) {
  const payload = Buffer.from(
    JSON.stringify({ sub: `album:${albumId}`, exp: Date.now() + ALBUM_TTL_MS })
  ).toString('base64url');
  return `${payload}.${sign(payload, secret)}`;
}

export function verifyAlbumToken(token, secret, albumId) {
  if (!verifySessionToken(token, secret)) return false;
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[0], 'base64url').toString());
    return payload.sub === `album:${albumId}`;
  } catch {
    return false;
  }
}

export function createRateLimiter({ limit = LOGIN_LIMIT, windowMs = LOGIN_WINDOW_MS } = {}) {
  const hits = new Map();
  return function rateLimit(req, res, next) {
    const key = req.ip || 'unknown';
    const now = Date.now();
    const entry = hits.get(key);
    if (!entry || entry.resetAt <= now) {
      hits.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    entry.count += 1;
    if (entry.count > limit) {
      return res.status(429).json({ error: 'too many attempts, please try again later' });
    }
    next();
  };
}

export function requireAdmin(req, res, next) {
  const { sessionSecret } = req.app.locals.config;
  if (verifySessionToken(req.cookies?.[COOKIE_NAME], sessionSecret)) {
    return next();
  }
  res.status(401).json({ error: 'unauthorized' });
}
