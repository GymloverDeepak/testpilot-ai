// Entry point: opens the database, then starts the HTTP server.
import app from './app.js';
import env from './config/env.js';
import { closeDatabase, databaseKind, initDatabase } from './db/database.js';

try {
  await initDatabase();
} catch (err) {
  // Never print the connection string; the driver's message does not contain it.
  console.error(env.databaseUrl ? 'Could not open the PostgreSQL database (DATABASE_URL).' : `Could not open the local database in ${env.dataDir}.`);
  console.error(err.message);
  process.exit(1);
}

// Hosting platforms (e.g. Render) set PORT; listening on all interfaces is required there.
const server = app.listen(env.port, () => {
  console.log(`TestPilot AI backend listening on port ${env.port} (${env.nodeEnv})`);
  console.log(`Database: ${databaseKind() === 'postgres' ? 'PostgreSQL (DATABASE_URL)' : 'embedded PostgreSQL (local development)'}`);
  console.log(`CORS allowed origins: ${env.clientUrls.join(', ')}`);
  console.log(`GitHub API: ${env.githubApiBaseUrl} (${env.githubToken ? 'token configured' : 'no token, public repositories only'})`);
});

server.on('error', async (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Port ${env.port} is already in use. Set a different PORT in server/.env.`);
  } else {
    console.error('Server failed to start:', err);
  }
  await closeDatabase().catch(() => {});
  process.exit(1);
});

// Close the database cleanly on Ctrl+C / termination. A run interrupted here is marked
// "failed (interrupted)" at the next start, so no result is left looking unfinished.
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(async () => {
      await closeDatabase().catch(() => {});
      process.exit(0);
    });
    // Do not wait forever for open connections.
    setTimeout(() => process.exit(0), 5000).unref();
  });
}
