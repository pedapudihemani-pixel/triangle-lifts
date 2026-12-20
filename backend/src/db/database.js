import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import bcrypt from 'bcryptjs';
import mysql from 'mysql2/promise';
import { env } from '../config/env.js';
import { LIFT_MODELS_SEED } from '../data/liftSeedData.js';

let adapter = null;

function createSqliteAdapter(sqliteDb) {
  return {
    dialect: 'sqlite',
    async get(sql, params = []) {
      return sqliteDb.prepare(sql).get(...params) ?? null;
    },
    async all(sql, params = []) {
      return sqliteDb.prepare(sql).all(...params);
    },
    async run(sql, params = []) {
      const result = sqliteDb.prepare(sql).run(...params);
      return { changes: Number(result.changes || 0) };
    },
    async close() {
      sqliteDb.close();
    },
  };
}

function createMysqlAdapter(pool) {
  return {
    dialect: 'mysql',
    async get(sql, params = []) {
      const [rows] = await pool.execute(sql, params);
      return rows[0] ?? null;
    },
    async all(sql, params = []) {
      const [rows] = await pool.execute(sql, params);
      return rows;
    },
    async run(sql, params = []) {
      const [result] = await pool.execute(sql, params);
      return { changes: Number(result.affectedRows || 0) };
    },
    async close() {
      await pool.end();
    },
  };
}

async function seedDefaults(db) {
  for (const model of LIFT_MODELS_SEED) {
    const existing = await db.get('SELECT id FROM lift_models WHERE id = ?', [
      model.id,
    ]);
    if (!existing) {
      await db.run(
        `INSERT INTO lift_models (
          id, model_number, name, short_name, category_tag, categories_json,
          hero_badge, short_description, detailed_description, image_path,
          width_mm, depth_mm, is_cylindrical, load_capacity_kg, passenger_capacity,
          pit_requirement_mm, pit_label, max_floors, max_travel_meters,
          finish_summary, base_unit_price_inr, shaft_estimate_inr,
          installation_estimate_inr
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          model.id,
          model.model_number,
          model.name,
          model.short_name,
          model.category_tag,
          JSON.stringify(model.categories),
          model.hero_badge,
          model.short_description,
          model.detailed_description,
          model.image_path,
          model.width_mm,
          model.depth_mm,
          model.is_cylindrical,
          model.load_capacity_kg,
          model.passenger_capacity,
          model.pit_requirement_mm,
          model.pit_label,
          model.max_floors,
          model.max_travel_meters,
          model.finish_summary,
          model.base_unit_price_inr,
          model.shaft_estimate_inr,
          model.installation_estimate_inr,
        ],
      );
    }
  }

  const existingAdmin = await db.get(
    'SELECT id FROM users WHERE LOWER(email) = LOWER(?)',
    [env.adminEmail],
  );
  if (!existingAdmin) {
    const adminHash = bcrypt.hashSync(env.adminPassword, 10);
    await db.run(
      `INSERT INTO users (
        id, full_name, email, mobile, city, residence_type, role,
        password_hash, site_survey_alerts, use_metric_dimensions, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'admin', ?, 1, 1, ?)`,
      [
        `adm_${crypto.randomUUID()}`,
        'TRIANGLE LIFTS Admin',
        env.adminEmail,
        '+91 00000 00000',
        'Headquarters',
        'Showroom Admin',
        adminHash,
        new Date().toISOString(),
      ],
    );
  }

  const existingCustomer = await db.get(
    'SELECT id FROM users WHERE LOWER(email) = LOWER(?)',
    ['hemani@trianglelifts.com'],
  );
  if (!existingCustomer) {
    const customerHash = bcrypt.hashSync('Triangle@123', 10);
    await db.run(
      `INSERT INTO users (
        id, full_name, email, mobile, city, residence_type, role,
        password_hash, site_survey_alerts, use_metric_dimensions, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'customer', ?, 1, 1, ?)`,
      [
        'usr_hemani_default',
        'Hemani',
        'hemani@trianglelifts.com',
        '+91 98450 12345',
        'Visakhapatnam',
        'Residential Villa',
        customerHash,
        new Date().toISOString(),
      ],
    );
  }
}

export async function initDatabase(dbPath) {
  const useMysql = env.dbType === 'mysql' && dbPath !== ':memory:';

  if (useMysql) {
    const bootstrap = await mysql.createConnection({
      host: env.dbHost,
      port: env.dbPort,
      user: env.dbUsername,
      password: env.dbPassword,
      allowPublicKeyRetrieval: true,
    });
    await bootstrap.query(
      `CREATE DATABASE IF NOT EXISTS \`${env.dbDatabase.replace(/[^a-zA-Z0-9_]/g, '')}\``,
    );
    await bootstrap.end();

    const pool = mysql.createPool({
      host: env.dbHost,
      port: env.dbPort,
      user: env.dbUsername,
      password: env.dbPassword,
      database: env.dbDatabase,
      waitForConnections: true,
      connectionLimit: 10,
      allowPublicKeyRetrieval: true,
    });

    await pool.query(`
      CREATE TABLE IF NOT EXISTS users (
        id VARCHAR(64) PRIMARY KEY,
        full_name VARCHAR(160) NOT NULL,
        email VARCHAR(190) UNIQUE NOT NULL,
        mobile VARCHAR(40) NOT NULL,
        city VARCHAR(120) NOT NULL DEFAULT '',
        residence_type VARCHAR(120) NOT NULL DEFAULT 'Residential Villa',
        role VARCHAR(32) NOT NULL DEFAULT 'customer',
        password_hash VARCHAR(255) NOT NULL,
        site_survey_alerts TINYINT(1) NOT NULL DEFAULT 1,
        use_metric_dimensions TINYINT(1) NOT NULL DEFAULT 1,
        created_at VARCHAR(40) NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS lift_models (
        id VARCHAR(64) PRIMARY KEY,
        model_number INT NOT NULL UNIQUE,
        name VARCHAR(200) NOT NULL,
        short_name VARCHAR(80) NOT NULL,
        category_tag VARCHAR(80) NOT NULL,
        categories_json TEXT NOT NULL,
        hero_badge VARCHAR(100) NOT NULL,
        short_description TEXT NOT NULL,
        detailed_description TEXT NOT NULL,
        image_path VARCHAR(255) NOT NULL,
        width_mm INT NOT NULL,
        depth_mm INT NOT NULL,
        is_cylindrical TINYINT(1) NOT NULL DEFAULT 0,
        load_capacity_kg INT NOT NULL,
        passenger_capacity INT NOT NULL,
        pit_requirement_mm INT NOT NULL,
        pit_label VARCHAR(100) NOT NULL,
        max_floors INT NOT NULL,
        max_travel_meters INT NOT NULL,
        finish_summary VARCHAR(160) NOT NULL,
        base_unit_price_inr INT NOT NULL,
        shaft_estimate_inr INT NOT NULL,
        installation_estimate_inr INT NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS saved_renders (
        id VARCHAR(64) PRIMARY KEY,
        user_id VARCHAR(64) NOT NULL,
        lift_model_id VARCHAR(64) NOT NULL,
        lift_model_code VARCHAR(40) NOT NULL,
        lift_model_name VARCHAR(200) NOT NULL,
        room_label VARCHAR(120) NOT NULL,
        preview_image_path TEXT NOT NULL,
        house_photo_path TEXT NULL,
        fit_score_percent INT NULL,
        is_ai_generated TINYINT(1) NOT NULL DEFAULT 0,
        created_at VARCHAR(40) NOT NULL,
        CONSTRAINT fk_renders_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS enquiries (
        id VARCHAR(64) PRIMARY KEY,
        reference_code VARCHAR(40) NOT NULL UNIQUE,
        user_id VARCHAR(64) NULL,
        lift_model_id VARCHAR(64) NOT NULL,
        lift_model_name VARCHAR(200) NOT NULL,
        customer_name VARCHAR(160) NOT NULL,
        mobile VARCHAR(40) NOT NULL,
        address_summary VARCHAR(255) NOT NULL,
        floors_label VARCHAR(80) NOT NULL,
        status_label VARCHAR(64) NOT NULL,
        preferred_survey_date VARCHAR(40) NOT NULL,
        notes TEXT NOT NULL,
        validity_days INT NOT NULL DEFAULT 30,
        milestones_json LONGTEXT NOT NULL,
        quotation_items_json LONGTEXT NOT NULL,
        attached_photo_paths_json LONGTEXT NOT NULL,
        created_at VARCHAR(40) NOT NULL,
        CONSTRAINT fk_enquiries_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);

    adapter = createMysqlAdapter(pool);
    await seedDefaults(adapter);
    return adapter;
  }

  // SQLite mode (used in unit tests or when DB_TYPE=sqlite)
  const resolvedPath =
    dbPath || path.resolve(process.cwd(), 'data', 'triangle_lifts.db');
  if (resolvedPath !== ':memory:') {
    fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
  }

  const sqliteDb = new DatabaseSync(resolvedPath);
  sqliteDb.exec('PRAGMA foreign_keys = ON;');
  sqliteDb.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      full_name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      mobile TEXT NOT NULL,
      city TEXT NOT NULL DEFAULT '',
      residence_type TEXT NOT NULL DEFAULT 'Residential Villa',
      role TEXT NOT NULL DEFAULT 'customer',
      password_hash TEXT NOT NULL,
      site_survey_alerts INTEGER NOT NULL DEFAULT 1,
      use_metric_dimensions INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS lift_models (
      id TEXT PRIMARY KEY,
      model_number INTEGER NOT NULL UNIQUE,
      name TEXT NOT NULL,
      short_name TEXT NOT NULL,
      category_tag TEXT NOT NULL,
      categories_json TEXT NOT NULL,
      hero_badge TEXT NOT NULL,
      short_description TEXT NOT NULL,
      detailed_description TEXT NOT NULL,
      image_path TEXT NOT NULL,
      width_mm INTEGER NOT NULL,
      depth_mm INTEGER NOT NULL,
      is_cylindrical INTEGER NOT NULL,
      load_capacity_kg INTEGER NOT NULL,
      passenger_capacity INTEGER NOT NULL,
      pit_requirement_mm INTEGER NOT NULL,
      pit_label TEXT NOT NULL,
      max_floors INTEGER NOT NULL,
      max_travel_meters INTEGER NOT NULL,
      finish_summary TEXT NOT NULL,
      base_unit_price_inr INTEGER NOT NULL,
      shaft_estimate_inr INTEGER NOT NULL,
      installation_estimate_inr INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS saved_renders (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      lift_model_id TEXT NOT NULL,
      lift_model_code TEXT NOT NULL,
      lift_model_name TEXT NOT NULL,
      room_label TEXT NOT NULL,
      preview_image_path TEXT NOT NULL,
      house_photo_path TEXT,
      fit_score_percent INTEGER,
      is_ai_generated INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS enquiries (
      id TEXT PRIMARY KEY,
      reference_code TEXT NOT NULL UNIQUE,
      user_id TEXT,
      lift_model_id TEXT NOT NULL,
      lift_model_name TEXT NOT NULL,
      customer_name TEXT NOT NULL,
      mobile TEXT NOT NULL,
      address_summary TEXT NOT NULL,
      floors_label TEXT NOT NULL,
      status_label TEXT NOT NULL,
      preferred_survey_date TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      validity_days INTEGER NOT NULL DEFAULT 30,
      milestones_json TEXT NOT NULL,
      quotation_items_json TEXT NOT NULL,
      attached_photo_paths_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
    );
  `);

  adapter = createSqliteAdapter(sqliteDb);
  await seedDefaults(adapter);
  return adapter;
}

export function getDb() {
  if (!adapter) {
    throw new Error('Database not initialized. Call await initDatabase() first.');
  }
  return adapter;
}
