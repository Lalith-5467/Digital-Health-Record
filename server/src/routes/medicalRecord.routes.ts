import { Router } from 'express';
import { authenticate } from '../middleware/auth.middleware';
import { requireRole } from '../middleware/role.middleware';
import {
  createRecordController,
  getRecordsController,
  getRecordByIdController,
  updateRecordController,
  deleteRecordController,
  bulkDeleteRecordsController,
} from '../controllers/medicalRecord.controller';
import { downloadMedicalRecordAttachmentController } from '../controllers/document.controller';

const router = Router();

// All medical record routes require authentication
router.use(authenticate);

// 1. Create a medical record (Patients, Doctors, Nurses, Caregivers, Admins, Super Admins)
router.post(
  '/',
  requireRole('PATIENT', 'DOCTOR', 'NURSE', 'CAREGIVER', 'ADMIN', 'SUPER_ADMIN'),
  createRecordController
);

// 2. List medical records with pagination, filters, and patient isolation
router.get(
  '/',
  requireRole('PATIENT', 'DOCTOR', 'NURSE', 'CAREGIVER', 'ADMIN', 'SUPER_ADMIN'),
  getRecordsController
);

// 3. Download medical record binary attachment (strict consent & ownership check)
router.get(
  '/:id/download',
  requireRole('PATIENT', 'DOCTOR', 'NURSE', 'CAREGIVER', 'ADMIN', 'SUPER_ADMIN'),
  downloadMedicalRecordAttachmentController
);

// 4. Get single medical record by ID (with ownership check)
router.get(
  '/:id',
  requireRole('PATIENT', 'DOCTOR', 'NURSE', 'CAREGIVER', 'ADMIN', 'SUPER_ADMIN'),
  getRecordByIdController
);

// 4. Update medical record (Patients, Doctors, Nurses, Caregivers, Admins, Super Admins)
router.put(
  '/:id',
  requireRole('PATIENT', 'DOCTOR', 'NURSE', 'CAREGIVER', 'ADMIN', 'SUPER_ADMIN'),
  updateRecordController
);
router.patch(
  '/:id',
  requireRole('PATIENT', 'DOCTOR', 'NURSE', 'CAREGIVER', 'ADMIN', 'SUPER_ADMIN'),
  updateRecordController
);

// 5. Delete medical record (Patients, Admins, Super Admins)
router.post(
  '/bulk-delete',
  requireRole('PATIENT', 'ADMIN', 'SUPER_ADMIN'),
  bulkDeleteRecordsController
);
router.delete(
  '/:id',
  requireRole('PATIENT', 'ADMIN', 'SUPER_ADMIN'),
  deleteRecordController
);

export default router;
