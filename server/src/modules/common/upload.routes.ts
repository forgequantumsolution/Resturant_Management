import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { Router } from 'express';
import multer from 'multer';
import { ApiError, created } from '../../core/http';

/**
 * File uploads (menu images, expense bills, employee documents).
 * Stored on local disk under /uploads by default; swap `store` for an S3/Cloudinary adapter in production.
 */
export const UPLOAD_DIR = path.resolve(process.cwd(), 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const ALLOWED = ['image/png', 'image/jpeg', 'image/webp', 'application/pdf'];
const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (_req, file, cb) => cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${path.extname(file.originalname).toLowerCase()}`),
  }),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => (ALLOWED.includes(file.mimetype) ? cb(null, true) : cb(ApiError.badRequest('Only PNG, JPEG, WEBP or PDF files are allowed'))),
});

export const uploadRouter = Router();
uploadRouter.post('/', upload.single('file'), (req, res) => {
  if (!req.file) throw ApiError.badRequest('No file uploaded');
  created(res, { name: req.file.originalname, url: `/uploads/${req.file.filename}`, size: req.file.size, type: req.file.mimetype });
});
