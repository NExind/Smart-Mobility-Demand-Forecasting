const { config, validateEnv } = require('./config/env');
const { connectDB, disconnectDB } = require('./config/db');
const { createApp } = require('./app');

async function startServer() {
  validateEnv();
  await connectDB();

  const app = createApp();
  const server = app.listen(config.port, () => {
    console.log(
      `[Server] Smart Mobility Web Backend listening on http://127.0.0.1:${config.port} (${config.nodeEnv})`
    );
  });
  server.requestTimeout = Math.max(server.requestTimeout || 300000, config.mlRequestTimeoutMs + 15000);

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
