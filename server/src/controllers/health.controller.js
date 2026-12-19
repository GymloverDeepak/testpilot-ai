// Health-check controller used by the frontend and for uptime monitoring (e.g. Render's
// health check). It also checks the database, so a lost database connection is visible.
// Never returns connection details.
import { pingDatabase } from '../db/database.js';

export const getHealth = async (req, res) => {
  try {
    const db = await pingDatabase();
    res.status(200).json({
      success: true,
      message: 'TestPilot AI backend is running',
      data: { database: 'ok', databaseType: db.kind, schemaVersion: db.schemaVersion },
    });
  } catch {
    res.status(503).json({
      success: false,
      message: 'TestPilot AI backend is running, but the database is not reachable.',
      data: { database: 'unavailable' },
    });
  }
};
