// Builds and configures the Express application (no network listening here,
// so the app can be imported by tests later without opening a port).
import express from 'express';
import cors from 'cors';

import env from './config/env.js';
import apiRoutes from './routes/index.js';
import notFound from './middleware/notFound.js';
import errorHandler from './middleware/errorHandler.js';

const app = express();

// Do not advertise the framework in response headers.
app.disable('x-powered-by');

// Allow requests only from the configured React frontend(s) (CLIENT_URL, comma-separated).
app.use(
  cors({
    origin: env.clientUrls.length === 1 ? env.clientUrls[0] : env.clientUrls,
    credentials: true,
  })
);

// Parse JSON and URL-encoded request bodies.
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));

// All API routes live under /api.
app.use('/api', apiRoutes);

// 404 for unknown routes, then the centralized error handler (must be last).
app.use(notFound);
app.use(errorHandler);

export default app;
