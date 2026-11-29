const bcrypt = require('bcrypt');
const { config, validateEnv } = require('../config/env');
const { connectDB, disconnectDB } = require('../config/db');
const { User, ROLES } = require('../models/User');

/**
 * Creates initial demo/evaluation user accounts strictly from environment variables.
 * Never injects fake prediction records.
 */
async function seedUsers() {
  validateEnv();

  const candidates = [
    {
      name: process.env.SEED_ADMIN_NAME || 'System Administrator',
      email: process.env.SEED_ADMIN_EMAIL,
      password: process.env.SEED_ADMIN_PASSWORD,
      role: ROLES.ADMIN
    },
    {
      name: process.env.SEED_OPERATOR_NAME || 'Fleet Operator',
      email: process.env.SEED_OPERATOR_EMAIL,
      password: process.env.SEED_OPERATOR_PASSWORD,
      role: ROLES.OPERATOR
    },
    {
      name: process.env.SEED_RIDER_NAME || 'City Rider',
      email: process.env.SEED_RIDER_EMAIL,
      password: process.env.SEED_RIDER_PASSWORD,
      role: ROLES.RIDER
    }
  ].filter((entry) => entry.email && entry.password);

  if (candidates.length === 0) {
    console.log(
      '[Seed] No SEED_*_EMAIL / SEED_*_PASSWORD variables set. Nothing to create.'
    );
    return;
  }

  await connectDB();

  try {
    for (const account of candidates) {
      const normalizedEmail = account.email.trim().toLowerCase();
      const existing = await User.findOne({ email: normalizedEmail });
      if (existing) {
        console.log(`[Seed] Skipped existing ${account.role} account.`);
        continue;
      }

      const passwordHash = await bcrypt.hash(account.password, config.bcryptSaltRounds);
      await User.create({
        name: account.name.trim(),
        email: normalizedEmail,
        passwordHash,
        role: account.role,
        isActive: true
      });
      console.log(`[Seed] Created ${account.role} account.`);
    }
  } finally {
    await disconnectDB();
  }
}

seedUsers().catch((err) => {
  console.error(`[Seed] Failed: ${err.message}`);
  process.exit(1);
});
