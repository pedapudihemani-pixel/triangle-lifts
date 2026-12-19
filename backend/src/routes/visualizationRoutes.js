import crypto from 'node:crypto';
import fs from 'node:fs';
import { Router } from 'express';
import { env } from '../config/env.js';
import { getDb } from '../db/database.js';
import { optionalAuth, requireAuth } from '../middleware/authMiddleware.js';
import {
  housePhotoUpload,
  houseVideoUpload,
} from '../middleware/uploadMiddleware.js';
import { generateWithGemini } from '../services/geminiVisualizer.js';
import { generateFrom360Video } from '../services/videoVisualizer.js';

const router = Router();

/**
 * POST /api/v1/visualizations/generate
 * Accepts one or more house photos (`house_photos`), saves them, and forwards
 * the visualization request to the configured external AI rendering provider.
 * If AI provider credentials are not configured, returns 503 AI_NOT_CONFIGURED
 * without fabricating fake AI output.
 */
router.post(
  '/generate',
  optionalAuth,
  housePhotoUpload.array('house_photos', 6),
  async (req, res) => {
    try {
      const files = req.files || [];
      const liftModelId = String(req.body.lift_model_id || 'model_02').trim();
      const roomLabel = String(req.body.room_label || 'Foyer').trim();

      if (files.length === 0) {
        return res.status(400).json({
          error: 'Please upload at least one house photo.',
        });
      }

      const db = getDb();
      const lift = db
        .prepare('SELECT * FROM lift_models WHERE id = ?')
        .get(liftModelId);

      if (!lift) {
        return res.status(404).json({ error: 'Selected lift model not found.' });
      }

      const baseUrl = `${req.protocol}://${req.get('host')}`;
      const uploadedPhotoUrls = files.map(
        (file) => `${baseUrl}/uploads/house-photos/${file.filename}`,
      );

      if (!env.isAiProviderConfigured) {
        return res.status(503).json({
          code: 'AI_NOT_CONFIGURED',
          message:
            'House photos were uploaded successfully. Add GEMINI_API_KEY in triangle_lifts_backend/.env to generate a realistic lift placement inside your photo.',
          uploaded_photo_urls: uploadedPhotoUrls,
          lift_model_id: lift.id,
        });
      }

      // 1. Preferred: Google Gemini Image Editing (places selected lift into user's photo)
      if (env.isGeminiConfigured) {
        const result = await generateWithGemini({
          housePhotoFile: files[0],
          liftModel: lift,
          roomLabel,
          baseUrl,
        });
        return res.json({
          ...result,
          uploaded_photo_urls: uploadedPhotoUrls,
        });
      }

      // 2. Fallback: Custom External AI Provider
      const form = new FormData();
      form.append('lift_model_id', lift.id);
      form.append('lift_model_name', lift.name);
      form.append('room_label', roomLabel);

      for (const file of files) {
        const buffer = fs.readFileSync(file.path);
        const blob = new Blob([buffer], {
          type: file.mimetype || 'image/jpeg',
        });
        form.append('house_photos', blob, file.originalname || file.filename);
      }

      const aiResponse = await fetch(env.aiProviderApiUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${env.aiProviderApiKey}`,
          Accept: 'application/json',
        },
        body: form,
      });

      if (!aiResponse.ok) {
        return res.status(502).json({
          error: `AI provider returned HTTP ${aiResponse.status}.`,
          uploaded_photo_urls: uploadedPhotoUrls,
        });
      }

      const aiPayload = await aiResponse.json();
      return res.json({
        generated_image_url:
          aiPayload.generated_image_url || aiPayload.imageUrl,
        lift_model_id: lift.id,
        fit_score_percent: aiPayload.fit_score_percent ?? null,
        notes: aiPayload.notes ?? null,
        uploaded_photo_urls: uploadedPhotoUrls,
        generated_at: new Date().toISOString(),
      });
    } catch (err) {
      if (err.code === 'NO_SUITABLE_SPACE') {
        return res.status(422).json({
          code: 'NO_SUITABLE_SPACE',
          error: err.message,
        });
      }
      return res.status(500).json({
        error: `Visualization request failed: ${err.message}`,
      });
    }
  },
);

/**
 * POST /api/v1/visualizations/generate-from-video
 * Accepts a ~20-second 360-degree house walkthrough video (`house_video`),
 * extracts key angles, selects the optimal spot via Gemini Vision, and returns
 * both the best extracted 360° angle and the lift installation preview.
 */
router.post(
  '/generate-from-video',
  optionalAuth,
  houseVideoUpload.single('house_video'),
  async (req, res) => {
    try {
      const videoFile = req.file;
      const liftModelId = String(req.body.lift_model_id || 'model_02').trim();
      const roomLabel = String(req.body.room_label || '360° Space').trim();

      if (!videoFile) {
        return res.status(400).json({
          error: 'Please record or upload a 20-second 360° house video.',
        });
      }

      const db = getDb();
      const lift = db
        .prepare('SELECT * FROM lift_models WHERE id = ?')
        .get(liftModelId);

      if (!lift) {
        return res.status(404).json({ error: 'Selected lift model not found.' });
      }

      if (!env.isGeminiConfigured) {
        return res.status(503).json({
          code: 'AI_NOT_CONFIGURED',
          message:
            '360° video uploaded, but GEMINI_API_KEY is not configured on the backend yet.',
        });
      }

      const baseUrl = `${req.protocol}://${req.get('host')}`;
      const result = await generateFrom360Video({
        videoFile,
        liftModel: lift,
        roomLabel,
        baseUrl,
      });

      return res.json(result);
    } catch (err) {
      if (err.code === 'NO_SUITABLE_SPACE') {
        return res.status(422).json({
          code: 'NO_SUITABLE_SPACE',
          error: err.message,
        });
      }
      return res.status(500).json({
        error: `360° video visualization failed: ${err.message}`,
      });
    }
  },
);

/**
 * GET /api/v1/visualizations/renders
 * Lists saved renders for the authenticated user.
 */
router.get('/renders', requireAuth, (req, res) => {
  const db = getDb();
  const rows = db
    .prepare(
      'SELECT * FROM saved_renders WHERE user_id = ? ORDER BY created_at DESC',
    )
    .all(req.auth.userId);

  return res.json({
    renders: rows.map((row) => ({
      id: row.id,
      liftModelId: row.lift_model_id,
      liftModelCode: row.lift_model_code,
      liftModelName: row.lift_model_name,
      roomLabel: row.room_label,
      previewImagePath: row.preview_image_path,
      housePhotoPath: row.house_photo_path,
      fitScorePercent: row.fit_score_percent,
      isAiGenerated: Boolean(row.is_ai_generated),
      createdAt: row.created_at,
    })),
  });
});

/**
 * POST /api/v1/visualizations/renders
 * Saves a visualization concept to the authenticated user's profile.
 */
router.post('/renders', requireAuth, (req, res) => {
  const db = getDb();
  const userExists = db
    .prepare('SELECT id FROM users WHERE id = ?')
    .get(req.auth.userId);
  if (!userExists) {
    return res.status(401).json({
      error: 'Session expired. Please sign out and sign in again.',
    });
  }
  const id = `rnd_${crypto.randomUUID()}`;
  const createdAt = new Date().toISOString();

  const liftModelId = String(req.body.liftModelId || '').trim();
  const liftModelCode = String(req.body.liftModelCode || '').trim();
  const liftModelName = String(req.body.liftModelName || '').trim();
  const roomLabel = String(req.body.roomLabel || 'Foyer').trim();
  const previewImagePath = String(req.body.previewImagePath || '').trim();
  const housePhotoPath = req.body.housePhotoPath
    ? String(req.body.housePhotoPath)
    : null;
  const fitScorePercent =
    typeof req.body.fitScorePercent === 'number'
      ? req.body.fitScorePercent
      : null;
  const isAiGenerated = req.body.isAiGenerated ? 1 : 0;

  if (!liftModelId || !liftModelName || !previewImagePath) {
    return res.status(400).json({
      error: 'liftModelId, liftModelName, and previewImagePath are required.',
    });
  }

  db.prepare(
    `INSERT INTO saved_renders (
      id, user_id, lift_model_id, lift_model_code, lift_model_name,
      room_label, preview_image_path, house_photo_path, fit_score_percent,
      is_ai_generated, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    req.auth.userId,
    liftModelId,
    liftModelCode,
    liftModelName,
    roomLabel,
    previewImagePath,
    housePhotoPath,
    fitScorePercent,
    isAiGenerated,
    createdAt,
  );

  return res.status(201).json({
    render: {
      id,
      liftModelId,
      liftModelCode,
      liftModelName,
      roomLabel,
      previewImagePath,
      housePhotoPath,
      fitScorePercent,
      isAiGenerated: Boolean(isAiGenerated),
      createdAt,
    },
  });
});

/**
 * DELETE /api/v1/visualizations/renders/:id
 */
router.delete('/renders/:id', requireAuth, (req, res) => {
  const db = getDb();
  const result = db
    .prepare('DELETE FROM saved_renders WHERE id = ? AND user_id = ?')
    .run(req.params.id, req.auth.userId);

  if (result.changes === 0) {
    return res.status(404).json({ error: 'Saved render not found.' });
  }
  return res.status(204).send();
});

export default router;
