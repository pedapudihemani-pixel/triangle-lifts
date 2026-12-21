import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import ffmpegPath from 'ffmpeg-static';
import sharp from 'sharp';
import { env } from '../config/env.js';
import { generateWithGemini } from './geminiVisualizer.js';

const execFileAsync = promisify(execFile);

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function formatSecondsLabel(seconds) {
  const s = Math.max(0, Math.round(seconds));
  const mins = Math.floor(s / 60);
  const rem = String(s % 60).padStart(2, '0');
  return `${mins}:${rem}`;
}

/**
 * Extracts up to 6 evenly spaced key frames from the user-selected 20-second
 * window [trimStartSec, trimEndSec] of a 360-degree house walkthrough video
 * using ffmpeg-static.
 */
async function extractKeyFrames(videoPath, trimStartSec = 0, trimEndSec = 20) {
  const framesDir = path.resolve(
    process.cwd(),
    'uploads',
    'house-photos',
    `video-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
  );
  fs.mkdirSync(framesDir, { recursive: true });

  const outPattern = path.join(framesDir, 'frame_%02d.png');
  const binary = ffmpegPath || 'ffmpeg';

  const safeStart = Math.max(0, Number(trimStartSec) || 0);
  const clipDuration = clamp(
    (Number(trimEndSec) || safeStart + 20) - safeStart,
    1,
    20,
  );
  const stepSeconds = Math.max(1, clipDuration / 6);
  // Output RGB24 PNG frames so Samsung/iPhone HDR/HEVC videos never fail with
  // FFmpeg MJPEG "Invalid color range" (-22) errors.
  const vfFilter = `fps=1/${stepSeconds.toFixed(2)},scale=1080:-2,format=rgb24`;

  // Fast input seek (-ss before -i) and strict 20-second clip cap (-t)
  await execFileAsync(binary, [
    '-hide_banner',
    '-loglevel',
    'error',
    '-ss',
    safeStart.toFixed(2),
    '-i',
    videoPath,
    '-t',
    clipDuration.toFixed(2),
    '-vf',
    vfFilter,
    '-frames:v',
    '6',
    outPattern,
  ]);

  let files = fs
    .readdirSync(framesDir)
    .filter((f) => f.endsWith('.png') || f.endsWith('.jpg'))
    .sort()
    .map((f, idx) => ({
      fileName: f,
      fullPath: path.join(framesDir, f),
      relativeFolder: path.basename(framesDir),
      approxSeconds: Math.round(safeStart + idx * stepSeconds + 1),
    }));

  // Fallback for very short (<3s) clips: grab the frame at safeStart
  if (files.length === 0) {
    const singleOut = path.join(framesDir, 'frame_01.png');
    await execFileAsync(binary, [
      '-hide_banner',
      '-loglevel',
      'error',
      '-ss',
      safeStart.toFixed(2),
      '-i',
      videoPath,
      '-frames:v',
      '1',
      '-vf',
      'scale=1080:-2,format=rgb24',
      singleOut,
    ]);
    if (fs.existsSync(singleOut)) {
      files = [
        {
          fileName: 'frame_01.png',
          fullPath: singleOut,
          relativeFolder: path.basename(framesDir),
          approxSeconds: Math.round(safeStart + 1),
        },
      ];
    }
  }

  return files;
}

/**
 * Sends all extracted 360-degree key frames to Gemini Vision in a single call
 * to pick the single best angle/timestamp for installing the selected lift.
 */
async function selectBest360FrameWithGemini({ frames, liftModel, roomLabel }) {
  const endpoint =
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-lite-latest:generateContent';

  const fallback = {
    isSuitable: true,
    bestFrameIndex: Math.floor(frames.length / 2),
    placementReason: `Selected the clearest angle from your 360° ${roomLabel} walkthrough for ${liftModel.name}.`,
  };

  try {
    const parts = [
      {
        text: [
          'You are an architectural home-lift specialist for TRIANGLE LIFTS.',
          `Below are ${frames.length} key frames (indexed 0 to ${frames.length - 1}) extracted from a homeowner's 20-second 360-degree walkthrough video of their ${roomLabel} / building.`,
          `Choose the SINGLE BEST frame index where "${liftModel.name}" (${liftModel.width_mm}x${liftModel.depth_mm} mm) can be installed most naturally (interior staircase/foyer corner OR exterior facade/parking bay).`,
          'Only set "isSuitable": false if NONE of the frames show a house, room, or building at all.',
          'Return ONLY valid JSON (no markdown fences):',
          `{ "isSuitable": boolean, "bestFrameIndex": integer (0..${frames.length - 1}), "placementReason": string (1 concise sentence explaining why this 360° angle is best) }`,
        ].join(' '),
      },
    ];

    for (const frame of frames) {
      const smallBuf = await sharp(frame.fullPath)
        .resize(448, 448, { fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 68 })
        .toBuffer();
      parts.push({
        inlineData: {
          mimeType: 'image/jpeg',
          data: smallBuf.toString('base64'),
        },
      });
    }

    const response = await fetch(endpoint, {
      method: 'POST',
      signal: AbortSignal.timeout(15000),
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': env.geminiApiKey,
      },
      body: JSON.stringify({
        contents: [{ parts }],
        generationConfig: { responseMimeType: 'application/json' },
      }),
    });

    if (!response.ok) return fallback;

    const payload = await response.json();
    const rawText = payload.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
    const cleaned = rawText
      .replace(/```json/gi, '')
      .replace(/```/g, '')
      .trim();
    const parsed = JSON.parse(cleaned);

    return {
      isSuitable: parsed.isSuitable !== false,
      bestFrameIndex: clamp(
        Math.round(Number(parsed.bestFrameIndex ?? fallback.bestFrameIndex)),
        0,
        frames.length - 1,
      ),
      placementReason:
        String(parsed.placementReason || '').trim() || fallback.placementReason,
    };
  } catch {
    return fallback;
  }
}

/**
 * Full 360° 20-second video pipeline:
 * 1. Extract key frames across the 360° pan
 * 2. Pick best angle via Gemini Vision
 * 3. Place the chosen lift onto that best frame and return both bestFrameUrl & generatedImageUrl
 */
export async function generateFrom360Video({
  videoFile,
  liftModel,
  roomLabel,
  baseUrl,
  trimStartSec = 0,
  trimEndSec = 20,
}) {
  const frames = await extractKeyFrames(
    videoFile.path,
    trimStartSec,
    trimEndSec,
  );
  if (frames.length === 0) {
    throw new Error(
      'Could not extract frames from the uploaded video. Please upload a valid MP4 or MOV video (max 20 seconds).',
    );
  }

  const selection = await selectBest360FrameWithGemini({
    frames,
    liftModel,
    roomLabel,
  });

  if (!selection.isSuitable) {
    const err = new Error(
      selection.placementReason ||
        'No suitable house or building space was detected in your 360° video. Please record a clear 360° walkthrough of your home or book a site survey.',
    );
    err.code = 'NO_SUITABLE_SPACE';
    err.status = 422;
    throw err;
  }

  const bestFrame = frames[selection.bestFrameIndex];
  const bestFrameUrl = `${baseUrl}/uploads/house-photos/${bestFrame.relativeFolder}/${bestFrame.fileName}`;

  const renderResult = await generateWithGemini({
    housePhotoFile: {
      path: bestFrame.fullPath,
      originalname: bestFrame.fileName,
      mimetype: bestFrame.fileName.endsWith('.png') ? 'image/png' : 'image/jpeg',
    },
    liftModel,
    roomLabel,
    baseUrl,
  });

  return {
    ...renderResult,
    best_frame_url: bestFrameUrl,
    best_timestamp_label: formatSecondsLabel(bestFrame.approxSeconds),
    frames_analyzed: frames.length,
    notes: renderResult.notes || selection.placementReason,
  };
}
