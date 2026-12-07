const { validateEnv } = require('../config/env');
const { connectDB, disconnectDB } = require('../config/db');
const { User, ROLES } = require('../models/User');

function getDefaultSeedUsers() {
  return [
    {
      name: (process.env.SEED_ADMIN_NAME || 'System Administrator').trim(),
      email: (process.env.SEED_ADMIN_EMAIL || 'admin@local.test').trim().toLowerCase(),
      role: ROLES.ADMIN,
      isActive: true
    },
    {
      name: (process.env.SEED_OPERATOR_NAME || 'Fleet Operator').trim(),
      email: (process.env.SEED_OPERATOR_EMAIL || 'operator@local.test').trim().toLowerCase(),
      role: ROLES.OPERATOR,
      isActive: true
    },
    {
      name: (process.env.SEED_RIDER_NAME || 'City Rider').trim(),
      email: (process.env.SEED_RIDER_EMAIL || 'rider@local.test').trim().toLowerCase(),
      role: ROLES.RIDER,
      isActive: true
    }
  ];
}

/**
 * Idempotently seeds initial user records into MySQL without touching existing records.
 */
async function seedUsers({ silent = false, manageConnection = true } = {}) {
  if (manageConnection) {
    validateEnv();
    await connectDB();
  }

  const created = [];
  const skipped = [];

  try {
    for (const entry of getDefaultSeedUsers()) {
      const existing = await User.findOne({ email: entry.email });
      if (existing) {
        skipped.push(entry.email);
        if (!silent) {
          console.log(`[Seed] Skipped existing ${entry.role} account (${entry.email}).`);
        }
        continue;
      }

      await User.create({
        name: entry.name,
        email: entry.email,
        role: entry.role,
        isActive: entry.isActive
      });
      created.push(entry.email);
      if (!silent) {
        console.log(`[Seed] Created ${entry.role} account (${entry.email}).`);
      }
    }

    return { created, skipped };
  } finally {
    if (manageConnection) {
      await disconnectDB();
    }
  }
}

if (require.main === module) {
  seedUsers().catch((err) => {
    console.error(`[Seed] Failed: ${err.message}`);
    process.exit(1);
  });
}

module.exports = {
  getDefaultSeedUsers,
  seedUsers
};
