import fs from 'fs';
import path from 'path';
import { Request, Response } from 'express';
import { RecordType, Role } from '@prisma/client';
import { prisma } from '../config/prisma';
import { AppError } from '../middleware/errorHandler';
import { verifySessionToken } from '../middleware/auth.middleware';
import { AuthUser } from '../@types/express';
import { AuditService } from './audit.service';
import { ClinicalAuthService } from './clinicalAuth.service';
import { InsuranceService } from './insurance.service';

export const UPLOAD_DIR = path.resolve(__dirname, '../../uploads');

export const PUBLIC_ASSET_CATEGORIES = new Set<string>([
  'LOGO',
  'ABOUT_MEDIA',
  'HERO_MEDIA',
  'INSURANCE_LOGO',
]);

const SAFE_FILENAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/;

function isReportRecord(record: { type: RecordType | string; fileUrl?: string | null; fileName?: string | null }) {
  return (
    record.type === RecordType.LAB_REPORT ||
    record.type === RecordType.IMAGING ||
    Boolean(record.fileUrl || record.fileName)
  );
}

function parsePermissionScopeSet(raw?: string | null): Set<string> | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return new Set(parsed.map((v) => String(v).trim().toLowerCase()));
    }
  } catch {
    return null;
  }
  return null;
}

export class DocumentAuthService {
  /**
   * Validates a standalone uploaded filename (rejecting path traversal or separators).
   */
  static sanitizeFileName(raw?: string | null): string | null {
    if (!raw || typeof raw !== 'string') return null;
    const trimmed = raw.trim();
    if (
      !trimmed ||
      trimmed.includes('/') ||
      trimmed.includes('\\') ||
      trimmed.includes('..') ||
      trimmed.includes('\0') ||
      !SAFE_FILENAME_RE.test(trimmed)
    ) {
      return null;
    }
    return trimmed;
  }

  /**
   * Extracts a clean uploaded fileName if url points to /uploads/<file> or /api/uploads/<file>.
   */
  static extractUploadFileName(url?: string | null): string | null {
    if (!url || typeof url !== 'string') return null;
    const clean = url.trim().split('?')[0].split('#')[0];
    let candidate: string | null = null;
    if (clean.startsWith('/uploads/')) {
      candidate = clean.slice('/uploads/'.length);
    } else if (clean.startsWith('/api/uploads/')) {
      candidate = clean.slice('/api/uploads/'.length);
    } else {
      return null;
    }
    return this.sanitizeFileName(candidate);
  }

  /**
   * Verifies that an actor attaching an internal /uploads/... URL to a MedicalRecord
   * or InsuranceDocument is the legitimate uploader (or Hospital/Super Admin) so no user
   * can hijack another user's uploaded file reference.
   */
  static async resolveAndAuthorizeAttachment(
    fileUrl: string | undefined,
    actor: Pick<AuthUser, 'id' | 'role'>
  ): Promise<{ uploadedFileId?: string; normalizedUrl?: string }> {
    if (!fileUrl) return {};
    const fileName = this.extractUploadFileName(fileUrl);
    if (!fileName) {
      // External non-/uploads URLs are stored without uploadedFileId linkage
      return { normalizedUrl: fileUrl };
    }

    const uploadedFile = await prisma.uploadedFile.findUnique({
      where: { fileName },
      select: { id: true, fileName: true, uploaderId: true, url: true },
    });

    if (!uploadedFile) {
      throw new AppError('Referenced uploaded file was not found', 404);
    }

    const isUploader = Boolean(uploadedFile.uploaderId && uploadedFile.uploaderId === actor.id);
    if (!isUploader && actor.role !== Role.SUPER_ADMIN && actor.role !== Role.ADMIN) {
      throw new AppError('Forbidden: You do not have permission to attach this uploaded file', 403);
    }

    if (actor.role === Role.ADMIN && !isUploader && uploadedFile.uploaderId) {
      const managedHospitalId = await ClinicalAuthService.resolveManagedHospitalId(actor);
      if (managedHospitalId) {
        const uploaderHospital = await prisma.user.findUnique({
          where: { id: uploadedFile.uploaderId },
          select: {
            patient: { select: { hospitalId: true } },
            doctor: { select: { hospitalId: true } },
            nurse: { select: { hospitalId: true } },
          },
        });
        const hosp =
          uploaderHospital?.patient?.hospitalId ||
          uploaderHospital?.doctor?.hospitalId ||
          uploaderHospital?.nurse?.hospitalId;
        if (hosp !== managedHospitalId) {
          throw new AppError('Forbidden: Cross-hospital uploaded file attachment denied', 403);
        }
      }
    }

    return {
      uploadedFileId: uploadedFile.id,
      normalizedUrl: `/uploads/${uploadedFile.fileName}`,
    };
  }

  /**
   * Resolves Bearer authentication strictly from Authorization header (never query strings).
   */
  private static async requireBearerUser(req: Request): Promise<AuthUser> {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new AppError(
        'Authentication Bearer token is required to access medical documents',
        401
      );
    }

    const token = authHeader.split(' ')[1]?.trim();
    if (!token) {
      throw new AppError('Authentication Bearer token is missing', 401);
    }

    try {
      return await verifySessionToken(token);
    } catch (err: any) {
      throw new AppError(err?.message || 'Invalid or expired authentication token', 401);
    }
  }

  /**
   * Checks whether the authenticated actor is permitted to download an UploadedFile.
   */
  private static async authorizeFileAccess(
    actor: AuthUser,
    uploadedFile: { id: string; fileName: string; url: string; category: string; uploaderId: string | null },
    linkedRecords: Array<{
      id: string;
      patientId: string;
      type: RecordType;
      fileUrl: string | null;
      fileName: string | null;
    }>,
    linkedInsuranceDocs: Array<{
      id: string;
      policy: { patientId: string; providerId: string | null };
    }>
  ): Promise<void> {
    if (linkedRecords.length > 0) {
      let authorizedRecord = false;
      for (const rec of linkedRecords) {
        try {
          const access = await ClinicalAuthService.assertPatientAccess(actor, rec.patientId, {
            healthShareScopes: ['Medical Records', 'Reports', 'Prescriptions'],
          });

          if (access.via === 'HEALTH_SHARE' && 'activeConsent' in access && access.activeConsent) {
            const scopes = parsePermissionScopeSet(access.activeConsent.permissionScope);
            if (scopes) {
              const report = isReportRecord(rec);
              const allowed =
                rec.type === RecordType.PRESCRIPTION
                  ? scopes.has('prescriptions') || scopes.has('medical records') || scopes.has('reports')
                  : report
                  ? scopes.has('reports')
                  : scopes.has('medical records');
              if (!allowed) {
                continue;
              }
            }
          }

          authorizedRecord = true;
          break;
        } catch {
          // Try next linked record if any
        }
      }

      if (!authorizedRecord) {
        throw new AppError(
          'Forbidden: Active patient consent or authorized clinical relationship is required to download this medical document',
          403
        );
      }
      return;
    }

    if (linkedInsuranceDocs.length > 0) {
      let authorizedPolicy = false;
      for (const doc of linkedInsuranceDocs) {
        try {
          await InsuranceService.assertPolicyAccess(actor.id, actor.role, doc.policy, false);
          authorizedPolicy = true;
          break;
        } catch {
          // Continue checking remaining policy links
        }
      }

      if (!authorizedPolicy) {
        throw new AppError('Forbidden: You are not authorized to access this insurance document', 403);
      }
      return;
    }

    // Unlinked private upload: strictly restricted to original uploader or authorized Super Admin / Hospital Admin
    if (uploadedFile.uploaderId && uploadedFile.uploaderId === actor.id) {
      return;
    }

    if (actor.role === Role.SUPER_ADMIN) {
      return;
    }

    if (actor.role === Role.ADMIN && uploadedFile.uploaderId) {
      const managedHospitalId = await ClinicalAuthService.resolveManagedHospitalId(actor);
      if (managedHospitalId) {
        const uploader = await prisma.user.findUnique({
          where: { id: uploadedFile.uploaderId },
          select: {
            patient: { select: { hospitalId: true } },
            doctor: { select: { hospitalId: true } },
            nurse: { select: { hospitalId: true } },
          },
        });
        const hosp =
          uploader?.patient?.hospitalId ||
          uploader?.doctor?.hospitalId ||
          uploader?.nurse?.hospitalId;
        if (hosp && hosp === managedHospitalId) {
          return;
        }
      }
    }

    throw new AppError('Forbidden: You do not have permission to access this uploaded document', 403);
  }

  private static streamAuthorizedFile(
    res: Response,
    uploadedFile: { fileName: string; originalName: string; mimeType: string },
    isPublicAsset: boolean
  ): void {
    const resolvedPath = path.resolve(UPLOAD_DIR, uploadedFile.fileName);
    if (!resolvedPath.startsWith(`${UPLOAD_DIR}${path.sep}`)) {
      throw new AppError('Invalid document reference', 400);
    }

    if (!fs.existsSync(resolvedPath)) {
      throw new AppError('Document binary not found', 404);
    }

    const safeDisplayName = (uploadedFile.originalName || uploadedFile.fileName)
      .replace(/["\r\n\\]/g, '_')
      .slice(0, 180);

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Cache-Control',
      isPublicAsset ? 'public, max-age=3600' : 'private, no-store, max-age=0'
    );
    res.setHeader('Content-Type', uploadedFile.mimeType || 'application/octet-stream');
    res.setHeader('Content-Disposition', `inline; filename="${safeDisplayName}"`);
    res.sendFile(resolvedPath, { dotfiles: 'deny' }, (err) => {
      if (err && !res.headersSent) {
        res.status(404).json({
          success: false,
          message: 'Document binary not found',
        });
      }
    });
  }

  /**
   * Validates identity + relationship/consent and streams an UploadedFile by fileName or database id.
   */
  static async serveUploadedFile(
    req: Request,
    res: Response,
    lookup: { fileName?: string; fileId?: string }
  ): Promise<void> {
    let uploadedFile: {
      id: string;
      originalName: string;
      fileName: string;
      mimeType: string;
      url: string;
      category: string;
      uploaderId: string | null;
    } | null = null;

    if (lookup.fileName) {
      const safeName = this.sanitizeFileName(lookup.fileName);
      if (!safeName) {
        throw new AppError('Document not found', 404);
      }
      uploadedFile = await prisma.uploadedFile.findUnique({
        where: { fileName: safeName },
        select: {
          id: true,
          originalName: true,
          fileName: true,
          mimeType: true,
          url: true,
          category: true,
          uploaderId: true,
        },
      });
    } else if (lookup.fileId) {
      uploadedFile = await prisma.uploadedFile.findUnique({
        where: { id: lookup.fileId },
        select: {
          id: true,
          originalName: true,
          fileName: true,
          mimeType: true,
          url: true,
          category: true,
          uploaderId: true,
        },
      });
    }

    if (!uploadedFile) {
      if (!req.headers.authorization?.startsWith('Bearer ')) {
        throw new AppError(
          'Authentication Bearer token is required to access uploaded documents',
          401
        );
      }
      throw new AppError('Document not found', 404);
    }

    const legacyUrl = `/uploads/${uploadedFile.fileName}`;
    const apiUrl = `/api/uploads/${uploadedFile.fileName}`;

    const [linkedRecords, linkedInsuranceDocs] = await Promise.all([
      prisma.medicalRecord.findMany({
        where: {
          OR: [
            { uploadedFileId: uploadedFile.id },
            { fileUrl: uploadedFile.url },
            { fileUrl: legacyUrl },
            { fileUrl: apiUrl },
          ],
        },
        select: {
          id: true,
          patientId: true,
          type: true,
          fileUrl: true,
          fileName: true,
        },
      }),
      prisma.insuranceDocument.findMany({
        where: {
          OR: [
            { fileUrl: uploadedFile.url },
            { fileUrl: legacyUrl },
            { fileUrl: apiUrl },
          ],
        },
        select: {
          id: true,
          policy: { select: { patientId: true, providerId: true } },
        },
      }),
    ]);

    const isPublicBrandingAsset =
      PUBLIC_ASSET_CATEGORIES.has(uploadedFile.category.toUpperCase()) &&
      linkedRecords.length === 0 &&
      linkedInsuranceDocs.length === 0;

    if (isPublicBrandingAsset) {
      this.streamAuthorizedFile(res, uploadedFile, true);
      return;
    }

    // All clinical / patient / unlinked uploads strictly require Bearer header JWT + relationship auth
    const actor = await this.requireBearerUser(req);

    try {
      await this.authorizeFileAccess(actor, uploadedFile, linkedRecords, linkedInsuranceDocs);
    } catch (err: any) {
      await AuditService.log({
        userId: actor.id,
        action: 'DOCUMENT_ACCESS_DENIED',
        entityType: 'uploaded_files',
        entityId: uploadedFile.id,
        ipAddress: req.ip,
        details: { category: uploadedFile.category, reason: err?.message || 'Forbidden' },
      });
      throw err;
    }

    await AuditService.log({
      userId: actor.id,
      action: 'DOCUMENT_DOWNLOADED',
      entityType: 'uploaded_files',
      entityId: uploadedFile.id,
      ipAddress: req.ip,
      details: { category: uploadedFile.category },
    });

    this.streamAuthorizedFile(res, uploadedFile, false);
  }

  /**
   * Streams the file backing a specific MedicalRecord by record ID after strict ClinicalAuthService check.
   */
  static async downloadMedicalRecordAttachment(
    req: Request,
    res: Response,
    recordId: string
  ): Promise<void> {
    const actor = req.user || (await this.requireBearerUser(req));

    const record = await prisma.medicalRecord.findUnique({
      where: { id: recordId },
      select: {
        id: true,
        patientId: true,
        type: true,
        fileUrl: true,
        fileName: true,
        uploadedFileId: true,
      },
    });

    if (!record) {
      throw new AppError('Medical record not found', 404);
    }

    const access = await ClinicalAuthService.assertPatientAccess(actor, record.patientId, {
      healthShareScopes: ['Medical Records', 'Reports', 'Prescriptions'],
      caregiverScope: 'healthRecords',
    });

    if (access.via === 'HEALTH_SHARE' && 'activeConsent' in access && access.activeConsent) {
      const scopes = parsePermissionScopeSet(access.activeConsent.permissionScope);
      if (scopes) {
        const report = isReportRecord(record);
        const allowed =
          record.type === RecordType.PRESCRIPTION
            ? scopes.has('prescriptions') || scopes.has('medical records') || scopes.has('reports')
            : report
            ? scopes.has('reports')
            : scopes.has('medical records');
        if (!allowed) {
          throw new AppError(
            'Forbidden: Approved HealthShare consent scope does not include this document category',
            403
          );
        }
      }
    }

    let uploadedFile = record.uploadedFileId
      ? await prisma.uploadedFile.findUnique({
          where: { id: record.uploadedFileId },
          select: { id: true, originalName: true, fileName: true, mimeType: true },
        })
      : null;

    if (!uploadedFile && record.fileUrl) {
      const fileName = this.extractUploadFileName(record.fileUrl);
      if (fileName) {
        uploadedFile = await prisma.uploadedFile.findUnique({
          where: { fileName },
          select: { id: true, originalName: true, fileName: true, mimeType: true },
        });
      }
    }

    if (!uploadedFile) {
      throw new AppError('Attached binary document not found for this medical record', 404);
    }

    await AuditService.log({
      userId: actor.id,
      action: 'DOCUMENT_DOWNLOADED',
      entityType: 'medical_records',
      entityId: record.id,
      ipAddress: req.ip,
      details: { patientId: record.patientId, uploadedFileId: uploadedFile.id },
    });

    this.streamAuthorizedFile(res, uploadedFile, false);
  }
}
