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
        return res
          .status(400)
          .json({ error: 'Please upload at least one house photo.' });
      }

      const db = getDb();
      const lift = await db.get('SELECT * FROM lift_models WHERE id = ?', [
        liftModelId,
      ]);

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
            'House photos were uploaded successfully. Add GEMINI_API_KEY in backend/.env to generate lift placement.',
          uploaded_photo_urls: uploadedPhotoUrls,
          lift_model_id: lift.id,
        });
      }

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

      const form = new FormData();
      form.append('lift_model_id', lift.id);
      form.append('lift_model_name', lift.name);
      form.append('room_label', roomLabel);

      for (const file of files) {
        const buffer = fs.readFileSync(file.path);
        const blob = new Blob([buffer], { type: file.mimetype || 'image/jpeg' });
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

router.post(
  '/generate-from-video',
  optionalAuth,
  houseVideoUpload.single('house_video'),
  async (req, res) => {
    try {
      const videoFile = req.file;
      const liftModelId = String(req.body.lift_model_id || 'model_02').trim();
      const roomLabel = String(req.body.room_label || '360° Space').trim();
      const rawStart = Number(req.body.trim_start_sec);
      const rawEnd = Number(req.body.trim_end_sec);
      const trimStartSec =
        Number.isFinite(rawStart) && rawStart >= 0 ? rawStart : 0;
      const trimEndSec =
        Number.isFinite(rawEnd) && rawEnd > trimStartSec
          ? Math.min(rawEnd, trimStartSec + 20)
          : trimStartSec + 20;

      if (!videoFile) {
        return res.status(400).json({
          error: 'Please record or upload a 360° house video.',
        });
      }

      const db = getDb();
      const lift = await db.get('SELECT * FROM lift_models WHERE id = ?', [
        liftModelId,
      ]);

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
        trimStartSec,
        trimEndSec,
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

router.get('/renders', requireAuth, async (req, res) => {
  const db = getDb();
  const rows = await db.all(
    'SELECT * FROM saved_renders WHERE user_id = ? ORDER BY created_at DESC',
    [req.auth.userId],
  );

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

router.post('/renders', requireAuth, async (req, res) => {
  const db = getDb();
  const userExists = await db.get('SELECT id FROM users WHERE id = ?', [
    req.auth.userId,
  ]);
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

  await db.run(
    `INSERT INTO saved_renders (
      id, user_id, lift_model_id, lift_model_code, lift_model_name,
      room_label, preview_image_path, house_photo_path, fit_score_percent,
      is_ai_generated, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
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
    ],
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

router.delete('/renders/:id', requireAuth, async (req, res) => {
  const db = getDb();
  const result = await db.run(
    'DELETE FROM saved_renders WHERE id = ? AND user_id = ?',
    [req.params.id, req.auth.userId],
  );

  if (result.changes === 0) {
    return res.status(404).json({ error: 'Saved render not found.' });
  }
  return res.status(204).send();
});

export default router;
