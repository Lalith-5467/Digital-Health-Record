import { Request, Response, NextFunction } from 'express';
import multer, { FileFilterCallback } from 'multer';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { Role } from '@prisma/client';
import { prisma } from '../config/prisma';
import { PUBLIC_ASSET_CATEGORIES, UPLOAD_DIR } from '../services/documentAuth.service';

if (!fs.existsSync(UPLOAD_DIR)) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'application/pdf': '.pdf',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/ogg': '.ogv',
  'video/quicktime': '.mov',
};

const ALLOWED_MIME_TYPES = new Set(Object.keys(MIME_TO_EXT));

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, UPLOAD_DIR);
  },
  filename: (_req, file, cb) => {
    const safeExt = MIME_TO_EXT[file.mimetype.toLowerCase()] || '.bin';
    const randomHash = crypto.randomBytes(8).toString('hex');
    const timestamp = Date.now();
    cb(null, `${timestamp}-${randomHash}${safeExt}`);
  },
});

const fileFilter = (
  _req: Request,
  file: Express.Multer.File,
  cb: FileFilterCallback
) => {
  if (ALLOWED_MIME_TYPES.has(file.mimetype.toLowerCase())) {
    cb(null, true);
  } else {
    cb(new Error(`Invalid file type (${file.mimetype}). Allowed types: JPG, PNG, WEBP, GIF, PDF, MP4, WEBM, OGG, MOV.`));
  }
};

export const uploadMiddleware = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: 50 * 1024 * 1024, // 50MB limit for images & video media
  },
}).single('file');

export const uploadFileHandler = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  uploadMiddleware(req, res, async (err: any) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        res.status(400).json({
          success: false,
          message: 'File size exceeds 50MB limit.',
        });
        return;
      }
      res.status(400).json({
        success: false,
        message: `Upload error: ${err.message}`,
      });
      return;
    } else if (err) {
      res.status(400).json({
        success: false,
        message: err.message || 'File upload validation failed.',
      });
      return;
    }

    if (!req.file) {
      res.status(400).json({
        success: false,
        message: 'No file uploaded. Please include a file in the "file" field.',
      });
      return;
    }

    const cleanupOrphanFile = () => {
      try {
        if (req.file?.path && fs.existsSync(req.file.path)) {
          fs.unlinkSync(req.file.path);
        }
      } catch {
        // ignore cleanup failure
      }
    };

    try {
      const category = String(req.body?.category || 'GENERAL').trim().toUpperCase();
      const role = req.user?.role;

      // Prevent non-admin users from tagging PHI uploads with public branding categories
      if (PUBLIC_ASSET_CATEGORIES.has(category)) {
        const canUploadLogo =
          role === Role.ADMIN ||
          role === Role.SUPER_ADMIN ||
          (category === 'INSURANCE_LOGO' && role === Role.INSURANCE_PROVIDER);
        if (!canUploadLogo) {
          cleanupOrphanFile();
          res.status(403).json({
            success: false,
            message: 'Forbidden: Insufficient permissions to upload public platform asset category.',
          });
          return;
        }
      }

      const relativeUrl = `/uploads/${req.file.filename}`;
      const downloadUrl = `/api/uploads/${req.file.filename}`;
      const uploaderId = req.user?.id || null;

      const record = await prisma.uploadedFile.create({
        data: {
          originalName: req.file.originalname,
          fileName: req.file.filename,
          mimeType: req.file.mimetype,
          sizeBytes: req.file.size,
          url: relativeUrl,
          category,
          uploaderId,
        },
      });

      res.status(201).json({
        success: true,
        message: 'File uploaded successfully',
        data: {
          id: record.id,
          url: record.url,
          downloadUrl,
          fileName: record.fileName,
          originalName: record.originalName,
          mimeType: record.mimeType,
          sizeBytes: record.sizeBytes,
          category: record.category,
        },
      });
    } catch (dbError) {
      cleanupOrphanFile();
      next(dbError);
    }
  });
};
