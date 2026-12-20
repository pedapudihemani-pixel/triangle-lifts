import crypto from 'node:crypto';
import { Router } from 'express';
import { getDb } from '../db/database.js';
import { optionalAuth } from '../middleware/authMiddleware.js';
import { enquiryPhotoUpload } from '../middleware/uploadMiddleware.js';

const router = Router();

const MONTHS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

function formatShortDate(date) {
  return `${MONTHS[date.getMonth()]} ${date.getDate()}`;
}

function formatDateWithTime(date) {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${formatShortDate(date)}, ${hh}:${mm}`;
}

function serializeEnquiry(row) {
  return {
    id: row.id,
    referenceCode: row.reference_code,
    liftModelId: row.lift_model_id,
    liftModelName: row.lift_model_name,
    customerName: row.customer_name,
    mobile: row.mobile,
    addressSummary: row.address_summary,
    floorsLabel: row.floors_label,
    statusLabel: row.status_label,
    createdAt: row.created_at,
    validityDays: row.validity_days,
    notes: row.notes,
    milestones: JSON.parse(row.milestones_json),
    quotationItems: JSON.parse(row.quotation_items_json),
    attachedPhotoPaths: JSON.parse(row.attached_photo_paths_json),
    syncedWithServer: true,
  };
}

router.get('/', optionalAuth, async (req, res) => {
  const db = getDb();
  if (!req.auth?.userId) {
    return res.json({ enquiries: [] });
  }

  const rows = await db.all(
    'SELECT * FROM enquiries WHERE user_id = ? ORDER BY created_at DESC',
    [req.auth.userId],
  );
  return res.json({ enquiries: rows.map(serializeEnquiry) });
});

router.post(
  '/',
  optionalAuth,
  enquiryPhotoUpload.array('house_photos', 6),
  async (req, res) => {
    try {
      const db = getDb();
      const liftModelId = String(
        req.body.lift_model_id || req.body.liftModelId || '',
      ).trim();
      const customerName = String(
        req.body.customer_name || req.body.customerName || '',
      ).trim();
      const mobile = String(req.body.mobile || '').trim();
      const addressSummary = String(
        req.body.address || req.body.addressSummary || '',
      ).trim();
      const floorsLabel = String(
        req.body.floors || req.body.floorsLabel || 'G+2 Residence',
      ).trim();
      const notes = String(req.body.notes || '').trim();
      const preferredDateRaw =
        req.body.preferred_survey_date || req.body.preferredSurveyDate;

      if (!liftModelId || !customerName || !mobile || !addressSummary) {
        return res.status(400).json({
          error:
            'lift_model_id, customer_name, mobile, and address are required.',
        });
      }

      const lift = await db.get('SELECT * FROM lift_models WHERE id = ?', [
        liftModelId,
      ]);
      if (!lift) {
        return res.status(404).json({ error: 'Lift model not found.' });
      }

      const now = new Date();
      const surveyDate = preferredDateRaw
        ? new Date(preferredDateRaw)
        : new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000);
      const validSurveyDate = Number.isNaN(surveyDate.getTime())
        ? new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000)
        : surveyDate;

      const refNum = 2000 + Math.floor(Math.random() * 7999);
      const referenceCode = `TL-${refNum}`;
      const id = `enq_${crypto.randomUUID()}`;

      const baseUrl = `${req.protocol}://${req.get('host')}`;
      const files = req.files || [];
      const attachedPhotoUrls = files.map(
        (file) => `${baseUrl}/uploads/enquiries/${file.filename}`,
      );

      const milestones = [
        {
          stepNumber: 1,
          title: 'Enquiry & AI Preview Received',
          status: 'completed',
          dateLabel: formatShortDate(now),
        },
        {
          stepNumber: 2,
          title: 'Engineer Site Survey',
          status: 'active',
          dateLabel: formatDateWithTime(validSurveyDate),
        },
        {
          stepNumber: 3,
          title: 'Quotation Approval',
          status: 'pending',
          dateLabel: null,
        },
        {
          stepNumber: 4,
          title: 'Custom Cabin Fabrication',
          status: 'pending',
          dateLabel: null,
        },
        {
          stepNumber: 5,
          title: 'Home Installation & Handover',
          status: 'pending',
          dateLabel: null,
        },
      ];

      const modelCodeNum = String(lift.model_number).padStart(2, '0');
      const quotationItems = [
        {
          label: `Model ${modelCodeNum} Lift Unit (${floorsLabel})`,
          amountInr: lift.base_unit_price_inr,
        },
        {
          label: `${lift.finish_summary} Shaft`,
          amountInr: lift.shaft_estimate_inr,
        },
        {
          label: 'Installation & 2-Yr Care',
          amountInr: lift.installation_estimate_inr,
        },
      ];

      const validUser = req.auth?.userId
        ? await db.get('SELECT id FROM users WHERE id = ?', [req.auth.userId])
        : null;

      await db.run(
        `INSERT INTO enquiries (
          id, reference_code, user_id, lift_model_id, lift_model_name,
          customer_name, mobile, address_summary, floors_label, status_label,
          preferred_survey_date, notes, validity_days, milestones_json,
          quotation_items_json, attached_photo_paths_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          referenceCode,
          validUser?.id || null,
          lift.id,
          lift.name,
          customerName,
          mobile,
          addressSummary,
          floorsLabel,
          'Site Survey',
          validSurveyDate.toISOString(),
          notes,
          30,
          JSON.stringify(milestones),
          JSON.stringify(quotationItems),
          JSON.stringify(attachedPhotoUrls),
          now.toISOString(),
        ],
      );

      const created = await db.get('SELECT * FROM enquiries WHERE id = ?', [id]);
      return res.status(201).json({ enquiry: serializeEnquiry(created) });
    } catch (err) {
      return res
        .status(500)
        .json({ error: `Could not create enquiry: ${err.message}` });
    }
  },
);

router.get('/:id', optionalAuth, async (req, res) => {
  const db = getDb();
  const row = await db.get('SELECT * FROM enquiries WHERE id = ?', [
    req.params.id,
  ]);
  if (!row) {
    return res.status(404).json({ error: 'Enquiry not found.' });
  }
  return res.json({ enquiry: serializeEnquiry(row) });
});

export default router;
