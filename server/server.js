const path = require('path');
const express = require('express');
const cors = require('cors');
const dotenv = require('dotenv');
const { initDB, closeDB } = require('./db');
const apiRoutes = require('./routes');
const { HttpError } = require('./validate');

if (process.env.NODE_ENV !== 'test') {
  dotenv.config({ path: path.resolve(__dirname, '..', '.env') });
}

function createApp() {
  const app = express();

  app.use(cors());
  app.use(express.json({ limit: '100kb' }));

  app.use('/api', apiRoutes);
  app.use('/api', (req, _res, next) => {
    next(new HttpError(404, `Endpoint ${req.method} ${req.originalUrl} not found`, 'NOT_FOUND'));
  });

  // Self-hosted Leaflet assets and static Admin UI
  app.use('/vendor/leaflet', express.static(path.resolve(__dirname, '..', 'node_modules', 'leaflet', 'dist')));
  const clientDir = path.resolve(__dirname, '..', 'client');
  app.use(express.static(clientDir, { index: false }));

  const pageRoutes = {
    '/': 'dashboard.html',
    '/dashboard': 'dashboard.html',
    '/predict': 'predict.html',
    '/results': 'results.html',
    '/history': 'history.html',
    '/prediction-details': 'prediction-details.html',
    '/predictions/:id': 'prediction-details.html',
    '/admin/users': 'admin-users.html'
  };

  for (const [routePath, fileName] of Object.entries(pageRoutes)) {
    app.get(routePath, (_req, res) => res.sendFile(path.join(clientDir, fileName)));
  }

  app.use((_req, res) => {
    res.status(404).sendFile(path.join(clientDir, 'dashboard.html'));
  });

  app.use((err, _req, res, _next) => {
    let status = err instanceof HttpError ? err.status : 500;
    let code = err instanceof HttpError ? err.code : 'INTERNAL_ERROR';
    let message = err instanceof HttpError ? err.message : 'An unexpected server error occurred';

    if (err?.code === 'ER_DUP_ENTRY') {
      status = 409;
      code = 'DUPLICATE_KEY';
      message = 'An account with this email already exists';
    } else if (err?.type === 'entity.parse.failed') {
      status = 400;
      code = 'INVALID_JSON';
      message = 'Malformed JSON request body';
    }

    if (status >= 500 && process.env.NODE_ENV !== 'test') {
      console.error('[Server Error]', err);
    }

    res.status(status).json({
      success: false,
      error: {
        code,
        message,
        ...(err?.details !== undefined ? { details: err.details } : {})
      }
    });
  });

  return app;
}

async function start() {
  await initDB();
  const host = process.env.HOST || (process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1');
  const port = Number.parseInt(process.env.PORT || '3000', 10);

  const app = createApp();
  const server = app.listen(port, host, () => {
    console.log(`[Server] Listening on http://${host}:${port}`);
  });

  const shutdown = () => server.close(() => closeDB().finally(() => process.exit(0)));
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

if (require.main === module) {
  start().catch((err) => {
    console.error('[Server] Startup failed:', err.message);
    process.exit(1);
  });
}

module.exports = { createApp };
