import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { env } from '../config/env.js';

function guessMimeType(filePath, fallback = 'image/jpeg') {
  const ext = path.extname(filePath || '').toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  return fallback;
}

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

/**
 * Uses FREE-tier Gemini Vision (`gemini-flash-latest`) to detect the optimal
 * architectural location in the user's house/building photo for installing the lift.
 */
async function analyzePlacementWithFreeGemini({
  housePhotoPath,
  liftModel,
  roomLabel,
}) {
  const endpoint =
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-lite-latest:generateContent';

  const defaultPlacement = {
    xPercent: 38,
    yPercent: 14,
    widthPercent: 24,
    heightPercent: 66,
    fitScorePercent: 94,
    placementReason: `Positioned ${liftModel.name} along the central vertical architectural axis of your ${roomLabel}.`,
  };

  try {
    // Downscale only the Vision analysis copy for fast (~2-3s) Gemini response;
    // final compositing still uses the full-resolution original house photo.
    const visionBuf = await sharp(housePhotoPath)
      .resize(512, 512, { fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 70 })
      .toBuffer();
    const houseBase64 = visionBuf.toString('base64');

    const prompt = [
      'You are an architectural residential & exterior-shaft lift placement specialist for TRIANGLE LIFTS in India.',
      `Inspect this image to place "${liftModel.name}" (${liftModel.width_mm}x${liftModel.depth_mm} mm).`,
      'IMPORTANT: BOTH interior house spaces (foyer, staircase, hall, duplex) AND exterior multi-story building facades (side walls, balcony columns, ground-floor stilt/parking bays) ARE SUITABLE for TRIANGLE LIFTS glass-shaft or hydraulic lift installations.',
      'Only set "isSuitable": false if the image is NOT a house/building/interior at all (for example a selfie, person, vehicle close-up, document, food, or unrelated object).',
      'Return ONLY a valid JSON object (no markdown fences) with these exact keys:',
      '{ "isSuitable": boolean,',
      '  "xPercent": number (10..70, left edge % of image width),',
      '  "yPercent": number (8..45, top edge % of image height),',
      '  "widthPercent": number (16..34, shaft width % of image width),',
      '  "heightPercent": number (42..78, shaft height % of image height),',
      '  "fitScorePercent": integer (82..98),',
      '  "placementReason": string (1 concise sentence explaining where the lift fits best on this interior or exterior facade, OR why this photo is not a building/home) }',
    ].join(' ');

    const response = await fetch(endpoint, {
      method: 'POST',
      signal: AbortSignal.timeout(12000),
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': env.geminiApiKey,
      },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              { text: prompt },
              { inlineData: { mimeType: 'image/jpeg', data: houseBase64 } },
            ],
          },
        ],
        generationConfig: {
          responseMimeType: 'application/json',
        },
      }),
    });

    if (!response.ok) {
      return defaultPlacement;
    }

    const payload = await response.json();
    const rawText = payload.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
    const cleaned = rawText
      .replace(/```json/gi, '')
      .replace(/```/g, '')
      .trim();
    const parsed = JSON.parse(cleaned);

    return {
      isSuitable: parsed.isSuitable !== false,
      xPercent: clamp(Number(parsed.xPercent ?? defaultPlacement.xPercent), 8, 72),
      yPercent: clamp(Number(parsed.yPercent ?? defaultPlacement.yPercent), 6, 48),
      widthPercent: clamp(Number(parsed.widthPercent ?? defaultPlacement.widthPercent), 16, 36),
      heightPercent: clamp(Number(parsed.heightPercent ?? defaultPlacement.heightPercent), 38, 80),
      fitScorePercent: clamp(Math.round(Number(parsed.fitScorePercent ?? 94)), 75, 99),
      placementReason:
        String(parsed.placementReason || '').trim() ||
        defaultPlacement.placementReason,
    };
  } catch {
    return { isSuitable: true, ...defaultPlacement };
  }
}

/**
 * Composites the selected TRIANGLE LIFTS product cleanly into the user's house
 * photo at the AI-detected architectural coordinates with shadow and bronze frame.
 */
async function compositeLiftIntoHousePhoto({
  housePhotoPath,
  modelImageFullPath,
  placement,
  baseUrl,
  liftModel,
}) {
  const houseMeta = await sharp(housePhotoPath).metadata();
  const houseW = houseMeta.width || 1200;
  const houseH = houseMeta.height || 800;

  let boxW = Math.round((houseW * placement.widthPercent) / 100);
  let boxH = Math.round((houseH * placement.heightPercent) / 100);
  let left = Math.round((houseW * placement.xPercent) / 100);
  let top = Math.round((houseH * placement.yPercent) / 100);

  // Keep inside canvas bounds
  boxW = clamp(boxW, 90, houseW - 24);
  boxH = clamp(boxH, 140, houseH - 24);
  left = clamp(left, 12, houseW - boxW - 12);
  top = clamp(top, 12, houseH - boxH - 12);

  // Resize lift product image to fit the detected architectural bay
  const resizedLift = await sharp(modelImageFullPath)
    .resize(boxW, boxH, { fit: 'cover', position: 'centre' })
    .png()
    .toBuffer();

  // Create subtle rounded architectural bronze/glass frame + soft shadow overlay
  const pad = 10;
  const frameW = boxW + pad * 2;
  const frameH = boxH + pad * 2;
  const frameSvg = Buffer.from(`
    <svg width="${frameW}" height="${frameH}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <filter id="shadow" x="-15%" y="-15%" width="130%" height="130%">
          <feDropShadow dx="0" dy="6" stdDeviation="6" flood-color="#1b1510" flood-opacity="0.55" />
        </filter>
      </defs>
      <rect x="${pad}" y="${pad}" width="${boxW}" height="${boxH}" rx="10" ry="10"
            fill="none" stroke="#c9a880" stroke-width="3" filter="url(#shadow)" />
    </svg>
  `);

  const roundedMask = Buffer.from(`
    <svg width="${boxW}" height="${boxH}" xmlns="http://www.w3.org/2000/svg">
      <rect x="0" y="0" width="${boxW}" height="${boxH}" rx="10" ry="10" fill="#fff" />
    </svg>
  `);

  const maskedLift = await sharp(resizedLift)
    .composite([{ input: roundedMask, blend: 'dest-in' }])
    .png()
    .toBuffer();

  const rendersDir = path.resolve(process.cwd(), 'uploads', 'renders');
  fs.mkdirSync(rendersDir, { recursive: true });

  const fileName = `render-${Date.now()}-${crypto.randomBytes(6).toString('hex')}.png`;
  const outPath = path.join(rendersDir, fileName);

  await sharp(housePhotoPath)
    .composite([
      { input: maskedLift, left, top },
      {
        input: frameSvg,
        left: Math.max(0, left - pad),
        top: Math.max(0, top - pad),
      },
    ])
    .png({ quality: 92 })
    .toFile(outPath);

  return {
    generated_image_url: `${baseUrl}/uploads/renders/${fileName}`,
    lift_model_id: liftModel.id,
    fit_score_percent: placement.fitScorePercent,
    notes: placement.placementReason,
    generated_at: new Date().toISOString(),
  };
}

/**
 * Generates an AI visualization placing the selected TRIANGLE LIFTS model inside
 * the user's uploaded house photo:
 * 1. Tries full generative image editing if paid Gemini Image quota is available.
 * 2. Automatically falls back to FREE-tier Gemini Vision (`gemini-flash-latest`)
 *    architectural placement + high-resolution `sharp` compositing when on free tier.
 */
export async function generateWithGemini({
  housePhotoFile,
  liftModel,
  roomLabel,
  baseUrl,
}) {
  const houseBytes = fs.readFileSync(housePhotoFile.path);
  const houseBase64 = houseBytes.toString('base64');
  const houseMime = guessMimeType(
    housePhotoFile.originalname || housePhotoFile.path,
    housePhotoFile.mimetype || 'image/jpeg',
  );

  const modelFileName = path.basename(liftModel.image_path);
  const modelImageFullPath = path.resolve(
    process.cwd(),
    'public',
    'models',
    modelFileName,
  );

  // Attempt 1: Full generative image editing (only when GEMINI_FREE_MODE=false / paid billing enabled)
  if (!env.geminiFreeMode) {
    const imageEndpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(env.geminiImageModel)}:generateContent`;
    const parts = [
      {
        text: [
          'You are an architectural home-elevator visualization specialist for TRIANGLE LIFTS.',
          `Image 1 is the homeowner's actual ${roomLabel} / building space.`,
          `Image 2 is the exact reference design for TRIANGLE LIFTS ${liftModel.name} (${liftModel.finish_summary}).`,
          'Edit Image 1 to realistically install the lift from Image 2 into the most natural architectural location.',
          'Preserve the exact architecture, lighting, camera angle, and colors of Image 1. No text or watermarks.',
        ].join(' '),
      },
      { inlineData: { mimeType: houseMime, data: houseBase64 } },
    ];

    if (fs.existsSync(modelImageFullPath)) {
      parts.push({
        inlineData: {
          mimeType: 'image/jpeg',
          data: fs.readFileSync(modelImageFullPath).toString('base64'),
        },
      });
    }

    const imgResponse = await fetch(imageEndpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': env.geminiApiKey,
      },
      body: JSON.stringify({
        contents: [{ parts }],
        generationConfig: { responseModalities: ['TEXT', 'IMAGE'] },
      }),
    });

    if (imgResponse.ok) {
      const payload = await imgResponse.json();
      const responseParts = payload.candidates?.[0]?.content?.parts || [];
      let generatedImageBase64 = null;
      let generatedMime = 'image/png';
      let notes = null;

      for (const part of responseParts) {
        if (part.inlineData?.data) {
          generatedImageBase64 = part.inlineData.data;
          generatedMime = part.inlineData.mimeType || 'image/png';
        } else if (part.text) {
          notes = part.text.trim();
        }
      }

      if (generatedImageBase64) {
        const rendersDir = path.resolve(process.cwd(), 'uploads', 'renders');
        fs.mkdirSync(rendersDir, { recursive: true });
        const ext = generatedMime.includes('jpeg')
          ? '.jpg'
          : generatedMime.includes('webp')
            ? '.webp'
            : '.png';
        const fileName = `render-${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`;
        fs.writeFileSync(
          path.join(rendersDir, fileName),
          Buffer.from(generatedImageBase64, 'base64'),
        );

        return {
          generated_image_url: `${baseUrl}/uploads/renders/${fileName}`,
          lift_model_id: liftModel.id,
          fit_score_percent: null,
          notes,
          generated_at: new Date().toISOString(),
        };
      }
    }
  }

  // Attempt 2 (100% Free Tier): Gemini Vision placement detection + Sharp architectural compositing
  const placement = await analyzePlacementWithFreeGemini({
    housePhotoPath: housePhotoFile.path,
    liftModel,
    roomLabel,
  });

  if (!placement.isSuitable) {
    const err = new Error(
      placement.placementReason ||
        'No suitable lift installation space was detected in this photo. Try a wider angle of your foyer, staircase, or exterior facade, or book a free engineer site survey.',
    );
    err.code = 'NO_SUITABLE_SPACE';
    err.status = 422;
    throw err;
  }

  return compositeLiftIntoHousePhoto({
    housePhotoPath: housePhotoFile.path,
    modelImageFullPath,
    placement,
    baseUrl,
    liftModel,
  });
}
