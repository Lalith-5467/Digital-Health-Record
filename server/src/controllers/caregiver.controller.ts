import { Request, Response, NextFunction } from 'express';
import { CaregiverService, type CaregiverActorMeta } from '../services/caregiver.service';

function getActorMeta(req: Request): CaregiverActorMeta {
  return {
    isViewOnly: req.user?.isViewOnly,
    managedHospitalId: req.user?.managedHospitalId,
  };
}

export const getWardsController = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const data = await CaregiverService.getWards(req.user!.id, req.user!.role);
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

export const getWardRecordsController = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const patientId = Array.isArray(req.params.patientId) ? req.params.patientId[0] : req.params.patientId;
    const data = await CaregiverService.getWardRecords(req.user!.id, req.user!.role, patientId, getActorMeta(req));
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

export const getTasksController = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const patientId = req.query.patientId as string;
    const data = await CaregiverService.getTasks(req.user!.id, req.user!.role, patientId, getActorMeta(req));
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

export const createTaskController = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const data = await CaregiverService.createTask(req.user!.id, req.user!.role, req.body, getActorMeta(req));
    res.status(201).json({ success: true, message: 'Caregiver task scheduled', data });
  } catch (error) {
    next(error);
  }
};

export const updateTaskController = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const data = await CaregiverService.updateTask(req.user!.id, req.user!.role, id, req.body, getActorMeta(req));
    res.status(200).json({ success: true, message: 'Caregiver task updated', data });
  } catch (error) {
    next(error);
  }
};

export const deleteTaskController = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const data = await CaregiverService.deleteTask(req.user!.id, req.user!.role, id, getActorMeta(req));
    res.status(200).json({ success: true, message: 'Caregiver task deleted', data });
  } catch (error) {
    next(error);
  }
};

export const logVitalController = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const data = await CaregiverService.logVital(req.user!.id, req.user!.role, req.body, getActorMeta(req));
    res.status(201).json({ success: true, message: 'Vital record logged successfully', data });
  } catch (error) {
    next(error);
  }
};

export const getWardNotesController = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const patientId = typeof req.query.patientId === 'string' ? req.query.patientId : '';
    const data = await CaregiverService.getWardNotes(req.user!.id, req.user!.role, patientId, getActorMeta(req));
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

export const createWardNoteController = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const data = await CaregiverService.createWardNote(req.user!.id, req.user!.role, req.body, getActorMeta(req));
    res.status(201).json({ success: true, message: 'Care note saved', data });
  } catch (error) {
    next(error);
  }
};

export const updatePatientLocationController = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const data = await CaregiverService.updatePatientLocation(req.user!.id, req.user!.role, req.body, getActorMeta(req));
    res.status(200).json({ success: true, message: 'Location updated', data });
  } catch (error) {
    next(error);
  }
};

export const getCareCircleController = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const patientId = typeof req.query.patientId === 'string' ? req.query.patientId : '';
    const data = await CaregiverService.getCareCircle(req.user!.id, req.user!.role, patientId, getActorMeta(req));
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

export const addCareCircleMemberController = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const data = await CaregiverService.addCareCircleMember(req.user!.id, req.user!.role, req.body, getActorMeta(req));
    res.status(201).json({ success: true, message: 'Care Circle member added', data });
  } catch (error) {
    next(error);
  }
};

export const removeCareCircleMemberController = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const targetCaregiverId = Array.isArray(req.params.targetCaregiverId) ? req.params.targetCaregiverId[0] : req.params.targetCaregiverId;
    const patientId = typeof req.query.patientId === 'string' ? req.query.patientId : (req.body.patientId || '');
    const data = await CaregiverService.removeCareCircleMember(req.user!.id, req.user!.role, patientId, targetCaregiverId, getActorMeta(req));
    res.status(200).json({ success: true, message: 'Care Circle member removed', data });
  } catch (error) {
    next(error);
  }
};

export const toggleConsentStatusController = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { patientId, status, scopes, caregiverId } = req.body;
    const data = await CaregiverService.toggleConsentStatus(req.user!.id, req.user!.role, patientId, status, scopes, caregiverId, getActorMeta(req));
    res.status(200).json({ success: true, message: data.message, data });
  } catch (error) {
    next(error);
  }
};

export const addDependentController = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const data = await CaregiverService.addDependent(req.user!.id, req.user!.role, req.body, getActorMeta(req));
    res.status(201).json({ success: true, message: 'Dependent ward added successfully', data });
  } catch (error) {
    next(error);
  }
};

export const removeDependentController = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const patientId = Array.isArray(req.params.patientId) ? req.params.patientId[0] : req.params.patientId;
    const data = await CaregiverService.removeDependent(req.user!.id, req.user!.role, patientId, getActorMeta(req));
    res.status(200).json({ success: true, message: data.message, data });
  } catch (error) {
    next(error);
  }
};
