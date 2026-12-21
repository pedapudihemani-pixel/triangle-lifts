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

function escapeXml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function mmToFeet(mm) {
  const feet = Number(mm || 0) / 304.8;
  return feet.toFixed(1);
}

/**
 * Renders a crisp, translucent architectural lift shaft & CAD dimension plan
 * overlay directly onto the user's house photo at the AI-detected coordinates
 * (replacing the flat pasted brochure image with a real engineering blueprint).
 */
async function compositeLiftIntoHousePhoto({
  housePhotoPath,
  placement,
  baseUrl,
  liftModel,
}) {
  const houseMeta = await sharp(housePhotoPath).metadata();
  const houseW = houseMeta.width || 1200;
  const houseH = houseMeta.height || 800;

  // Keep enough margin around the shaft so dimension arrows & callouts never clip
  const marginX = Math.max(48, Math.round(houseW * 0.08));
  const marginTop = Math.max(56, Math.round(houseH * 0.09));
  const marginBottom = Math.max(56, Math.round(houseH * 0.09));

  let boxW = Math.round((houseW * placement.widthPercent) / 100);
  let boxH = Math.round((houseH * placement.heightPercent) / 100);
  let left = Math.round((houseW * placement.xPercent) / 100);
  let top = Math.round((houseH * placement.yPercent) / 100);

  boxW = clamp(boxW, Math.round(houseW * 0.22), houseW - marginX * 2);
  boxH = clamp(boxH, Math.round(houseH * 0.42), houseH - marginTop - marginBottom);
  left = clamp(left, marginX, houseW - boxW - marginX);
  top = clamp(top, marginTop, houseH - boxH - marginBottom);

  const right = left + boxW;
  const bottom = top + boxH;
  const centerX = Math.round(left + boxW / 2);
  const centerY = Math.round(top + boxH / 2);

  const widthMm = Number(liftModel.width_mm || 1100);
  const depthMm = Number(liftModel.depth_mm || 1200);
  const pitLabel = String(liftModel.pit_label || 'Zero Pit');
  const maxFloors = Number(liftModel.max_floors || 4);
  const isCylindrical = Boolean(liftModel.is_cylindrical);
  const fitScore = placement.fitScorePercent ?? 92;

  const widthText = `${widthMm.toLocaleString('en-IN')} mm (${mmToFeet(widthMm)} ft)`;
  const depthText = `Depth ${depthMm.toLocaleString('en-IN')} mm (${mmToFeet(depthMm)} ft)`;
  const heightText = `H 2,450 mm · G+${Math.max(1, maxFloors - 1)}`;
  const modelTag = escapeXml(
    `${liftModel.short_name || liftModel.name} · ${fitScore}% FIT`,
  );
  const pitText = escapeXml(pitLabel);

  const scale = clamp(Math.min(houseW, houseH) / 900, 0.72, 1.45);
  const fontSize = Math.round(15 * scale);
  const smallFont = Math.round(13 * scale);
  const badgeH = Math.round(28 * scale);
  const pillRx = Math.round(badgeH / 2);
  const dimOffset = Math.round(22 * scale);
  const strokeW = Math.max(2, Math.round(2.6 * scale));
  const cornerLen = Math.round(20 * scale);
  const floorDepthPx = Math.round(Math.min(boxW * 0.22, 34 * scale));

  // Architectural glass cabin interior framing (cylindrical vs rectangular)
  const shaftInteriorSvg = isCylindrical
    ? `
      <!-- Cylindrical 360° Glass Shaft -->
      <rect x="${left}" y="${top}" width="${boxW}" height="${boxH}" rx="${Math.round(boxW * 0.18)}"
            fill="url(#glassGrad)" stroke="#E6C79C" stroke-width="${strokeW}" />
      <ellipse cx="${centerX}" cy="${top + Math.round(14 * scale)}" rx="${Math.round(boxW / 2)}" ry="${Math.round(14 * scale)}"
               fill="rgba(230,199,156,0.28)" stroke="#E6C79C" stroke-width="${strokeW}" />
      <ellipse cx="${centerX}" cy="${bottom - Math.round(14 * scale)}" rx="${Math.round(boxW / 2)}" ry="${Math.round(14 * scale)}"
               fill="rgba(230,199,156,0.34)" stroke="#E6C79C" stroke-width="${strokeW}" />
      <line x1="${Math.round(left + boxW * 0.28)}" y1="${top + Math.round(14 * scale)}" x2="${Math.round(left + boxW * 0.28)}" y2="${bottom - Math.round(14 * scale)}"
            stroke="rgba(255,255,255,0.45)" stroke-width="${Math.max(1.5, strokeW * 0.65)}" />
      <line x1="${Math.round(left + boxW * 0.72)}" y1="${top + Math.round(14 * scale)}" x2="${Math.round(left + boxW * 0.72)}" y2="${bottom - Math.round(14 * scale)}"
            stroke="rgba(255,255,255,0.45)" stroke-width="${Math.max(1.5, strokeW * 0.65)}" />
    `
    : `
      <!-- Rectangular Glass & Metal Shaft Blueprint -->
      <rect x="${left}" y="${top}" width="${boxW}" height="${boxH}" rx="6"
            fill="url(#glassGrad)" stroke="#E6C79C" stroke-width="${strokeW}" />
      <!-- Inner door & structural mullion guide lines -->
      <line x1="${centerX}" y1="${top + Math.round(18 * scale)}" x2="${centerX}" y2="${bottom - floorDepthPx}"
            stroke="rgba(230,199,156,0.55)" stroke-width="${Math.max(1.5, strokeW * 0.6)}" stroke-dasharray="6,5" />
      <rect x="${left + Math.round(boxW * 0.08)}" y="${top + Math.round(16 * scale)}"
            width="${Math.round(boxW * 0.84)}" height="${Math.max(40, boxH - floorDepthPx - Math.round(28 * scale))}"
            fill="none" stroke="rgba(255,255,255,0.48)" stroke-width="${Math.max(1.5, strokeW * 0.55)}" />
      <!-- Floor footprint deck perspective band -->
      <polygon points="${left},${bottom} ${right},${bottom} ${right - Math.round(12 * scale)},${bottom - floorDepthPx} ${left + Math.round(12 * scale)},${bottom - floorDepthPx}"
               fill="rgba(230,199,156,0.34)" stroke="#E6C79C" stroke-width="${Math.max(1.5, strokeW * 0.75)}" />
      <!-- Top canopy header band -->
      <rect x="${left}" y="${top}" width="${boxW}" height="${Math.round(14 * scale)}" rx="4"
            fill="rgba(42,31,23,0.72)" stroke="#E6C79C" stroke-width="${Math.max(1.5, strokeW * 0.75)}" />
    `;

  const topDimY = Math.max(Math.round(18 * scale), top - dimOffset);
  const rightDimX = Math.min(houseW - Math.round(18 * scale), right + dimOffset);
  const bottomBadgeY = Math.min(houseH - badgeH - 8, bottom + Math.round(12 * scale));

  const topPillW = Math.round(widthText.length * fontSize * 0.62 + 24 * scale);
  const modelPillW = Math.round(modelTag.length * smallFont * 0.60 + 26 * scale);
  const bottomPillText = `${depthText}  ·  ${pitText}`;
  const bottomPillW = Math.min(
    houseW - 24,
    Math.round(bottomPillText.length * smallFont * 0.58 + 26 * scale),
  );
  const rightPillW = Math.round(heightText.length * smallFont * 0.58 + 22 * scale);

  const blueprintSvg = Buffer.from(`
    <svg width="${houseW}" height="${houseH}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="glassGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#D9EEF8" stop-opacity="0.34" />
          <stop offset="50%" stop-color="#9AC6DE" stop-opacity="0.16" />
          <stop offset="100%" stop-color="#E6C79C" stop-opacity="0.26" />
        </linearGradient>
        <filter id="pillShadow" x="-15%" y="-15%" width="130%" height="130%">
          <feDropShadow dx="0" dy="3" stdDeviation="4" flood-color="#000000" flood-opacity="0.45" />
        </filter>
      </defs>

      ${shaftInteriorSvg}

      <!-- Architectural CAD Corner Brackets -->
      <path d="M ${left - 6} ${top + cornerLen} L ${left - 6} ${top - 6} L ${left + cornerLen} ${top - 6}"
            fill="none" stroke="#FFFFFF" stroke-width="${strokeW}" stroke-linecap="round" />
      <path d="M ${right - cornerLen} ${top - 6} L ${right + 6} ${top - 6} L ${right + 6} ${top + cornerLen}"
            fill="none" stroke="#FFFFFF" stroke-width="${strokeW}" stroke-linecap="round" />
      <path d="M ${left - 6} ${bottom - cornerLen} L ${left - 6} ${bottom + 6} L ${left + cornerLen} ${bottom + 6}"
            fill="none" stroke="#FFFFFF" stroke-width="${strokeW}" stroke-linecap="round" />
      <path d="M ${right - cornerLen} ${bottom + 6} L ${right + 6} ${bottom + 6} L ${right + 6} ${bottom - cornerLen}"
            fill="none" stroke="#FFFFFF" stroke-width="${strokeW}" stroke-linecap="round" />

      <!-- TOP WIDTH DIMENSION LINE -->
      <line x1="${left}" y1="${topDimY}" x2="${right}" y2="${topDimY}"
            stroke="#FFE2B6" stroke-width="${Math.max(1.8, strokeW * 0.8)}" />
      <line x1="${left}" y1="${topDimY - 7}" x2="${left}" y2="${top - 4}"
            stroke="#FFE2B6" stroke-width="${Math.max(1.5, strokeW * 0.65)}" />
      <line x1="${right}" y1="${topDimY - 7}" x2="${right}" y2="${top - 4}"
            stroke="#FFE2B6" stroke-width="${Math.max(1.5, strokeW * 0.65)}" />
      <g filter="url(#pillShadow)">
        <rect x="${clamp(Math.round(centerX - topPillW / 2), 8, houseW - topPillW - 8)}"
              y="${Math.max(6, topDimY - Math.round(badgeH / 2))}"
              width="${topPillW}" height="${badgeH}" rx="${pillRx}"
              fill="#1E1712" fill-opacity="0.90" stroke="#E6C79C" stroke-width="1.4" />
        <text x="${clamp(centerX, Math.round(topPillW / 2) + 8, houseW - Math.round(topPillW / 2) - 8)}"
              y="${Math.max(6, topDimY - Math.round(badgeH / 2)) + Math.round(badgeH * 0.67)}"
              text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif"
              font-size="${fontSize}" font-weight="700" fill="#FFE8C2">${escapeXml(widthText)}</text>
      </g>

      <!-- RIGHT VERTICAL HEIGHT DIMENSION LINE -->
      <line x1="${rightDimX}" y1="${top}" x2="${rightDimX}" y2="${bottom}"
            stroke="#FFE2B6" stroke-width="${Math.max(1.8, strokeW * 0.8)}" />
      <line x1="${right + 4}" y1="${top}" x2="${rightDimX + 7}" y2="${top}"
            stroke="#FFE2B6" stroke-width="${Math.max(1.5, strokeW * 0.65)}" />
      <line x1="${right + 4}" y1="${bottom}" x2="${rightDimX + 7}" y2="${bottom}"
            stroke="#FFE2B6" stroke-width="${Math.max(1.5, strokeW * 0.65)}" />
      <g transform="translate(${rightDimX}, ${centerY}) rotate(-90)" filter="url(#pillShadow)">
        <rect x="${-Math.round(rightPillW / 2)}" y="${-Math.round(badgeH / 2)}"
              width="${rightPillW}" height="${badgeH}" rx="${pillRx}"
              fill="#1E1712" fill-opacity="0.90" stroke="#E6C79C" stroke-width="1.4" />
        <text x="0" y="${Math.round(badgeH * 0.17)}" text-anchor="middle"
              font-family="DejaVu Sans, Arial, sans-serif"
              font-size="${smallFont}" font-weight="700" fill="#FFFFFF">${escapeXml(heightText)}</text>
      </g>

      <!-- CENTER MODEL & FIT BADGE INSIDE SHAFT -->
      <g filter="url(#pillShadow)">
        <rect x="${clamp(Math.round(centerX - modelPillW / 2), 8, houseW - modelPillW - 8)}"
              y="${Math.round(top + Math.max(24 * scale, boxH * 0.10))}"
              width="${modelPillW}" height="${badgeH}" rx="${pillRx}"
              fill="#8B6843" fill-opacity="0.92" stroke="#FFE8C2" stroke-width="1.2" />
        <text x="${clamp(centerX, Math.round(modelPillW / 2) + 8, houseW - Math.round(modelPillW / 2) - 8)}"
              y="${Math.round(top + Math.max(24 * scale, boxH * 0.10)) + Math.round(badgeH * 0.67)}"
              text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif"
              font-size="${smallFont}" font-weight="700" fill="#FFFFFF">${modelTag}</text>
      </g>

      <!-- BOTTOM DEPTH & PIT FOOTPRINT CALLOUT -->
      <g filter="url(#pillShadow)">
        <rect x="${clamp(Math.round(centerX - bottomPillW / 2), 10, houseW - bottomPillW - 10)}"
              y="${bottomBadgeY}"
              width="${bottomPillW}" height="${badgeH}" rx="${pillRx}"
              fill="#1E1712" fill-opacity="0.92" stroke="#E6C79C" stroke-width="1.4" />
        <text x="${clamp(centerX, Math.round(bottomPillW / 2) + 10, houseW - Math.round(bottomPillW / 2) - 10)}"
              y="${bottomBadgeY + Math.round(badgeH * 0.67)}"
              text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif"
              font-size="${smallFont}" font-weight="700" fill="#FFFFFF">${escapeXml(bottomPillText)}</text>
      </g>
    </svg>
  `);

  const rendersDir = path.resolve(process.cwd(), 'uploads', 'renders');
  fs.mkdirSync(rendersDir, { recursive: true });

  const fileName = `render-${Date.now()}-${crypto.randomBytes(6).toString('hex')}.png`;
  const outPath = path.join(rendersDir, fileName);

  await sharp(housePhotoPath)
    .composite([{ input: blueprintSvg, left: 0, top: 0 }])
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
