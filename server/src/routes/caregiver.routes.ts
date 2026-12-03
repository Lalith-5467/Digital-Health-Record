import { Router } from 'express';
import {
  getWardsController,
  getWardRecordsController,
  getTasksController,
  createTaskController,
  updateTaskController,
  deleteTaskController,
  logVitalController,
  getWardNotesController,
  createWardNoteController,
  updatePatientLocationController,
  getCareCircleController,
  addCareCircleMemberController,
  removeCareCircleMemberController,
  toggleConsentStatusController,
  addDependentController,
  removeDependentController,
} from '../controllers/caregiver.controller';
import { authenticate } from '../middleware/auth.middleware';
import { requireRole } from '../middleware/role.middleware';

const router = Router();

router.use(authenticate);

const WARD_ALLOWED_ROLES = ['CAREGIVER', 'PATIENT', 'ADMIN', 'SUPER_ADMIN'] as const;

router.get('/wards', requireRole(...WARD_ALLOWED_ROLES), getWardsController);
router.get('/ward-records/:patientId', requireRole(...WARD_ALLOWED_ROLES), getWardRecordsController);
router.post('/dependents', requireRole('CAREGIVER', 'ADMIN', 'SUPER_ADMIN'), addDependentController);
router.delete('/dependents/:patientId', requireRole('CAREGIVER', 'ADMIN', 'SUPER_ADMIN'), removeDependentController);
router.get('/tasks', requireRole(...WARD_ALLOWED_ROLES), getTasksController);
router.post('/tasks', requireRole(...WARD_ALLOWED_ROLES), createTaskController);
router.patch('/tasks/:id', requireRole(...WARD_ALLOWED_ROLES), updateTaskController);
router.delete('/tasks/:id', requireRole(...WARD_ALLOWED_ROLES), deleteTaskController);
router.post('/vitals', requireRole(...WARD_ALLOWED_ROLES), logVitalController);
router.get('/ward-notes', requireRole(...WARD_ALLOWED_ROLES), getWardNotesController);
router.post('/ward-notes', requireRole(...WARD_ALLOWED_ROLES), createWardNoteController);
router.patch('/location', requireRole(...WARD_ALLOWED_ROLES), updatePatientLocationController);

router.get('/care-circle', requireRole(...WARD_ALLOWED_ROLES), getCareCircleController);
router.post('/care-circle/members', requireRole(...WARD_ALLOWED_ROLES), addCareCircleMemberController);
router.delete('/care-circle/members/:targetCaregiverId', requireRole(...WARD_ALLOWED_ROLES), removeCareCircleMemberController);
router.patch('/consent/status', requireRole(...WARD_ALLOWED_ROLES), toggleConsentStatusController);

export default router;
