import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import mysql from 'mysql2/promise';
import bcrypt from 'bcryptjs';

function readEnvFile() {
  const envPath = path.resolve(process.cwd(), '.env');
  const raw = fs.readFileSync(envPath, 'utf8');
  const result = {};

  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIndex = trimmed.indexOf('=');
    if (eqIndex === -1) continue;
    const key = trimmed.slice(0, eqIndex).trim();
    const value = trimmed.slice(eqIndex + 1).trim();
    result[key] = value;
  }

  return result;
}

async function upsertUser(pool, { email, password, role, subscription_status, full_name }) {
  const passwordHash = await bcrypt.hash(password, 10);
  const userId = randomUUID();

  await pool.query(
    `INSERT INTO users (
      id, email, password, role, subscription_status, full_name, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, NOW(), NOW())
    ON DUPLICATE KEY UPDATE
      password = VALUES(password),
      role = VALUES(role),
      subscription_status = VALUES(subscription_status),
      full_name = VALUES(full_name),
      updated_at = NOW()`,
    [userId, email, passwordHash, role, subscription_status, full_name]
  );

  const [rows] = await pool.query('SELECT id FROM users WHERE email = ? LIMIT 1', [email]);
  return rows[0];
}

async function upsertPoints(pool, userId, balance) {
  const pointsId = randomUUID();

  await pool.query(
    `INSERT INTO points (
      id, user_id, balance, total_earned, total_spent, last_updated
    ) VALUES (?, ?, ?, ?, 0, NOW())
    ON DUPLICATE KEY UPDATE
      balance = VALUES(balance),
      total_earned = VALUES(total_earned),
      total_spent = 0,
      last_updated = NOW()`,
    [pointsId, userId, balance, Math.max(balance, 0)]
  );
}

async function main() {
  const env = readEnvFile();
  const mysqlUrl = env.MYSQL_URL;
  const mysqlHost = env.MYSQL_HOST;
  const mysqlUser = env.MYSQL_USER;
  const mysqlPassword = env.MYSQL_PASSWORD;
  const mysqlDatabase = env.MYSQL_DATABASE;
  const mysqlPort = Number(env.MYSQL_PORT || 3306);

  if (!mysqlUrl && (!mysqlHost || !mysqlUser || !mysqlDatabase)) {
    throw new Error('MYSQL_URL or MYSQL_HOST/MYSQL_USER/MYSQL_DATABASE not found in .env');
  }

  const pool = mysqlUrl
    ? mysql.createPool({ uri: mysqlUrl, connectionLimit: 5 })
    : mysql.createPool({
        host: mysqlHost,
        port: mysqlPort,
        user: mysqlUser,
        password: mysqlPassword,
        database: mysqlDatabase,
        connectionLimit: 5
      });

  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id CHAR(36) PRIMARY KEY,
      email VARCHAR(255) NOT NULL UNIQUE,
      password VARCHAR(255) NOT NULL,
      xendit_customer_id VARCHAR(255) NULL,
      full_name VARCHAR(255) NULL,
      phone VARCHAR(50) NULL,
      address TEXT NULL,
      birth_date DATETIME NULL,
      profile_photo TEXT NULL,
      subscription_status VARCHAR(32) NOT NULL DEFAULT 'PENDING',
      subscription_id VARCHAR(255) NULL,
      role VARCHAR(32) NOT NULL DEFAULT 'user',
      created_at DATETIME NOT NULL,
      updated_at DATETIME NOT NULL
    ) ENGINE=InnoDB;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS points (
      id CHAR(36) PRIMARY KEY,
      user_id CHAR(36) NOT NULL UNIQUE,
      balance BIGINT NOT NULL DEFAULT 0,
      total_earned BIGINT NOT NULL DEFAULT 0,
      total_spent BIGINT NOT NULL DEFAULT 0,
      last_updated DATETIME NOT NULL,
      CONSTRAINT fk_points_user_seed FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB;
  `);

  const testAccounts = [
    {
      email: 'admin@clubwine.com',
      password: 'Admin@2026',
      role: 'ADMIN',
      subscription_status: 'ACTIVE_MEMBER',
      full_name: 'Admin User',
      points: 0
    },
    {
      email: 'member@clubwine.com',
      password: 'Member@2026',
      role: 'user',
      subscription_status: 'ACTIVE_MEMBER',
      full_name: 'Member User',
      points: 6500000
    },
    {
      email: 'guest@clubwine.com',
      password: 'Guest@2026',
      role: 'user',
      subscription_status: 'GUEST',
      full_name: 'Guest User',
      points: 0
    }
  ];

  for (const account of testAccounts) {
    const updatedUser = await upsertUser(pool, account);
    await upsertPoints(pool, updatedUser.id, account.points);
    console.log(`Seeded ${account.email} as ${account.role}/${account.subscription_status}`);
  }

  await pool.end();
  console.log('Test account seed complete');
}

main().catch(async (error) => {
  console.error('Seed failed:', error);
  process.exit(1);
});
