import { Router } from 'express';
import crypto from 'node:crypto';
import {
  createSessionToken,
  createRateLimiter,
  requireAdmin,
  sessionCookieOptions,
} from '../auth.js';

const COOKIE_NAME = 'sp_session';

function safeEqual(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

export function adminAuthRoutes() {
  const router = Router();

  const loginLimiter = createRateLimiter();

  router.post('/login', loginLimiter, (req, res) => {
    const { username, password } = req.body || {};
    const { adminUsername, adminPassword, sessionSecret } = req.app.locals.config;

    if (!safeEqual(username, adminUsername) || !safeEqual(password, adminPassword)) {
      return res.status(401).json({ error: 'invalid credentials' });
    }

    res.cookie(COOKIE_NAME, createSessionToken(sessionSecret), sessionCookieOptions());
    res.json({ ok: true });
  });

  router.post('/logout', (req, res) => {
    res.clearCookie(COOKIE_NAME, { path: '/' });
    res.json({ ok: true });
  });

  router.get('/me', requireAdmin, (req, res) => {
    res.json({ ok: true, username: req.app.locals.config.adminUsername });
  });

  return router;
}
