import { Router } from 'express';
import { authenticate } from '../middleware/auth.middleware';
import { requireWritePermission } from '../middleware/role.middleware';
import { uploadFileHandler } from '../controllers/upload.controller';
import {
  downloadUploadByIdController,
  serveUploadByFileNameController,
} from '../controllers/document.controller';

const router = Router();

// Secure file upload endpoint (authenticated users - write clearance required)
router.post('/', authenticate, requireWritePermission, uploadFileHandler);

// Authenticated file download endpoints
router.get('/file/:id', authenticate, downloadUploadByIdController);
router.get('/:fileName', authenticate, serveUploadByFileNameController);

export default router;
