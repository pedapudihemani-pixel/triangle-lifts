import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { getDb } from '../db/database.js';
import { requireAuth, signUserToken } from '../middleware/authMiddleware.js';

const router = Router();

function serializeUser(row) {
  return {
    id: row.id,
    fullName: row.full_name,
    email: row.email,
    mobile: row.mobile,
    city: row.city,
    residenceType: row.residence_type,
    isGuest: false,
    preferences: {
      siteSurveyAlerts: Boolean(row.site_survey_alerts),
      useMetricDimensions: Boolean(row.use_metric_dimensions),
    },
  };
}

router.post('/register', async (req, res) => {
  try {
    const fullName = String(req.body.full_name || req.body.fullName || '').trim();
    const email = String(req.body.email || '').trim().toLowerCase();
    const mobile = String(req.body.mobile || '').trim();
    const city = String(req.body.city || '').trim();
    const password = String(req.body.password || '');

    if (!fullName || !email || !mobile || password.length < 8) {
      return res.status(400).json({
        error:
          'Full name, email, mobile number, and password (min 8 characters) are required.',
      });
    }

    const db = getDb();
    const existing = db
      .prepare('SELECT id FROM users WHERE LOWER(email) = ?')
      .get(email);

    if (existing) {
      return res.status(409).json({
        error: 'An account with this email address already exists.',
      });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const id = `usr_${crypto.randomUUID()}`;
    const createdAt = new Date().toISOString();

    db.prepare(
      `INSERT INTO users (
        id, full_name, email, mobile, city, residence_type,
        password_hash, site_survey_alerts, use_metric_dimensions, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, 1, ?)`,
    ).run(id, fullName, email, mobile, city, 'Residential Villa', passwordHash, createdAt);

    const created = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    const token = signUserToken(created);

    return res.status(201).json({
      token,
      user: serializeUser(created),
    });
  } catch (err) {
    return res.status(500).json({ error: `Registration failed: ${err.message}` });
  }
});

router.post('/login', async (req, res) => {
  try {
    const identifier = String(
      req.body.identifier || req.body.email || '',
    ).trim();
    const password = String(req.body.password || '');

    if (!identifier || !password) {
      return res.status(400).json({
        error: 'Email or mobile number and password are required.',
      });
    }

    const db = getDb();
    const user = db
      .prepare(
        'SELECT * FROM users WHERE LOWER(email) = LOWER(?) OR mobile = ? LIMIT 1',
      )
      .get(identifier, identifier);

    if (!user) {
      return res.status(401).json({
        error: 'Invalid credentials. Please check your email/mobile and password.',
      });
    }

    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) {
      return res.status(401).json({
        error: 'Invalid credentials. Please check your email/mobile and password.',
      });
    }

    const token = signUserToken(user);
    return res.json({
      token,
      user: serializeUser(user),
    });
  } catch (err) {
    return res.status(500).json({ error: `Login failed: ${err.message}` });
  }
});

router.get('/me', requireAuth, (req, res) => {
  const db = getDb();
  const user = db
    .prepare('SELECT * FROM users WHERE id = ?')
    .get(req.auth.userId);
  if (!user) {
    return res.status(404).json({ error: 'User account not found.' });
  }
  return res.json({ user: serializeUser(user) });
});

router.patch('/preferences', requireAuth, (req, res) => {
  const db = getDb();
  const existing = db
    .prepare('SELECT * FROM users WHERE id = ?')
    .get(req.auth.userId);
  if (!existing) {
    return res.status(404).json({ error: 'User account not found.' });
  }

  const siteSurveyAlerts =
    typeof req.body.siteSurveyAlerts === 'boolean'
      ? req.body.siteSurveyAlerts
        ? 1
        : 0
      : existing.site_survey_alerts;

  const useMetricDimensions =
    typeof req.body.useMetricDimensions === 'boolean'
      ? req.body.useMetricDimensions
        ? 1
        : 0
      : existing.use_metric_dimensions;

  db.prepare(
    `UPDATE users
     SET site_survey_alerts = ?, use_metric_dimensions = ?
     WHERE id = ?`,
  ).run(siteSurveyAlerts, useMetricDimensions, req.auth.userId);

  const updated = db
    .prepare('SELECT * FROM users WHERE id = ?')
    .get(req.auth.userId);

  return res.json({ user: serializeUser(updated) });
});

// In-memory short-lived reset codes (15 min expiry)
const resetCodes = new Map();

/**
 * POST /api/v1/auth/forgot-password
 * Verifies the user exists in SQLite and issues a 6-digit recovery code.
 */
router.post('/forgot-password', (req, res) => {
  const identifier = String(
    req.body.identifier || req.body.email || '',
  ).trim();

  if (!identifier) {
    return res
      .status(400)
      .json({ error: 'Please enter your registered email or mobile number.' });
  }

  const db = getDb();
  const user = db
    .prepare(
      'SELECT id, email, full_name FROM users WHERE LOWER(email) = LOWER(?) OR mobile = ? LIMIT 1',
    )
    .get(identifier, identifier);

  if (!user) {
    return res.status(404).json({
      error: 'No registered account found with that email or mobile number.',
    });
  }

  const code = String(100000 + Math.floor(Math.random() * 900000));
  resetCodes.set(user.id, {
    code,
    expiresAt: Date.now() + 15 * 60 * 1000,
  });

  return res.json({
    message: `Verification code generated for ${user.email}.`,
    email: user.email,
    devResetCode: code,
  });
});

/**
 * POST /api/v1/auth/reset-password
 * Verifies the 6-digit code and updates the user's bcrypt password hash in SQLite.
 */
router.post('/reset-password', async (req, res) => {
  try {
    const identifier = String(
      req.body.identifier || req.body.email || '',
    ).trim();
    const code = String(req.body.code || '').trim();
    const newPassword = String(req.body.newPassword || req.body.password || '');

    if (!identifier || !code || newPassword.length < 8) {
      return res.status(400).json({
        error:
          'Email/mobile, 6-digit verification code, and new password (min 8 chars) are required.',
      });
    }

    const db = getDb();
    const user = db
      .prepare(
        'SELECT id, email FROM users WHERE LOWER(email) = LOWER(?) OR mobile = ? LIMIT 1',
      )
      .get(identifier, identifier);

    if (!user) {
      return res.status(404).json({ error: 'Account not found.' });
    }

    const record = resetCodes.get(user.id);
    if (!record || record.code !== code || Date.now() > record.expiresAt) {
      return res.status(400).json({
        error: 'Invalid or expired verification code. Please request a new code.',
      });
    }

    const passwordHash = await bcrypt.hash(newPassword, 10);
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(
      passwordHash,
      user.id,
    );
    resetCodes.delete(user.id);

    return res.json({
      message: 'Your password has been updated successfully. You can now sign in.',
    });
  } catch (err) {
    return res
      .status(500)
      .json({ error: `Password reset failed: ${err.message}` });
  }
});

export default router;
