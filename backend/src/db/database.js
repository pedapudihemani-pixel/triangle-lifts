import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import bcrypt from 'bcryptjs';
import { env } from '../config/env.js';
import { LIFT_MODELS_SEED } from '../data/liftSeedData.js';

let dbInstance = null;

export function initDatabase(dbPath) {
  const resolvedPath =
    dbPath || path.resolve(process.cwd(), 'data', 'triangle_lifts.db');

  if (resolvedPath !== ':memory:') {
    fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
  }

  const db = new DatabaseSync(resolvedPath);
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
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

  const upsertLift = db.prepare(`
    INSERT INTO lift_models (
      id, model_number, name, short_name, category_tag, categories_json,
      hero_badge, short_description, detailed_description, image_path,
      width_mm, depth_mm, is_cylindrical, load_capacity_kg, passenger_capacity,
      pit_requirement_mm, pit_label, max_floors, max_travel_meters,
      finish_summary, base_unit_price_inr, shaft_estimate_inr,
      installation_estimate_inr
    ) VALUES (
      @id, @model_number, @name, @short_name, @category_tag, @categories_json,
      @hero_badge, @short_description, @detailed_description, @image_path,
      @width_mm, @depth_mm, @is_cylindrical, @load_capacity_kg, @passenger_capacity,
      @pit_requirement_mm, @pit_label, @max_floors, @max_travel_meters,
      @finish_summary, @base_unit_price_inr, @shaft_estimate_inr,
      @installation_estimate_inr
    )
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      short_name = excluded.short_name,
      category_tag = excluded.category_tag,
      categories_json = excluded.categories_json,
      hero_badge = excluded.hero_badge,
      short_description = excluded.short_description,
      detailed_description = excluded.detailed_description,
      image_path = excluded.image_path,
      width_mm = excluded.width_mm,
      depth_mm = excluded.depth_mm,
      is_cylindrical = excluded.is_cylindrical,
      load_capacity_kg = excluded.load_capacity_kg,
      passenger_capacity = excluded.passenger_capacity,
      pit_requirement_mm = excluded.pit_requirement_mm,
      pit_label = excluded.pit_label,
      max_floors = excluded.max_floors,
      max_travel_meters = excluded.max_travel_meters,
      finish_summary = excluded.finish_summary,
      base_unit_price_inr = excluded.base_unit_price_inr,
      shaft_estimate_inr = excluded.shaft_estimate_inr,
      installation_estimate_inr = excluded.installation_estimate_inr;
  `);

  for (const model of LIFT_MODELS_SEED) {
    const { categories, ...fields } = model;
    upsertLift.run({
      ...fields,
      categories_json: JSON.stringify(categories),
    });
  }

  // Ensure role column exists on existing databases
  const userCols = db.prepare('PRAGMA table_info(users)').all();
  if (!userCols.some((c) => c.name === 'role')) {
    db.exec("ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'customer'");
  }

  // Ensure default admin account exists
  const existingAdmin = db
    .prepare('SELECT id FROM users WHERE LOWER(email) = LOWER(?)')
    .get(env.adminEmail);
  if (!existingAdmin) {
    const adminHash = bcrypt.hashSync(env.adminPassword, 10);
    db.prepare(
      `INSERT INTO users (
        id, full_name, email, mobile, city, residence_type, role,
        password_hash, site_survey_alerts, use_metric_dimensions, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'admin', ?, 1, 1, ?)`,
    ).run(
      `adm_${crypto.randomUUID()}`,
      'TRIANGLE LIFTS Admin',
      env.adminEmail,
      '+91 00000 00000',
      'Headquarters',
      'Showroom Admin',
      adminHash,
      new Date().toISOString(),
    );
  }

  // Ensure default customer demo account survives ephemeral Render restarts
  const existingCustomer = db
    .prepare('SELECT id FROM users WHERE LOWER(email) = LOWER(?)')
    .get('hemani@trianglelifts.com');
  if (!existingCustomer) {
    const customerHash = bcrypt.hashSync('Triangle@123', 10);
    db.prepare(
      `INSERT INTO users (
        id, full_name, email, mobile, city, residence_type, role,
        password_hash, site_survey_alerts, use_metric_dimensions, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'customer', ?, 1, 1, ?)`,
    ).run(
      'usr_hemani_default',
      'Hemani',
      'hemani@trianglelifts.com',
      '+91 98450 12345',
      'Visakhapatnam',
      'Residential Villa',
      customerHash,
      new Date().toISOString(),
    );
  }

  dbInstance = db;
  return db;
}

export function getDb() {
  if (!dbInstance) {
    return initDatabase();
  }
  return dbInstance;
}
