import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { env } from '../config/env.js';
import { getDb } from '../db/database.js';
import { requireAdmin, signUserToken } from '../middleware/authMiddleware.js';
import { modelPhotoUpload } from '../middleware/uploadMiddleware.js';

const router = Router();

const MILESTONE_TITLES = [
  'Enquiry & AI Preview Received',
  'Engineer Site Survey',
  'Quotation Approval',
  'Custom Cabin Fabrication',
  'Home Installation & Handover',
];

const STATUS_BY_STEP = {
  1: 'Received',
  2: 'Site Survey',
  3: 'Quotation Review',
  4: 'In Fabrication',
  5: 'Installation',
  6: 'Completed',
};

function formatShortDate(date) {
  const months = [
    'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
  ];
  return `${months[date.getMonth()]} ${date.getDate()}`;
}

/**
 * POST /api/v1/admin/login
 */
router.post('/login', async (req, res) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const db = getDb();
    const admin = db
      .prepare("SELECT * FROM users WHERE LOWER(email) = ? AND role = 'admin' LIMIT 1")
      .get(email);

    if (!admin) {
      return res.status(401).json({ error: 'Invalid admin credentials.' });
    }

    const valid = await bcrypt.compare(password, admin.password_hash);
    if (!valid) {
      return res.status(401).json({ error: 'Invalid admin credentials.' });
    }

    const token = signUserToken(admin);
    return res.json({
      token,
      admin: {
        id: admin.id,
        fullName: admin.full_name,
        email: admin.email,
        role: admin.role,
      },
    });
  } catch (err) {
    return res.status(500).json({ error: `Admin login failed: ${err.message}` });
  }
});

/**
 * GET /api/v1/admin/dashboard
 */
router.get('/dashboard', requireAdmin, (_req, res) => {
  const db = getDb();
  const totalCustomers = db
    .prepare("SELECT COUNT(*) as c FROM users WHERE role = 'customer'")
    .get().c;
  const totalLifts = db.prepare('SELECT COUNT(*) as c FROM lift_models').get().c;
  const totalEnquiries = db.prepare('SELECT COUNT(*) as c FROM enquiries').get().c;
  const activeSurveys = db
    .prepare("SELECT COUNT(*) as c FROM enquiries WHERE status_label != 'Completed'")
    .get().c;
  const totalRenders = db
    .prepare('SELECT COUNT(*) as c FROM saved_renders')
    .get().c;

  return res.json({
    metrics: {
      totalCustomers,
      totalLifts,
      totalEnquiries,
      activeSurveys,
      totalRenders,
      aiConfigured: env.isAiProviderConfigured,
    },
  });
});

/**
 * GET /api/v1/admin/lifts
 */
router.get('/lifts', requireAdmin, (req, res) => {
  const db = getDb();
  const baseUrl = `${req.protocol}://${req.get('host')}`;
  const rows = db
    .prepare('SELECT * FROM lift_models ORDER BY model_number ASC')
    .all();

  return res.json({
    lifts: rows.map((row) => ({
      ...row,
      categories: JSON.parse(row.categories_json),
      imageUrl: row.image_path.startsWith('http')
        ? row.image_path
        : `${baseUrl}${row.image_path}`,
    })),
  });
});

/**
 * POST /api/v1/admin/lifts
 */
router.post(
  '/lifts',
  requireAdmin,
  modelPhotoUpload.single('image'),
  (req, res) => {
    try {
      const db = getDb();
      const maxNumRow = db
        .prepare('SELECT COALESCE(MAX(model_number), 0) as maxNum FROM lift_models')
        .get();
      const modelNumber = Number(req.body.model_number || maxNumRow.maxNum + 1);
      const id = `model_${String(modelNumber).padStart(2, '0')}_${crypto.randomBytes(2).toString('hex')}`;

      const name = String(req.body.name || '').trim();
      const shortName = String(req.body.short_name || name.split(' ')[0] || 'Lift').trim();
      const categoryTag = String(req.body.category_tag || 'RESIDENTIAL').trim().toUpperCase();
      const heroBadge = String(req.body.hero_badge || 'ARCHITECTURAL').trim().toUpperCase();
      const shortDescription = String(req.body.short_description || '').trim();
      const detailedDescription = String(
        req.body.detailed_description || shortDescription,
      ).trim();
      const finishSummary = String(req.body.finish_summary || 'Glass & Metal').trim();

      if (!name || !shortDescription) {
        return res.status(400).json({
          error: 'Lift name and short description are required.',
        });
      }

      const rawCategories = String(req.body.categories || 'all,glass')
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean);
      if (!rawCategories.includes('all')) rawCategories.unshift('all');

      const imagePath = req.file
        ? `/uploads/models/${req.file.filename}`
        : String(req.body.image_path || '/assets/models/model_01.jpg').trim();

      db.prepare(
        `INSERT INTO lift_models (
          id, model_number, name, short_name, category_tag, categories_json,
          hero_badge, short_description, detailed_description, image_path,
          width_mm, depth_mm, is_cylindrical, load_capacity_kg, passenger_capacity,
          pit_requirement_mm, pit_label, max_floors, max_travel_meters,
          finish_summary, base_unit_price_inr, shaft_estimate_inr,
          installation_estimate_inr
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        modelNumber,
        name,
        shortName,
        categoryTag,
        JSON.stringify(rawCategories),
        heroBadge,
        shortDescription,
        detailedDescription,
        imagePath,
        Number(req.body.width_mm || 1100),
        Number(req.body.depth_mm || 1200),
        req.body.is_cylindrical === 'true' || req.body.is_cylindrical === true ? 1 : 0,
        Number(req.body.load_capacity_kg || 400),
        Number(req.body.passenger_capacity || 4),
        Number(req.body.pit_requirement_mm || 0),
        String(req.body.pit_label || 'Pitless Option').trim(),
        Number(req.body.max_floors || 4),
        Number(req.body.max_travel_meters || 14),
        finishSummary,
        Number(req.body.base_unit_price_inr || 1200000),
        Number(req.body.shaft_estimate_inr || 220000),
        Number(req.body.installation_estimate_inr || 85000),
      );

      const created = db.prepare('SELECT * FROM lift_models WHERE id = ?').get(id);
      return res.status(201).json({ lift: created });
    } catch (err) {
      return res.status(500).json({ error: `Could not add lift model: ${err.message}` });
    }
  },
);

/**
 * PUT /api/v1/admin/lifts/:id
 */
router.put(
  '/lifts/:id',
  requireAdmin,
  modelPhotoUpload.single('image'),
  (req, res) => {
    try {
      const db = getDb();
      const existing = db
        .prepare('SELECT * FROM lift_models WHERE id = ?')
        .get(req.params.id);
      if (!existing) {
        return res.status(404).json({ error: 'Lift model not found.' });
      }

      const imagePath = req.file
        ? `/uploads/models/${req.file.filename}`
        : existing.image_path;

      const rawCategories = req.body.categories
        ? String(req.body.categories)
            .split(',')
            .map((c) => c.trim())
            .filter(Boolean)
        : JSON.parse(existing.categories_json);
      if (!rawCategories.includes('all')) rawCategories.unshift('all');

      db.prepare(
        `UPDATE lift_models SET
          name = ?, short_name = ?, category_tag = ?, categories_json = ?,
          hero_badge = ?, short_description = ?, detailed_description = ?,
          image_path = ?, width_mm = ?, depth_mm = ?, load_capacity_kg = ?,
          passenger_capacity = ?, pit_requirement_mm = ?, pit_label = ?,
          max_floors = ?, max_travel_meters = ?, finish_summary = ?,
          base_unit_price_inr = ?, shaft_estimate_inr = ?, installation_estimate_inr = ?
         WHERE id = ?`,
      ).run(
        String(req.body.name || existing.name).trim(),
        String(req.body.short_name || existing.short_name).trim(),
        String(req.body.category_tag || existing.category_tag).trim().toUpperCase(),
        JSON.stringify(rawCategories),
        String(req.body.hero_badge || existing.hero_badge).trim().toUpperCase(),
        String(req.body.short_description || existing.short_description).trim(),
        String(req.body.detailed_description || existing.detailed_description).trim(),
        imagePath,
        Number(req.body.width_mm ?? existing.width_mm),
        Number(req.body.depth_mm ?? existing.depth_mm),
        Number(req.body.load_capacity_kg ?? existing.load_capacity_kg),
        Number(req.body.passenger_capacity ?? existing.passenger_capacity),
        Number(req.body.pit_requirement_mm ?? existing.pit_requirement_mm),
        String(req.body.pit_label || existing.pit_label).trim(),
        Number(req.body.max_floors ?? existing.max_floors),
        Number(req.body.max_travel_meters ?? existing.max_travel_meters),
        String(req.body.finish_summary || existing.finish_summary).trim(),
        Number(req.body.base_unit_price_inr ?? existing.base_unit_price_inr),
        Number(req.body.shaft_estimate_inr ?? existing.shaft_estimate_inr),
        Number(req.body.installation_estimate_inr ?? existing.installation_estimate_inr),
        req.params.id,
      );

      const updated = db
        .prepare('SELECT * FROM lift_models WHERE id = ?')
        .get(req.params.id);
      return res.json({ lift: updated });
    } catch (err) {
      return res.status(500).json({ error: `Could not update lift: ${err.message}` });
    }
  },
);

/**
 * DELETE /api/v1/admin/lifts/:id
 */
router.delete('/lifts/:id', requireAdmin, (req, res) => {
  const db = getDb();
  const result = db
    .prepare('DELETE FROM lift_models WHERE id = ?')
    .run(req.params.id);
  if (result.changes === 0) {
    return res.status(404).json({ error: 'Lift model not found.' });
  }
  return res.status(204).send();
});

/**
 * GET /api/v1/admin/enquiries
 */
router.get('/enquiries', requireAdmin, (_req, res) => {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM enquiries ORDER BY created_at DESC')
    .all();

  return res.json({
    enquiries: rows.map((row) => ({
      id: row.id,
      referenceCode: row.reference_code,
      liftModelId: row.lift_model_id,
      liftModelName: row.lift_model_name,
      customerName: row.customer_name,
      mobile: row.mobile,
      addressSummary: row.address_summary,
      floorsLabel: row.floors_label,
      statusLabel: row.status_label,
      preferredSurveyDate: row.preferred_survey_date,
      notes: row.notes,
      validityDays: row.validity_days,
      milestones: JSON.parse(row.milestones_json),
      quotationItems: JSON.parse(row.quotation_items_json),
      attachedPhotoPaths: JSON.parse(row.attached_photo_paths_json),
      createdAt: row.created_at,
    })),
  });
});

/**
 * PATCH /api/v1/admin/enquiries/:id
 * Updates active installation milestone step (1..6) and/or quotation amounts.
 */
router.patch('/enquiries/:id', requireAdmin, (req, res) => {
  const db = getDb();
  const existing = db
    .prepare('SELECT * FROM enquiries WHERE id = ?')
    .get(req.params.id);
  if (!existing) {
    return res.status(404).json({ error: 'Enquiry not found.' });
  }

  let milestones = JSON.parse(existing.milestones_json);
  let statusLabel = existing.status_label;

  if (req.body.activeStep !== undefined) {
    const activeStep = Number(req.body.activeStep);
    const today = formatShortDate(new Date());
    milestones = MILESTONE_TITLES.map((title, idx) => {
      const stepNum = idx + 1;
      const prev = milestones[idx];
      let status = 'pending';
      let dateLabel = prev?.dateLabel || null;
      if (stepNum < activeStep) {
        status = 'completed';
        dateLabel = dateLabel || today;
      } else if (stepNum === activeStep) {
        status = 'active';
        dateLabel = dateLabel || today;
      }
      return { stepNumber: stepNum, title, status, dateLabel };
    });
    statusLabel = STATUS_BY_STEP[activeStep] || statusLabel;
  }

  let quotationItems = JSON.parse(existing.quotation_items_json);
  if (Array.isArray(req.body.quotationItems) && req.body.quotationItems.length > 0) {
    quotationItems = req.body.quotationItems.map((item) => ({
      label: String(item.label || '').trim(),
      amountInr: Number(item.amountInr || 0),
    }));
  }

  db.prepare(
    `UPDATE enquiries
     SET status_label = ?, milestones_json = ?, quotation_items_json = ?
     WHERE id = ?`,
  ).run(
    statusLabel,
    JSON.stringify(milestones),
    JSON.stringify(quotationItems),
    req.params.id,
  );

  const updated = db
    .prepare('SELECT * FROM enquiries WHERE id = ?')
    .get(req.params.id);

  return res.json({
    enquiry: {
      id: updated.id,
      referenceCode: updated.reference_code,
      statusLabel: updated.status_label,
      milestones: JSON.parse(updated.milestones_json),
      quotationItems: JSON.parse(updated.quotation_items_json),
    },
  });
});

/**
 * GET /api/v1/admin/users
 */
router.get('/users', requireAdmin, (_req, res) => {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT u.id, u.full_name, u.email, u.mobile, u.city, u.residence_type, u.created_at,
              (SELECT COUNT(*) FROM enquiries e WHERE e.user_id = u.id) as enquiry_count,
              (SELECT COUNT(*) FROM saved_renders r WHERE r.user_id = u.id) as render_count
       FROM users u
       WHERE u.role = 'customer'
       ORDER BY u.created_at DESC`,
    )
    .all();

  return res.json({ users: rows });
});

/**
 * GET /api/v1/admin/renders
 */
router.get('/renders', requireAdmin, (_req, res) => {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT r.*, u.full_name as user_name, u.email as user_email
       FROM saved_renders r
       LEFT JOIN users u ON u.id = r.user_id
       ORDER BY r.created_at DESC`,
    )
    .all();

  return res.json({ renders: rows });
});

export default router;
