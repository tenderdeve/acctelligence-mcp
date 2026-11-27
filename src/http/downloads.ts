import type { RequestHandler } from 'express';
import type { Queryable } from '../db/pool.js';
import { findDownload } from '../services/exports.js';

/** Serves a CSV export and gives the same 404 for an unknown or expired link. */
export function downloadHandler(db: Queryable): RequestHandler<{ token: string }> {
  return async (req, res) => {
    res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
    const { token } = req.params;
    const download = token.length <= 200 ? await findDownload(db, token) : null;
    if (!download) {
      res.status(404).json({ error: 'Export not found or expired' });
      return;
    }
    const date = download.createdAt.toISOString().slice(0, 10).replaceAll('-', '');
    res
      .status(200)
      .set({
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="contacts-${date}.csv"`,
      })
      .send(download.csv);
  };
}
