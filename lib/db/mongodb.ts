import { randomUUID } from 'crypto';
import mysql, { type Pool, type PoolConnection, type ResultSetHeader, type RowDataPacket } from 'mysql2/promise';

type JsonObject = Record<string, unknown>;

type UserRow = RowDataPacket & {
  id: string;
  email: string;
  password: string;
  xendit_customer_id: string | null;
  full_name: string | null;
  phone: string | null;
  address: string | null;
  birth_date: Date | null;
  profile_photo: string | null;
  subscription_status: string;
  subscription_id: string | null;
  role: string;
  created_at: Date;
  updated_at: Date;
};

type SubscriptionRow = RowDataPacket & {
  id: string;
  user_id: string;
  xendit_subscription_id: string | null;
  xendit_customer_id: string | null;
  plan_id: string | null;
  plan_code: string | null;
  status: string;
  amount: number;
  interval_unit: string;
  interval_count: number;
  start_date: Date | null;
  next_payment_date: Date | null;
  payment_url: string | null;
  created_at: Date;
  updated_at: Date;
};

type PointsRow = RowDataPacket & {
  id: string;
  user_id: string;
  balance: number;
  total_earned: number;
  total_spent: number;
  last_updated: Date;
};

type PaymentRow = RowDataPacket & {
  id: string;
  user_id: string;
  subscription_id: string | null;
  xendit_payment_id: string | null;
  amount: number;
  status: string;
  payment_method: string | null;
  paid_at: Date | null;
  created_at: Date;
};

type WebhookRow = RowDataPacket & {
  id: string;
  event_type: string;
  xendit_id: string | null;
  status: string | null;
  payload: string | null;
  processed: number;
  error: string | null;
  created_at: Date;
};

type EventRow = RowDataPacket & {
  id: string;
  title: string;
  description: string | null;
  event_date: Date;
  location: string | null;
  points_cost: number;
  max_attendees: number;
  current_attendees: number;
  image_url: string | null;
  status: string;
  created_at: Date;
};

type RegistrationRow = RowDataPacket & {
  id: string;
  user_id: string;
  event_id: string;
  points_spent: number;
  reservation_code: string | null;
  status: string;
  registered_at: Date;
};

type AdminLogRow = RowDataPacket & {
  id: string;
  admin_id: string;
  action: string;
  target_type: string | null;
  target_id: string | null;
  details: string | null;
  created_at: Date;
};

type AppConfigRow = RowDataPacket & {
  id: string;
  config_key: string;
  value: string;
  updated_by: string | null;
  updated_at: Date;
};

let pool: Pool | null = null;
let schemaInitialized = false;

function getMysqlConfig() {
  const mysqlUrl = process.env.MYSQL_URL;

  if (mysqlUrl) {
    return {
      uri: mysqlUrl,
      connectionLimit: 10,
      waitForConnections: true,
      queueLimit: 0,
      timezone: 'Z' as const
    };
  }

  const host = process.env.MYSQL_HOST;
  const user = process.env.MYSQL_USER;
  const password = process.env.MYSQL_PASSWORD;
  const database = process.env.MYSQL_DATABASE;
  const port = Number(process.env.MYSQL_PORT || 3306);

  if (!host || !user || !database) {
    throw new Error('Please define MYSQL_URL or MYSQL_HOST/MYSQL_USER/MYSQL_DATABASE environment variables');
  }

  return {
    host,
    user,
    password,
    database,
    port,
    connectionLimit: 10,
    waitForConnections: true,
    queueLimit: 0,
    timezone: 'Z' as const
  };
}

async function ensureSchema(): Promise<void> {
  if (!pool || schemaInitialized) {
    return;
  }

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
    ALTER TABLE users
    ADD COLUMN IF NOT EXISTS xendit_customer_id VARCHAR(255) NULL AFTER password;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS subscriptions (
      id CHAR(36) PRIMARY KEY,
      user_id CHAR(36) NOT NULL,
      xendit_subscription_id VARCHAR(255) NULL UNIQUE,
      xendit_customer_id VARCHAR(255) NULL,
      plan_id VARCHAR(255) NULL,
      plan_code VARCHAR(255) NULL,
      status VARCHAR(32) NOT NULL DEFAULT 'PENDING',
      amount BIGINT NOT NULL,
      interval_unit VARCHAR(32) NOT NULL DEFAULT 'MONTH',
      interval_count INT NOT NULL DEFAULT 1,
      start_date DATETIME NULL,
      next_payment_date DATETIME NULL,
      payment_url TEXT NULL,
      created_at DATETIME NOT NULL,
      updated_at DATETIME NOT NULL,
      INDEX idx_subscriptions_user_id (user_id),
      CONSTRAINT fk_subscriptions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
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
      CONSTRAINT fk_points_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS points_history (
      id CHAR(36) PRIMARY KEY,
      user_id CHAR(36) NOT NULL,
      amount BIGINT NOT NULL,
      type VARCHAR(16) NOT NULL,
      description TEXT NULL,
      reference_id VARCHAR(255) NULL,
      created_at DATETIME NOT NULL,
      INDEX idx_points_history_user_id (user_id),
      CONSTRAINT fk_points_history_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS payments (
      id CHAR(36) PRIMARY KEY,
      user_id CHAR(36) NOT NULL,
      subscription_id CHAR(36) NULL,
      xendit_payment_id VARCHAR(255) NULL UNIQUE,
      amount BIGINT NOT NULL,
      status VARCHAR(32) NOT NULL,
      payment_method VARCHAR(100) NULL,
      paid_at DATETIME NULL,
      created_at DATETIME NOT NULL,
      INDEX idx_payments_user_id (user_id),
      CONSTRAINT fk_payments_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      CONSTRAINT fk_payments_subscription FOREIGN KEY (subscription_id) REFERENCES subscriptions(id) ON DELETE SET NULL
    ) ENGINE=InnoDB;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS webhook_logs (
      id CHAR(36) PRIMARY KEY,
      event_type VARCHAR(255) NOT NULL,
      xendit_id VARCHAR(255) NULL,
      status VARCHAR(64) NULL,
      payload JSON NULL,
      processed TINYINT(1) NOT NULL DEFAULT 0,
      error TEXT NULL,
      created_at DATETIME NOT NULL
    ) ENGINE=InnoDB;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS admin_logs (
      id CHAR(36) PRIMARY KEY,
      admin_id CHAR(36) NOT NULL,
      action VARCHAR(255) NOT NULL,
      target_type VARCHAR(255) NULL,
      target_id VARCHAR(255) NULL,
      details JSON NULL,
      created_at DATETIME NOT NULL,
      INDEX idx_admin_logs_admin_id (admin_id),
      CONSTRAINT fk_admin_logs_admin FOREIGN KEY (admin_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS events (
      id CHAR(36) PRIMARY KEY,
      title VARCHAR(255) NOT NULL,
      description TEXT NULL,
      event_date DATETIME NOT NULL,
      location VARCHAR(255) NULL,
      points_cost BIGINT NOT NULL,
      max_attendees INT NOT NULL,
      current_attendees INT NOT NULL DEFAULT 0,
      image_url TEXT NULL,
      status VARCHAR(32) NOT NULL DEFAULT 'UPCOMING',
      created_at DATETIME NOT NULL
    ) ENGINE=InnoDB;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS event_registrations (
      id CHAR(36) PRIMARY KEY,
      user_id CHAR(36) NOT NULL,
      event_id CHAR(36) NOT NULL,
      points_spent BIGINT NOT NULL,
      reservation_code VARCHAR(20) NULL UNIQUE,
      status VARCHAR(32) NOT NULL DEFAULT 'REGISTERED',
      registered_at DATETIME NOT NULL,
      UNIQUE KEY uq_event_registration_user_event (user_id, event_id),
      INDEX idx_event_registrations_event_id (event_id),
      CONSTRAINT fk_event_reg_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      CONSTRAINT fk_event_reg_event FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE
    ) ENGINE=InnoDB;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS app_config (
      id CHAR(36) PRIMARY KEY,
      config_key VARCHAR(255) NOT NULL UNIQUE,
      value JSON NOT NULL,
      updated_by CHAR(36) NULL,
      updated_at DATETIME NOT NULL,
      CONSTRAINT fk_app_config_updated_by FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
    ) ENGINE=InnoDB;
  `);

  schemaInitialized = true;
}

export const connectDB = async () => {
  if (!pool) {
    const config = getMysqlConfig();
    pool = mysql.createPool(config);
  }

  await pool.query('SELECT 1');
  await ensureSchema();
};

function normalizeUser(row: UserRow) {
  return {
    _id: row.id,
    id: row.id,
    email: row.email,
    password: row.password,
    xendit_customer_id: row.xendit_customer_id,
    full_name: row.full_name,
    phone: row.phone,
    address: row.address,
    birth_date: row.birth_date,
    profile_photo: row.profile_photo,
    subscription_status: row.subscription_status,
    status: row.subscription_status,
    subscription_id: row.subscription_id,
    role: row.role,
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

function normalizeSubscription(row: SubscriptionRow) {
  return {
    _id: row.id,
    id: row.id,
    user_id: row.user_id,
    xendit_subscription_id: row.xendit_subscription_id,
    xendit_customer_id: row.xendit_customer_id,
    plan_id: row.plan_id,
    plan_code: row.plan_code,
    status: row.status,
    amount: Number(row.amount),
    interval: row.interval_unit,
    interval_count: Number(row.interval_count),
    start_date: row.start_date,
    next_payment_date: row.next_payment_date,
    payment_url: row.payment_url,
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

function normalizePoints(row: PointsRow) {
  return {
    _id: row.id,
    id: row.id,
    user_id: row.user_id,
    balance: Number(row.balance),
    total_earned: Number(row.total_earned),
    total_spent: Number(row.total_spent),
    last_updated: row.last_updated
  };
}

function normalizePayment(row: PaymentRow) {
  return {
    _id: row.id,
    id: row.id,
    user_id: row.user_id,
    subscription_id: row.subscription_id,
    xendit_payment_id: row.xendit_payment_id,
    amount: Number(row.amount),
    status: row.status,
    payment_method: row.payment_method,
    paid_at: row.paid_at,
    created_at: row.created_at
  };
}

function normalizeWebhook(row: WebhookRow) {
  return {
    _id: row.id,
    id: row.id,
    event_type: row.event_type,
    xendit_id: row.xendit_id,
    status: row.status,
    payload: row.payload ? JSON.parse(row.payload) : null,
    processed: !!row.processed,
    error: row.error,
    created_at: row.created_at
  };
}

function normalizeEvent(row: EventRow) {
  return {
    _id: row.id,
    id: row.id,
    title: row.title,
    description: row.description,
    event_date: row.event_date,
    location: row.location,
    points_cost: Number(row.points_cost),
    max_attendees: Number(row.max_attendees),
    current_attendees: Number(row.current_attendees),
    image_url: row.image_url,
    status: row.status,
    created_at: row.created_at
  };
}

function normalizeRegistration(row: RegistrationRow) {
  return {
    _id: row.id,
    id: row.id,
    user_id: row.user_id,
    event_id: row.event_id,
    points_spent: Number(row.points_spent),
    reservation_code: row.reservation_code,
    status: row.status,
    registered_at: row.registered_at
  };
}

function normalizeAdminLog(row: AdminLogRow) {
  return {
    _id: row.id,
    id: row.id,
    admin_id: row.admin_id,
    action: row.action,
    target_type: row.target_type,
    target_id: row.target_id,
    details: row.details ? JSON.parse(row.details) : null,
    created_at: row.created_at
  };
}

function normalizeAppConfig(row: AppConfigRow) {
  return {
    _id: row.id,
    id: row.id,
    key: row.config_key,
    value: JSON.parse(row.value),
    updated_by: row.updated_by,
    updated_at: row.updated_at
  };
}

async function getConnection(): Promise<PoolConnection> {
  await connectDB();
  if (!pool) {
    throw new Error('Database pool is not initialized');
  }

  return pool.getConnection();
}

function pickUpdateFields<T extends JsonObject>(source: T, allowedKeys: string[]): JsonObject {
  const result: JsonObject = {};
  for (const key of allowedKeys) {
    if (source[key] !== undefined) {
      result[key] = source[key];
    }
  }
  return result;
}

function buildUpdateClause(fields: JsonObject): { setClause: string; params: unknown[] } {
  const entries = Object.entries(fields);
  const setClause = entries.map(([key]) => `${key} = ?`).join(', ');
  const params = entries.map(([, value]) => value);
  return { setClause, params };
}

async function generateReservationCode(connection: PoolConnection): Promise<string> {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

  for (let attempt = 0; attempt < 30; attempt++) {
    let reservationCode = 'RES-';
    for (let i = 0; i < 8; i++) {
      reservationCode += chars[Math.floor(Math.random() * chars.length)];
    }

    const [existing] = await connection.query<RowDataPacket[]>(
      'SELECT id FROM event_registrations WHERE reservation_code = ? LIMIT 1',
      [reservationCode]
    );

    if (existing.length === 0) {
      return reservationCode;
    }
  }

  throw new Error('Failed to generate a unique reservation code');
}

export const UserDB = {
  create: async (email: string, hashedPassword: string, subscriptionId?: string, subscriptionStatus = 'PENDING') => {
    const id = randomUUID();
    await connectDB();
    await pool!.query<ResultSetHeader>(
      `INSERT INTO users (
        id, email, password, subscription_id, subscription_status, role, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 'user', NOW(), NOW())`,
      [id, email, hashedPassword, subscriptionId ?? null, subscriptionStatus]
    );

    const created = await UserDB.findById(id);
    if (!created) {
      throw new Error('Failed to create user');
    }
    return created;
  },

  findByEmail: async (email: string) => {
    await connectDB();
    const [rows] = await pool!.query<UserRow[]>('SELECT * FROM users WHERE email = ? LIMIT 1', [email]);
    return rows[0] ? normalizeUser(rows[0]) : null;
  },

  findById: async (userId: string) => {
    await connectDB();
    const [rows] = await pool!.query<UserRow[]>('SELECT * FROM users WHERE id = ? LIMIT 1', [userId]);
    return rows[0] ? normalizeUser(rows[0]) : null;
  },

  updateProfile: async (userId: string, profileData: JsonObject) => {
    await connectDB();
    const updates = pickUpdateFields(profileData, ['xendit_customer_id', 'full_name', 'phone', 'address', 'birth_date', 'profile_photo']);

    if (Object.keys(updates).length === 0) {
      return UserDB.findById(userId);
    }

    updates.updated_at = new Date();
    const { setClause, params } = buildUpdateClause(updates);

    await pool!.query<ResultSetHeader>(
      `UPDATE users SET ${setClause} WHERE id = ?`,
      [...params, userId]
    );

    return UserDB.findById(userId);
  },

  updatePassword: async (userId: string, hashedPassword: string) => {
    await connectDB();
    await pool!.query<ResultSetHeader>(
      'UPDATE users SET password = ?, updated_at = NOW() WHERE id = ?',
      [hashedPassword, userId]
    );
    return UserDB.findById(userId);
  },

  updateStatus: async (userId: string, status: string) => {
    await connectDB();
    await pool!.query<ResultSetHeader>(
      'UPDATE users SET subscription_status = ?, updated_at = NOW() WHERE id = ?',
      [status, userId]
    );
    return UserDB.findById(userId);
  },

  getAll: async () => {
    await connectDB();
    const [rows] = await pool!.query<UserRow[]>('SELECT * FROM users ORDER BY created_at DESC');
    return rows.map(normalizeUser);
  }
};

export const SubscriptionDB = {
  create: async (subscriptionData: JsonObject) => {
    const id = randomUUID();
    const data = {
      user_id: subscriptionData.user_id as string,
      xendit_subscription_id: (subscriptionData.xendit_subscription_id as string) ?? null,
      xendit_customer_id: (subscriptionData.xendit_customer_id as string) ?? null,
      plan_id: (subscriptionData.plan_id as string) ?? null,
      plan_code: (subscriptionData.plan_code as string) ?? null,
      status: (subscriptionData.status as string) ?? 'PENDING',
      amount: Number(subscriptionData.amount ?? 0),
      interval_unit: (subscriptionData.interval as string) ?? 'MONTH',
      interval_count: Number(subscriptionData.interval_count ?? 1),
      start_date: (subscriptionData.start_date as Date) ?? null,
      next_payment_date: (subscriptionData.next_payment_date as Date) ?? null,
      payment_url: (subscriptionData.payment_url as string) ?? null
    };

    await connectDB();
    await pool!.query<ResultSetHeader>(
      `INSERT INTO subscriptions (
        id, user_id, xendit_subscription_id, xendit_customer_id, plan_id, plan_code,
        status, amount, interval_unit, interval_count, start_date, next_payment_date,
        payment_url, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), NOW())`,
      [
        id,
        data.user_id,
        data.xendit_subscription_id,
        data.xendit_customer_id,
        data.plan_id,
        data.plan_code,
        data.status,
        data.amount,
        data.interval_unit,
        data.interval_count,
        data.start_date,
        data.next_payment_date,
        data.payment_url
      ]
    );

    const [rows] = await pool!.query<SubscriptionRow[]>('SELECT * FROM subscriptions WHERE id = ? LIMIT 1', [id]);
    if (!rows[0]) {
      throw new Error('Failed to create subscription');
    }
    return normalizeSubscription(rows[0]);
  },

  findByUserId: async (userId: string) => {
    await connectDB();
    const [rows] = await pool!.query<SubscriptionRow[]>(
      'SELECT * FROM subscriptions WHERE user_id = ? ORDER BY created_at DESC LIMIT 1',
      [userId]
    );
    return rows[0] ? normalizeSubscription(rows[0]) : null;
  },

  findByXenditId: async (xenditId: string) => {
    await connectDB();
    const [rows] = await pool!.query<SubscriptionRow[]>(
      'SELECT * FROM subscriptions WHERE xendit_subscription_id = ? LIMIT 1',
      [xenditId]
    );
    return rows[0] ? normalizeSubscription(rows[0]) : null;
  },

  updateStatus: async (subscriptionId: string, status: string, nextPaymentDate: Date | null = null) => {
    await connectDB();
    if (nextPaymentDate) {
      await pool!.query<ResultSetHeader>(
        'UPDATE subscriptions SET status = ?, next_payment_date = ?, updated_at = NOW() WHERE id = ?',
        [status, nextPaymentDate, subscriptionId]
      );
    } else {
      await pool!.query<ResultSetHeader>(
        'UPDATE subscriptions SET status = ?, updated_at = NOW() WHERE id = ?',
        [status, subscriptionId]
      );
    }

    const [rows] = await pool!.query<SubscriptionRow[]>('SELECT * FROM subscriptions WHERE id = ? LIMIT 1', [subscriptionId]);
    return rows[0] ? normalizeSubscription(rows[0]) : null;
  },

  getAll: async () => {
    await connectDB();
    const [rows] = await pool!.query<(SubscriptionRow & { user_email: string | null; user_full_name: string | null })[]>(
      `SELECT s.*, u.email AS user_email, u.full_name AS user_full_name
       FROM subscriptions s
       LEFT JOIN users u ON u.id = s.user_id
       ORDER BY s.created_at DESC`
    );

    return rows.map((row) => ({
      ...normalizeSubscription(row),
      user_id: row.user_id
        ? {
            _id: row.user_id,
            id: row.user_id,
            email: row.user_email,
            full_name: row.user_full_name
          }
        : null
    }));
  },

  deleteById: async (subscriptionId: string) => {
    await connectDB();
    const [rows] = await pool!.query<SubscriptionRow[]>('SELECT * FROM subscriptions WHERE id = ? LIMIT 1', [subscriptionId]);
    if (!rows[0]) {
      return null;
    }

    await pool!.query<ResultSetHeader>('DELETE FROM subscriptions WHERE id = ?', [subscriptionId]);
    return normalizeSubscription(rows[0]);
  }
};

export const PointsDB = {
  create: async (userId: string, initialBalance = 0) => {
    const id = randomUUID();
    await connectDB();

    await pool!.query<ResultSetHeader>(
      `INSERT INTO points (id, user_id, balance, total_earned, total_spent, last_updated)
       VALUES (?, ?, ?, ?, 0, NOW())
       ON DUPLICATE KEY UPDATE
         balance = VALUES(balance),
         total_earned = VALUES(total_earned),
         last_updated = NOW()`,
      [id, userId, initialBalance, initialBalance]
    );

    return PointsDB.getByUserId(userId);
  },

  getBalance: async (userId: string) => {
    await connectDB();
    const [rows] = await pool!.query<PointsRow[]>('SELECT * FROM points WHERE user_id = ? LIMIT 1', [userId]);
    return rows[0] ? Number(rows[0].balance) : 0;
  },

  getByUserId: async (userId: string) => {
    await connectDB();
    const [rows] = await pool!.query<PointsRow[]>('SELECT * FROM points WHERE user_id = ? LIMIT 1', [userId]);

    if (!rows[0]) {
      return {
        user_id: userId,
        balance: 0,
        total_earned: 0,
        total_spent: 0,
        last_updated: new Date()
      };
    }

    return normalizePoints(rows[0]);
  },

  addPoints: async (userId: string, amount: number, description: string, referenceId: string | null = null) => {
    await connectDB();
    const id = randomUUID();

    await pool!.query<ResultSetHeader>(
      `INSERT INTO points (id, user_id, balance, total_earned, total_spent, last_updated)
       VALUES (?, ?, ?, ?, 0, NOW())
       ON DUPLICATE KEY UPDATE
         balance = balance + VALUES(balance),
         total_earned = total_earned + VALUES(total_earned),
         last_updated = NOW()`,
      [id, userId, amount, amount]
    );

    await pool!.query<ResultSetHeader>(
      `INSERT INTO points_history (
        id, user_id, amount, type, description, reference_id, created_at
      ) VALUES (?, ?, ?, 'EARNED', ?, ?, NOW())`,
      [randomUUID(), userId, amount, description, referenceId]
    );

    return PointsDB.getBalance(userId);
  },

  deductPoints: async (userId: string, amount: number, description: string, referenceId: string | null = null) => {
    const connection = await getConnection();

    try {
      await connection.beginTransaction();

      const [pointRows] = await connection.query<PointsRow[]>(
        'SELECT * FROM points WHERE user_id = ? FOR UPDATE',
        [userId]
      );

      if (!pointRows[0] || Number(pointRows[0].balance) < amount) {
        throw new Error('Insufficient points');
      }

      await connection.query<ResultSetHeader>(
        `UPDATE points
         SET balance = balance - ?, total_spent = total_spent + ?, last_updated = NOW()
         WHERE user_id = ?`,
        [amount, amount, userId]
      );

      await connection.query<ResultSetHeader>(
        `INSERT INTO points_history (
          id, user_id, amount, type, description, reference_id, created_at
        ) VALUES (?, ?, ?, 'SPENT', ?, ?, NOW())`,
        [randomUUID(), userId, -amount, description, referenceId]
      );

      await connection.commit();
      return Number(pointRows[0].balance) - amount;
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  },

  manualAdjustment: async (userId: string, amount: number, description: string, adminId: string) => {
    await connectDB();
    const id = randomUUID();

    await pool!.query<ResultSetHeader>(
      `INSERT INTO points (id, user_id, balance, total_earned, total_spent, last_updated)
       VALUES (?, ?, ?, ?, ?, NOW())
       ON DUPLICATE KEY UPDATE
         balance = balance + VALUES(balance),
         total_earned = total_earned + VALUES(total_earned),
         total_spent = total_spent + VALUES(total_spent),
         last_updated = NOW()`,
      [id, userId, amount, amount > 0 ? amount : 0, amount < 0 ? Math.abs(amount) : 0]
    );

    await pool!.query<ResultSetHeader>(
      `INSERT INTO points_history (
        id, user_id, amount, type, description, reference_id, created_at
      ) VALUES (?, ?, ?, 'ADJUSTED', ?, ?, NOW())`,
      [randomUUID(), userId, amount, `Admin adjustment: ${description}`, adminId]
    );

    return PointsDB.getBalance(userId);
  },

  getHistory: async (userId: string, limit = 50) => {
    await connectDB();
    const [rows] = await pool!.query<RowDataPacket[]>(
      `SELECT id, user_id, amount, type, description, reference_id, created_at
       FROM points_history
       WHERE user_id = ?
       ORDER BY created_at DESC
       LIMIT ?`,
      [userId, limit]
    );

    return rows.map((row) => ({
      _id: row.id,
      id: row.id,
      user_id: row.user_id,
      amount: Number(row.amount),
      type: row.type,
      description: row.description,
      reference_id: row.reference_id,
      created_at: row.created_at
    }));
  }
};

export const PaymentDB = {
  create: async (paymentData: JsonObject) => {
    const id = randomUUID();
    await connectDB();

    await pool!.query<ResultSetHeader>(
      `INSERT INTO payments (
        id, user_id, subscription_id, xendit_payment_id,
        amount, status, payment_method, paid_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
      [
        id,
        paymentData.user_id as string,
        (paymentData.subscription_id as string) ?? null,
        (paymentData.xendit_payment_id as string) ?? null,
        Number(paymentData.amount ?? 0),
        (paymentData.status as string) ?? 'PENDING',
        (paymentData.payment_method as string) ?? null,
        (paymentData.paid_at as Date) ?? null
      ]
    );

    const [rows] = await pool!.query<PaymentRow[]>('SELECT * FROM payments WHERE id = ? LIMIT 1', [id]);
    if (!rows[0]) {
      throw new Error('Failed to create payment');
    }
    return normalizePayment(rows[0]);
  },

  findByXenditId: async (xenditPaymentId: string) => {
    await connectDB();
    const [rows] = await pool!.query<PaymentRow[]>('SELECT * FROM payments WHERE xendit_payment_id = ? LIMIT 1', [xenditPaymentId]);
    return rows[0] ? normalizePayment(rows[0]) : null;
  },

  updateStatus: async (paymentId: string, status: string, paidAt: Date | null = null) => {
    await connectDB();

    if (paidAt) {
      await pool!.query<ResultSetHeader>(
        'UPDATE payments SET status = ?, paid_at = ? WHERE id = ?',
        [status, paidAt, paymentId]
      );
    } else {
      await pool!.query<ResultSetHeader>(
        'UPDATE payments SET status = ? WHERE id = ?',
        [status, paymentId]
      );
    }

    const [rows] = await pool!.query<PaymentRow[]>('SELECT * FROM payments WHERE id = ? LIMIT 1', [paymentId]);
    return rows[0] ? normalizePayment(rows[0]) : null;
  },

  getByUserId: async (userId: string, limit = 50) => {
    await connectDB();
    const [rows] = await pool!.query<PaymentRow[]>(
      `SELECT * FROM payments
       WHERE user_id = ?
       ORDER BY created_at DESC
       LIMIT ?`,
      [userId, limit]
    );
    return rows.map(normalizePayment);
  },

  getAll: async () => {
    await connectDB();
    const [rows] = await pool!.query<(PaymentRow & { user_email: string | null; user_full_name: string | null })[]>(
      `SELECT p.*, u.email AS user_email, u.full_name AS user_full_name
       FROM payments p
       LEFT JOIN users u ON u.id = p.user_id
       ORDER BY p.created_at DESC`
    );

    return rows.map((row) => ({
      ...normalizePayment(row),
      user_id: row.user_id
        ? {
            _id: row.user_id,
            id: row.user_id,
            email: row.user_email,
            full_name: row.user_full_name
          }
        : null
    }));
  }
};

export const WebhookDB = {
  log: async (eventType: string, xenditId: string, status: string, payload: unknown) => {
    const id = randomUUID();
    await connectDB();

    await pool!.query<ResultSetHeader>(
      `INSERT INTO webhook_logs (
        id, event_type, xendit_id, status, payload, processed, created_at
      ) VALUES (?, ?, ?, ?, ?, 0, NOW())`,
      [id, eventType, xenditId, status, JSON.stringify(payload ?? {})]
    );

    const [rows] = await pool!.query<WebhookRow[]>('SELECT * FROM webhook_logs WHERE id = ? LIMIT 1', [id]);
    if (!rows[0]) {
      throw new Error('Failed to log webhook');
    }
    return normalizeWebhook(rows[0]);
  },

  markProcessed: async (logId: string, error: string | null = null) => {
    await connectDB();
    await pool!.query<ResultSetHeader>(
      'UPDATE webhook_logs SET processed = 1, error = ? WHERE id = ?',
      [error, logId]
    );

    const [rows] = await pool!.query<WebhookRow[]>('SELECT * FROM webhook_logs WHERE id = ? LIMIT 1', [logId]);
    return rows[0] ? normalizeWebhook(rows[0]) : null;
  },

  getRecent: async (limit = 50) => {
    await connectDB();
    const [rows] = await pool!.query<WebhookRow[]>(
      `SELECT * FROM webhook_logs
       ORDER BY created_at DESC
       LIMIT ?`,
      [limit]
    );

    return rows.map(normalizeWebhook);
  }
};

export const EventDB = {
  create: async (eventData: JsonObject) => {
    const id = randomUUID();
    await connectDB();

    await pool!.query<ResultSetHeader>(
      `INSERT INTO events (
        id, title, description, event_date, location,
        points_cost, max_attendees, current_attendees, image_url, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
      [
        id,
        eventData.title as string,
        (eventData.description as string) ?? null,
        eventData.event_date as Date,
        (eventData.location as string) ?? null,
        Number(eventData.points_cost ?? 0),
        Number(eventData.max_attendees ?? 0),
        Number(eventData.current_attendees ?? 0),
        (eventData.image_url as string) ?? null,
        (eventData.status as string) ?? 'UPCOMING'
      ]
    );

    const created = await EventDB.getById(id);
    if (!created) {
      throw new Error('Failed to create event');
    }
    return created;
  },

  getAll: async (includeAll = false) => {
    await connectDB();
    const sql = includeAll
      ? 'SELECT * FROM events ORDER BY event_date ASC'
      : "SELECT * FROM events WHERE status <> 'CANCELLED' ORDER BY event_date ASC";
    const [rows] = await pool!.query<EventRow[]>(sql);
    return rows.map(normalizeEvent);
  },

  getById: async (eventId: string) => {
    await connectDB();
    const [rows] = await pool!.query<EventRow[]>('SELECT * FROM events WHERE id = ? LIMIT 1', [eventId]);
    return rows[0] ? normalizeEvent(rows[0]) : null;
  },

  update: async (eventId: string, eventData: JsonObject) => {
    await connectDB();
    const updates = pickUpdateFields(eventData, [
      'title',
      'description',
      'event_date',
      'location',
      'points_cost',
      'max_attendees',
      'current_attendees',
      'image_url',
      'status'
    ]);

    if (Object.keys(updates).length === 0) {
      return EventDB.getById(eventId);
    }

    const { setClause, params } = buildUpdateClause(updates);
    await pool!.query<ResultSetHeader>(`UPDATE events SET ${setClause} WHERE id = ?`, [...params, eventId]);

    return EventDB.getById(eventId);
  },

  delete: async (eventId: string) => {
    await connectDB();
    const event = await EventDB.getById(eventId);
    if (!event) {
      return null;
    }

    await pool!.query<ResultSetHeader>('DELETE FROM events WHERE id = ?', [eventId]);
    return event;
  },

  getUserRegistrations: async (userId: string) => {
    await connectDB();
    const [rows] = await pool!.query<(RegistrationRow & EventRow & { registration_id: string })[]>(
      `SELECT
          er.id AS registration_id,
          er.user_id,
          er.event_id,
          er.points_spent,
          er.reservation_code,
          er.status,
          er.registered_at,
          e.id,
          e.title,
          e.description,
          e.event_date,
          e.location,
          e.points_cost,
          e.max_attendees,
          e.current_attendees,
          e.image_url,
          e.status AS event_status,
          e.created_at
       FROM event_registrations er
       INNER JOIN events e ON e.id = er.event_id
       WHERE er.user_id = ?
       ORDER BY er.registered_at DESC`,
      [userId]
    );

    return rows.map((row) => ({
      _id: row.registration_id,
      id: row.registration_id,
      user_id: row.user_id,
      event_id: {
        _id: row.event_id,
        id: row.event_id,
        title: row.title,
        description: row.description,
        event_date: row.event_date,
        location: row.location,
        points_cost: Number(row.points_cost),
        max_attendees: Number(row.max_attendees),
        current_attendees: Number(row.current_attendees),
        image_url: row.image_url,
        status: (row as unknown as { event_status: string }).event_status,
        created_at: row.created_at
      },
      points_spent: Number(row.points_spent),
      reservation_code: row.reservation_code,
      status: row.status,
      registered_at: row.registered_at
    }));
  },

  getEventRegistrations: async (eventId: string) => {
    await connectDB();
    const [rows] = await pool!.query<(RegistrationRow & { user_email: string | null; user_full_name: string | null })[]>(
      `SELECT
          er.id,
          er.user_id,
          er.event_id,
          er.points_spent,
          er.reservation_code,
          er.status,
          er.registered_at,
          u.email AS user_email,
          u.full_name AS user_full_name
       FROM event_registrations er
       LEFT JOIN users u ON u.id = er.user_id
       WHERE er.event_id = ?
       ORDER BY er.registered_at DESC`,
      [eventId]
    );

    return rows.map((row) => ({
      ...normalizeRegistration(row),
      user_id: {
        _id: row.user_id,
        id: row.user_id,
        email: row.user_email,
        full_name: row.user_full_name
      }
    }));
  },

  register: async (userId: string, eventId: string, pointsSpent: number) => {
    const connection = await getConnection();

    try {
      await connection.beginTransaction();

      const [existing] = await connection.query<RowDataPacket[]>(
        'SELECT id FROM event_registrations WHERE user_id = ? AND event_id = ? LIMIT 1',
        [userId, eventId]
      );
      if (existing.length > 0) {
        throw new Error('Already registered for this event');
      }

      const [events] = await connection.query<EventRow[]>(
        'SELECT * FROM events WHERE id = ? LIMIT 1 FOR UPDATE',
        [eventId]
      );
      const event = events[0];

      if (!event) {
        throw new Error('Event not found');
      }

      if (Number(event.current_attendees) >= Number(event.max_attendees)) {
        throw new Error('Event is full');
      }

      const reservationCode = await generateReservationCode(connection);
      const registrationId = randomUUID();

      await connection.query<ResultSetHeader>(
        `INSERT INTO event_registrations (
          id, user_id, event_id, points_spent, reservation_code, status, registered_at
        ) VALUES (?, ?, ?, ?, ?, 'REGISTERED', NOW())`,
        [registrationId, userId, eventId, pointsSpent, reservationCode]
      );

      await connection.query<ResultSetHeader>(
        'UPDATE events SET current_attendees = current_attendees + 1 WHERE id = ?',
        [eventId]
      );

      await connection.commit();

      const [rows] = await pool!.query<RegistrationRow[]>('SELECT * FROM event_registrations WHERE id = ? LIMIT 1', [registrationId]);
      if (!rows[0]) {
        throw new Error('Failed to create event registration');
      }
      return normalizeRegistration(rows[0]);
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  },

  isUserRegistered: async (userId: string, eventId: string) => {
    await connectDB();
    const [rows] = await pool!.query<RowDataPacket[]>(
      'SELECT id FROM event_registrations WHERE user_id = ? AND event_id = ? LIMIT 1',
      [userId, eventId]
    );
    return rows.length > 0;
  }
};

export const AdminDB = {
  logAction: async (adminId: string, action: string, targetType: string, targetId: string, details: unknown) => {
    const id = randomUUID();
    await connectDB();

    await pool!.query<ResultSetHeader>(
      `INSERT INTO admin_logs (
        id, admin_id, action, target_type, target_id, details, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, NOW())`,
      [id, adminId, action, targetType, targetId, JSON.stringify(details ?? {})]
    );

    const [rows] = await pool!.query<AdminLogRow[]>('SELECT * FROM admin_logs WHERE id = ? LIMIT 1', [id]);
    if (!rows[0]) {
      throw new Error('Failed to log admin action');
    }
    return normalizeAdminLog(rows[0]);
  },

  getRecentLogs: async (limit = 100) => {
    await connectDB();

    const [rows] = await pool!.query<(AdminLogRow & { admin_email: string | null; admin_full_name: string | null })[]>(
      `SELECT
          al.*,
          u.email AS admin_email,
          u.full_name AS admin_full_name
       FROM admin_logs al
       LEFT JOIN users u ON u.id = al.admin_id
       ORDER BY al.created_at DESC
       LIMIT ?`,
      [limit]
    );

    return rows.map((row) => ({
      ...normalizeAdminLog(row),
      admin_id: {
        _id: row.admin_id,
        id: row.admin_id,
        email: row.admin_email,
        full_name: row.admin_full_name
      }
    }));
  },

  getStats: async () => {
    await connectDB();

    const [[totalUsersRow]] = await pool!.query<RowDataPacket[]>('SELECT COUNT(*) AS total FROM users');
    const [[activeMembersRow]] = await pool!.query<RowDataPacket[]>(
      "SELECT COUNT(*) AS total FROM users WHERE subscription_status = 'ACTIVE_MEMBER'"
    );
    const [[totalSubscriptionsRow]] = await pool!.query<RowDataPacket[]>(
      "SELECT COUNT(*) AS total FROM subscriptions WHERE status = 'ACTIVE'"
    );
    const [[totalRevenueRow]] = await pool!.query<RowDataPacket[]>(
      "SELECT COALESCE(SUM(amount), 0) AS total FROM payments WHERE status = 'SUCCEEDED'"
    );
    const [[totalEventsRow]] = await pool!.query<RowDataPacket[]>('SELECT COUNT(*) AS total FROM events');
    const [[upcomingEventsRow]] = await pool!.query<RowDataPacket[]>(
      "SELECT COUNT(*) AS total FROM events WHERE status = 'UPCOMING' AND event_date >= NOW()"
    );

    return {
      totalUsers: Number(totalUsersRow.total ?? 0),
      activeMembers: Number(activeMembersRow.total ?? 0),
      totalSubscriptions: Number(totalSubscriptionsRow.total ?? 0),
      totalRevenue: Number(totalRevenueRow.total ?? 0),
      totalEvents: Number(totalEventsRow.total ?? 0),
      upcomingEvents: Number(upcomingEventsRow.total ?? 0)
    };
  }
};

export const AppConfigDB = {
  getByKey: async (key: string) => {
    await connectDB();
    const [rows] = await pool!.query<AppConfigRow[]>(
      'SELECT * FROM app_config WHERE config_key = ? LIMIT 1',
      [key]
    );

    return rows[0] ? normalizeAppConfig(rows[0]) : null;
  },

  upsert: async (key: string, value: unknown, updatedBy?: string) => {
    const id = randomUUID();
    await connectDB();

    await pool!.query<ResultSetHeader>(
      `INSERT INTO app_config (id, config_key, value, updated_by, updated_at)
       VALUES (?, ?, ?, ?, NOW())
       ON DUPLICATE KEY UPDATE
         value = VALUES(value),
         updated_by = VALUES(updated_by),
         updated_at = NOW()`,
      [id, key, JSON.stringify(value ?? {}), updatedBy ?? null]
    );

    return AppConfigDB.getByKey(key);
  }
};

export const MySQLDB = {
  query: async <T = unknown[]>(sql: string, params: unknown[] = []) => {
    await connectDB();
    const [rows] = await pool!.query(sql, params);
    return rows as T;
  }
};
