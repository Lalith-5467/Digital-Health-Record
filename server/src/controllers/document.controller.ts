import { Request, Response, NextFunction } from 'express';
import { DocumentAuthService } from '../services/documentAuth.service';

export const serveUploadByFileNameController = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const fileName = Array.isArray(req.params.fileName)
      ? req.params.fileName[0]
      : req.params.fileName;
    await DocumentAuthService.serveUploadedFile(req, res, { fileName });
  } catch (error) {
    next(error);
  }
};

export const downloadUploadByIdController = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const fileId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    await DocumentAuthService.serveUploadedFile(req, res, { fileId });
  } catch (error) {
    next(error);
  }
};

export const downloadMedicalRecordAttachmentController = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const recordId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    await DocumentAuthService.downloadMedicalRecordAttachment(req, res, recordId);
  } catch (error) {
    next(error);
  }
};
