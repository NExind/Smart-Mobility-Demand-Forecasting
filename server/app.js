const path = require('path');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const { config } = require('./config/env');
const { ForbiddenError } = require('./utils/errors');
const { sameOriginProtection, rejectMongoOperators } = require('./middleware/sameOrigin');
const { notFoundHandler, errorHandler } = require('./middleware/errorHandler');

const createAuthRouter = require('./routes/authRoutes');
const predictionRoutes = require('./routes/predictionRoutes');
const riderRoutes = require('./routes/riderRoutes');
const adminRoutes = require('./routes/adminRoutes');
const healthRoutes = require('./routes/healthRoutes');

function createApp() {
  const app = express();

  if (config.isProduction) {
    app.set('trust proxy', 1);
  }

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'"],
          imgSrc: ["'self'", 'data:'],
          connectSrc: ["'self'"],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"]
        }
      }
    })
  );

  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) {
          return callback(null, true);
        }
        const normalized = origin.replace(/\/+$/, '').toLowerCase();
        if (config.corsOrigins.includes(normalized)) {
          return callback(null, true);
        }
        return callback(new ForbiddenError('CORS policy blocks requests from this origin'));
      },
      credentials: true
    })
  );

  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());
  app.use('/api', rejectMongoOperators);
  app.use('/api', sameOriginProtection);

  // Backend REST API
  app.use('/api/health', healthRoutes);
  app.use('/api/auth', createAuthRouter());
  app.use('/api/predictions', predictionRoutes);
  app.use('/api/rider', riderRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api', notFoundHandler);

  // Vanilla HTML/CSS/JS Frontend served directly by Express
  const clientDir = path.resolve(__dirname, '..', 'client');
  app.use(express.static(clientDir, { index: false }));

  const pageRoutes = [
    ['/', 'dashboard.html'],
    ['/dashboard', 'dashboard.html'],
    ['/login', 'login.html'],
    ['/register', 'register.html'],
    ['/predict', 'predict.html'],
    ['/results', 'results.html'],
    ['/history', 'history.html'],
    ['/prediction-details', 'prediction-details.html'],
    ['/predictions/:id', 'prediction-details.html'],
    ['/account', 'account.html'],
    ['/rider', 'rider.html'],
    ['/admin/users', 'admin-users.html']
  ];

  for (const [routePath, fileName] of pageRoutes) {
    app.get(routePath, (_req, res) => {
      res.sendFile(path.join(clientDir, fileName));
    });
  }

  app.use((_req, res) => {
    res.status(404).sendFile(path.join(clientDir, 'dashboard.html'));
  });

  app.use(errorHandler);

  return app;
}

module.exports = {
  createApp
};
