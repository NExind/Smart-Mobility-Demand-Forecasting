const { config, validateEnv } = require('./config/env');
const { connectDB, disconnectDB } = require('./config/db');
const { createApp } = require('./app');

async function startServer() {
  validateEnv();
  await connectDB();

  const app = createApp();
  const server = app.listen(config.port, config.host, () => {
    console.log(
      `[Server] Smart Mobility Admin Backend listening on http://${config.host}:${config.port} (${config.nodeEnv})`
    );
  });

  const shutdown = async (signal) => {
    console.log(`[Server] Received ${signal}, shutting down cleanly...`);
    server.close(async () => {
      await disconnectDB();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

startServer().catch((err) => {
  console.error(`[Server] Failed to start: ${err.message}`);
  process.exit(1);
});
