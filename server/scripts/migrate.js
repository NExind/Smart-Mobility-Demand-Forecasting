const { validateEnv } = require('../config/env');
const { runMigrations } = require('../db/migrator');

async function main() {
  validateEnv();
  await runMigrations();
}

main().catch((err) => {
  console.error(`[Migrate] Failed: ${err.message}`);
  process.exit(1);
});
