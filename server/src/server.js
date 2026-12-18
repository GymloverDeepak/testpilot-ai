// Entry point: opens the database, then starts the HTTP server.
import app from './app.js';
import env from './config/env.js';
import { closeDatabase, initDatabase } from './db/database.js';

try {
  initDatabase();
} catch (err) {
  console.error('Could not open the database in', env.dataDir);
  console.error(err.message);
  process.exit(1);
}

const server = app.listen(env.port, () => {
  console.log(`TestPilot AI backend running on http://localhost:${env.port}`);
  console.log(`CORS allowed origin: ${env.clientUrl}`);
  console.log(`GitHub API: ${env.githubApiBaseUrl} (${env.githubToken ? 'token configured' : 'no token, public repositories only'})`);
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Port ${env.port} is already in use. Set a different PORT in server/.env.`);
  } else {
    console.error('Server failed to start:', err);
  }
  closeDatabase();
  process.exit(1);
});

// Close the database cleanly on Ctrl+C / termination.
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(() => {
      closeDatabase();
      process.exit(0);
    });
    // Do not wait forever for open connections.
    setTimeout(() => process.exit(0), 3000).unref();
  });
}
