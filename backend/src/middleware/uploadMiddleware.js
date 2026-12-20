import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';

function createUploader(subFolder) {
  const uploadDir = path.resolve(process.cwd(), 'uploads', subFolder);
  fs.mkdirSync(uploadDir, { recursive: true });

  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, uploadDir),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname || '.jpg').toLowerCase() || '.jpg';
      const safeExt = ['.jpg', '.jpeg', '.png', '.webp'].includes(ext)
        ? ext
        : '.jpg';
      cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${safeExt}`);
    },
  });

  return multer({
    storage,
    limits: {
      fileSize: 10 * 1024 * 1024, // 10 MB per photo
      files: 6,
    },
    fileFilter: (_req, file, cb) => {
      const mime = (file.mimetype || '').toLowerCase();
      if (
        mime.startsWith('image/') ||
        mime === 'application/octet-stream'
      ) {
        cb(null, true);
      } else {
        cb(new Error('Only image files (JPEG, PNG, WebP) are allowed.'));
      }
    },
  });
}

export const housePhotoUpload = createUploader('house-photos');
export const enquiryPhotoUpload = createUploader('enquiries');
export const modelPhotoUpload = createUploader('models');

function createVideoUploader(subFolder) {
  const uploadDir = path.resolve(process.cwd(), 'uploads', subFolder);
  fs.mkdirSync(uploadDir, { recursive: true });

  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, uploadDir),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname || '.mp4').toLowerCase() || '.mp4';
      const safeExt = ['.mp4', '.mov', '.webm', '.mkv', '.3gp'].includes(ext)
        ? ext
        : '.mp4';
      cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${safeExt}`);
    },
  });

  return multer({
    storage,
    limits: {
      fileSize: 150 * 1024 * 1024, // 150 MB max (backend trims any video to selected 20s clip)
      files: 1,
    },
    fileFilter: (_req, file, cb) => {
      const mime = (file.mimetype || '').toLowerCase();
      if (mime.startsWith('video/') || mime === 'application/octet-stream') {
        cb(null, true);
      } else {
        cb(new Error('Only video files (MP4, MOV, WebM) are allowed.'));
      }
    },
  });
}

export const houseVideoUpload = createVideoUploader('house-videos');
