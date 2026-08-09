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
