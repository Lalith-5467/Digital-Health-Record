import { Router } from 'express';
import { authenticate } from '../middleware/auth.middleware';
import { requireRole } from '../middleware/role.middleware';
import { createRateLimiter } from '../middleware/rateLimit.middleware';
import {
  generateQRTokenController,
  validateQRTokenController,
  createAccessRequestController,
  getPatientAccessRequestsController,
  getDoctorAccessRequestsController,
  approveAccessRequestController,
  rejectAccessRequestController,
  revokeAccessController,
  getPatient360DataController,
} from '../controllers/healthShare.controller';

const router = Router();

const qrGenerateLimiter = createRateLimiter({
  windowMs: 5 * 60 * 1000,
  maxRequests: 30,
  keyPrefix: 'healthshare:generate-qr',
  message: 'Too many QR token generation requests. Please try again later.',
});

const qrValidateLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  maxRequests: 15,
  keyPrefix: 'healthshare:validate-qr',
  message: 'Too many QR validation attempts. Please wait a minute before scanning again.',
});

const accessRequestLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  maxRequests: 15,
  keyPrefix: 'healthshare:access-request',
  message: 'Too many access request submissions. Please wait a minute and try again.',
});

// All routes require authentication
router.use(authenticate);

// 1. Patient / User: Generate Temporary Secure QR Token
router.post(
  '/generate-qr',
  requireRole('PATIENT', 'ADMIN', 'SUPER_ADMIN', 'CAREGIVER'),
  qrGenerateLimiter,
  generateQRTokenController
);

// 2. Doctor: Validate Scanned QR Token (Masked Verification Only — Zero Pre-Consent PHI)
router.post(
  '/validate-qr',
  requireRole('DOCTOR', 'ADMIN', 'SUPER_ADMIN'),
  qrValidateLimiter,
  validateQRTokenController
);

// 3. Doctor: Create Access Request (Status = PENDING, single-use QR token consumption)
router.post(
  '/access-requests',
  requireRole('DOCTOR', 'ADMIN', 'SUPER_ADMIN'),
  accessRequestLimiter,
  createAccessRequestController
);

// 4. Patient: List My Access Requests
router.get('/access-requests/patient', requireRole('PATIENT', 'ADMIN', 'SUPER_ADMIN', 'CAREGIVER'), getPatientAccessRequestsController);

// 5. Doctor: List My Access Requests
router.get('/access-requests/doctor', requireRole('DOCTOR', 'ADMIN', 'SUPER_ADMIN'), getDoctorAccessRequestsController);

// 6. Patient: Approve Access Request
router.post('/access-requests/:id/approve', requireRole('PATIENT', 'ADMIN', 'SUPER_ADMIN', 'CAREGIVER'), approveAccessRequestController);

// 7. Patient: Reject Access Request
router.post('/access-requests/:id/reject', requireRole('PATIENT', 'ADMIN', 'SUPER_ADMIN', 'CAREGIVER'), rejectAccessRequestController);

// 8. Patient: Revoke Active Access Session
router.post('/access-sessions/:id/revoke', requireRole('PATIENT', 'ADMIN', 'SUPER_ADMIN', 'CAREGIVER'), revokeAccessController);

// 9. Doctor: Get Patient 360 Data (Strict Session & Scope Validation)
router.get('/patient-360/:patientId', requireRole('DOCTOR', 'ADMIN', 'SUPER_ADMIN'), getPatient360DataController);

export default router;
