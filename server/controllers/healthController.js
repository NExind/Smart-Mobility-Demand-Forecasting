const { getDatabaseHealth } = require('../config/db');
const { checkMLHealth } = require('../services/mlService');
const { asyncHandler } = require('../utils/errors');

const getHealth = asyncHandler(async (_req, res) => {
  const [db, ml] = await Promise.all([getDatabaseHealth(), checkMLHealth()]);
  const healthy =
    db.connected && ml.reachable && ml.model_loaded !== false && ml.status !== 'degraded';

  res.status(200).json({
    success: true,
    data: {
      status: healthy ? 'healthy' : 'degraded',
      service: 'smart-mobility-web-backend',
      database: db,
      mlService: {
        reachable: Boolean(ml.reachable),
        status: ml.status || 'unknown',
        modelLoaded: Boolean(ml.model_loaded)
      }
    }
  });
});

module.exports = {
  getHealth
};
